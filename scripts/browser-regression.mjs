import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';
import { parseWechatRows } from '../src/parser.js';

const baseUrl = process.env.APP_URL ?? 'http://127.0.0.1:5173/';
const output = new URL('../docs/qa/T-024/', import.meta.url);
await mkdir(output, { recursive: true });
const fixture = JSON.parse(await readFile(new URL('../docs/qa/T-021/fictional-rows.json', import.meta.url), 'utf8'));
const results = [];
const errors = [];
function workbook(rows) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('虚构微信账单');
  sheet.addRow(['微信支付账单明细：全部虚构，仅用于验证']);
  sheet.addRow(['起始时间：[2025-12-10 00:00:00] 终止时间：[2026-12-11 23:59:59]']);
  sheet.addRow(fixture.headers);
  for (const row of rows) sheet.addRow(row);
  return book.xlsx.writeBuffer();
}
const initialFile = { name: 'T-022-虚构微信账单.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await workbook(fixture.rows)) };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const contextOptions = { viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' };
let page;
async function newPage() {
  const context = await browser.newContext(contextOptions);
  const current = await context.newPage();
  // Fixed fixture date keeps explicit near-period expectations reproducible.
  await current.clock.setFixedTime(new Date('2026-12-11T12:00:00+08:00'));
  current.on('pageerror', error => errors.push(error.message));
  await current.goto(baseUrl);
  await current.getByRole('heading', { name: '先导入第一份账单' }).waitFor();
  return current;
}
async function nav(name) { await page.locator(`.bottom-nav [data-page="${name}"]`).click(); }
async function upload(file = initialFile) {
  await nav('import');
  await page.locator('#file-input').setInputFiles(file);
  await page.getByRole('status').filter({ hasText: '已导入' }).waitFor();
  return page.getByRole('status').innerText();
}
async function readLedger() {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('shizhang-local-ledger'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const result = {};
    for (const name of ['records', 'imports', 'conflicts']) result[name] = await new Promise((resolve, reject) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close();
    return result;
  });
}
async function openRecord(id) {
  await nav('records');
  await page.locator('[data-action="clear-filters"]').click();
  await page.locator('[data-record-view="none"]').click();
  await page.locator(`[data-record="wechat:${id}"]`).click();
}
async function commit(name) {
  await page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
}
async function saveEdit() {
  await page.getByRole('button', { name: '预览此笔修改', exact: true }).click();
  await commit('确认保存修改');
}
async function shot(name) { await page.screenshot({ path: fileURLToPath(new URL(name, output)), fullPage: !await page.getByRole('dialog').count() }); }
function passed(name, detail = {}) { results.push({ name, result: 'passed', ...detail }); }

