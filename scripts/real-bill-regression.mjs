// Use an explicit local file only. No real rows, screenshots, paths or amounts
// are written to the project; output is restricted to counts and boolean gates.
import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import readXlsxFile from 'read-excel-file/node';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';
import { parseWechatRows, WECHAT_HEADERS } from '../src/parser.js';
import { money } from '../src/domain.js';
import { isBroadMerchant, relatedRecords, canMatchDescription } from '../src/classification.js';

const file = process.argv[2];
const output = process.argv[3];
if (!file) throw new Error('用法：node scripts/real-bill-regression.mjs <本机真实账单.xlsx> [匿名结果.json]');
const summary = { realFileInput: true, executedAt: new Date().toISOString(), node: process.version, dataWritten: 'anonymous counts and boolean gates only', checks: [], browserErrors: 0, externalRequests: 0 };
let stage = 'parse';
let browser;
const passed = (name, details = {}) => summary.checks.push({ name, passed: true, ...details });
try {
  summary.appVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
  const sheets = await readXlsxFile(file, { getSheets: true });
  let parsed;
  for (const sheet of sheets) {
    try { parsed = parseWechatRows(sheet.data, basename(file)); break; }
    catch (error) { if (!error.message.startsWith('未找到微信')) throw error; }
  }
  assert.ok(parsed?.records.length > 0, 'No supported rows');
  assert.ok(parsed.problems.length === 0, 'Unexpected invalid rows');
  const original = parsed.records;
  const byId = new Map(original.map(record => [record.id, record]));
  const expense = original.filter(record => record.kind === 'expense');
  summary.records = original.length;
  summary.uniqueIds = byId.size;
  summary.invalidRows = parsed.problems.length;
  summary.expenseRecords = expense.length;
  assert.ok(byId.size === original.length, 'Unexpected duplicate source IDs');
  passed('real source parsed without invalid rows');

  stage = 'independent-input-check';
  const independentBook = new ExcelJS.Workbook();
  await independentBook.xlsx.readFile(file);
  const independent = new Map();
  for (const sheet of independentBook.worksheets) {
    let header = 0;
    sheet.eachRow((row, index) => { if (WECHAT_HEADERS.every((name, col) => String(row.getCell(col + 1).value ?? '').trim() === name)) header = index; });
    if (!header) continue;
    for (let index = header + 1; index <= sheet.rowCount; index++) {
      const row = sheet.getRow(index);
      const id = row.getCell(9).value;
      if (id === null || id === undefined) continue;
      assert.ok(typeof id === 'string', 'Identifier source cells require string precision');
      const value = String(row.getCell(6).value).replace(/[¥￥,\s]/g, '');
      assert.ok(/^\d+(?:\.\d{1,2})?$/.test(value), 'Independent amount format check');
      const [whole, fraction = ''] = value.split('.');
      const amount = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
      independent.set(id.trim(), amount);
    }
    break;
  }
  assert.ok(independent.size === original.length && original.every(record => independent.get(record.txId) === BigInt(record.amountCents)), 'Independent reader disagrees on IDs or cents');
  passed('independent Excel reader confirms string identifiers and exact integer-cent amounts');

  stage = 'browser-import';
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  summary.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  const baseUrl = process.env.APP_URL ?? 'http://127.0.0.1:5173/';
  const origin = new URL(baseUrl).origin;
  page.on('pageerror', () => { summary.browserErrors++; });
  page.on('request', request => { if (new URL(request.url()).origin !== origin) summary.externalRequests++; });
  await page.goto(baseUrl);
  await page.getByRole('heading', { name: '先导入第一份账单' }).waitFor();
  async function nav(name) { await page.locator(`.bottom-nav [data-page="${name}"]`).click(); }
  async function upload() {
    await nav('import');
    await page.locator('#file-input').setInputFiles(file);
    await page.getByRole('status').filter({ hasText: '已导入' }).waitFor();
    const text = await page.getByRole('status').innerText();
    const match = text.match(/已导入 (\d+) 笔，去重 (\d+) 笔；冲突 (\d+) 处，异常 (\d+) 行/);
    assert.ok(Boolean(match), 'Missing import counts');
    return { added: Number(match[1]), duplicate: Number(match[2]), conflict: Number(match[3]), invalid: Number(match[4]) };
  }
  async function ledger() {
    return page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => { const r = indexedDB.open('shizhang-local-ledger'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      const result = {};
      for (const name of ['records', 'conflicts']) result[name] = await new Promise((resolve, reject) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      db.close();
      return result;
    });
  }
  async function open(record) {
    await nav('records');
    await page.locator('[data-action="clear-filters"]').click();
    await page.locator('#search').fill(record.txId);
    const escaped = await page.evaluate(value => CSS.escape(value), record.id);
    await page.locator(`[data-record="${escaped}"]`).click();
  }
  async function commit(label) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }
  function sourceFieldsUnchanged(current) {
    return current.every(record => {
      const source = byId.get(record.id);
      return source && record.time === source.time && record.amountCents === source.amountCents && record.txId === source.txId && record.merchantId === source.merchantId && JSON.stringify(record.raw) === JSON.stringify(source.raw);
    });
  }
  const first = await upload();
  assert.ok(first.added === original.length && first.duplicate === 0 && first.conflict === 0 && first.invalid === 0, 'First import counts differ');
  let saved = await ledger();
  assert.ok(saved.records.length === original.length && sourceFieldsUnchanged(saved.records), 'Source IDs, cents, time or raw values differ');
  summary.first = first;
  passed('initial source fields and long identifiers retained exactly');

  const dates = original.map(record => record.time.slice(0, 10)).sort();
  await page.locator('[data-period="custom"]').click();
  await page.locator('#start-date').fill(dates[0]);
  await page.locator('#end-date').fill(dates.at(-1));
  await page.locator('[data-action="apply-custom"]').click();
  const gross = expense.reduce((sum, record) => sum + record.amountCents, 0);
  assert.ok(await page.locator('.hero-card strong').innerText() === money(gross), 'Grand total differs from independent integer-cent sum');
  passed('report total equals independent source expense sum');

  stage = 'seconds-note-reimport';
  const noteRecord = expense.find(record => !record.time.endsWith(':00')) ?? expense[0];
  await open(noteRecord);
  await page.locator('[name="note"]').fill('隔离回归：仅备注');
  await page.getByRole('button', { name: '预览此笔修改', exact: true }).click();
  await commit('确认保存修改');
  saved = await ledger();
  assert.ok(sourceFieldsUnchanged(saved.records), 'Note edit changed source values');
  const again = await upload();
  assert.ok(again.added === 0 && again.duplicate === original.length && again.conflict === 0 && again.invalid === 0, 'Reimport produced changes');
  summary.reimport = again;
  await open(noteRecord);
  await page.locator('[data-action="undo"]').click();
  await commit('确认撤销');
  passed('note edit, exact seconds, reimport and undo retained source');

  stage = 'real-group-confirmation';
  const candidates = expense.filter(record => !isBroadMerchant(record) && record.category !== '待分类')
    .map(record => relatedRecords(original, record).filter(item => item.kind === 'expense'))
    .filter(group => group.length >= 3).sort((a, b) => b.length - a.length);
  assert.ok(candidates.length > 0, 'Need a multi-record real merchant for confirmation verification');
  const group = candidates[0];
  const [exception, seed, excluded] = group;
  const exceptionCategory = '其他已知消费';
  const target = seed.category === '购物' ? '日用' : '购物';
  await open(exception);
  await page.locator('[name="category"]').selectOption(exceptionCategory);
  await page.getByRole('button', { name: '预览此笔修改', exact: true }).click();
  await commit('确认保存修改');
  const beforeGroup = await ledger();
  await open(seed);
  await page.locator('[data-classify]').click();
  const exceptionId = await page.evaluate(value => CSS.escape(value), exception.id);
  const excludedId = await page.evaluate(value => CSS.escape(value), excluded.id);
  assert.ok(!await page.locator(`[data-group-id="${exceptionId}"]`).isChecked(), 'Confirmed exception selected by default');
  await page.locator(`[data-group-id="${excludedId}"]`).uncheck();
  const selected = await page.locator('[data-group-id]:checked').evaluateAll(items => items.map(item => item.dataset.groupId));
  assert.ok(selected.length > 0, 'No related rows selected');
  await page.locator('#group-category').selectOption(target);
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  assert.ok(await page.locator('.impact-preview').isVisible(), 'Missing group preview');
  await commit('确认分类');
  saved = await ledger();
  const selectedIds = new Set(selected);
  assert.ok(saved.records.filter(record => selectedIds.has(record.id)).every(record => record.category === target && record.categoryConfirmed), 'Selected rows not confirmed together');
  assert.ok(saved.records.filter(record => !selectedIds.has(record.id)).every(record => JSON.stringify(record) === JSON.stringify(beforeGroup.records.find(item => item.id === record.id))), 'Unselected record changed');
  assert.ok(sourceFieldsUnchanged(saved.records), 'Classification altered source fields');
  passed('real related rows confirmed together with an explicit exception and unselected row', { relatedRecords: group.length, selectedRecords: selected.length });

  stage = 'reload-reimport-group-undo';
  await page.reload();
  await page.locator('.hero-card').waitFor();
  const afterGroupImport = await upload();
  assert.ok(afterGroupImport.duplicate === original.length && afterGroupImport.added === 0 && afterGroupImport.conflict === 0, 'Group confirmation affected deduplication');
  saved = await ledger();
  assert.ok(saved.records.filter(record => selectedIds.has(record.id)).every(record => record.category === target && record.categoryConfirmed), 'Group confirmation lost after reload or import');
  await open(seed);
  await page.locator('[data-action="undo"]').click();
  await commit('确认撤销');
  saved = await ledger();
  assert.ok(saved.records.filter(record => selectedIds.has(record.id)).every(record => {
    const before = beforeGroup.records.find(item => item.id === record.id);
    return record.category === before.category && Boolean(record.categoryConfirmed) === Boolean(before.categoryConfirmed);
  }), 'Group undo did not restore classifications');
  assert.ok(saved.records.find(record => record.id === exception.id).category === exceptionCategory, 'Group undo overwrote exception');
  await open(exception);
  await page.locator('[data-action="undo"]').click();
  await commit('确认撤销');
  saved = await ledger();
  assert.ok(saved.records.every(record => record.category === byId.get(record.id).category) && sourceFieldsUnchanged(saved.records), 'Final records differ from original categories or values');
  passed('group confirmation survives reload/reimport and whole-group undo restores source categorization');

  stage = 'generic-description-guard';
  const broadSeed = expense.find(record => isBroadMerchant(record) && !canMatchDescription(record.item) && relatedRecords(original, record).length > 1);
  assert.ok(Boolean(broadSeed), 'Need real generic-platform group for guard verification');
  await open(broadSeed);
  await page.locator('[data-classify]').click();
  const broadCount = await page.locator('[data-group-id]').count();
  assert.ok(broadCount > 1 && await page.locator('[data-group-id]:checked').count() === 1, 'Broad merchant must not default select entire group');
  assert.ok((await page.getByRole('dialog').innerText()).includes('默认仅选本笔'), 'Missing platform selection explanation');
  await page.locator('#group-mode').selectOption('item');
  assert.ok(await page.locator('[data-group-id]').count() === 1, 'Payment-only description spread across unrelated merchants');
  assert.ok((await page.getByRole('dialog').innerText()).includes('仅列本笔'), 'Missing generic description explanation');
  passed('real payment-only descriptions do not spread; broad merchant default is single selection', { merchantCandidates: broadCount });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await nav('report');
  await page.locator('[data-period="custom"]').click();
  await page.locator('#start-date').fill(dates[0]);
  await page.locator('#end-date').fill(dates.at(-1));
  await page.locator('[data-action="apply-custom"]').click();
  assert.ok(await page.locator('.hero-card strong').innerText() === money(gross), 'Total changed after classification cycle');
  assert.ok(summary.browserErrors === 0 && summary.externalRequests === 0, 'Browser error or non-local request');
  passed('final amount invariant, zero browser errors and local-only requests');
  summary.passed = true;
} catch {
  summary.passed = false;
  summary.failedStage = stage;
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (output) await writeFile(output, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}
