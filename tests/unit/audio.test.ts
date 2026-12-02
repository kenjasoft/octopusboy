import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ChannelModel, Mixer, NullMixer } from '../../src/engine/mixer.ts';
import { pyFloatRepr } from '../../src/engine/pymath.ts';
import { VirtualClock } from '../../src/engine/time.ts';
import { fixture, ROOT } from '../helpers/fixtures.ts';

describe('mixer volumes vs pygame 1.9.1 + SDL_mixer 1.2.8 (audio.json)', () => {
  const a = fixture('audio.json');
  it('8 channels, 44100 Hz', () => {
    expect(a.num_channels).toBe(8);
    expect(new ChannelModel().channels).toBe(a.num_channels);
    expect(a.mixer_init[0]).toBe(44100);
  });
  it('Sound volume: 1.0 by default, 51/128 after set_volume(0.4) (content.py:21,25)', () => {
    const m = new Mixer(new VirtualClock(), new NullMixer());
    for (const s of a.sounds as { name: string; volume_default: string; volume_after_0_4: string }[]) {
      const snd = m.Sound(`C:\\game\\content\\${s.name}`);
      expect(pyFloatRepr(snd.get_volume())).toBe(s.volume_default);
      snd.set_volume(0.4);
      expect(pyFloatRepr(snd.get_volume())).toBe(s.volume_after_0_4);
    }
    expect(a.sounds.length).toBe(24);
  });
  it('music volume: 127/128 at init, 64/128 after set_volume(0.5)', () => {
    const m = new Mixer(new VirtualClock(), new NullMixer());
    expect(pyFloatRepr(m.music.get_volume())).toBe(a.music_volume_default);
    m.music.set_volume(0.5);
    expect(pyFloatRepr(m.music.get_volume())).toBe(a.music_volume_after_0_5);
  });
});

describe('audio log format = harness audio.txt (tests/fixtures/golden/*/audio.txt)', () => {
  for (const name of ['smoke', 'continue-fresh', 'title400']) {
    it(`replaying the calls of ${name} gives the same lines`, () => {
      const lines = readFileSync(join(ROOT, 'tests', 'fixtures', 'golden', name, 'audio.txt'), 'utf8').split('\n').filter(Boolean);
      const vc = new VirtualClock();
      const m = new Mixer(vc, new NullMixer());
      for (const line of lines) {
        const [t, call, ...rest] = line.split(' ');
        vc.now = Number(t);
        if (call === 'play') {
          const s = m.Sound(`C:\\x\\content\\${rest[0]}`);
          s.set_volume(Number(rest[1]) === 1 ? 1 : 0.4);
          s.play();
        } else if (call === 'mixer.stop') m.stop();
        else if (call === 'mixer.pause') m.pause();
        else if (call === 'mixer.unpause') m.unpause();
        else if (call === 'music.load') m.music.load(`C:\\x\\content\\${rest[0]}`);
        else if (call === 'music.set_volume') m.music.set_volume(Number(rest[0]));
        else if (call === 'music.play') m.music.play(Number(rest[0]));
        else if (call === 'music.stop') m.music.stop();
        else if (call === 'music.pause') m.music.pause();
        else if (call === 'music.unpause') m.music.unpause();
        else throw new Error(line);
      }
      expect(m.log).toEqual(lines);
    });
  }
});

describe('SDL_mixer channel occupancy (ChannelModel)', () => {
  it('takes the first free channel and drops a play when all 8 are busy', () => {
    const c = new ChannelModel();
    for (let i = 0; i < 8; i++) expect(c.play(0, 1000)).toBe(i);
    expect(c.play(10, 100)).toBe(-1);
    expect(c.play(1000, 100)).toBe(0);
  });
  it('a paused channel stays busy; resume keeps the remaining time', () => {
    const c = new ChannelModel(2);
    c.play(0, 100);
    expect(c.pauseAll(40)).toEqual([0]);
    expect(c.play(500, 10)).toBe(1);
    expect(c.play(500, 10)).toBe(-1);
    expect(c.unpauseAll(1000)).toEqual([0]);
    expect(c.play(1059, 10)).toBe(1); // channel 0 ends at 1060; channel 1 ended at 510
    expect(c.play(1059, 10)).toBe(-1);
    expect(c.play(1060, 10)).toBe(0);
    c.haltAll();
    expect(c.play(1061, 10)).toBe(0);
  });
});
