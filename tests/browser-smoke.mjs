// Real Chrome E2E smoke test. Run: npm run test:browser
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { mergeSiteStatus } from '../web/src/lib/core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_URL = 'https://zoe.im/tvbox/tvbox.json';
const DOCS = path.join(ROOT, 'docs');
const config = JSON.parse(fs.readFileSync(path.join(DOCS, 'tvbox.json'), 'utf8'));
const rank = JSON.parse(fs.readFileSync(path.join(DOCS, 'rank/latest.json'), 'utf8'));
const smoke = JSON.parse(fs.readFileSync(path.join(DOCS, 'smoke.json'), 'utf8'));
const rankEntries = Object.entries(rank.categories).filter(([, category]) => Array.isArray(category.items) && category.items.length);
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

function serve(root) {
  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/tvbox') pathname = '/';
    if (pathname.startsWith('/tvbox/')) pathname = pathname.slice(6);
    const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!file.startsWith(`${root}${path.sep}`) && file !== path.join(root, 'index.html')) { res.writeHead(403).end(); return; }
    fs.stat(file, (error, stat) => {
      if (error || !stat.isFile()) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

function chromePath() {
  const candidates = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
  return candidates.find(candidate => fs.existsSync(candidate));
}

async function step(name, run) {
  const started = Date.now();
  await run();
  console.log(`✓ ${name} (${Date.now() - started}ms)`);
}

const local = await serve(DOCS);
const crossOrigin = await serve(DOCS); // No Access-Control-Allow-Origin: intentional CORS fixture.
const origin = `http://127.0.0.1:${local.port}`;
const base = `${origin}/tvbox`;
const crossOriginBase = `http://127.0.0.1:${crossOrigin.port}/tvbox`;
const addedUrls = new Set();
let browser;
const pageErrors = [];
try {
  browser = await chromium.launch({ headless: true, ...(chromePath() ? { executablePath: chromePath() } : {}) });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(error.message));

  await step('home loads real rank/config data with correctly sized posters', async () => {
    await page.goto(`${base}/index.html#home`);
    await page.waitForSelector('.poster-card');
    assert.match(await page.title(), /客厅控制台/);
    assert.equal(await page.locator('.hero-fact').nth(0).locator('strong').textContent(), String(config.sites.length));
    assert.equal(await page.locator('.hero-fact').nth(1).locator('strong').textContent(), String(config.lives.length));
    const expectedPosters = rankEntries.reduce((sum, [, category]) => sum + Math.min(8, category.items.length), 0); // Home 每列 slice(0, 8)
    assert.equal(await page.locator('.poster-card').count(), expectedPosters);
    const size = await page.locator('.poster-art').first().boundingBox();
    assert.ok(Math.abs(size.height / size.width - 1.5) < 0.02, JSON.stringify(size));
    assert.ok((await page.locator('.poster-title').first().boundingBox()).height > 10);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.waitForFunction(() => document.querySelector('[data-hero-backdrop]')?.naturalWidth > 0);
  });

  await step('movie posters fall back to real TMDB imagery when Douban blocks hotlinking', async () => {
    const fixture = rankEntries.flatMap(([category, data]) => data.items.slice(0, 12).map(item => ({ category, item }))).find(({ item }) => item.backdropPath && item.posterPath && !String(item.posterPath).startsWith('/'));
    assert.ok(fixture, 'rank data contains a poster/backdrop fallback fixture');
    const section = page.locator(`.home-section[data-category="${fixture.category}"]`);
    const card = section.locator(`[data-id="${fixture.item.id}"]`);
    await card.scrollIntoViewIfNeeded();
    await page.waitForFunction(({ category, id }) => {
      const image = document.querySelector(`.home-section[data-category="${category}"] [data-id="${id}"] .poster-art img`);
      return image?.complete && image.naturalWidth > 0 && image.src.includes('image.tmdb.org');
    }, { category: fixture.category, id: fixture.item.id }, { timeout: 15000 });
    const fallbackCoversImage = await card.locator('.poster-art img').evaluate(image => {
      const rect = image.getBoundingClientRect();
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.classList.contains('poster-fallback');
    });
    assert.equal(fallbackCoversImage, false);
  });

  await step('directional navigation moves focus between poster cards', async () => {
    const first = page.locator('.poster-card').first();
    await first.focus();
    const id = await first.getAttribute('data-id');
    await page.keyboard.press('ArrowRight');
    assert.notEqual(await page.evaluate(() => document.activeElement.dataset.id), id);
  });

  await step('rank search, availability filter and detail dialog work', async () => {
    const [category, data] = rankEntries.find(([, entry]) => entry.items.some(item => item.searchable !== true)) || rankEntries[0];
    const target = data.items.find(item => item.searchable !== true) || data.items[0];
    await page.locator('[data-nav="rank"]').click();
    await page.waitForSelector('#rank-search');
    await page.locator(`[data-action="rank-category"][data-category="${category}"]`).click();
    assert.equal(await page.locator('.rank-grid .poster-card').count(), data.items.length);
    const targetCard = page.locator(`.rank-grid .poster-card[data-id="${target.id}"]`);
    await page.locator('#rank-search').fill(target.title);
    await targetCard.waitFor();
    await page.locator('#available-only').check();
    if (target.searchable !== true) await page.waitForSelector('.rank-grid .empty-state');
    else await targetCard.waitFor();
    await page.locator('#available-only').uncheck();
    await targetCard.waitFor();
    await targetCard.click();
    assert.equal(await page.locator('#detail-dialog').evaluate(dialog => dialog.open), true);
    assert.equal(await page.locator('#detail-title').textContent(), target.title);
    await page.locator('#detail-dialog [data-close-dialog]').last().click();
  });

  await step('source summary, filters and dependency details match smoke data', async () => {
    await page.locator('[data-nav="sources"]').click();
    await page.waitForSelector('.source-card');
    assert.equal(await page.locator('.source-card').count(), config.sites.length);
    await page.locator('[data-action="source-filter"][data-filter="error"]').click();
    const expectedErrors = mergeSiteStatus(config.sites, smoke.results).filter(site => site.status === 'error').length;
    assert.equal(await page.locator('.source-card').count(), expectedErrors);
    const toggle = page.locator('[data-action="toggle-hosts"]').first();
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('.host-details').first().isVisible(), true);
  });

  await step('built-in live source is fetched and parsed in the browser', async () => {
    await page.locator('[data-nav="live"]').click();
    // 频道播放是默认页签：第一个仓库源渲染频道墙，HTTP/组播源带灰点标记。
    await page.waitForSelector('.channel-card');
    assert.ok((await page.locator('.channel-card').count()) > 100);
    assert.ok((await page.locator('.channel-card.is-blocked').count()) > 0);
    await page.locator('.live-tab', { hasText: '源管理' }).click();
    await page.waitForSelector('.live-card');
    assert.equal(await page.locator('.live-card').count(), config.lives.length);
    await page.locator('.live-card').first().locator('[data-action="check-live"]').click();
    await page.waitForFunction(() => document.querySelector('.live-card .badge')?.textContent.includes('浏览器可读'), undefined, { timeout: 15000 });
    assert.ok(Number(await page.locator('.channel-count strong').first().textContent()) > 0);
  });

  await step('default subscription copy and local QR rendering work', async () => {
    await page.locator('[data-nav="library"]').click();
    await page.locator('[data-action="copy-default"]').click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), DEFAULT_URL);
    await page.locator('.subscription-card.is-default [data-action="qr-url"]').click();
    await page.waitForSelector('#qr-dialog[open] svg path');
    assert.ok(await page.locator('#qr-canvas path').count() > 0);
    assert.equal(await page.locator('#qr-canvas path').first().evaluate(element => getComputedStyle(element).fill), 'rgb(0, 0, 0)');
    await page.locator('#qr-dialog [data-close-dialog]').click();
  });

  await step('custom TVBox URL saves, survives reload and passes same-origin inspection', async () => {
    const url = `${base}/tvbox.json`;
    await page.locator('.add-source-button').click();
    await page.locator('#source-name').fill('自动化测试订阅');
    await page.locator('#source-url').fill(url);
    await page.locator('[data-action="save-direct"]').click();
    addedUrls.add(new URL(url).href);
    await page.waitForFunction(() => !document.querySelector('#add-dialog').open);
    assert.match(await page.locator('.library-main').textContent(), /自动化测试订阅/);
    await page.reload();
    await page.waitForSelector('.subscription-card:not(.is-default)');
    assert.match(await page.locator('.library-main').textContent(), /自动化测试订阅/);
    await page.locator('.subscription-card:not(.is-default) [data-action="check-library"]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('.subscription-card:not(.is-default) .check-message')].some(element => element.textContent.includes('读取成功')));
    assert.match(await page.locator('.library-main').textContent(), new RegExp(`${config.sites.length} 个站源`));
  });

  await step('custom live URL is detected, parsed and added', async () => {
    const url = `${base}/shared/lives/Hunan.txt`;
    await page.locator('.add-source-button').click();
    await page.locator('#source-name').fill('自动化直播');
    await page.locator('#source-url').fill(url);
    await page.locator('#source-kind').selectOption('live');
    await page.locator('#check-add-button').click();
    addedUrls.add(new URL(url).href);
    await page.waitForFunction(() => !document.querySelector('#add-dialog').open, undefined, { timeout: 15000 });
    assert.match(await page.locator('.library-main').textContent(), /自动化直播/);
    assert.match(await page.locator('.subscription-card:not(.is-default)').filter({ hasText: '自动化直播' }).textContent(), /个已解析频道/);
  });

  await step('CORS failure is saved as read-limited, never mislabeled as a dead source', async () => {
    const url = `${crossOriginBase}/tvbox.json`;
    await page.locator('.add-source-button').click();
    await page.locator('#source-name').fill('跨域受限源');
    await page.locator('#source-url').fill(url);
    await page.locator('#check-add-button').click();
    addedUrls.add(new URL(url).href);
    await page.waitForFunction(() => !document.querySelector('#add-dialog').open, undefined, { timeout: 15000 });
    const card = page.locator('.subscription-card:not(.is-default)').filter({ hasText: '跨域受限源' });
    assert.match(await card.textContent(), /读取受限/);
    assert.match(await card.textContent(), /不代表源已失效/);
    assert.equal((await card.locator('.badge').textContent()).trim(), '读取受限');
  });

  await step('library export and import round-trip preserves all custom sources', async () => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-action="export-library"]').click(),
    ]);
    const downloadPath = await download.path();
    const backup = JSON.parse(fs.readFileSync(downloadPath, 'utf8'));
    assert.equal(backup.sources.length, addedUrls.size);
    assert.equal(JSON.stringify(backup).includes('secret'), false);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('.empty-state');
    await page.locator('#library-import').setInputFiles(downloadPath);
    await page.waitForFunction(expected => document.querySelectorAll('.subscription-card:not(.is-default)').length === expected, addedUrls.size);
    assert.match(await page.locator('.library-main').textContent(), /跨域受限源/);
  });

  await step('PWA serves the application shell and cached repository data offline', async () => {
    await page.goto(`${base}/index.html#home`);
    await page.waitForSelector('.poster-card');
    const registrationScope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    assert.equal(new URL(registrationScope).pathname, '/tvbox/');
    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.poster-card', { timeout: 15000 });
      assert.equal(await page.locator('.hero-fact').nth(0).locator('strong').textContent(), String(config.sites.length));
    } finally {
      await context.setOffline(false);
    }
  });

  await step('mobile layout stays within viewport and keeps navigation usable', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/index.html#home`);
    await page.waitForSelector('.hero-title, .hero-logo');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const nav = await page.locator('.main-nav').boundingBox();
    assert.ok(nav.y > 700 && nav.width <= 390);
    await page.locator('.add-source-button').click();
    assert.equal(await page.locator('#add-dialog').evaluate(dialog => dialog.open), true);
    await page.locator('#add-dialog [data-close-dialog]').click();
  });

  assert.deepEqual(pageErrors, [], `Uncaught browser errors: ${pageErrors.join('\n')}`);
  console.log('\nBrowser smoke: all checks passed.');
} finally {
  await browser?.close();
  await new Promise(resolve => local.server.close(resolve));
  await new Promise(resolve => crossOrigin.server.close(resolve));
}
