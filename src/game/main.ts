// main.py
import { BLEND_RGB_ADD, RLEACCEL } from '../engine/pg.ts';
import type { Blocking } from '../engine/time.ts';
import type { Runtime } from './runtime.ts';

export function main_module(rt: Runtime) {
  const pygame = rt.pg;
  const titlescreen = rt.titlescreen;
  const content = rt.content;

  // main.py:5
  function* main(skip: number): Blocking {
    // main.py:6 os.environ["SDL_VIDEO_CENTERED"] = "1" — window placement; the page centers the canvas.
    pygame.mixer.pre_init(44100, -16, 2, 1024);
    pygame.init();
    pygame.display.set_caption('OctopusBoy');
    pygame.mouse.set_visible(false);
    pygame.event.set_allowed(null);
    const screen = pygame.display.set_mode([640, 480], BLEND_RGB_ADD);
    // change: the asset files have kebab-case names (asset-name.png); the old names are in git history.
    pygame.display.set_icon(pygame.image.load(content.filepath('coin-icon.png')).convert_alpha());
    screen.set_alpha(255, RLEACCEL);
    yield* new titlescreen.TitleScreen().__init__(screen, skip);
  }

  return { main };
}
