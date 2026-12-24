// Serves the site on localhost, opens it in Chromium and records V8 coverage of each page.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import MCR from 'monocart-coverage-reports';
import { ROOT, options } from '../scripts/coverage-options.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const WWW = ROOT; // the site is served from the repository root

export async function startApp() {
  const browser = await chromium.launch(); // first: a failed launch must not leave a server running
  const server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(WWW, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const report = MCR(options);
  const open = [];

  async function addCoverage(page) {
    const entries = await page.coverage.stopJSCoverage();
    const mine = entries.filter(e => e.url.startsWith(`${origin}/`) && e.url.endsWith('.js'))
      .map(e => ({ ...e, url: pathToFileURL(join(WWW, new URL(e.url).pathname)).href }));
    if (mine.length) await report.add(mine);
  }

  return {
    origin,
    // setup(page) runs before the first load (init scripts, routes, fake clock).
    async open({ storage, setup, ...contextOptions } = {}) {
      const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 }, ...contextOptions });
      const page = await context.newPage();
      page.errors = [];
      page.on('pageerror', e => page.errors.push(e.message));
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
      if (storage !== undefined) {
        await page.addInitScript(value => {
          if (!sessionStorage.getItem('seeded')) {
            localStorage.setItem('oturma-plani-v1', value);
            sessionStorage.setItem('seeded', '1');
          }
        }, typeof storage === 'string' ? storage : JSON.stringify(storage));
      }
      await setup?.(page);
      await page.goto(`${origin}/`);
      open.push(page);
      return page;
    },
    async closePages() {
      for (const page of open.splice(0)) {
        await addCoverage(page);
        await page.context().close();
      }
    },
    async stop() {
      await this.closePages();
      await browser.close();
      server.close();
    },
  };
}
