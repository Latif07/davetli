// Shared coverage settings: browser tests add to the same cache the runner reports from.
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MIN_LINES = 90;

export const options = {
  outputDir: `${ROOT}coverage/report`,
  baseDir: ROOT,
  clean: false, // the runner empties coverage/ itself
  logging: 'error',
  reports: ['v8', 'console-details', 'lcovonly', 'json-summary'],
  entryFilter: entry => entry.url.startsWith('file:') && entry.url.includes('/js/') && !entry.url.includes('node_modules'),
  all: { dir: `${ROOT}js`, filter: path => path.endsWith('.js') }, // files no test loads still count
};
