import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const filePath = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:5173/';
if (!filePath) throw new Error('用法：node scripts/smoke-import.mjs <本机账单.xlsx> [本地程序地址]');
await access(filePath);

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true
});
try {
  // 临时上下文只用于验证；关闭后不保留真实账单或浏览器账本。
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(baseUrl);

  async function importOnce() {
    await page.locator('[data-page="import"]').first().click();
    await page.locator('#file-input').setInputFiles(filePath);
    await page.locator('.toast').filter({ hasText: '已导入' }).waitFor({ timeout: 30000 });
    const status = await page.locator('.toast').innerText();
    const match = status.match(/已导入 (\d+) 笔，去重 (\d+) 笔；冲突 (\d+) 处，异常 (\d+) 行/);
    assert.ok(match, '导入结果未给出可解析的笔数');
    return { added: Number(match[1]), duplicate: Number(match[2]), conflict: Number(match[3]), invalid: Number(match[4]) };
  }

  const first = await importOnce();
  await page.reload();
  await page.locator('.hero-card').waitFor();
  const second = await importOnce();
  const stored = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('shizhang-local-ledger');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const count = await new Promise((resolve, reject) => {
      const request = db.transaction('records', 'readonly').objectStore('records').count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return count;
  });
  assert.equal(errors.length, 0, `浏览器脚本错误 ${errors.length} 处`);
  assert.equal(second.added, 0, '重复导入新增了交易');
  assert.equal(second.duplicate, first.added, '重复导入的去重笔数与首次新增不符');
  assert.equal(stored, first.added, '本机保存笔数与首次新增不符');
  console.log(JSON.stringify({ first, second, stored, reloadOk: true, browserErrors: errors.length }));
  await context.close();
} finally {
  await browser.close();
}
