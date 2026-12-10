import ExcelJS from 'exceljs';
import { mkdir } from 'node:fs/promises';

const workbook = new ExcelJS.Workbook();
const sheet = workbook.addWorksheet('Sheet1');
sheet.addRow(['微信支付账单明细']);
sheet.addRow(['微信昵称：[虚构示例]']);
sheet.addRow(['起始时间：[2025-12-09 00:00:00] 终止时间：[2026-12-10 23:59:59]']);
sheet.addRow(['导出类型：[全部账单]']);
sheet.addRow(['导出时间：[2026-12-10 23:59:59]']);
sheet.addRow([]);
sheet.addRow(['共6笔记录']);
sheet.addRow([]);
sheet.addRow(['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '支付方式', '当前状态', '交易单号', '商户单号', '备注']);
const rows = [
  ['2026-12-01 14:20:00', '商户消费', '示例书店', '图书', '支出', 128, '零钱', '已全额退款', 'DEMO-PAY-001', 'DEMO-M-001', '/'],
  ['2026-12-05 11:08:00', '示例书店-退款', '示例书店', '图书退款', '收入', 48, '零钱', '退款成功', 'DEMO-REF-001', 'DEMO-M-002', '/'],
  ['2026-12-02 12:00:00', '商户消费', '示例餐厅', '午餐', '支出', 36.5, '零钱', '支付成功', 'DEMO-PAY-002', 'DEMO-M-003', '/'],
  ['2026-12-03 09:00:00', '转账', '示例好友', '/', '支出', 20, '零钱', '对方已收钱', 'DEMO-PAY-003', 'DEMO-M-004', '/'],
  ['2025-12-09 18:00:00', '商户消费', '示例超市', '用品', '支出', 10, '零钱', '支付成功', 'DEMO-PAY-004', 'DEMO-M-005', '/'],
  ['2026-12-10 08:00:00', '商户消费', '示例餐厅', '早餐', '支出', 12, '零钱', '支付成功', 'DEMO-PAY-005', 'DEMO-M-006', '/']
];
for (const row of rows) sheet.addRow(row);
await mkdir('public', { recursive: true });
await workbook.xlsx.writeFile('public/demo-wechat.xlsx');
console.log('Generated public/demo-wechat.xlsx with fictional data.');
