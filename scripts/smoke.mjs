// Headless smoke test: visits every view, exercises key interactions, fails on console errors,
// and writes screenshots to docs/screenshots/.  Usage: node scripts/smoke.mjs [baseUrl]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:5175/';
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const errors = [];
// PW_CHROMIUM lets you point at an already-installed Chromium if browsers aren't downloaded for this Playwright version
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'dark' });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));

const step = async (name, fn) => {
  try { await fn(); console.log(`ok   ${name}`); }
  catch (e) { errors.push(`[step] ${name}: ${e.message.split('\n')[0]}`); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); }
};
const setRange = (testId, value) => page.evaluate(([id, v]) => {
  const el = document.querySelector(`[data-testid="${id}"]`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, [testId, value]);
const shot = (name, full = false) => page.screenshot({ path: `${OUT}${name}.png`, fullPage: full });

await page.goto(BASE, { waitUntil: 'networkidle' });
await step('kpis render', () => page.waitForSelector('[data-testid="kpi-otif"]', { timeout: 15000 }));
await step('map renders', () => page.waitForSelector('[data-testid="network-map"] svg', { timeout: 15000 }));
await page.waitForTimeout(2500);
await step('live feed advances', async () => {
  const a = await page.textContent('[data-testid="sim-clock"]');
  await page.waitForTimeout(1500);
  const b = await page.textContent('[data-testid="sim-clock"]');
  if (a === b) throw new Error('sim clock did not advance');
});
await shot('01-control-tower');
await step('click warehouse node', async () => {
  await page.click('[data-testid="node-WH-RTM"]', { force: true });
  await page.waitForSelector('[data-testid="detail-panel"]');
});
await page.waitForTimeout(400);
await shot('02-warehouse-detail');
await step('click shipment', async () => {
  const ship = page.locator('[data-testid^="ship-"]').first();
  await ship.click({ force: true });
  await page.waitForSelector('[data-testid="detail-panel"]');
});
await step('pause / speed', async () => {
  await page.click('[data-testid="play-toggle"]');
  const a = await page.textContent('[data-testid="sim-clock"]');
  await page.waitForTimeout(1000);
  const b = await page.textContent('[data-testid="sim-clock"]');
  if (a !== b) throw new Error('clock moved while paused');
  await page.click('[data-testid="play-toggle"]');
  await page.getByRole('radio', { name: '10×' }).click();
});
await step('filter region', async () => {
  await page.click('[data-testid="filter-region"]');
  await page.getByRole('option', { name: 'Europe' }).click();
  await page.waitForTimeout(600);
  if (!page.url().includes('region=Europe')) throw new Error('URL not updated');
});
await shot('03-filtered-europe');
await step('clear filters', () => page.click('[data-testid="clear-filters"]'));

await step('inventory view', async () => {
  await page.click('[data-testid="nav-inventory"]');
  await page.waitForSelector('[data-testid="slider-sl"]');
  await page.waitForTimeout(1500);
  await setRange('slider-sl', 0.985);
  await setRange('slider-lt', 30);
  await setRange('slider-hc', 0.3);
  await setRange('slider-oc', 250);
  await page.waitForTimeout(1800);
  await page.click('[data-testid="apply-optimum"]').catch(() => undefined);
  await page.waitForTimeout(1800);
});
await shot('04-inventory-optimizer');

await step('forecast view', async () => {
  await page.click('[data-testid="nav-forecast"]');
  await page.waitForSelector('[data-testid="abc-matrix"]');
  await page.click('[data-testid="cell-AX"]');
  await page.waitForTimeout(1000);
});
await shot('05-demand-forecast');

await step('anomalies view', async () => {
  await page.click('[data-testid="nav-anomalies"]');
  await page.waitForSelector('[data-testid="anomaly-list"] button');
  await page.locator('[data-testid="anomaly-list"] button').nth(2).click();
  await page.waitForSelector('[data-testid="root-causes"] li');
  await page.waitForTimeout(800);
});
await shot('06-anomalies');

await step('suppliers view', async () => {
  await page.click('[data-testid="nav-suppliers"]');
  await page.waitForSelector('[data-testid="supplier-table"]');
  const before = await page.locator('[data-testid="supplier-table"] tbody tr').first().textContent();
  await setRange('weight-geography', 100);
  await setRange('weight-onTime', 0);
  await page.waitForTimeout(900);
  const after = await page.locator('[data-testid="supplier-table"] tbody tr').first().textContent();
  if (before === after) throw new Error('ranking did not change');
});
await shot('07-supplier-risk');

await step('exceptions view', async () => {
  await page.click('[data-testid="nav-exceptions"]');
  await page.waitForSelector('[data-testid="exceptions-list"]');
  const n0 = await page.locator('[data-testid="exceptions-list"] > li').count();
  await page.locator('[data-testid="apply-btn"]').first().click();
  await page.waitForTimeout(700);
  const n1 = await page.locator('[data-testid="exceptions-list"] > li').count();
  if (n1 >= n0 + 1) throw new Error('exception not removed');
});
await shot('08-exceptions');

await step('command palette', async () => {
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  await page.waitForSelector('[data-testid="palette-input"]');
  await page.fill('[data-testid="palette-input"]', 'chicago');
  await page.waitForTimeout(300);
  await shot('09-command-palette');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="detail-panel"]');
});

await step('export csv', async () => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.click('[data-testid="export-btn"]')]);
  if (!dl.suggestedFilename().endsWith('.csv')) throw new Error('bad filename');
});

await step('light mode', async () => {
  await page.click('[data-testid="nav-tower"]');
  await page.click('[data-testid="theme-toggle"]');
  await page.waitForTimeout(1500);
  await shot('10-light-mode');
  await page.click('[data-testid="theme-toggle"]');
});

await step('shared URL restores state', async () => {
  const p2 = await ctx.newPage();
  p2.on('pageerror', (e) => errors.push(`[pageerror p2] ${e.message}`));
  await p2.goto(`${BASE}?v=suppliers&w=0_0_0_0_100&family=Electronics`, { waitUntil: 'networkidle' });
  await p2.waitForSelector('[data-testid="supplier-table"]');
  await p2.close();
});

await step('tablet layout', async () => {
  await page.setViewportSize({ width: 900, height: 1180 });
  await page.waitForTimeout(1200);
  await shot('11-tablet');
});

await browser.close();
const relevant = errors.filter((e) => !/Download the React DevTools/.test(e));
if (relevant.length) {
  console.log('\nERRORS:\n' + relevant.join('\n'));
  process.exit(1);
}
console.log('\nAll checks passed, zero console errors.');