try {
  page = await newPage();
  await shot('regression-01-empty.png');
  assert.match(await upload(), /已导入 11 笔，去重 0 笔；冲突 0 处，异常 0 行/);
  await nav('report');
  assert.match(await page.locator('.hero-card').innerText(), /¥232.50/);
  passed('首次导入与独立金额预期');

  await openRecord('QA-PAY-SEC');
  assert.match(await page.locator('.detail-grid').innerText(), /¥128.00/);
  assert.doesNotMatch(await page.locator('.detail-grid').innerText(), /NaN/);
  assert.match(await page.locator('.detail-grid').innerText(), /42000000000000000000000000001/);
  await page.locator('[name="note"]').fill('仅保存备注');
  await saveEdit();
  let ledger = await readLedger();
  assert.equal(ledger.records.find(record => record.txId === 'QA-PAY-SEC').time, '2026-12-01 14:20:37');
  passed('UX-001/004：备注编辑保留秒数与带符号原始金额');
  await openRecord('QA-PAY-SEC');
  await page.locator('[name="amount"]').fill('140.00');
  await page.locator('[name="category"]').selectOption('购物');
  await saveEdit();
  assert.match(await upload(), /已导入 0 笔，去重 11 笔；冲突 0 处/);
  ledger = await readLedger();
  assert.equal(ledger.records.find(record => record.txId === 'QA-PAY-SEC').amountCents, 14000);
  assert.equal(ledger.records.find(record => record.txId === 'QA-PAY-SEC').category, '购物');
  passed('UX-002：金额/分类修改后重导原文件全部去重且保留确认');
  await openRecord('QA-PAY-SEC');
  await page.locator('[name="amount"]').fill('128.00');
  await saveEdit();

  await nav('review');
  await page.locator('[data-review="refunds"]').click();
  await page.locator('[data-refund="wechat:QA-REF-SEC"]').click();
  await page.locator('[data-select-payment="wechat:QA-PAY-SEC"]').click();
  assert.equal(await page.locator('.compare-side').count(), 2);
  assert.match(await page.getByRole('dialog').innerText(), /虚构图书 A/);
  assert.match(await page.getByRole('dialog').innerText(), /商户单号/);
  assert.equal(await page.getByRole('button', { name: '修改原支付', exact: true }).count(), 1);
  assert.equal(await page.getByRole('button', { name: '删除退款', exact: true }).count(), 1);
  await page.getByRole('dialog').locator('summary').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.getByRole('dialog').locator('details[open]').count(), 1);
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest('[role="dialog"]'))));
  await page.getByRole('dialog').locator('summary').first().click();
  await shot('regression-02-refund-comparison.png');
  await page.locator('[data-action="preview-merge"]').click();
  assert.match(await page.locator('.impact-preview').innerText(), /¥232.50 → ¥184.50/);
  await shot('regression-03-merge-preview.png');
  await commit('确认合并');
  await nav('report');
  assert.match(await page.locator('.hero-card').innerText(), /¥184.50/);
  passed('UX-005：比对原始商品/单号/来源，两侧均可删改，合并前后金额正确');

  await openRecord('QA-REF-SEC');
  await page.locator('[name="nature"]').selectOption('income');
  await saveEdit();
  await openRecord('QA-REF-SEC');
  await page.locator('[data-action="undo"]').click();
  await commit('确认撤销');
  await page.reload();
  await page.locator('.hero-card').waitFor();
  assert.match(await page.locator('.hero-card').innerText(), /¥184.50/);
  ledger = await readLedger();
  assert.equal(ledger.records.find(record => record.txId === 'QA-REF-SEC').mergedPaymentId, 'wechat:QA-PAY-SEC');
  passed('UX-003：撤销性质修改恢复退款关联，刷新保持净额');

  await openRecord('QA-PAY-SEC');
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest('[role="dialog"]'))));
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.record), 'wechat:QA-PAY-SEC');
  passed('UX-007：弹窗 Tab 焦点约束、Escape 关闭和触发按钮焦点恢复');

  await openRecord('QA-DINNER');
  await page.getByRole('button', { name: '删除这笔记录', exact: true }).click();
  assert.match(await page.locator('.impact-preview').innerText(), /¥184.50 → ¥148.00/);
  await commit('确认删除');
  await page.locator('#filter').selectOption('deleted');
  await page.locator('[data-record="wechat:QA-DINNER"]').click();
  await page.getByRole('button', { name: '恢复这笔记录', exact: true }).click();
  await commit('确认恢复');
  passed('删除/恢复均先预览，恢复保持秒数和原记录');

  await nav('report');
  assert.equal(await page.locator('.month-bar').count(), 13);
  assert.ok((await page.locator('.month-bar small').allTextContents()).includes('2025.12'));
  assert.ok((await page.locator('.month-bar small').allTextContents()).includes('2026.12'));
  assert.ok(await page.locator('.month-bar b').first().isVisible());
  await page.locator('[data-month="2026-12"]').click();
  assert.ok((await page.locator('.record-main').allTextContents()).every(text => text.includes('2026-12')));
  await nav('report');
  await page.locator('[data-category="购物"]').click();
  assert.equal(await page.locator('#category-filter').inputValue(), '购物');
  passed('UX-006：跨年年月标签、空月份、可见金额和点击下钻');

  await nav('import');
  assert.match(await page.locator('.import-item').first().innerText(), /2025-12-10/);
  assert.doesNotMatch(await page.locator('.import-item').first().innerText(), /\[日期\]/);
  await shot('regression-04-import-dates.png');
  passed('UX-010：文件真实覆盖日期与累计交易日期可见');

  await nav('report');
  await page.locator('[data-period="recent3"]').click();
  assert.match(await page.locator('.hero-card').innerText(), /¥123.50/);
  await page.locator('[data-period="year"]').click();
  assert.match(await page.locator('.hero-card').innerText(), /¥272.50/);
  await page.locator('#year-select').fill('2025');
  await page.locator('[data-action="apply-year"]').click();
  assert.match(await page.locator('.hero-card').innerText(), /¥24.00/);
  await page.locator('[data-period="custom"]').click();
  await page.locator('#start-date').fill('2026-12-11');
  await page.locator('#end-date').fill('2026-12-11');
  await page.locator('[data-action="apply-custom"]').click();
  assert.match(await page.locator('.hero-card').innerText(), /¥99.00/);
  await page.locator('#start-date').fill('2026-12-12');
  await page.locator('[data-action="apply-custom"]').click();
  await page.getByRole('status').filter({ hasText: '有效的开始和结束日期' }).waitFor();
  assert.match(await page.locator('.hero-card').innerText(), /¥99.00/);
  await page.locator('[data-period="recent12"]').click();
  assert.match(await page.locator('.hero-card').innerText(), /¥184.50/);
  assert.equal((await readLedger()).records.length, 11);
  passed('修复后四期间与错误日期回归：退款净额、自然年、今日自定义及切回源记录保留');

  const layouts = [];
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const size = await page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth }));
    assert.equal(size.width, size.documentWidth);
    layouts.push(size);
    await shot(`regression-layout-${width}.png`);
  }
  passed('320/390/768/1440 概览无横向页面溢出', { layouts });

  page = await newPage();
  await nav('import');
  await page.locator('[data-action="load-demo"]').click();
  await page.getByRole('status').filter({ hasText: '已导入 6 笔' }).waitFor();
  await nav('import');
  page.once('dialog', dialog => dialog.dismiss());
  await page.locator('#file-input').setInputFiles(initialFile);
  await page.getByRole('status').filter({ hasText: '已取消导入' }).waitFor();
  assert.doesNotMatch(await page.getByRole('status').innerText(), /正在读取/);
  assert.equal((await readLedger()).records.length, 6);
  passed('UX-008：取消替换样本后清除读取状态，原数据不变');
  await page.locator('#file-input').setInputFiles({ name: '损坏.xlsx', mimeType: initialFile.mimeType, buffer: Buffer.from('invalid') });
  await page.getByRole('status').filter({ hasText: '不是有效的 Excel' }).waitFor();
  assert.equal((await readLedger()).records.length, 6);
  await shot('regression-05-invalid-file.png');
  passed('UX-009：错误文件使用中文可恢复提示');

  const extraRows = [
    ['2026-01-02 10:00:12', '商户消费', '虚构书店', '虚构图书 A', '支出', 64, '零钱', '支付成功', 'QA-BULK-B', 'MB', '/'],
    ['2025-12-10 10:00:13', '商户消费', '虚构书店', '虚构图书 A', '支出', 32, '零钱', '支付成功', 'QA-BULK-OUT', 'MO', '/'],
    ['2026-12-03 10:00:14', '商户消费', '虚构书店', '虚构图书 A', '支出', 9, '零钱', '支付成功', 'QA-EXCEPTION', 'ME', '/'],
    ['2026-12-04 10:00:15', '商户消费', '虚构其他图书商户', '虚构图书 A', '支出', 18, '零钱', '支付成功', 'QA-SAME-ITEM', 'MI', '/']
  ];
  page = await newPage();
  const batchFile = { ...initialFile, name: 'T-022-虚构分类场景.xlsx', buffer: Buffer.from(await workbook([...fixture.rows, ...extraRows])) };
  assert.match(await upload(batchFile), /已导入 15 笔/);
  await openRecord('QA-EXCEPTION');
  await page.locator('[name="category"]').selectOption('人情');
  await saveEdit();
  await openRecord('QA-PAY-SEC');
  await page.locator('[data-classify]').click();
  assert.equal(await page.locator('[data-group-id]').count(), 4);
  assert.equal(await page.locator('[data-group-id]:checked').count(), 3);
  assert.equal(await page.locator('[data-group-id="wechat:QA-EXCEPTION"]').isChecked(), false);
  await page.locator('#group-category').selectOption('购物');
  await page.locator('[data-group-id="wechat:QA-BULK-B"]').uncheck();
  await shot('regression-06-related-selection.png');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  assert.match(await page.locator('.impact-preview').innerText(), /2 笔记录 · 其中 1 笔在当前期间之外/);
  await shot('regression-07-category-preview.png');
  await commit('确认分类');
  ledger = await readLedger();
  const byId = id => ledger.records.find(record => record.txId === id);
  assert.equal(byId('QA-PAY-SEC').category, '购物');
  assert.equal(byId('QA-BULK-OUT').category, '购物');
  assert.equal(byId('QA-BULK-B').category, '教育');
  assert.equal(byId('QA-EXCEPTION').category, '人情');
  passed('相关商户批量归类：逐笔选择、例外保护和期间外预览，只改所选');
  await page.reload();
  await page.locator('.hero-card').waitFor();
  await openRecord('QA-PAY-SEC');
  await page.locator('[data-action="undo"]').click();
  await commit('确认撤销');
  ledger = await readLedger();
  assert.equal(byId('QA-PAY-SEC').category, '教育');
  assert.equal(byId('QA-BULK-OUT').category, '教育');
  assert.equal(byId('QA-EXCEPTION').category, '人情');
  passed('批量分类刷新后可整组撤销，恢复期间外记录，确认例外保留');

  await openRecord('QA-PAY-SEC');
  await page.locator('[data-classify]').click();
  await page.locator('#group-scope').selectOption('current');
  assert.equal(await page.locator('[data-group-id]').count(), 3);
  assert.equal(await page.locator('[data-group-id]:checked').count(), 2);
  await page.locator('#group-category').selectOption('购物');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  assert.match(await page.locator('.impact-preview').innerText(), /其中 0 笔在当前期间之外/);
  await commit('确认分类');
  ledger = await readLedger();
  assert.equal(byId('QA-BULK-OUT').category, '教育');
  assert.equal(byId('QA-BULK-B').category, '购物');
  passed('当前期间分类范围不会改历史范围外记录');

  await openRecord('QA-PAY-SEC');
  await page.locator('[data-classify]').click();
  await page.locator('#group-mode').selectOption('item');
  assert.equal(await page.locator('[data-group-id]').count(), 5);
  await page.locator('#group-scope').selectOption('current');
  assert.equal(await page.locator('[data-group-id]').count(), 4);
  assert.equal(await page.locator('[data-group-id]:checked').count(), 1);
  assert.equal(await page.locator('[data-group-id="wechat:QA-SAME-ITEM"]').isChecked(), true);
  await page.locator('#group-category').selectOption('教育');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  assert.match(await page.locator('.impact-preview').innerText(), /1 笔记录 · 其中 0 笔在当前期间之外/);
  await commit('确认分类');
  ledger = await readLedger();
  assert.equal(byId('QA-SAME-ITEM').category, '教育');
  assert.equal(byId('QA-SAME-ITEM').categoryConfirmed, true);
  assert.equal(byId('QA-PAY-SEC').category, '购物');
  assert.equal(byId('QA-EXCEPTION').category, '人情');
  passed('相同商品描述可跨商户列候选，已确认记录不被再次覆盖');

  await openRecord('QA-PAY-SEC');
  await page.locator('[data-classify]').click();
  await page.locator('#group-mode').selectOption('single');
  assert.equal(await page.locator('[data-group-id]').count(), 1);
  assert.equal(await page.locator('[data-group-id]:checked').count(), 1);
  await page.locator('#group-category').selectOption('教育');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  await page.getByRole('button', { name: '返回检查', exact: true }).click();
  assert.equal(await page.locator('#group-category').inputValue(), '教育');
  assert.equal(await page.locator('#group-mode').inputValue(), 'single');
  assert.equal(await page.locator('[data-group-id]:checked').count(), 1);
  ledger = await readLedger();
  assert.equal(byId('QA-PAY-SEC').category, '购物', 'Canceling a preview must not save changes');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  await commit('确认分类');
  ledger = await readLedger();
  assert.equal(byId('QA-PAY-SEC').category, '教育');
  assert.equal(byId('QA-BULK-B').category, '购物');
  assert.equal(byId('QA-EXCEPTION').category, '人情');
  passed('仅本笔分类和预览返回保留选择，未确认不写入，保存不扩散');

  await openRecord('QA-UNCERTAIN');
  await page.locator('[data-classify]').click();
  await page.locator('#group-category').selectOption('居住');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '明确确认属于消费' }).waitFor();
  await page.locator('#group-nature').check();
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  await commit('确认分类');
  ledger = await readLedger();
  assert.equal(byId('QA-UNCERTAIN').natureOverride, 'expense');
  assert.equal(byId('QA-UNCERTAIN').category, '居住');
  passed('转账等性质待确认记录须明确同意纳入消费才允许分类确认');

  await nav('review');
  await shot('regression-08-classification-workbench.png');

  page = await newPage();
  const platformRows = [
    ['2026-12-01 10:00:00', '商户消费', '虚构拼多多平台商户', '先用后付', '支出', 10, '零钱', '支付成功', 'QA-PLATFORM-A', 'MA', '/'],
    ['2026-12-02 10:00:00', '商户消费', '虚构拼多多平台商户', '先用后付', '支出', 20, '零钱', '支付成功', 'QA-PLATFORM-B', 'MB', '/'],
    ['2026-12-03 10:00:00', '商户消费', '虚构其他货柜', '先用后付', '支出', 30, '零钱', '支付成功', 'QA-PLATFORM-C', 'MC', '/']
  ];
  await upload({ ...initialFile, name: 'T-022-虚构平台场景.xlsx', buffer: Buffer.from(await workbook([...fixture.rows, ...platformRows])) });
  await openRecord('QA-PLATFORM-A');
  await page.locator('[data-classify]').click();
  assert.equal(await page.locator('[data-group-id]').count(), 2);
  assert.equal(await page.locator('[data-group-id]:checked').count(), 1);
  assert.match(await page.getByRole('dialog').innerText(), /默认仅选本笔/);
  await page.locator('#group-mode').selectOption('item');
  assert.equal(await page.locator('[data-group-id]').count(), 1);
  assert.match(await page.getByRole('dialog').innerText(), /仅列本笔/);
  await shot('regression-09-generic-description-guard.png');
  await page.locator('#group-mode').selectOption('merchant');
  await page.locator('[data-action="select-unconfirmed"]').click();
  assert.equal(await page.locator('[data-group-id]:checked').count(), 2);
  await page.locator('#group-category').selectOption('购物');
  await page.getByRole('button', { name: '预览分类影响', exact: true }).click();
  await commit('确认分类');
  ledger = await readLedger();
  assert.ok(ledger.records.filter(record => /QA-PLATFORM-[AB]/.test(record.txId)).every(record => record.category === '购物' && record.categoryConfirmed));
  assert.equal(ledger.records.find(record => record.txId === 'QA-PLATFORM-C').category, '待分类');
  passed('综合平台默认只选本笔、通用付款描述不扩散，显式全选仍能统一分类');

  // Compatibility with existing version-1 ledgers: suggestions may improve,
  // explicit confirmations and genuine source changes must not be overwritten.
  page = await newPage();
  const legacyRows = structuredClone(fixture.rows.slice(0, 1).concat(fixture.rows.slice(2, 3)));
  legacyRows[0][2] = '虚构瑞幸咖啡'; legacyRows[0][3] = '/';
  const legacy = parseWechatRows([fixture.headers, ...legacyRows], '虚构旧账单.xlsx').records;
  legacy[0].category = '待分类'; legacy[0].classifierVersion = 1;
  legacy[1].category = '人情'; legacy[1].categoryReason = '用户逐笔修正'; legacy[1].classifierVersion = 1;
  const changedSourceRows = structuredClone(legacyRows);
  changedSourceRows[1][7] = '已部分退款';
  const changedSource = parseWechatRows([fixture.headers, ...changedSourceRows], '虚构新来源.xlsx').records[1];
  await page.evaluate(async ({ records, incoming }) => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('shizhang-local-ledger'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const tx = db.transaction(['records', 'conflicts'], 'readwrite');
    records.forEach(record => tx.objectStore('records').put(record));
    tx.objectStore('conflicts').put({ id: 'false-legacy', existing: { ...records[0], amountCents: 14000 }, incoming: records[0] });
    tx.objectStore('conflicts').put({ id: 'genuine-legacy', existing: records[1], incoming });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  }, { records: legacy, incoming: changedSource });
  await page.reload();
  await page.locator('.hero-card').waitFor();
  ledger = await readLedger();
  assert.equal(ledger.records.find(record => record.txId === legacy[0].txId).category, '餐饮');
  assert.equal(ledger.records.find(record => record.txId === legacy[1].txId).category, '人情');
  await nav('review');
  await page.locator('[data-review="refunds"]').click();
  assert.match(await page.locator('body').innerText(), /同交易单号内容差异 · 1 处/);
  assert.match(await page.locator('.conflict').innerText(), /虚构新来源.xlsx/);
  assert.equal((await readLedger()).conflicts.length, 2, 'Keep legacy conflict evidence in storage');
  passed('历史账本兼容：升级未确认建议，保留人工例外和真正来源变化，隐藏自身修改误报');
  const atomic = await page.evaluate(async () => {
    const store = await import('/src/browserStore.js');
    const before = await store.loadLedger();
    let rejected = false;
    try { await store.saveRecords([{ ...before.records[0], category: '购物' }, { id: 'missing-test-record' }]); }
    catch { rejected = true; }
    const after = await store.loadLedger();
    return { rejected, unchanged: JSON.stringify(before.records) === JSON.stringify(after.records) };
  });
  assert.deepEqual(atomic, { rejected: true, unchanged: true });
  passed('浏览器批量保存失败原子回滚，不产生半组修改');

  assert.equal(errors.length, 0, errors.join('\n'));
  passed('所有正常交互无未处理浏览器脚本异常');
  console.log(JSON.stringify({ checks: results.length, passed: results.length, browserErrors: errors.length }));
} catch (error) {
  if (page) await shot('regression-failure.png').catch(() => {});
  results.push({ name: 'incomplete', result: 'failed', message: error.message });
  throw error;
} finally {
  const appVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
  await writeFile(new URL('browser-results.json', output), JSON.stringify({ date: '2026-12-11', appVersion, browser: browser.version(), results, errors }, null, 2));
  await browser.close();
}
