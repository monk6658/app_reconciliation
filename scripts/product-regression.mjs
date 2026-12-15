// 0.6.0: isolated contexts only. Real mode persists anonymous counts/booleans, never rows or screenshots.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import readXlsxFile from 'read-excel-file/node';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';
import { WECHAT_HEADERS, ALIPAY_HEADERS, parseWechatRows, parseAlipayRows, csvRows, decodeCsv } from '../src/parser.js';
import { buildReport, money, visibleKind, expenseNet, linkedRefundTotals } from '../src/domain.js';
import { categoryFor } from '../src/categoryPlan.js';
import { groupTransactions, utilitySummary } from '../src/aggregation.js';

const real = Boolean(process.argv[2]), now = new Date('2026-12-11T12:00:00+08:00');
const output = new URL(process.env.QA_OUTPUT ?? '../docs/qa/T-026/', import.meta.url);
await mkdir(output, { recursive: true });
const summary = { appVersion: JSON.parse(await readFile(new URL('../package.json', import.meta.url))).version,
  executedAt: new Date().toISOString(), realFileInput: real, checks: [], browserErrors: 0, externalRequests: 0 };
const passed = name => summary.checks.push({ name, passed: true });
const baseUrl = process.env.APP_URL ?? 'http://127.0.0.1:5173/', origin = new URL(baseUrl).origin;
let browser, page, stage = 'input';
const period = { type: 'custom', start: '2025-01-01', end: '2026-12-31' };
async function nav(name) { await page.locator(`.bottom-nav [data-page="${name}"]`).click(); }
async function ledger(target = page) { return target.evaluate(async () => (await import('/src/browserStore.js')).loadLedger()); }
async function shot(name) { if (!real) { await page.clock.fastForward(5100); await page.screenshot({ path: fileURLToPath(new URL(name, output)), fullPage: !await page.getByRole('dialog').count() }); } }
async function choosePeriod(type, options = {}) {
  await page.locator('.period-trigger').click(); await page.locator(`[data-period-draft="${type}"]`).click();
  if (type === 'year') await page.locator('#period-year').selectOption(String(options.year ?? 2026));
  if (type === 'custom') { await page.locator('#period-start').fill(options.start ?? period.start); await page.locator('#period-end').fill(options.end ?? period.end); }
  await page.locator('[data-action="apply-period"]').click(); await page.getByRole('dialog').waitFor({ state: 'hidden' });
}
async function upload(file, alipay = false) {
  await nav('import'); await page.locator(alipay ? '#alipay-input' : '#file-input').setInputFiles(file);
  await page.locator('[data-report-total]').waitFor();
  await page.getByRole('status').filter({ hasText: '已导入' }).waitFor();
}
async function commit() { await page.locator('[data-action="commit-operation"]').click(); await page.getByRole('dialog').waitFor({ state: 'hidden' }); }
async function clearFilters() {
  if (!await page.locator('.filter-details').evaluate(node => node.open)) await page.locator('.filter-details summary').click();
  await page.locator('[data-action="clear-filters"]').click();
}
async function open(record) {
  await nav('records'); await clearFilters();
  await page.locator('[data-record-view="none"]').click(); await page.locator('#search').fill(record.txId);
  await page.locator(`[data-record="${record.id}"]`).click();
}
async function close() { await page.getByRole('dialog').locator('.close[data-action="close-modal"]').click(); }
async function book(rows) {
  const workbook = new ExcelJS.Workbook(); workbook.addWorksheet('虚构微信').addRows([['起始时间：[2026-01-01 00:00:00] 终止时间：[2026-12-31 23:59:59]'], WECHAT_HEADERS, ...rows]);
  return { name: 'T-025-虚构微信.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await workbook.xlsx.writeBuffer()) };
}
try {
  let wechat, alipay, wFile, aFile, wRows;
  if (real) {
    assert.ok(process.argv[3], 'Both input files are required');
    wFile = process.argv[2]; aFile = process.argv[3];
    const sheets = await readXlsxFile(wFile, { getSheets: true });
    for (const sheet of sheets) { try { wechat = parseWechatRows(sheet.data); break; } catch (error) { if (!error.message.startsWith('未找到微信')) throw error; } }
    alipay = parseAlipayRows(csvRows(decodeCsv(await readFile(aFile))));
    const ps = `$ProgressPreference='SilentlyContinue'; $t=[IO.File]::ReadAllText($env:T025_FILE,[Text.Encoding]::GetEncoding(54936)); $i=$t.IndexOf('交易时间,交易分类,交易对方,'); if($i -lt 0){throw 'header'}; $rows=@($t.Substring($i)|ConvertFrom-Csv|Where-Object {$_.'交易时间' -match '^\\d{4}-'}); $pairs=@($rows|ForEach-Object {$v=[decimal]::Parse($_.'金额',[Globalization.CultureInfo]::InvariantCulture)*100; if($v -ne [decimal]::Truncate($v)){throw 'cents'}; $_.'交易订单号'.Trim()+'|'+$v.ToString('0',[Globalization.CultureInfo]::InvariantCulture)}); $bytes=[Text.Encoding]::UTF8.GetBytes([string]::Join([char]10,$pairs)); $hash=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)).Replace('-','').ToLower(); @{count=$rows.Count;hash=$hash}|ConvertTo-Json -Compress;`;
    const independent = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { env: { ...process.env, T025_FILE: aFile }, encoding: 'utf8' }));
    assert.equal(independent.count, alipay.records.length);
    assert.equal(independent.hash, createHash('sha256').update(alipay.records.map(r => `${r.txId}|${r.amountCents}`).join('\n')).digest('hex'));
    const excel = new ExcelJS.Workbook(); await excel.xlsx.readFile(wFile); const independentW = [];
    for (const sheet of excel.worksheets) {
      let first = 0; sheet.eachRow((row, index) => { if (WECHAT_HEADERS.every((name, col) => row.getCell(col + 1).value === name)) first = index; });
      if (!first) continue;
      for (let i = first + 1; i <= sheet.rowCount; i++) { const r = sheet.getRow(i); if (!r.getCell(9).value) continue; assert.equal(typeof r.getCell(9).value, 'string'); const [whole, fraction = ''] = String(r.getCell(6).value).replace(/[¥￥,\s]/g, '').split('.'); independentW.push(`${r.getCell(9).value.trim()}|${BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2))}`); }
      break;
    }
    assert.deepEqual(independentW, wechat.records.map(r => `${r.txId}|${r.amountCents}`));
    passed('independent Excel and .NET CSV readers verify every original identifier and integer-cent amount');
  } else {
    const w = (id, amount, who, item, patch = {}) => { const r = ['2026-12-01 12:13:14', '商户消费', who, item, '支出', amount, '零钱', '支付成功', id, `M-${id}`, '/']; Object.entries(patch).forEach(([key, value]) => r[Number(key)] = value); return r; };
    wRows = [w('QA-FAMILY', '1000', '虚构家人', '节日赠予', { 1: '转账', 7: '已全额退款' }),
      w('QA-PAY', '50', '虚构数码店', '耳机'), w('QA-FOOD', '12.30', '虚构餐厅', '午餐'), w('QA-WATER', '30', '虚构供水服务', '水费'),
      w('QA-OLD', '20', '虚构餐厅', '午餐', { 0: '2026-11-02 12:13:14' }), w('QA-DISTRACTOR', '50', '虚构其他数码店', '耳机'),
      w('QA-INCOME', '500', '虚构雇主', '工资', { 1: '转账', 4: '收入', 7: '已收钱' }),
      w('QA-REFUND', '10', '虚构数码店', '商品退款', { 1: '商户-退款', 4: '收入', 7: '退款成功', 0: '2026-12-02 13:14:15' }),
      w('QA-UNMATCHED', '1000', '零钱', '/', { 1: '转账-退款', 4: '收入', 7: '已全额退款' }),
      w('QA-U1', '15', '虚构往来对象', '微信转账', { 1: '转账' }), w('QA-U2', '15', '虚构往来对象', '微信转账', { 1: '转账' }),
      ...Array.from({ length: 40 }, (_, index) => w(`QA-MANY-${index}`, '1.11', '虚构便利店', '日用品'))];
    const aRows = [['2026-12-01 10:00:00', '住房物业', '虚构供电服务', 'fiction***@example.invalid', '电费', '支出', '40', '余额', '交易成功', 'QA-A-ELECTRIC', 'M-AE', ''],
      ['2026-12-01 10:00:00', '住房物业', '虚构燃气服务', 'fiction***@example.invalid', '燃气费', '支出', '20', '余额', '交易成功', 'QA-A-GAS', 'M-AG', ''],
      ['2026-12-01 10:00:00', '收入', '虚构友人', 'fiction***@example.invalid', '普通收款', '收入', '30', '余额', '交易成功', 'QA-A-INCOME', 'M-AI', '']];
    wechat = parseWechatRows([WECHAT_HEADERS, ...wRows]); alipay = parseAlipayRows([ALIPAY_HEADERS, ...aRows]);
    wFile = await book(wRows);
    const csv = [ALIPAY_HEADERS, ...aRows].map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    aFile = { name: 'T-025-虚构支付宝.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) };
  }
  const original = [...wechat.records, ...alipay.records], sourceById = new Map(original.map(record => [record.id, record]));
  assert.equal(wechat.problems.length + alipay.problems.length, 0);
  summary.records = original.length; summary.uniqueIds = sourceById.size;
  const expected = buildReport(original, period, now);
  if (!real) { assert.equal(expected.total, 26670); assert.equal(expected.income, 53000); assert.equal(utilitySummary(original).total, 9000); }
  const family = real ? original.find(record => /父亲/.test(record.counterparty) && record.type === '转账' && record.status === '已全额退款') : original.find(record => record.txId === 'QA-FAMILY');
  assert.ok(family, 'Reported returned-transfer scenario missing');
  assert.equal(visibleKind(family), 'returned'); assert.equal(expenseNet(family, linkedRefundTotals(original)), 0);
  assert.equal(buildReport([family], period, now).income, 0);
  passed('reported fully returned transfer contributes zero actual expense and income while preserving original amount');
  stage = 'browser';
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  summary.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  page = await context.newPage(); await page.clock.install({ time: now });
  page.on('pageerror', () => summary.browserErrors++);
  page.on('request', request => { if (new URL(request.url()).origin !== origin) summary.externalRequests++; });
  await page.goto(baseUrl); await page.getByRole('heading', { name: '先导入第一份账单' }).waitFor();
  assert.match(await page.locator('.period-trigger').innerText(), /近一个月/);
  await upload(wFile); await upload(aFile, true);
  assert.equal((await ledger()).records.length, original.length);
  await upload(wFile); await upload(aFile, true);
  const repeated = await ledger();
  assert.equal(repeated.records.length, original.length); assert.equal(repeated.conflicts.length, 0);
  assert.equal(repeated.imports.filter(item => item.newCount === 0).reduce((sum, item) => sum + item.duplicateCount, 0), original.length);
  passed('both sources reimport without duplicates, conflicts or loss after the storage upgrade');
  const near = buildReport(original, { type: 'recent1' }, now);
  assert.equal(await page.locator('[data-report-total]').innerText(), money(near.total));
  await page.clock.fastForward(5100); assert.equal(await page.getByRole('status').count(), 0);
  assert.equal(await page.locator('.utility-card').count(), 0);
  assert.equal(await page.locator('.record-row').count(), 0);
  assert.ok(await page.locator('[data-report-total]').evaluate(node => parseFloat(getComputedStyle(node).fontSize) >= 30), 'Latest chart styles must be loaded');
  passed('default near month, chart-first overview, no utility card or piled transaction rows, and auto-dismiss import feedback');
  await choosePeriod('year', { year: 2026 });
  assert.match(await page.locator('.period-trigger').innerText(), /2026 年/);
  await choosePeriod('year', { year: 2025 });
  assert.equal(await page.locator('[data-report-total]').innerText(), money(buildReport(original, { type: 'year', year: 2025 }, now).total));
  await choosePeriod('custom');
  assert.equal(await page.locator('[data-report-total]').innerText(), money(expected.total));
  await shot('product-01-overview.png');
  passed('one consistent period dialog chooses a specific year and applies custom dates without changing the ledger');
  for (const source of ['', '微信', '支付宝']) {
    await page.locator(`.source-picker [data-report-source="${source}"]`).click();
    assert.equal(await page.locator('[data-report-total]').innerText(), money(buildReport(original, period, now, source).total));
  }
  await page.locator('.source-picker [data-report-source=""]').click();
  assert.equal(expected.sources.reduce((sum, [, amount]) => sum + amount, 0), expected.total);
  passed('combined and per-source net amounts reconcile with declared returns included exactly once');
  if (!real) {
    await page.locator('.donut-figure circle[data-chart-select]').first().focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('.analysis-heading').count(), 1); assert.equal(await page.locator('.record-row').count(), 0);
    await nav('report');
  }
  let utilityButton = page.locator('.chart-legend button').filter({ hasText: '水电燃气' });
  if (!await utilityButton.count()) { await page.locator('.chart-legend button').filter({ hasText: '其他分类' }).click(); utilityButton = page.locator('.chart-legend button').filter({ hasText: '水电燃气' }); }
  await utilityButton.click();
  assert.equal(await page.locator('.record-row').count(), 0);
  assert.match(await page.locator('.analysis-heading').innerText(), /水电燃气|净支出/);
  await shot('product-02-utilities-chart.png');
  await page.locator('[data-action="analysis-records"]').click();
  assert.equal(await page.locator('#utility-filter').inputValue(), '*');
  assert.match(await page.locator('.list-count').innerText(), new RegExp(`^${utilitySummary(original).count} 笔`));
  passed('utility sector opens a proportional breakdown first, then only selected utility transactions');
  await nav('report'); await page.locator('[data-chart-tab="trend"]').click();
  const month = real ? expected.months.find(([, amount]) => amount > 0)[0] : '2026-11';
  await page.locator(`[data-month="${month}"]`).click();
  assert.match(await page.locator('.subtitle').innerText(), new RegExp(month));
  const monthExpected = original.filter(record => record.time.startsWith(month));
  assert.match(await page.locator('.list-count').innerText(), new RegExp(`^${monthExpected.length} 笔`));
  await page.locator('[data-record-view="none"]').click();
  assert.ok((await page.locator('.record-row').evaluateAll(nodes => nodes.map(node => node.dataset.record))).every(id => sourceById.get(id).time.startsWith(month)));
  passed('month-bar click selects the exact month within the displayed statistical range');
  await nav('records'); await clearFilters(); await page.locator('[data-record-view="none"]').click();
  const seen = [];
  while (true) {
    const ids = await page.locator('.record-row').evaluateAll(nodes => nodes.map(node => node.dataset.record));
    assert.ok(ids.length <= 20); seen.push(...ids);
    const nextButton = page.locator('button[data-pagination="records"]').filter({ hasText: '下一页' });
    if (!await nextButton.count() || await nextButton.isDisabled()) break;
    await nextButton.click();
  }
  assert.equal(seen.length, original.length); assert.equal(new Set(seen).size, original.length);
  assert.ok(seen.every(id => sourceById.has(id)));
  await page.locator('#search').fill(family.txId); assert.equal(await page.locator('.record-row').count(), 1);
  assert.match(await page.locator('.record-row').innerText(), /¥0\.00/);
  await page.locator('.record-row').click();
  assert.match(await page.locator('.settlement-info').innerText(), /¥0\.00/);
  await page.locator('.original-details summary').click();
  assert.match(await page.locator('.detail-grid').innerText(), new RegExp(money(family.amountCents).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await shot('product-03-returned-detail.png'); await close();
  passed('true 20-row pagination visits every row once, search resets the page, returned detail shows zero and original amount');
  await clearFilters(); await page.locator('[data-record-view="counterparty"]').click();
  const largest = groupTransactions(original).sort((a, b) => b.records.length - a.records.length)[0];
  await page.locator('#search').fill(largest.name);
  const section = page.locator('.transaction-group').filter({ has: page.getByText(largest.name, { exact: true }) }).first();
  if (await section.locator('.transaction-summary').getAttribute('aria-expanded') !== 'true') await section.locator('.transaction-summary').click();
  const firstIds = await section.locator('.record-row').evaluateAll(nodes => nodes.map(node => node.dataset.record));
  assert.ok(firstIds.length <= 10);
  if (largest.records.length > 10) {
    await section.locator('[data-pagination="group"]').filter({ hasText: '下一页' }).click();
    const secondIds = await section.locator('.record-row').evaluateAll(nodes => nodes.map(node => node.dataset.record));
    assert.ok(secondIds.length <= 10 && secondIds.every(id => !firstIds.includes(id)));
  }
  await shot('product-04-pagination.png');
  await section.locator('.transaction-summary').click(); assert.equal(await section.locator('.record-row').count(), 0);
  passed('expanded merchant groups replace their 10-row page instead of appending, and can be collapsed');
  if (!real) {
    await nav('report'); await page.locator('.period-trigger').click(); await page.locator('[data-period-draft="custom"]').click();
    await page.locator('#period-start').fill('2026-12-12'); await page.locator('#period-end').fill('2026-12-01'); await page.locator('[data-action="apply-period"]').click();
    await page.getByRole('alert').filter({ hasText: '有效的开始和结束日期' }).waitFor(); await close();
    assert.equal(await page.locator('[data-report-total]').innerText(), money(expected.total));
    passed('chart keyboard selection and invalid-period cancellation keep the same chart-to-detail and date rules');
    stage = 'refund-ui';
    await nav('review'); await page.locator('[data-review="refunds"]').click();
    assert.equal(await page.getByText('独立退款记录', { exact: false }).count(), 0);
    await page.locator('[data-refund="wechat:QA-UNMATCHED"]').click();
    // DEC-027 adds weak transfer recommendations; they remain unconfirmed and
    // clearly distinct from the narrower evidence used by canLinkRefund.
    assert.equal(await page.locator('.candidate').count(), 1);
    assert.match(await page.getByRole('dialog').innerText(), /仅供人工核对/); await close();
    await page.locator('[data-refund="wechat:QA-REFUND"]').click();
    assert.equal(await page.locator('.candidate').count(), 1);
    assert.equal(await page.locator('[data-select-payment="wechat:QA-DISTRACTOR"]').count(), 0);
    await page.locator('[data-select-payment="wechat:QA-PAY"]').click(); await page.locator('[data-action="preview-merge"]').click(); await commit();
    let current = await ledger(); assert.equal(buildReport(current.records, period, now).total, 25670);
    await nav('report'); assert.equal(await page.locator('[data-report-total]').innerText(), money(25670));
    passed('unmatched income stays unconfirmed; transfer recommendations are labelled, proved merchant candidates and net stay correct');
    stage = 'rules-ui';
    await nav('review'); await page.locator('[data-review="rules"]').click(); await page.locator('[data-action="open-merge"]').click();
    await page.locator('#merge-name').fill('日常开销');
    await page.locator('[data-merge-category="餐饮"]').check(); await page.locator('[data-merge-category="购物"]').check();
    await page.getByRole('button', { name: '预览合并与未来应用', exact: true }).click();
    assert.match(await page.locator('.impact-preview').innerText(), /原记录不改写/); await commit();
    current = await ledger(); assert.equal(current.plan.merges[0].name, '日常开销');
    assert.equal(current.records.find(record => record.txId === 'QA-PAY').category, '购物');
    await page.reload(); await page.locator('[data-report-total]').waitFor(); await choosePeriod('custom');
    current = await ledger(); assert.equal(current.plan.merges[0].name, '日常开销');
    assert.equal(buildReport(current.records, period, now, '', current.plan).categories.find(([name]) => name === '日常开销')[1], 12230);
    const futureRow = ['2026-12-03 12:13:14', '商户消费', '虚构数码店', '耳机', '支出', '5', '零钱', '支付成功', 'QA-FUTURE', 'MF', '/'];
    await upload(await book([futureRow]));
    current = await ledger(); const future = current.records.find(record => record.txId === 'QA-FUTURE');
    assert.equal(categoryFor(future, current.plan), '日常开销'); assert.equal(future.category, '购物');
    assert.equal(buildReport(current.records, period, now, '', current.plan).total, 26170);
    passed('merge preview, persistence across refresh and future import mapping preserve base categories and net total');
    const food = original.find(record => record.txId === 'QA-FOOD');
    await open(food); await page.locator('[data-classify]').click(); await page.locator('#group-category').selectOption('日用'); await page.locator('#group-remember').check();
    await page.getByRole('button', { name: '预览分类影响', exact: true }).click(); await commit();
    current = await ledger(); assert.equal(current.plan.merchants.length, 1);
    const memoryRows = [
      ['2026-12-04 12:13:14', '商户消费', '虚构餐厅', '订单付款', '支出', '8', '零钱', '支付成功', 'QA-MEMORY', 'MM', '/'],
      ['2026-12-04 12:13:15', '转账', '虚构餐厅', '押金', '支出', '20', '零钱', '对方已收钱', 'QA-DEPOSIT', 'MD', '/']];
    await upload(await book(memoryRows)); current = await ledger();
    assert.equal(current.records.find(record => record.txId === 'QA-MEMORY').category, '日用');
    assert.equal(current.records.find(record => record.txId === 'QA-MEMORY').categoryConfirmed, true);
    assert.equal(visibleKind(current.records.find(record => record.txId === 'QA-DEPOSIT')), 'uncertain');
    await open(food); await page.locator('[name="category"]').selectOption('人情'); await page.getByRole('button', { name: '预览此笔修改', exact: true }).click(); await commit();
    await upload(wFile); current = await ledger();
    assert.equal(current.records.find(record => record.id === food.id).category, '人情');
    assert.equal(current.records.find(record => record.id === food.id).time, food.time);
    assert.equal(current.conflicts.length, 0);
    passed('explicit remembered object rule applies only to future eligible rows, skips deposit and preserves manual exceptions on reimport');
    await nav('review'); await page.locator('[data-review="rules"]').click(); await shot('product-05-rules.png');
    await page.locator('[data-remove-rule][data-collection="merchants"]').click(); await commit(); assert.equal((await ledger()).plan.merchants.length, 0);
    await page.locator('[data-action="undo-plan"]').click(); await commit(); assert.equal((await ledger()).plan.merchants.length, 1);
    passed('saved object rules can be deleted and rule changes can be undone without rewriting existing confirmations');
    const unknown = original.find(record => record.txId === 'QA-U1');
    await open(unknown); await page.locator('[data-classify]').click(); await page.locator('[data-action="select-unconfirmed"]').click();
    await page.locator('[data-group-id="wechat:QA-U2"]').uncheck(); await page.locator('#group-treatment').selectOption('neutral');
    await page.getByRole('button', { name: '预览分类影响', exact: true }).click(); await commit();
    assert.equal(visibleKind((await ledger()).records.find(record => record.id === unknown.id)), 'neutral');
    await open(unknown); await page.locator('[data-action="undo"]').click(); await commit();
    assert.equal(visibleKind((await ledger()).records.find(record => record.id === unknown.id)), 'uncertain');
    passed('selected batch scope, exclusions, nature preview and undo remain functional after chart redesign');
    const atomic = await page.evaluate(async () => {
      const store = await import('/src/browserStore.js'); const before = await store.loadLedger(); let rejected = false;
      try { await store.saveRecords([{ ...before.records[0], category: '购物' }, { id: 'missing-row' }], { merges: [], merchants: [] }); } catch { rejected = true; }
      const after = await store.loadLedger(); return { rejected, unchanged: JSON.stringify(before.records) === JSON.stringify(after.records) && JSON.stringify(before.plan) === JSON.stringify(after.plan) };
    }); assert.deepEqual(atomic, { rejected: true, unchanged: true });
    passed('failed browser transaction rolls back both records and persistent classification plan atomically');
    stage = 'migration';
    const migration = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
    const mp = await migration.newPage(); await mp.clock.install({ time: now });
    await mp.route(baseUrl, route => route.fulfill({ contentType: 'text/html', body: '<html>migration setup</html>' })); await mp.goto(baseUrl);
    const legacy = [{ ...family, kind: 'expense', category: '人情', categoryConfirmed: true, classifierVersion: 4 }, { ...food, category: '人情', categoryConfirmed: true, classifierVersion: 4 }];
    await mp.evaluate(async records => {
      const db = await new Promise((resolve, reject) => { const r = indexedDB.open('shizhang-local-ledger', 1); r.onupgradeneeded = () => ['records', 'imports', 'conflicts'].forEach(name => r.result.createObjectStore(name, { keyPath: 'id' })); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      const tx = db.transaction('records', 'readwrite'); records.forEach(record => tx.objectStore('records').put(record)); await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); db.close();
    }, legacy);
    await mp.unroute(baseUrl); await mp.goto(baseUrl); await mp.locator('[data-report-total]').waitFor();
    const migrated = await ledger(mp); assert.equal(migrated.records.length, 2); assert.equal(migrated.plan.merges.length, 0);
    assert.equal(migrated.records.find(record => record.id === family.id).amountCents, family.amountCents);
    assert.equal(visibleKind(migrated.records.find(record => record.id === family.id)), 'returned');
    assert.equal(migrated.records.find(record => record.id === food.id).category, '人情');
    assert.equal(await mp.evaluate(async () => { const db = await new Promise(resolve => { const r = indexedDB.open('shizhang-local-ledger'); r.onsuccess = () => resolve(r.result); }); const version = db.version; db.close(); return version; }), 2);
    await migration.close();
    passed('version-1 browser ledger migrates to schema 2 while confirmed categories and original returned amount survive');
    stage = 'layouts'; await nav('report');
    const layouts = [];
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 }); const size = await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth })); assert.equal(size.width, size.content); layouts.push(size);
    }
    summary.layouts = layouts;
    await page.setViewportSize({ width: 390, height: 844 }); await page.locator('[data-chart-tab="flow"]').click(); await shot('product-06-income-ratio.png');
    await nav('import'); const count = (await ledger()).records.length;
    await page.locator('#file-input').setInputFiles({ name: '损坏.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('bad') });
    await page.getByRole('status').filter({ hasText: '不是有效的 Excel' }).waitFor(); assert.equal((await ledger()).records.length, count);
    passed('responsive chart layouts and invalid-file recovery preserve existing records');
  } else {
    stage = 'real-rules';
    await nav('report'); await page.locator('[data-chart-tab="spending"]').click();
    await nav('review'); await page.locator('[data-review="rules"]').click(); await page.locator('[data-action="open-merge"]').click();
    await page.locator('#merge-name').fill('本机验证合并'); await page.locator('[data-merge-category="餐饮"]').check(); await page.locator('[data-merge-category="购物"]').check();
    await page.getByRole('button', { name: '预览合并与未来应用', exact: true }).click(); await commit();
    let current = await ledger(); assert.equal(buildReport(current.records, period, now, '', current.plan).total, expected.total);
    await page.reload(); await page.locator('[data-report-total]').waitFor(); assert.equal((await ledger()).plan.merges.length, 1);
    await nav('review'); await page.locator('[data-review="rules"]').click(); await page.locator('[data-action="undo-plan"]').click(); await commit();
    current = await ledger(); assert.equal(current.plan.merges.length, 0);
    assert.ok(current.records.every(record => { const original = sourceById.get(record.id); return original && record.amountCents === original.amountCents && record.time === original.time && JSON.stringify(record.raw) === JSON.stringify(original.raw); }));
    passed('real-ledger merge/refresh/undo restores original mapping with every amount, timestamp and raw source intact');
    stage = 'privacy';
    for (const file of [wFile, aFile]) { const bytes = await readFile(file); for (const route of ['/' + encodeURIComponent(basename(file)), '/public/' + encodeURIComponent(basename(file)), '/@fs/' + file.replaceAll('\\', '/')]) assert.equal((await (await page.request.get(origin + route)).body()).equals(bytes), false); }
    assert.deepEqual((await readdir(new URL('../dist/', import.meta.url), { recursive: true })).filter(file => /\.(csv|xls|xlsx)$/i.test(file)), ['demo-wechat.xlsx']);
    passed('real source bytes remain unavailable from static routes and production ships only the fictional demo');
  }
  assert.equal(summary.browserErrors, 0); assert.equal(summary.externalRequests, 0);
  passed('no uncaught application errors or external data requests');
  summary.passed = summary.checks.length;
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  summary.failedStage = stage;
  if (!real) { summary.error = error.message; if (page) await shot('product-failure.png').catch(() => {}); }
  console.error(JSON.stringify({ failedStage: stage, completedChecks: summary.checks.length, realFileInput: real }));
  if (!real) console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await writeFile(new URL(real ? 'real-results.json' : 'browser-results.json', output), JSON.stringify(summary, null, 2));
}
