// Port summary of scenarios: end, flips, vtime, save_end, audio lines.
// Usage: tools/golden/run.sh tools/golden/summary.ts [name ...]
import { loadScenario, runScenario, scenarioNames } from '../../tests/golden/runner.ts';
const names = process.argv.length > 2 ? process.argv.slice(2) : scenarioNames();
for (const n of names) {
  const t0 = performance.now();
  const r = runScenario(loadScenario(n), { noHash: true, maxVtime: Number(process.env.MAXV ?? 3_600_000) });
  console.log(`${n.padEnd(28)} ${r.end.padEnd(22)} flips=${String(r.frames.length).padEnd(6)} vtime=${String(r.vtime).padEnd(7)} save=${r.save_end} audio=${r.audio.length} ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
