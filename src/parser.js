import readXlsxFile from 'read-excel-file/browser';
import { cents, dateText, kindOf, suggestCategory } from './domain.js';

export const WECHAT_HEADERS = ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '支付方式', '当前状态', '交易单号', '商户单号', '备注'];

export function parseWechatRows(rows, filename = '') {
  const headerIndex = rows.findIndex(row => WECHAT_HEADERS.every((header, index) => String(row[index] ?? '').trim() === header));
  if (headerIndex < 0) throw new Error('未找到微信支付账单的 11 列交易表头；请使用微信导出的账单 XLSX。');
  const records = [];
  const problems = [];
  const coverage = String(rows.find(row => String(row[0] ?? '').startsWith('起始时间：'))?.[0] ?? '');
  for (let index = headerIndex + 1; index < rows.length; index++) {
    const row = rows[index];
    if (!row?.some(value => value !== null && value !== '')) continue;
    try {
      const [time, type, counterparty, item, direction, amount, method, status, txId, merchantId, note] = row;
      const idText = String(txId ?? '').trim();
      const timeText = dateText(time);
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(timeText)) throw new Error('交易时间无效');
      if (!idText || idText === '/') throw new Error('缺少交易单号，不能安全去重');
      const record = {
        id: `wechat:${idText}`, source: '微信', sourceFile: filename, time: timeText,
        type: String(type ?? '').trim(), counterparty: String(counterparty ?? '').trim(),
        item: String(item ?? '').trim(), direction: String(direction ?? '').trim(),
        amountCents: cents(amount), method: String(method ?? '').trim(),
        status: String(status ?? '').trim(), txId: idText, merchantId: String(merchantId ?? '').trim(),
        note: String(note ?? '').trim(), raw: row.map(value => value instanceof Date ? dateText(value) : value)
      };
      record.kind = kindOf(record);
      record.category = record.kind === 'expense' ? suggestCategory(record).category : null;
      record.categoryReason = record.kind === 'expense' ? suggestCategory(record).reason : '';
      records.push(record);
    } catch (error) {
      problems.push({ row: index + 1, reason: error.message });
    }
  }
  return { records, problems, coverage, headerRow: headerIndex + 1 };
}

export async function parseWechatFile(file) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('当前微信导入仅支持 XLSX 文件。');
  const sheets = await readXlsxFile(file, { getSheets: true });
  for (const sheet of sheets) {
    try { return parseWechatRows(sheet.data, file.name); } catch (error) {
      if (!error.message.startsWith('未找到微信')) throw error;
    }
  }
  throw new Error('文件中没有可识别的微信支付账单明细。');
}

export function sameSourceTransaction(a, b) {
  return ['time', 'type', 'counterparty', 'item', 'direction', 'amountCents', 'method', 'status', 'merchantId', 'note']
    .every(key => a[key] === b[key]);
}
