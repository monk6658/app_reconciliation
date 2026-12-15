import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';
import { WECHAT_HEADERS } from '../src/parser.js';

const baseUrl = process.env.PREVIEW_URL ?? 'http://127.0.0.1:5174/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const result = { appVersion: JSON.parse(await readFile(new URL('../package.json', import.meta.url))).version, productionBundle: true, fictionalInput: true, errors: 0, externalRequests: 0, checks: [] };
const pass = name => result.checks.push({ name, passed: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage(); await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+08:00'));
  page.on('pageerror', () => result.errors++);
  page.on('request', request => { if (new URL(request.url()).origin !== new URL(baseUrl).origin) result.externalRequests++; });
  const row = (id, amount, who, item, patch = {}) => { const values = ['2026-12-01 12:13:14', '商户消费', who, item, '支出', amount, '零钱', '支付成功', id, `M-${id}`, '/']; Object.entries(patch).forEach(([key, value]) => values[Number(key)] = value); return values; };
  const workbook = new ExcelJS.Workbook(); workbook.addWorksheet('虚构构建回归').addRows([WECHAT_HEADERS,
    row('P-FAMILY', '1000', '虚构家人', '节日赠予', { 1: '转账', 7: '已全额退款' }),
    row('P-FOOD', '12.30', '虚构餐厅', '午餐'), row('P-SHOP', '20', '虚构数码商户', '耳机'), row('P-WATER', '30', '虚构供水', '水费')]);
  await page.goto(baseUrl); await page.getByRole('heading', { name: '先导入第一份账单' }).waitFor();
  await page.locator('.bottom-nav [data-page="import"]').click();
  await page.locator('#file-input').setInputFiles({ name: '虚构构建回归.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
  await page.locator('[data-report-total]').waitFor(); assert.equal(await page.locator('[data-report-total]').innerText(), '¥62.30');
  assert.equal(await page.locator('.utility-card').count(), 0); assert.equal(await page.locator('.record-row').count(), 0);
  assert.ok(await page.locator('[data-report-total]').evaluate(node => parseFloat(getComputedStyle(node).fontSize) >= 30));
  pass('compiled parser, returned-transfer net and latest chart styles');
  await page.locator('.chart-legend button').filter({ hasText: '水电燃气' }).click(); assert.equal(await page.locator('.analysis-heading strong').innerText(), '¥30.00');
  await page.locator('[data-action="analysis-records"]').click(); assert.match(await page.locator('.list-count').innerText(), /^1 笔/);
  pass('compiled utility chart selection and filtered detail navigation');
  await page.locator('.bottom-nav [data-page="review"]').click(); await page.locator('[data-review="rules"]').click(); await page.locator('[data-action="open-merge"]').click();
  await page.locator('#merge-name').fill('日常支出'); await page.locator('[data-merge-category="餐饮"]').check(); await page.locator('[data-merge-category="购物"]').check();
  await page.getByRole('button', { name: '预览合并与未来应用', exact: true }).click(); await page.locator('[data-action="commit-operation"]').click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' }); await page.reload(); await page.locator('[data-report-total]').waitFor();
  assert.equal(await page.locator('[data-report-total]').innerText(), '¥62.30'); assert.match(await page.locator('.chart-legend').innerText(), /日常支出/);
  pass('compiled persistent category merge survives reload without altering total');
  await page.locator('[data-overview-mode="funds"]').click(); assert.equal(await page.locator('[data-funds-total="out"]').innerText(), '¥1,062.30');
  await page.locator('[data-funds-filter="out"]').click(); assert.equal(await page.locator('[data-filtered-total="out"]').innerText(), '¥1,062.30');
  pass('compiled funds direction totals and drilldown match the same exported rows');
  assert.equal(result.errors, 0); assert.equal(result.externalRequests, 0); pass('no script errors or external data requests');
  result.passed = result.checks.length; console.log(JSON.stringify(result, null, 2));
} catch (error) { result.failure = error.message; process.exitCode = 1; throw error; }
finally { await browser.close(); await writeFile(new URL('../docs/qa/T-026/production-results.json', import.meta.url), JSON.stringify(result, null, 2)); }
