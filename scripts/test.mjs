// npm test: runs unit and browser tests, merges their V8 coverage, fails under MIN_LINES.
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import MCR from 'monocart-coverage-reports';
import { MIN_LINES, ROOT, options } from './coverage-options.mjs';

const nodeDir = `${ROOT}coverage/node`;
rmSync(`${ROOT}coverage`, { recursive: true, force: true });

const files = ['test'].flatMap(dir => readdirSync(ROOT + dir)
  .filter(f => /\.test\.m?js$/.test(f)).map(f => `${dir}/${f}`));
const run = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], {
  cwd: ROOT, stdio: 'inherit', env: { ...process.env, NODE_V8_COVERAGE: nodeDir },
});

const report = MCR(options);
await report.addFromDir(nodeDir);
const { summary } = await report.generate();
console.log(`Lines: ${summary.lines.pct}% (minimum ${MIN_LINES}%)`);
if (run.status !== 0) process.exit(1);
if (!(summary.lines.pct >= MIN_LINES)) {
  console.error('Coverage is below the minimum.');
  process.exit(1);
}
