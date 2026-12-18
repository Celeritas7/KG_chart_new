// Smoke test of the BUILT online edition (dist-online), as GitHub Pages serves it.
// Every request leaving the local server is refused, so the page must open from
// its own files: no Babel, Tailwind CDN or unpkg. Run `npm run build:online` first.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const dist = path.resolve('dist-online');
const build = JSON.parse(await readFile(path.join(dist, 'online-build.json'), 'utf8'));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(dist, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
  try { const body = await readFile(file); res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }).end(body); }
  catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'],
  ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}) });
let passed = 0;
async function scenario(name, run, { block = [] } = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const requested = [], errors = [];
  await context.route('**/*', route => {
    const url = route.request().url();
    requested.push(url);
    if (!url.startsWith(origin) || block.some(part => url.includes(part))) return route.abort('blockedbyclient');
    return route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  try { await run(page, { requested, errors }); passed++; console.log('PASS ' + name); }
  finally { await context.close(); }
}

try {
  await scenario('built page opens from its own files with no Babel or CDN', async (page, { requested, errors }) => {
    await page.goto(origin + '/');
    await page.waitForFunction(() => document.getElementById('root')?.dataset.kgMounted === 'true', null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => typeof window.Babel), 'undefined', 'No in-browser Babel');
    assert.equal(await page.evaluate(() => typeof window.tailwind), 'undefined', 'No Tailwind CDN runtime');
    assert.equal(await page.locator('#kg-startup-recovery').count(), 0, 'No recovery screen on a normal start');
    assert.ok((await page.locator('#root').innerText()).trim().length > 0, 'React rendered content');
    // Compiled Tailwind is applied (body has bg-gray-50).
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(249, 250, 251)');
    assert.ok(!requested.some(u => /unpkg\.com|cdn\.tailwindcss\.com|babel/i.test(u)), 'No CDN script requests');
    for (const name of Object.values(build.assets)) assert.ok(requested.includes(origin + '/' + name), 'Loaded ' + name);
    assert.deepEqual(errors, [], 'No uncaught page errors');
  });
  await scenario('a missing app script shows the startup recovery screen, not a blank page', async (page) => {
    await page.goto(origin + '/');
    await page.locator('#kg-startup-recovery').waitFor({ timeout: 15000 });
    assert.match(await page.locator('#kg-startup-recovery h1').innerText(), /could not finish opening/);
    assert.match(await page.locator('#kg-startup-recovery').innerText(), /saved progress and downloaded pictures are kept/);
    assert.equal(await page.getByRole('button', { name: 'Retry opening' }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Repair app files' }).count(), 1);
  }, { block: [build.assets['app.js']] });
  console.log('ONLINE_BUILD_BROWSER_PASS ' + passed);
} finally {
  await browser.close();
  server.close();
}
