// pygame.mixer (pygame 1.9.1 mixer.c/music.c + SDL_mixer 1.2.8), FINDINGS.md "Audio".
// Every call is logged exactly like tools/oracle/harness.py writes audio.txt:
//   "<vtime> play <file> <volume>"   Sound.play() (volume = get_volume())
//   "<vtime> mixer.stop|mixer.pause|mixer.unpause"
//   "<vtime> music.load <file>" | "music.set_volume <v>" | "music.play <loops>"
//   "<vtime> music.stop|music.pause|music.unpause"
// The backend decides what is audible (Web Audio in the browser, nothing in Node).
import { pyFloatRepr } from './pymath.ts';
import type { VirtualClock } from './time.ts';

export interface MixerBackend {
  /** Sound.play(): start `name` at chunk volume `volume` (0..1) at virtual time `vtime` (ms). */
  play(name: string, volume: number, vtime: number): void;
  /** mixer.stop() = Mix_HaltChannel(-1). */
  stopAll(vtime: number): void;
  /** mixer.pause() = Mix_Pause(-1). */
  pauseAll(vtime: number): void;
  /** mixer.unpause() = Mix_Resume(-1). */
  unpauseAll(vtime: number): void;
  /** music.play(loops) after music.load(name) and music.set_volume(volume). */
  musicPlay(name: string, volume: number, loops: number, vtime: number): void;
  musicStop(vtime: number): void;
  musicPause(vtime: number): void;
  musicUnpause(vtime: number): void;
  /** music.set_volume while music may be playing (Mix_VolumeMusic). */
  musicVolume(volume: number, vtime: number): void;
}

export class NullMixer implements MixerBackend {
  play(): void {}
  stopAll(): void {}
  pauseAll(): void {}
  unpauseAll(): void {}
  musicPlay(): void {}
  musicStop(): void {}
  musicPause(): void {}
  musicUnpause(): void {}
  musicVolume(): void {}
}

const baseName = (path: string): string => path.replace(/^.*[\\/]/, '');

export class Mixer {
  /** audio.txt lines without the trailing newline. */
  readonly log: string[] = [];
  /** Keep the log (tests). The browser turns it off, so it does not grow for the whole session. */
  logging = true;
  readonly music: Music;

  constructor(private readonly vc: VirtualClock, readonly backend: MixerBackend) {
    this.music = new Music(this);
  }

  /** @internal */
  _log(call: string, detail = ''): void {
    if (!this.logging) return;
    this.log.push(`${this.vc.now} ${call} ${detail}`.trimEnd());
  }

  /** @internal */
  get _now(): number {
    return this.vc.now;
  }

  Sound(filename: string): Sound {
    return new Sound(this, filename);
  }

  stop(): void {
    this._log('mixer.stop');
    this.backend.stopAll(this.vc.now);
  }

  pause(): void {
    this._log('mixer.pause');
    this.backend.pauseAll(this.vc.now);
  }

  unpause(): void {
    this._log('mixer.unpause');
    this.backend.unpauseAll(this.vc.now);
  }
}

export class Sound {
  /** Mix_VolumeChunk volume 0..128; a new chunk has MIX_MAX_VOLUME (128). */
  private chunkVolume = 128;
  readonly name: string;

  constructor(private readonly mixer: Mixer, filename: string) {
    this.name = baseName(filename);
  }

  /** mixer.c:416: Mix_VolumeChunk(chunk, (int)(volume * 128)) with a C float volume. */
  set_volume(v: number): void {
    this.chunkVolume = Math.trunc(Math.fround(v) * 128);
  }

  /** mixer.c: Mix_VolumeChunk(chunk, -1) / 128.0. */
  get_volume(): number {
    return this.chunkVolume / 128;
  }

  play(): void {
    this.mixer._log('play', `${this.name} ${pyFloatRepr(this.get_volume())}`);
    this.mixer.backend.play(this.name, this.get_volume(), this.mixer._now);
  }
}

export class Music {
  private loaded: string | null = null;
  /** Mix_VolumeMusic 0..128; mixer init sets 127 (FINDINGS.md "Audio"). */
  private volume = 127;

  constructor(private readonly mixer: Mixer) {}

  load(filename: string): void {
    this.loaded = baseName(filename);
    this.mixer._log('music.load', this.loaded);
  }

  /** music.c:195: Mix_VolumeMusic((int)(volume * 128)). The log shows the argument (repr). */
  set_volume(v: number): void {
    this.mixer._log('music.set_volume', pyFloatRepr(v));
    this.volume = Math.trunc(Math.fround(v) * 128);
    this.mixer.backend.musicVolume(this.volume / 128, this.mixer._now);
  }

  get_volume(): number {
    return this.volume / 128;
  }

  /** music.play(loops): Mix_FadeInMusicPos(music, loops, 0, 0); -1 loops forever. */
  play(loops = 0): void {
    if (this.loaded === null) throw new Error('pygame.error: music not loaded');
    this.mixer._log('music.play', String(loops));
    this.mixer.backend.musicPlay(this.loaded, this.volume / 128, loops, this.mixer._now);
  }

  stop(): void {
    this.mixer._log('music.stop');
    this.mixer.backend.musicStop(this.mixer._now);
  }

  pause(): void {
    this.mixer._log('music.pause');
    this.mixer.backend.musicPause(this.mixer._now);
  }

  unpause(): void {
    this.mixer._log('music.unpause');
    this.mixer.backend.musicUnpause(this.mixer._now);
  }
}

/**
 * SDL_mixer 1.2.8 channel occupancy for a backend (mixer.c:684-694, 979-995):
 * Mix_PlayChannel(-1) takes the first channel with playing <= 0, else the play is
 * dropped; a paused channel keeps playing > 0, so it stays busy; Mix_HaltChannel
 * frees all. Times are virtual ms; a sound ends `lengthMs` after it starts, minus
 * the time it spends paused.
 */
export class ChannelModel {
  /** Per channel: virtual end time while playing; the remaining ms while paused; null when free. */
  private readonly end: (number | null)[];
  private readonly pausedLeft: (number | null)[];

  constructor(readonly channels = 8) {
    this.end = new Array<number | null>(channels).fill(null);
    this.pausedLeft = new Array<number | null>(channels).fill(null);
  }

  private busy(i: number, now: number): boolean {
    if (this.pausedLeft[i] !== null) return true;
    const e = this.end[i];
    return e !== null && e > now;
  }

  /** Returns the channel index used, or -1 when the play is dropped. */
  play(now: number, lengthMs: number): number {
    for (let i = 0; i < this.channels; i++) {
      if (!this.busy(i, now)) {
        this.end[i] = now + lengthMs;
        this.pausedLeft[i] = null;
        return i;
      }
    }
    return -1;
  }

  haltAll(): void {
    this.end.fill(null);
    this.pausedLeft.fill(null);
  }

  /** Mix_Pause(-1): channels that are playing now become paused. */
  pauseAll(now: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.channels; i++) {
      const e = this.end[i];
      if (this.pausedLeft[i] === null && e !== null && e > now) {
        this.pausedLeft[i] = e - now;
        this.end[i] = null;
        out.push(i);
      }
    }
    return out;
  }

  /** Mix_Resume(-1). */
  unpauseAll(now: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.channels; i++) {
      const left = this.pausedLeft[i];
      if (left !== null) {
        this.end[i] = now + left;
        this.pausedLeft[i] = null;
        out.push(i);
      }
    }
    return out;
  }
}
