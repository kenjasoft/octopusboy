// Print the port's audio log of a scenario. Usage: tools/golden/run.sh tools/golden/audio.ts <name>
import { loadScenario, runScenario } from '../../tests/golden/runner.ts';
const r = runScenario(loadScenario(process.argv[2]), { noHash: true, maxVtime: 3_600_000 });
for (const l of r.audio) console.log(l);
console.log(`end ${r.end} flips ${r.frames.length} vtime ${r.vtime} save ${r.save_end}`);
