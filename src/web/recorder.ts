// Dev-only input recorder (PLAN.md Phase 5 `?record=1`, Phase 6 step 1). It writes
// a Phase 4 scenario file: tests/golden/runner.ts and tools/oracle/harness.py
// (--scenario) both replay it. The scenario holds the seed and the sav.sav text
// at launch (null = no file). No DOM access.
import type { RawEvent, ReplayEvent } from '../engine/events.ts';
import { KEY_NAMES } from '../engine/events.ts';

const NAME_OF = new Map<number, string>(Object.entries(KEY_NAMES).map(([n, k]) => [k, n]));

export interface RecordedScenario {
  description: string;
  /** A decimal string when the seed is not a safe JSON number (production seeds are 128-bit). */
  seed: number | string;
  /** The sav.sav text when the launch started (null = no file). */
  save: string | null;
  frames: null;
  events: ReplayEvent[];
}

export class Recorder {
  private readonly events: ReplayEvent[] = [];

  constructor(private readonly seed: bigint, private readonly save: string | null, private readonly started: Date) {}

  /** Record one raw OS event, exactly as it was posted to the engine. */
  add(e: RawEvent): void {
    if (e.type === 'quit') this.events.push({ t: e.t, type: 'quit' });
    else this.events.push({ t: e.t, type: e.type, key: NAME_OF.get(e.key) ?? e.key });
  }

  get size(): number {
    return this.events.length;
  }

  toScenario(): RecordedScenario {
    const safe = this.seed <= BigInt(Number.MAX_SAFE_INTEGER);
    return {
      description: `browser recording ${this.started.toISOString()}`,
      seed: safe ? Number(this.seed) : this.seed.toString(),
      save: this.save,
      frames: null,
      events: this.events.slice(),
    };
  }

  /** One event per line, like the committed scenarios. */
  toJSON(): string {
    const s = this.toScenario();
    const head = JSON.stringify({ ...s, events: [] }).slice(0, -2); // drop "]}"
    return `${head}${s.events.map((e) => JSON.stringify(e)).join(',\n')}]}\n`;
  }

  fileName(): string {
    const p = (n: number): string => String(n).padStart(2, '0');
    const d = this.started;
    return `ob-replay-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
  }
}
