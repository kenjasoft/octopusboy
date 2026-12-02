import { describe, expect, it } from 'vitest';
import { NullMixer } from '../../src/engine/mixer.ts';
import { PG, PygameError } from '../../src/engine/pg.ts';
import { MemoryStore } from '../../src/engine/storage.ts';
import { NodeAssets } from '../helpers/assets.ts';

describe('PG facade', () => {
  it('image.load().convert_alpha() returns independent copies of the cached decode', () => {
    const pg = new PG(new NodeAssets(), new NullMixer());
    const a = pg.image.load('content/pole2.png').convert_alpha();
    const b = pg.image.load('content/pole2.png').convert_alpha();
    a.px[0] = 0x12345678;
    expect(b.px[0]).not.toBe(0x12345678);
    expect(() => pg.image.load('content/lvl16.png')).toThrow(PygameError);
  });
  it('fonts: oracle heights, baked text and composed numbers', () => {
    const pg = new PG(new NodeAssets(), new NullMixer());
    const f = pg.font.Font('content/font.ttf', 16);
    expect(f.get_height()).toBe(17);
    expect(f.render('~12', 1, [236, 240, 241]).get_size()).toEqual([48, 17]);
    expect(() => f.render('é', 1, [0, 0, 0])).toThrow(/no glyph/);
  });
  it('mixer calls are logged with vtime; a missing sound file fails', () => {
    const pg = new PG(new NodeAssets(), new NullMixer());
    const s = pg.mixer.Sound('C:\\x\\content\\select.wav');
    s.set_volume(0.4);
    pg.vc.now = 960;
    s.play();
    pg.mixer.music.load('C:\\x\\content\\city2.ogg');
    pg.mixer.music.set_volume(0.5);
    pg.mixer.music.play(-1);
    pg.mixer.pause();
    expect(pg.mix.log).toEqual(['960 play select.wav 0.3984375', '960 music.load city2.ogg', '960 music.set_volume 0.5', '960 music.play -1', '960 mixer.pause']);
    expect(() => pg.mixer.Sound('C:\\x\\content\\nope.wav')).toThrow();
  });
  it('transform.rotate / scale and pygame.Surface', () => {
    const pg = new PG(new NodeAssets(), new NullMixer());
    const img = pg.image.load('content/leggy3.png').convert_alpha();
    expect(pg.transform.rotate(img, 359).get_size()).toEqual([14, 17]);
    expect(pg.transform.scale(img, [28, 34]).get_size()).toEqual([28, 34]);
    const s = pg.Surface([640, 480]);
    expect([s.get_flags(), s.get_alpha()]).toEqual([0, null]);
  });
  it('the save store survives a relaunch when the caller passes it on', () => {
    const store = new MemoryStore(null);
    new PG(new NodeAssets(), new NullMixer(), store).save.write('lA==');
    expect(new PG(new NodeAssets(), new NullMixer(), store).save.read()).toBe('lA==');
  });
});
