/**
 * Bundle a scripts/* entry with Vite and run it in Node.
 *
 * The app source uses bundler-style extensionless imports, so the scripts that
 * import it are bundled rather than compiled file-by-file.
 *
 *   node scripts/run-node.mjs <vite config> <out dir>
 */

import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const config = process.argv[2] ?? 'vite.selftest.config.ts';
const outDir = process.argv[3] ?? '.selftest';

const build = spawnSync('npm', ['exec', '--no', '--', 'vite', 'build', '-c', config], {
  stdio: 'inherit',
  shell: true,
});

if (build.status !== 0) {
  console.error(`${config}: build failed`);
  process.exit(build.status ?? 1);
}

const entry = readdirSync(outDir).find((name) => name.endsWith('.js') || name.endsWith('.mjs'));

if (!entry) {
  console.error(`${config}: no bundle produced in ${outDir}/`);
  process.exit(1);
}

const run = spawnSync(process.execPath, [`${outDir}/${entry}`], { stdio: 'inherit' });
process.exit(run.status ?? 1);
