// Web Audio backend for the engine mixer (FINDINGS.md "Audio"):
//   Sounds: 8 channels (SDL_mixer 1.2.8); a play takes the first free channel and is
//   dropped when all are busy; a paused channel stays busy (engine ChannelModel).
//   Music: one looping (or N-times) source; pause/unpause resume at the same offset.
// Times are virtual ms; a batch maps them to AudioContext time (beginBatch).
import { ChannelModel, type MixerBackend } from '../engine/mixer.ts';

/** Output latency added to every start, so a sound triggered inside a catch-up batch keeps its spacing. */
const LEAD = 0.03;

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  buf: AudioBuffer;
  /** AudioContext time at which offset 0 of the buffer plays. */
  t0: number;
  loop: boolean;
}

interface Paused {
  buf: AudioBuffer;
  volume: number;
  offset: number;
  loop: boolean;
}

export class WebAudioMixer implements MixerBackend {
  private readonly channels = new ChannelModel(8);
  private readonly voices = new Map<number, Voice>();
  private readonly pausedVoices = new Map<number, Paused>();
  private music: Voice | null = null;
  private musicPaused: Paused | null = null;
  private musicGain = 1;
  private batchVt = 0;
  private batchCtx = 0;

  constructor(private readonly ctx: AudioContext, private readonly buffers: Map<string, AudioBuffer>) {}

  static async create(ctx: AudioContext, files: Map<string, Uint8Array>): Promise<WebAudioMixer> {
    const buffers = new Map<string, AudioBuffer>();
    // A file the browser cannot decode is skipped (its plays are silent); the others still play.
    await Promise.all([...files].map(async ([name, bytes]) => {
      try {
        buffers.set(name, await ctx.decodeAudioData(bytes.slice().buffer));
      } catch (e) {
        console.warn(`audio: cannot decode ${name}`, e);
      }
    }));
    return new WebAudioMixer(ctx, buffers);
  }

  /** Call before running the game up to `vt`: events at vt happen LEAD seconds from now. */
  beginBatch(vt: number): void {
    this.batchVt = vt;
    this.batchCtx = this.ctx.currentTime + LEAD;
  }

  private when(vtime: number): number {
    return Math.max(this.ctx.currentTime, this.batchCtx + (vtime - this.batchVt) / 1000);
  }

  private start(buf: AudioBuffer, volume: number, when: number, offset: number, loop: boolean): Voice {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(this.ctx.destination);
    src.start(when, offset);
    return { src, gain, buf, t0: when - offset, loop };
  }

  private stopVoice(v: Voice, when: number): void {
    try { v.src.stop(when); } catch { /* already stopped */ }
  }

  /** The buffer offset (s) a voice reaches at context time `when`. */
  private offsetAt(v: Voice, when: number): number {
    const t = Math.max(0, when - v.t0);
    return v.loop ? t % v.buf.duration : Math.min(t, v.buf.duration);
  }

  play(name: string, volume: number, vtime: number): void {
    const buf = this.buffers.get(name);
    if (!buf) return;
    const ch = this.channels.play(vtime, buf.duration * 1000);
    if (ch < 0) return; // Mix_PlayChannel(-1): no free channel → dropped
    const old = this.voices.get(ch);
    const when = this.when(vtime);
    if (old) this.stopVoice(old, when);
    this.pausedVoices.delete(ch);
    this.voices.set(ch, this.start(buf, volume, when, 0, false));
  }

  stopAll(vtime?: number): void {
    const when = vtime === undefined ? this.ctx.currentTime : this.when(vtime);
    for (const v of this.voices.values()) this.stopVoice(v, when);
    this.voices.clear();
    this.pausedVoices.clear();
    this.channels.haltAll();
  }

  pauseAll(vtime: number): void {
    const when = this.when(vtime);
    for (const ch of this.channels.pauseAll(vtime)) {
      const v = this.voices.get(ch);
      if (!v) continue;
      this.stopVoice(v, when);
      this.voices.delete(ch);
      this.pausedVoices.set(ch, { buf: v.buf, volume: v.gain.gain.value, offset: this.offsetAt(v, when), loop: false });
    }
  }

  unpauseAll(vtime: number): void {
    const when = this.when(vtime);
    for (const ch of this.channels.unpauseAll(vtime)) {
      const p = this.pausedVoices.get(ch);
      if (!p) continue;
      this.pausedVoices.delete(ch);
      this.voices.set(ch, this.start(p.buf, p.volume, when, p.offset, false));
    }
  }

  musicPlay(name: string, volume: number, loops: number, vtime: number): void {
    const when = this.when(vtime);
    if (this.music) this.stopVoice(this.music, when);
    this.music = null;
    this.musicPaused = null;
    this.musicGain = volume;
    const buf = this.buffers.get(name);
    if (!buf) return;
    // The game only uses loops = -1 (forever); other counts play once here.
    this.music = this.start(buf, volume, when, 0, loops === -1);
  }

  musicStop(vtime: number): void {
    if (this.music) this.stopVoice(this.music, this.when(vtime));
    this.music = null;
    this.musicPaused = null;
  }

  musicPause(vtime: number): void {
    if (!this.music) return;
    const when = this.when(vtime);
    this.stopVoice(this.music, when);
    this.musicPaused = { buf: this.music.buf, volume: this.musicGain, offset: this.offsetAt(this.music, when), loop: this.music.loop };
    this.music = null;
  }

  musicUnpause(vtime: number): void {
    const p = this.musicPaused;
    if (!p) return;
    this.musicPaused = null;
    this.music = this.start(p.buf, this.musicGain, this.when(vtime), p.offset, p.loop);
  }

  musicVolume(volume: number): void {
    this.musicGain = volume;
    if (this.music) this.music.gain.gain.value = volume;
  }
}
