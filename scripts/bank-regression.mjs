// Optional real input paths are supplied at runtime, never saved or printed.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import ExcelJS from 'exceljs';
import { fictionalBankPages, bankPagesHtml } from '../tests/fixtures/bankStatement.js';
import { parseWechatRows, WECHAT_HEADERS } from '../src/parser.js';
import { buildReport } from '../src/domain.js';
import { canLinkRefund } from '../src/settlement.js';

const [wechatFile, pdfFile, paymentTxId, incomingTxId] = process.argv.slice(2), real = Boolean(wechatFile && pdfFile);
const base = process.env.APP_URL ?? 'http://127.0.0.1:5176/';
const out = new URL('../docs/qa/T-027/', import.meta.url); await mkdir(out, { recursive: true });
const result = { appVersion: '0.7.0', realInput: real, errors: 0, externalRequests: 0, checks: [] };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page = await context.newPage(); result.browser = browser.version();
page.on('pageerror', () => result.errors++);
page.on('request', request => { if (!['data:', 'blob:', 'about:'].includes(new URL(request.url()).protocol) && new URL(request.url()).origin !== new URL(base).origin) result.externalRequests++; });
const pass = name => result.checks.push({ name, passed: true });
const nav = name => page.locator(`.bottom-nav [data-page="${name}"]`).click();
const chooseYear = async () => { await page.locator('[data-action="choose-period"]').click(); await page.locator('[data-period-draft="year"]').click(); await page.locator('#period-year').selectOption('2026'); await page.locator('[data-action="apply-period"]').click(); };
const ledger = () => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const request = indexedDB.open('shizhang-local-ledger'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  const records = await new Promise((resolve, reject) => { const request = db.transaction('records').objectStore('records').getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); db.close(); return records;
});
const shot = async name => { if (!real) { await page.waitForTimeout(100); await page.screenshot({ path: fileURLToPath(new URL(name, out)), fullPage: !await page.getByRole('dialog').count() }); } };
let stage = 'prepare';
try {
  const workbook = new ExcelJS.Workbook(); let wechatBuffer, pdfBuffer;
  if (real) { wechatBuffer = await readFile(wechatFile); pdfBuffer = await readFile(pdfFile); await workbook.xlsx.load(wechatBuffer); }
  else {
    const w = (type, who, direction, amount, status, id, time) => [time, type, who, '转账备注:虚构节日赠予', direction, amount, '虚构银行储蓄卡(9999)', status, id, '', '/'];
    workbook.addWorksheet('虚构').addRows([WECHAT_HEADERS,
      w('转账', '虚构家人', '支出', '880', '已全额退款', 'TEST-P', '2026-06-01 06:48:39'),
      w('转账-退款', '/', '收入', '880', '已全额退款', 'TEST-R', '2026-06-02 06:48:41')]);
    wechatBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const printer = await context.newPage(); await printer.setContent(bankPagesHtml(fictionalBankPages())); await printer.evaluate(() => document.fonts.ready);
    pdfBuffer = await printer.pdf({ printBackground: true, preferCSSPageSize: true }); await printer.close();
  }
  const rows = []; workbook.worksheets[0].eachRow(row => rows.push(row.values.slice(1)));
  const source = parseWechatRows(rows).records;
  const incoming = source.find(record => (!incomingTxId || record.txId === incomingTxId) && record.counterparty === '/' && source.some(payment => canLinkRefund(payment, record)));
  assert.ok(incoming); const candidates = source.filter(payment => canLinkRefund(payment, incoming)); assert.equal(candidates.length, 1); const payment = candidates[0];
  if (paymentTxId) assert.equal(payment.txId, paymentTxId);
  await page.goto(base); await page.getByRole('heading', { name: '先导入第一份账单' }).waitFor();
  await nav('import'); await page.locator('#file-input').setInputFiles({ name: '本机微信验证.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: wechatBuffer });
  await page.locator('[data-report-total]').waitFor();
  await chooseYear();
  const baseline = buildReport(await ledger(), { type: 'year', year: 2026 });
  stage = 'link';
  await nav('review'); await page.locator('[data-review="refunds"]').click(); await page.locator(`[data-refund="${incoming.id}"]`).click();
  assert.equal(await page.locator(`[data-select-payment="${payment.id}"]`).count(), 1);
  assert.match(await page.getByRole('dialog').innerText(), /银行卡|同一交易对象/); await shot('01-link-evidence.png');
  await page.locator(`[data-select-payment="${payment.id}"]`).click(); await page.locator('[data-action="preview-merge"]').click();
  assert.match(await page.getByRole('dialog').innerText(), /实际净额 ¥0.00/); await shot('02-link-preview.png');
  await page.locator('[data-action="commit-operation"]').click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
  let records = await ledger(); assert.equal(records.find(record => record.id === incoming.id).mergedPaymentId, payment.id);
  assert.equal(buildReport(records, { type: 'year', year: 2026 }).total, baseline.total);
  assert.equal(buildReport(records, { type: 'year', year: 2026 }).unlinkedRefund, baseline.unlinkedRefund - incoming.amountCents);
  await page.reload(); await page.locator('[data-report-total]').waitFor(); await chooseYear();
  await nav('records'); await page.locator('#search').fill(incoming.txId); await page.locator('.record-row').click();
  assert.equal(await page.locator(`[data-record="${payment.id}"]`).count(), 1); await page.locator('[data-action="undo"]').click(); await page.locator('[data-action="commit-operation"]').click();
  await page.getByRole('dialog').waitFor({ state: 'detached' }); records = await ledger(); assert.equal(records.find(record => record.id === incoming.id).mergedPaymentId, null);
  assert.equal(buildReport(records, { type: 'year', year: 2026 }).unlinkedRefund, baseline.unlinkedRefund);
  pass('missing-party real-pattern return: visible evidence, preview, link, no double deduction, reload and undo');
  stage = 'pdf-import';
  const beforeBank = await ledger();
  await nav('import'); await page.locator('#bank-input').setInputFiles({ name: '本机银行验证.pdf', mimeType: 'application/pdf', buffer: pdfBuffer });
  await page.locator('[data-funds-total="out"]').waitFor({ timeout: 30000 });
  records = await ledger(); const bank = records.filter(record => record.bankReference);
  assert.equal(bank.length, real ? 289 : 3); assert.equal(new Set(bank.map(record => record.id)).size, bank.length);
  result.bankCount = bank.length;
  assert.equal(buildReport(records, { type: 'year', year: 2026 }).total, baseline.total);
  assert.equal(buildReport(records, { type: 'year', year: 2026 }).income, baseline.income);
  assert.ok(beforeBank.every(record => JSON.stringify(record) === JSON.stringify(records.find(next => next.id === record.id))));
  assert.equal(await page.locator('[data-report-source="银行卡"]').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('.funds-summary').innerText(), /核对底账/); await shot('03-bank-funds.png');
  if (real) {
    stage = 'independent-reader';
    const python = `import sys,json,re\nfrom pypdf import PdfReader\nr=PdfReader(sys.argv[1]); rows=[]\nfor p in r.pages:\n t=p.extract_text()\n for m in re.finditer(r'(\\d{4}-\\d{2}-\\d{2})[^\\d]{1,60}?人民币\\s+([+-]?[\\d,]+\\.\\d{2})\\s+([+-]?[\\d,]+\\.\\d{2})',t):\n  rows.append([m.group(1),m.group(2),m.group(3)])\nprint(json.dumps(rows))`;
    const oracle = spawnSync('py', ['-3.8', '-c', python, pdfFile], { encoding: 'utf8', windowsHide: true }); assert.equal(oracle.status, 0);
    const amounts = JSON.parse(oracle.stdout); assert.equal(amounts.length, bank.length);
    const ordered = [...bank].sort((a, b) => a.sourcePage - b.sourcePage || a.sourceRow - b.sourceRow);
    const integer = text => { const negative = text.startsWith('-'); const [whole, fraction] = text.replaceAll(',', '').replace(/^[+-]/, '').split('.'); return (Number(whole) * 100 + Number(fraction)) * (negative ? -1 : 1); };
    assert.ok(ordered.every((record, index) => record.time.slice(0, 10) === amounts[index][0] && record.amountCents * (record.direction === '支出' ? -1 : 1) === integer(amounts[index][1]) && record.balanceCents === integer(amounts[index][2])));
    pass('independent pypdf reads every real date, signed amount and balance identically');
  }
  pass('PDF row count, unique identity, unchanged old records/consumption/income, bank-only direction overview');
  stage = 'reimport';
  await nav('import'); await page.locator('#bank-input').setInputFiles({ name: '更名验证.pdf', mimeType: 'application/pdf', buffer: pdfBuffer });
  await page.locator('[data-funds-total="out"]').waitFor();
  assert.equal((await ledger()).length, records.length); await page.reload(); await page.locator('[data-report-total]').waitFor(); assert.equal((await ledger()).length, records.length);
  await nav('report'); await page.locator('[data-report-source="银行卡"]').click(); await page.locator('[data-overview-mode="funds"]').click();
  await page.locator('[data-funds-filter="out"]').click(); await page.locator('[data-record-view="none"]').click();
  await page.locator('.record-row').first().click(); assert.match(await page.locator('.record-explanation').innerText(), /核对底账/);
  await page.locator('.original-details summary').click(); assert.match(await page.locator('.original-details').innerText(), /记账后余额|第 \d+ 页/); assert.match(await page.locator('.original-details').innerText(), /仅日期/); await shot('04-bank-source.png');
  await page.locator('.close').click(); pass('renamed PDF reimport deduplicates; refresh, direction drilldown, page provenance, balance and date precision persist');
  if (!real) {
    await nav('report'); await page.locator('[data-report-source=""]').click(); assert.match(await page.locator('.funds-summary').innerText(), /不是去重资金流/);
    for (const width of [320, 390, 768, 1440]) { await page.setViewportSize({ width, height: 900 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); }
    await page.setViewportSize({ width: 390, height: 844 }); await nav('import'); await shot('05-import.png');
    await page.locator('#bank-input').setInputFiles({ name: '损坏.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-broken') });
    await page.getByRole('status').filter({ hasText: 'PDF 无法读取' }).waitFor(); assert.equal((await ledger()).length, records.length);
    pass('mixed-source warning, 320/390/768/1440 layouts, damaged PDF recovery preserve the ledger');
  }
  stage = 'privacy';
  if (real) for (const file of [wechatFile, pdfFile]) {
    const bytes = await readFile(file);
    for (const route of ['/' + encodeURIComponent(basename(file)), '/public/' + encodeURIComponent(basename(file)), '/@fs/' + file.replaceAll('\\', '/')]) assert.equal((await (await page.request.get(new URL(route, base).href)).body()).equals(bytes), false);
  }
  assert.deepEqual((await readdir(new URL('../dist/', import.meta.url), { recursive: true })).filter(file => /\.(pdf|zip|csv|xls|xlsx)$/i.test(file)), ['demo-wechat.xlsx']);
  assert.equal(result.errors, 0); assert.equal(result.externalRequests, 0); pass('no private bill bytes in served routes/build; no application errors or external requests');
  result.passed = result.checks.length; console.log(JSON.stringify(result));
} catch (error) {
  result.failedStage = stage; if (!real) { result.error = error.message; console.error(error); await shot('failure.png').catch(() => {}); }
  console.error(JSON.stringify({ failedStage: stage, completedChecks: result.checks.length, realInput: real })); process.exitCode = 1;
} finally { await browser.close(); await writeFile(new URL(real ? 'real-results.json' : base.includes(':5177') ? 'production-results.json' : 'browser-results.json', out), JSON.stringify(result, null, 2)); }
