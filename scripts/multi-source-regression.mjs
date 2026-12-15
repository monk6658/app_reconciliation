// Real-file mode persists only anonymous counts and gates; screenshots use fictional mode only.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import readXlsxFile from 'read-excel-file/node';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';
import { ALIPAY_HEADERS, WECHAT_HEADERS, csvRows, decodeCsv, parseAlipayRows, parseWechatRows } from '../src/parser.js';
import { buildReport, visibleKind, money } from '../src/domain.js';
import { groupTransactions, utilitySummary } from '../src/aggregation.js';
import { classificationGroups } from '../src/classification.js';

const real = Boolean(process.argv[2]);
const outputDir = new URL('../docs/qa/T-024/', import.meta.url);
await mkdir(outputDir, { recursive: true });
const summary = { appVersion: JSON.parse(await readFile(new URL('../package.json', import.meta.url))).version,
  executedAt: new Date().toISOString(), realFileInput: real, node: process.version, browserErrors: 0, externalRequests: 0, checks: [] };
const passed = name => summary.checks.push({ name, passed: true });
const baseUrl = process.env.APP_URL ?? 'http://127.0.0.1:5173/';
const origin = new URL(baseUrl).origin;
const now = new Date('2026-12-11T12:00:00+08:00');
const period = { type: 'custom', start: '2025-01-01', end: '2026-12-31' };
let browser, stage = 'input';
let page;
async function nav(name) { await page.locator(`.bottom-nav [data-page="${name}"]`).click(); }
async function ledger() { return page.evaluate(async () => (await import('/src/browserStore.js')).loadLedger()); }
async function upload(file, alipay = false) {
  await nav('import');
  await page.locator(alipay ? '#alipay-input' : '#file-input').setInputFiles(file);
  await page.getByRole('status').filter({ hasText: '已导入' }).waitFor();
}
async function open(record) {
  await nav('records');
  await page.locator('[data-action="clear-filters"]').click();
  await page.locator('[data-record-view="none"]').click();
  await page.locator('#search').fill(record.txId);
  await page.locator(`[data-record="${record.id}"]`).click();
}
async function commit() {
  await page.locator('[data-action="commit-operation"]').click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
}
async function shot(name) {
  if (!real) await page.screenshot({ path: fileURLToPath(new URL(name, outputDir)), fullPage: !await page.getByRole('dialog').count() });
}
function metrics(records) {
  const expenses = records.filter(r => visibleKind(r) === 'expense');
  return { records: records.length, uniqueIds: new Set(records.map(r => r.id)).size,
    kinds: Object.fromEntries(records.reduce((map, r) => map.set(visibleKind(r), (map.get(visibleKind(r)) ?? 0) + 1), new Map())),
    recognizedExpenses: expenses.filter(r => r.category && r.category !== '待分类').length,
    uncategorizedExpenses: expenses.filter(r => !r.category || r.category === '待分类').length,
    pendingGroups: classificationGroups(records).length,
    pendingRecords: classificationGroups(records).reduce((sum, group) => sum + group.records.length, 0) };
}
try {
  let wechat, alipay, wechatFile, alipayFile;
  if (real) {
    assert.ok(process.argv[3], 'Both real input files required');
    wechatFile = process.argv[2]; alipayFile = process.argv[3];
    const sheets = await readXlsxFile(wechatFile, { getSheets: true });
    for (const sheet of sheets) {
      try { wechat = parseWechatRows(sheet.data); break; } catch (error) { if (!error.message.startsWith('未找到微信')) throw error; }
    }
    alipay = parseAlipayRows(csvRows(decodeCsv(await readFile(alipayFile))));
    // Independent CSV grammar/legacy decoder and decimal arithmetic in .NET.
    const ps = `$ProgressPreference='SilentlyContinue'; $text=[IO.File]::ReadAllText($env:T023_ALIPAY,[Text.Encoding]::GetEncoding(54936));
      $start=$text.IndexOf('交易时间,交易分类,交易对方,');
      if($start -lt 0){throw 'Missing CSV header'};
      $rows=@($text.Substring($start) | ConvertFrom-Csv | Where-Object {$_.'交易时间' -match '^\\d{4}-'});
      $pairs=@($rows | ForEach-Object { $units=([decimal]::Parse($_.'金额',[Globalization.CultureInfo]::InvariantCulture)*100); if($units -ne [decimal]::Truncate($units)){throw 'Invalid cents'}; $_.'交易订单号'.Trim()+'|'+$units.ToString('0',[Globalization.CultureInfo]::InvariantCulture)});
      $bytes=[Text.Encoding]::UTF8.GetBytes([string]::Join([char]10,$pairs));
      $hash=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)).Replace('-','').ToLower();
      @{count=$rows.Count;hash=$hash} | ConvertTo-Json -Compress;`;
    const independent = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { env: { ...process.env, T023_ALIPAY: alipayFile }, encoding: 'utf8' }));
    assert.equal(independent.count, alipay.records.length, 'Independent CSV count');
    assert.equal(independent.hash, createHash('sha256').update(alipay.records.map(r => `${r.txId}|${r.amountCents}`).join('\n')).digest('hex'), 'Independent CSV identifiers and cents');
    passed('independent .NET CSV/GB18030 reader verifies all Alipay identifiers and exact cents');
    const book = new ExcelJS.Workbook(); await book.xlsx.readFile(wechatFile);
    const independentWechat = [];
    for (const sheet of book.worksheets) {
      let start = 0;
      sheet.eachRow((row, index) => { if (WECHAT_HEADERS.every((name, col) => row.getCell(col + 1).value === name)) start = index; });
      if (!start) continue;
      for (let index = start + 1; index <= sheet.rowCount; index++) {
        const row = sheet.getRow(index); if (!row.getCell(9).value) continue;
        assert.equal(typeof row.getCell(9).value, 'string');
        const [whole, fraction = ''] = String(row.getCell(6).value).replace(/[¥￥,\s]/g, '').split('.');
        independentWechat.push(`${row.getCell(9).value.trim()}|${BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2))}`);
      }
      break;
    }
    assert.deepEqual(independentWechat, wechat.records.map(r => `${r.txId}|${r.amountCents}`), 'Independent Excel reader');
    passed('independent Excel reader verifies WeChat string identifiers and integer cents');
  } else {
    const a = (id, changes = {}) => {
      const row = ['2026-12-01 12:13:14', '转账红包', '虚构往来对象', 'fiction***@example.invalid', '转账', '支出', '10.00', '余额', '交易成功', id, `M-${id}`, '虚构数据'];
      Object.entries(changes).forEach(([key, value]) => row[Number(key)] = value); return row;
    };
    const aRows = [a('QA-A'), a('QA-B'), a('QA-C'), a('QA-D', { 3: 'another***@example.invalid' }),
      a('QA-RENT', { 2: '虚构房东', 4: '房租', 6: '80' }), a('QA-DEPOSIT', { 2: '虚构租车门店', 4: '押金', 6: '30' }),
      a('QA-FOOD', { 1: '餐饮美食', 2: '虚构盖饭店', 4: '午餐', 6: '12.30' }),
      a('QA-CLOSED', { 8: '交易关闭', 6: '99' }), a('QA-LOAN', { 1: '信用借还', 5: '不计收支', 8: '还款成功', 6: '100' }),
      a('QA-REF', { 1: '退款', 5: '不计收支', 8: '退款成功', 6: '2.30', 4: '午餐退款' }),
      a('QA-WATER', { 1: '住房物业', 2: '虚构供水服务', 4: '水费', 6: '35' }),
      a('QA-GAS', { 1: '住房物业', 2: '虚构燃气公司', 4: '燃气费', 6: '25' }),
      a('QA-COMBINED', { 1: '住房物业', 2: '虚构缴费服务', 4: '水电费', 6: '10' })];
    const wRows = [['2026-12-01 09:00:00', '商户消费', '虚构京东', '/', '支出', '20.07', '零钱', '支付成功', 'QA-W', 'M-W', '/'],
      ['2026-12-01 09:00:00', '商户消费', '虚构供水服务', '水费', '支出', '30', '零钱', '支付成功', 'QA-W-WATER', 'M-WW', '/'],
      ['2026-12-01 09:00:00', '商户消费', '虚构供电服务', '电费', '支出', '40', '零钱', '支付成功', 'QA-W-ELECTRIC', 'M-WE', '/'],
      ...Array.from({ length: 24 }, (_, index) => ['2026-12-01 08:00:00', '商户消费', '虚构聚合便利店', '日用品', '支出', '1.01', '零钱', '支付成功', `QA-MANY-${index}`, `M-${index}`, '/'])];
    alipay = parseAlipayRows([ALIPAY_HEADERS, ...aRows]); wechat = parseWechatRows([WECHAT_HEADERS, ...wRows]);
    const encode = rows => rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    alipayFile = { name: '虚构支付宝.csv', mimeType: 'text/csv', buffer: Buffer.from(encode([ALIPAY_HEADERS, ...aRows])) };
    const book = new ExcelJS.Workbook(); book.addWorksheet('虚构微信').addRows([WECHAT_HEADERS, ...wRows]);
    wechatFile = { name: '虚构微信.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer()) };
  }
  assert.equal(wechat.problems.length + alipay.problems.length, 0);
  const original = [...wechat.records, ...alipay.records];
  assert.equal(new Set(original.map(r => r.id)).size, original.length);
  summary.wechat = metrics(wechat.records); summary.alipay = metrics(alipay.records);
  summary.invalidRows = 0;
  passed('both sources parse without invalid rows or duplicate identifiers');
  const expected = buildReport(original, period, now);
  if (!real) { assert.equal(expected.total, 27661); assert.equal(utilitySummary(original).total, 14000); }
  assert.equal(expected.categories.reduce((sum, [, amount]) => sum + amount, 0), expected.total);
  assert.equal(expected.months.reduce((sum, [, amount]) => sum + amount, 0), expected.total);
  passed('category and monthly totals reconcile exactly to recognized consumption');
  const legacyWechat = wechat.records.map(r => /转账|红包|亲属卡|群收款/.test(r.type) && r.direction === '支出' ? { ...r, kind: 'uncertain' } : r);
  const legacyReport = buildReport(legacyWechat, period, now), currentWechatReport = buildReport(wechat.records, period, now);
  assert.equal(legacyReport.total + legacyReport.uncertain, currentWechatReport.total + currentWechatReport.uncertain);
  passed('automatic transfer recognition only moves money from uncertain to consumption, preserving their combined amount');
  stage = 'browser';
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  summary.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  page = await context.newPage();
  await page.clock.setFixedTime(now);
  page.on('pageerror', () => summary.browserErrors++);
  page.on('request', request => { if (new URL(request.url()).origin !== origin) summary.externalRequests++; });
  await page.goto(baseUrl);
  await page.getByRole('heading', { name: '先导入第一份账单' }).waitFor();
  await nav('import'); await shot('multisource-01-import.png');
  await upload(wechatFile); await upload(alipayFile, true);
  let current = await ledger();
  assert.equal(current.records.length, original.length);
  assert.equal(current.imports.find(item => item.source === '支付宝').newCount, alipay.records.length);
  await upload(wechatFile); await upload(alipayFile, true);
  current = await ledger();
  assert.equal(current.records.length, original.length);
  assert.equal(current.conflicts.length, 0);
  assert.equal(current.imports.filter(item => item.newCount === 0).reduce((sum, item) => sum + item.duplicateCount, 0), original.length);
  await page.reload(); await page.locator('.hero-card').waitFor();
  assert.equal((await ledger()).records.length, original.length);
  passed('mixed-source import, repeated imports and refresh preserve every record without double counting');
  await nav('records'); await page.locator('[data-period="custom"]').click();
  await page.locator('#start-date').fill(period.start); await page.locator('#end-date').fill(period.end); await page.locator('[data-action="apply-custom"]').click();
  assert.equal(buildReport((await ledger()).records, period, now).total, expected.total);
  assert.equal(await page.locator('[data-record-view="counterparty"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.record-row').count(), 0, 'Default view must not render collapsed children');
  const expectedGroups = groupTransactions(original);
  assert.match(await page.locator('.list-count').innerText(), new RegExp(`${expectedGroups.length} 组`));
  summary.displayGroups = expectedGroups.length;
  await shot('grouping-01-collapsed.png');
  while (await page.locator('[data-action="more-records"]').count()) await page.locator('[data-action="more-records"]').click();
  assert.equal(await page.locator('.transaction-group').count(), expectedGroups.length);
  assert.equal(await page.locator('.record-row').count(), 0);
  const displayedNet = await page.locator('.transaction-total b').allTextContents();
  assert.equal(displayedNet.reduce((sum, value) => sum + Math.round(Number(value.replace(/[¥￥,]/g, '')) * 100), 0), expected.total);
  const largest = [...expectedGroups].sort((a, b) => b.records.length - a.records.length)[0];
  await page.locator('#search').fill(largest.name);
  const section = page.locator('.transaction-group').filter({ has: page.getByText(largest.name, { exact: true }) }).first();
  assert.equal(await section.locator('.transaction-total b').innerText(), money(largest.net));
  if (await section.locator('.transaction-summary').getAttribute('aria-expanded') === 'false') await section.locator('.transaction-summary').click();
  assert.equal(await section.locator('.record-row').count(), Math.min(20, largest.records.length));
  while (await section.locator('[data-more-group]').count()) await section.locator('[data-more-group]').click();
  assert.equal(await section.locator('.record-row').count(), largest.records.length);
  await shot('grouping-02-expanded.png');
  await section.locator('.transaction-summary').click();
  assert.equal(await section.locator('.record-row').count(), 0);
  await section.locator('.transaction-summary').click();
  assert.ok(await section.locator('.record-row').count() > 0);
  passed('default same-name grouping, expandable rows, per-group pagination, collapse and reopen retain every original record');
  await page.locator('[data-action="clear-filters"]').click();
  await page.locator('[data-record-view="category"]').click();
  assert.ok(await page.locator('.transaction-group').count() > 0);
  await page.locator('[data-record-view="none"]').click();
  assert.equal(await page.locator('.record-row').count(), Math.min(original.length, 100));
  await page.locator('[data-record-view="counterparty"]').click();
  const sourceValues = [];
  for (const source of ['', '微信', '支付宝']) {
    await nav('report'); await page.locator(`.source-picker [data-report-source="${source}"]`).click();
    const expectedSource = buildReport(original, period, now, source), utility = utilitySummary(expectedSource.all, original);
    assert.equal(await page.locator('.hero-card strong').innerText(), money(expectedSource.total));
    assert.equal(await page.locator('.utility-total strong').innerText(), money(utility.total));
    for (const [name, amount] of expected.sources) assert.equal(await page.locator(`.source-total[data-report-source="${name}"] b`).innerText(), money(amount));
    sourceValues.push(expectedSource.total);
    if (source === '') await shot('grouping-03-report.png');
    if (await page.locator('.category-bar').count()) {
      await page.locator('.category-bar').first().click();
      assert.equal(await page.locator('#source-filter').inputValue(), source);
      await page.locator('[data-record-view="none"]').click();
      const ids = await page.locator('.record-row').evaluateAll(nodes => nodes.map(node => node.dataset.record));
      assert.ok(ids.every(id => !source || original.find(r => r.id === id).source === source));
      await page.locator('[data-record-view="counterparty"]').click();
    }
    await nav('report'); await page.locator('.utility-total').click();
    assert.equal(await page.locator('#source-filter').inputValue(), source);
    assert.equal(await page.locator('#utility-filter').inputValue(), '*');
    assert.match(await page.locator('.list-count').innerText(), new RegExp(`^${utility.count} 笔`));
    if (utility.count) {
      await page.locator('.transaction-summary').first().click();
      assert.ok(await page.locator('.record-row').count() > 0);
    }
    if (source === '') await shot('grouping-04-utilities.png');
  }
  assert.equal(sourceValues[0], sourceValues[1] + sourceValues[2]);
  summary.utilityRecords = utilitySummary(original).count;
  passed('source totals add to combined consumption; source selection persists through category and utility drilldowns');
  passed('water, electricity, gas and combined bills use the same source/period/refund context as the report');
  await nav('report'); await page.locator('.source-picker [data-report-source="支付宝"]').click();
  await page.locator('[data-period="recent3"]').click();
  assert.equal(await page.locator('.hero-card strong').innerText(), money(buildReport(original, { type: 'recent3' }, now, '支付宝').total));
  assert.equal(await page.locator('.utility-total strong').innerText(), money(utilitySummary(buildReport(original, { type: 'recent3' }, now, '支付宝').all, original).total));
  await page.locator('[data-period="custom"]').click();
  await page.locator('.source-picker [data-report-source=""]').click();
  assert.equal(await page.locator('.hero-card strong').innerText(), money(expected.total));
  assert.equal((await ledger()).records.length, original.length);
  passed('source changes and period switching preserve the full ledger and restore the original combined report');
  await nav('records'); await page.locator('[data-action="clear-filters"]').click();
  await page.locator('#source-filter').selectOption('支付宝');
  assert.match(await page.locator('.list-count').innerText(), new RegExp(`^${alipay.records.length} 笔`));
  await page.locator('#source-filter').selectOption('微信');
  assert.match(await page.locator('.list-count').innerText(), new RegExp(`^${wechat.records.length} 笔`));
  if (!real) {
    await page.locator('#source-filter').selectOption('支付宝');
    await page.locator('#search').fill('虚构数据');
    assert.match(await page.locator('.list-count').innerText(), new RegExp(`^${alipay.records.length} 笔`));
  }
  await page.locator('[data-action="clear-filters"]').click();
  passed('source filters and note search isolate the relevant transactions without changing stored data');
  await nav('review');
  assert.equal(await page.locator('.group-card').count(), classificationGroups(original).length);
  await shot('multisource-02-pending.png');
  await page.locator('[data-classification-view="recognized"]').click();
  assert.ok(await page.locator('.group-card').count() > 0);
  await shot('multisource-03-recognized.png');
  passed('pending work contains only unclassified or uncertain records; recognized categories remain adjustable');

  const group = classificationGroups(original).find(g => g.records.filter(r => r.kind === 'uncertain').length >= 2);
  assert.ok(group, 'Need a multi-record uncertain counterparty');
  const uncertain = group.records.filter(r => r.kind === 'uncertain');
  // First confirm an exception, then batch only the other records for this counterparty.
  const exception = uncertain.at(-1), seed = uncertain[0];
  await open(exception);
  await page.locator('[name="nature"]').selectOption('expense'); await page.locator('[name="category"]').selectOption('人情');
  await page.getByRole('button', { name: '预览此笔修改', exact: true }).click(); await commit();
  await open(seed); await page.locator('[data-classify]').click();
  assert.equal(await page.locator('#group-mode').inputValue(), 'transfer');
  assert.equal(await page.locator('[data-group-id]:checked').count(), 1);
  assert.equal(await page.locator(`[data-group-id="${exception.id}"]`).isChecked(), false);
  await page.locator('[data-action="select-unconfirmed"]').click();
  const ids = await page.locator('[data-group-id]:checked').evaluateAll(nodes => nodes.map(node => node.dataset.groupId));
  assert.ok(ids.every(id => original.find(r => r.id === id)?.counterpartyAccount === seed.counterpartyAccount));
  await page.locator('#group-treatment').selectOption('neutral');
  await shot('multisource-04-transfer-selection.png');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  await shot('multisource-05-neutral-preview.png');
  await commit();
  current = await ledger();
  assert.ok(ids.every(id => visibleKind(current.records.find(r => r.id === id)) === 'neutral'));
  assert.equal(current.records.find(r => r.id === exception.id).category, '人情');
  await page.reload(); await page.locator('.hero-card').waitFor(); await upload(alipayFile, true);
  current = await ledger(); assert.equal(current.conflicts.length, 0);
  assert.ok(ids.every(id => visibleKind(current.records.find(r => r.id === id)) === 'neutral'));
  passed('counterparty batch neutral excludes confirmed exceptions and other accounts, survives refresh and reimport');
  await open(seed); await page.locator('[data-action="undo"]').click(); await commit();
  current = await ledger();
  assert.ok(ids.every(id => visibleKind(current.records.find(r => r.id === id)) === 'uncertain'));
  await open(seed); await page.locator('[data-classify]').click();
  await page.locator('[data-action="select-unconfirmed"]').click();
  await page.locator('#group-category').selectOption('居住');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '明确确认属于消费' }).waitFor();
  await page.locator('#group-nature').check();
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click(); await commit();
  current = await ledger();
  assert.ok(ids.every(id => current.records.find(r => r.id === id).category === '居住'));
  passed('uncertain transfers can be classified together only after explicit consumption confirmation');
  await open(seed); await page.locator('[data-action="undo"]').click(); await commit();
  await open(exception); await page.locator('[data-action="undo"]').click(); await commit();
  current = await ledger();
  assert.equal(buildReport(current.records, period, now).total, expected.total);
  assert.ok(current.records.every(r => { const o = original.find(x => x.id === r.id); return o && r.amountCents === o.amountCents && r.time === o.time && JSON.stringify(r.raw) === JSON.stringify(o.raw); }));
  passed('all simulated edits are undone with original amounts, timestamps, raw rows and report total intact');
  if (!real) {
    const rent = original.find(r => r.txId === 'QA-RENT');
    await open(rent);
    assert.match(await page.getByRole('dialog').innerText(), /账单备注/);
    assert.match(await page.getByRole('dialog').innerText(), /来源分类/);
    await shot('multisource-06-details.png');
    await page.locator('[data-action="close-modal"]').click();
    await nav('report');
    const layouts = [];
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      const size = await page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth }));
      assert.equal(size.width, size.documentWidth); layouts.push(size);
    }
    summary.layouts = layouts;
    passed('fictional Alipay source details and 320/390/768/1440 report layouts');
  } else {
    stage = 'private-files';
    for (const file of [wechatFile, alipayFile]) {
      const bytes = await readFile(file);
      for (const path of ['/' + encodeURIComponent(basename(file)), '/public/' + encodeURIComponent(basename(file)), '/@fs/' + file.replaceAll('\\', '/')]) {
        const response = await page.request.get(origin + path);
        assert.equal((await response.body()).equals(bytes), false, 'Private file must not be served');
      }
    }
    const assets = await readdir(new URL('../dist/', import.meta.url), { recursive: true });
    assert.deepEqual(assets.filter(path => /\.(?:csv|xls|xlsx)$/i.test(path)), ['demo-wechat.xlsx']);
    passed('private source exports are not served by Vite and production contains only the fictional demo');
  }
  assert.equal(summary.browserErrors, 0); assert.equal(summary.externalRequests, 0);
  passed('no browser script errors or external network requests');
  summary.passed = summary.checks.length;
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  summary.failedStage = stage;
  // Real errors may include private selectors; never persist those messages.
  if (!real) { summary.error = error.message; if (page) await shot('multisource-failure.png'); }
  console.error(JSON.stringify({ failedStage: stage, completedChecks: summary.checks.length, realFileInput: real }));
  if (!real) console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  const output = real && process.argv[4] ? process.argv[4] : fileURLToPath(new URL(real ? 'real-multisource-results.json' : 'fictional-multisource-results.json', outputDir));
  await writeFile(output, JSON.stringify(summary, null, 2));
}
