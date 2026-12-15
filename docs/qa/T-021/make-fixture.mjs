// All transactions are fictional. Run from the repository root.
import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const fixture = JSON.parse(await readFile(new URL('./fictional-rows.json', import.meta.url), 'utf8'));
const workbook = new ExcelJS.Workbook();
const sheet = workbook.addWorksheet('微信账单');
sheet.addRow(['微信支付账单明细（T-021 全部虚构）']);
sheet.addRow(['起始时间：[2025-12-10 00:00:00] 终止时间：[2026-12-11 23:59:59]']);
sheet.addRow(fixture.headers);
for (const row of fixture.rows) sheet.addRow(row);
await workbook.xlsx.writeFile(fileURLToPath(new URL('./fictional-wechat.xlsx', import.meta.url)));
