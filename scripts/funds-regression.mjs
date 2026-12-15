// Fictional inputs only; each run owns a fresh browser context.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';
import { WECHAT_HEADERS, ALIPAY_HEADERS } from '../src/parser.js';

const output = new URL(process.env.QA_OUTPUT ?? '../docs/qa/T-026/', import.meta.url);
await mkdir(output, { recursive: true });
const result = { appVersion: JSON.parse(await readFile(new URL('../package.json', import.meta.url))).version, fictionalInput: true, errors: 0, externalRequests: 0, checks: [] };
const base = process.env.APP_URL ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
let page;
const pass = name => result.checks.push({ name, passed: true });
const nav = async name => page.locator(`.bottom-nav [data-page="${name}"]`).click();
const close = async () => page.getByRole('dialog').locator('.close').click();
const shot = async name => { await page.clock.fastForward(5100); return page.screenshot({ path: fileURLToPath(new URL(name, output)), fullPage: !await page.getByRole('dialog').count() }); };
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  result.browser = browser.version();
  page = await context.newPage();
  await page.clock.install({ time: new Date('2026-12-11T12:00:00+08:00') });
  page.on('pageerror', () => result.errors++);
  page.on('request', request => { if (new URL(request.url()).origin !== new URL(base).origin) result.externalRequests++; });
  await page.goto(base); await page.getByRole('heading', { name: '先导入第一份账单' }).waitFor();
  await page.locator('[data-overview-mode="funds"]').click();
  assert.equal(await page.locator('[data-funds-total]').count(), 0);
  await shot('funds-01-empty.png');
  pass('first-use funds tab keeps honest import empty state');
  const w = (id, amount, who, item, patch = {}) => { const row = ['2026-12-01 12:13:14', '商户消费', who, item, '支出', amount, '零钱', '支付成功', id, 'M-' + id, '/']; Object.entries(patch).forEach(([key, value]) => row[Number(key)] = value); return row; };
  const rows = [w('F-PAY', '100', '虚构数码店', '耳机', { 7: '已退款(20.00)' }), w('F-RETURNED', '50', '虚构友人', '微信转账', { 1: '转账', 7: '已全额退款' }),
    w('F-UNKNOWN', '30', '虚构往来对象', '微信转账', { 1: '转账' }), w('F-INCOME', '200', '虚构雇主', '工资', { 1: '转账', 4: '收入', 7: '已收钱' }),
    w('F-REFUND', '20', '虚构数码店', '退回商品款', { 1: '商户-退款', 4: '收入', 7: '退款成功', 0: '2026-12-02 12:00:00' }),
    ...Array.from({ length: 25 }, (_, i) => w(`F-MANY-${i}`, '1.11', '虚构便利店', '日用品'))];
  const book = new ExcelJS.Workbook(); book.addWorksheet('虚构').addRows([WECHAT_HEADERS, ...rows]);
  await nav('import'); await page.locator('#file-input').setInputFiles({ name: '虚构资金体验.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer()) });
  await page.locator('[data-funds-total="out"]').waitFor();
  const aRows = [['2026-12-03 10:00:00', '住房物业', '虚构供电', 'fiction@example.invalid', '电费', '支出', '40', '余额', '交易成功', 'F-ELECTRIC', 'M-FE', ''],
    ['2026-12-03 10:00:00', '其他', '虚构银行', 'fiction@example.invalid', '还款', '不计收支', '60', '余额', '交易成功', 'F-NEUTRAL', 'M-FN', ''],
    ['2026-12-03 10:00:00', '购物', '虚构关单商户', 'fiction@example.invalid', '日用品', '支出', '70', '余额', '交易关闭', 'F-CLOSED', 'M-FC', '']];
  const csv = [ALIPAY_HEADERS, ...aRows].map(row => row.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  await nav('import'); await page.locator('#alipay-input').setInputFiles({ name: '虚构资金体验.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.locator('[data-funds-total="out"]').waitFor();
  assert.equal(await page.locator('[data-funds-total="in"]').innerText(), '¥220.00');
  assert.equal(await page.locator('[data-funds-total="out"]').innerText(), '¥247.75');
  await page.clock.fastForward(5100); await shot('funds-02-overview.png');
  pass('two-source directions independently reconcile: out 247.75, in 220; no invented refund movement');
  for (const [source, expected] of [['微信', '¥207.75'], ['支付宝', '¥40.00'], ['', '¥247.75']]) {
    await page.locator(`[data-report-source="${source}"]`).click(); assert.equal(await page.locator('[data-funds-total="out"]').innerText(), expected);
  }
  await page.locator('[data-funds-filter="out"]').click();
  assert.equal(await page.locator('[data-filtered-total="out"]').innerText(), '¥247.75');
  await page.locator('[data-record-view="none"]').click();
  const seen = [];
  while (true) {
    seen.push(...await page.locator('.record-row').evaluateAll(nodes => nodes.map(n => n.dataset.record)));
    assert.equal(await page.locator('[data-filtered-total="out"]').innerText(), '¥247.75');
    const next = page.locator('[data-pagination="records"]').filter({ hasText: '下一页' });
    if (!await next.count() || !await next.isEnabled()) break;
    await next.click();
  }
  assert.equal(seen.length, 29); assert.equal(new Set(seen).size, 29);
  pass('source filtering and all pagination rows reconcile without duplicated/missing movements or changing total');
  await page.locator('#search').fill('100.00');
  assert.equal(await page.locator('.record-row').count(), 1); assert.equal(await page.locator('[data-filtered-total="out"]').innerText(), '¥100.00');
  await page.locator('.record-row').click(); assert.match(await page.locator('.record-explanation').innerText(), /¥100.00 − 已知退回 ¥20.00 = 消费净额 ¥80.00/);
  await shot('funds-03-explanation.png'); await close();
  await page.locator('#search').fill(''); await page.locator('#record-sort').selectOption('largest');
  assert.equal(await page.locator('.record-row').first().getAttribute('data-record'), 'wechat:F-PAY');
  await page.locator('#record-sort').selectOption('smallest');
  assert.match(await page.locator('.record-row').first().getAttribute('data-record'), /F-MANY-/);
  await page.locator('#search').fill('2026-12-03'); assert.equal(await page.locator('.record-row').count(), 1);
  await shot('funds-04-filtered.png');
  pass('amount/date search, displayed-amount sorting and single-payment refund arithmetic work together');
  await page.locator('[data-action="records-back"]').click();
  assert.equal(await page.locator('[data-overview-mode="funds"]').getAttribute('aria-pressed'), 'true');
  await page.locator('.chart-legend button').filter({ hasText: '用途待确认' }).click();
  assert.equal(await page.locator('.record-row').count(), 1); assert.equal(await page.locator('[data-filtered-total="out"]').innerText(), '¥30.00');
  await page.locator('[data-action="clear-filters"]').click(); assert.match(await page.locator('.list-count').innerText(), /^33 笔/);
  await nav('report'); await page.locator('[data-overview-mode="spending"]').click(); assert.equal(await page.locator('[data-report-total]').innerText(), '¥147.75');
  await page.locator('[data-action="expense-records"]').click(); assert.match(await page.locator('.record-summary').innerText(), /¥147.75/);
  pass('bucket drilldown, return, visible conditions, clear-all and consumption total preserve their respective scope');
  await page.locator('[data-action="clear-filters"]').click(); await page.locator('#search').fill('F-NEUTRAL');
  const text = await page.locator('.record-row').innerText(); assert.ok(text.includes('¥60.00') && !text.includes('−¥') && !text.includes('+¥'));
  await page.locator('#search').fill('F-CLOSED'); assert.ok(!(await page.locator('.record-row').innerText()).includes('−¥'));
  await page.locator('#search').fill('F-INCOME'); await page.locator('[data-record-view="counterparty"]').click();
  assert.match(await page.locator('.transaction-total').innerText(), /¥200.00\s+账面流入/);
  pass('neutral/closed records never imply negative expense and income-only groups show their incoming amount');
  await page.locator('[data-record-view="none"]').click(); await page.locator('#search').fill('F-PAY'); await page.locator('.record-row').click();
  await page.locator('[name="note"]').fill('虚构报销凭据'); await page.getByRole('button', { name: '预览此笔修改' }).click();
  await page.locator('[data-action="commit-operation"]').click(); await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.locator('#search').fill('虚构报销凭据'); assert.equal(await page.locator('.record-row').count(), 1);
  await page.reload(); await page.locator('[data-report-total]').waitFor(); assert.equal(await page.locator('[data-report-total]').innerText(), '¥147.75');
  await page.locator('[data-overview-mode="funds"]').click(); assert.equal(await page.locator('[data-funds-total="out"]').innerText(), '¥247.75');
  pass('saved user-note search and refresh preserve both independent consumption and bill-direction totals');
  // Match one actual refund via the UI and trace in both directions without changing bill movement totals.
  await nav('review'); await page.locator('[data-review="refunds"]').click(); await page.locator('[data-refund="wechat:F-REFUND"]').click();
  await page.locator('[data-select-payment="wechat:F-PAY"]').click(); await page.locator('[data-action="preview-merge"]').click(); await page.locator('[data-action="commit-operation"]').click(); await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await nav('records'); await page.locator('[data-action="clear-filters"]').click(); await page.locator('[data-record-view="none"]').click(); await page.locator('#search').fill('F-PAY'); await page.locator('.record-row').click();
  await page.getByRole('dialog').locator('[data-record="wechat:F-REFUND"]').click();
  assert.match(await page.locator('.settlement-info').innerText(), /已匹配退回金额/);
  await page.getByRole('dialog').locator('[data-record="wechat:F-PAY"]').click(); assert.match(await page.locator('.record-explanation').innerText(), /消费净额 ¥80.00/);
  await shot('funds-05-linked.png'); await close();
  await nav('report'); await page.locator('[data-overview-mode="funds"]').click(); assert.equal(await page.locator('[data-funds-total="out"]').innerText(), '¥247.75');
  pass('confirmed refunds link both ways and never double-deduct consumption or create a second incoming row');
  const layouts = [];
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    let dimensions = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth })); assert.equal(dimensions.viewport, dimensions.content);
    await shot(`funds-layout-${width}.png`);
    await page.locator('[data-funds-filter="out"]').click();
    dimensions = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth })); assert.equal(dimensions.viewport, dimensions.content);
    layouts.push({ width, overview: true, records: true });
    await page.locator('[data-action="records-back"]').click();
  }
  result.layouts = layouts;
  assert.equal(result.errors, 0); assert.equal(result.externalRequests, 0);
  pass('funds overview and filtered records fit 320/390/768/1440 with zero script errors or external requests');
  result.passed = result.checks.length;
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  result.failure = error.message;
  if (page) await shot('funds-failure.png').catch(() => {});
  console.error(error); process.exitCode = 1;
} finally {
  await browser.close(); await writeFile(new URL('funds-results.json', output), JSON.stringify(result, null, 2));
}
