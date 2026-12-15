import readXlsxFile from 'read-excel-file/browser';
import { cents, dateText, kindOf, suggestCategory } from './domain.js';
import { CLASSIFIER_VERSION } from './classification.js';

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
      record.classifierVersion = CLASSIFIER_VERSION;
      records.push(record);
    } catch (error) {
      problems.push({ row: index + 1, reason: error.message });
    }
  }
  return { records, problems, coverage, source: '微信', headerRow: headerIndex + 1 };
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
  if (a.source === '银行卡' || b.source === '银行卡') return a.id === b.id &&
    ['ningbo-pdf-v1', 'cmb-pdf-v1'].includes(a.raw?.format) && a.raw?.format === b.raw?.format && JSON.stringify(a.raw.cells) === JSON.stringify(b.raw.cells);
  // raw belongs to the imported source. Current fields may contain user edits.
  a = sourceRecord(a);
  b = sourceRecord(b);
  if (a.id !== b.id) return false;
  return ['time', 'type', 'counterparty', 'counterpartyAccount', 'item', 'direction', 'amountCents', 'method', 'status', 'merchantId', 'note']
    .every(key => a[key] === b[key]);
}

export function sourceRecord(record) {
  if (record.source === '银行卡' && ['ningbo-pdf-v1', 'cmb-pdf-v1'].includes(record.raw?.format)) return record.raw.original;
  if (record.source === '支付宝' && Array.isArray(record.raw)) return parseAlipayRows([ALIPAY_HEADERS, record.raw], record.sourceFile).records[0] ?? record;
  if (!Array.isArray(record.raw) || record.raw.length < WECHAT_HEADERS.length) return record;
  return parseWechatRows([WECHAT_HEADERS, record.raw], record.sourceFile).records[0] ?? record;
}

export const ALIPAY_HEADERS = ['交易时间', '交易分类', '交易对方', '对方账号', '商品说明', '收/支', '金额', '收/付款方式', '交易状态', '交易订单号', '商家订单号', '备注'];

export function csvRows(text) {
  const rows = []; let row = [], field = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index++; }
      else if (quoted || !field) quoted = !quoted;
      else field += char;
    } else if (!quoted && (char === ',' || char === '\n' || char === '\r')) {
      row.push(field); field = '';
      if (char !== ',') { rows.push(row); row = []; if (char === '\r' && text[index + 1] === '\n') index++; }
    } else field += char;
  }
  if (quoted) throw new Error('CSV 引号未闭合，请重新导出完整账单。');
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function decodeCsv(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
}

export function parseAlipayRows(rows, filename = '') {
  const headerIndex = rows.findIndex(row => ALIPAY_HEADERS.every((header, index) => String(row[index] ?? '').trim() === header));
  if (headerIndex < 0) throw new Error('未找到支付宝 12 列交易表头，请使用支付宝导出的交易明细 CSV。');
  const records = [], problems = [];
  const coverage = rows.slice(0, headerIndex).map(row => row.join(',')).find(text => text.includes('起始时间：')) ?? '';
  for (let index = headerIndex + 1; index < rows.length; index++) {
    const row = rows[index];
    if (!row?.some(value => String(value ?? '').trim())) continue;
    // Official exports can append explanatory separators after the data.
    if (/^-{3,}|^说明[:：]|^特别提示/.test(String(row[0]).trim())) break;
    try {
      const [time, sourceCategory, counterparty, counterpartyAccount, item, direction, amount, method, status, txId, merchantId, note] = row.map(value => String(value ?? '').trim());
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(time) || Number.isNaN(Date.parse(time.replace(' ', 'T')))) throw new Error('交易时间无效');
      if (!txId || txId === '/') throw new Error('缺少交易订单号，不能安全去重');
      if (!['支出', '收入', '不计收支'].includes(direction)) throw new Error('收支方向无效');
      const record = { id: `alipay:${txId}`, source: '支付宝', sourceFile: filename, time, type: sourceCategory,
        sourceCategory, counterparty, counterpartyAccount, item, direction, amountCents: cents(amount), method,
        status, txId, merchantId, note, raw: row.slice(0, ALIPAY_HEADERS.length) };
      record.kind = kindOf(record);
      const suggestion = record.kind === 'expense' ? suggestCategory(record) : null;
      record.category = suggestion?.category ?? null;
      record.categoryReason = suggestion?.reason ?? '';
      record.classifierVersion = CLASSIFIER_VERSION;
      records.push(record);
    } catch (error) { problems.push({ row: index + 1, reason: error.message }); }
  }
  return { records, problems, coverage, source: '支付宝', headerRow: headerIndex + 1 };
}

export async function parseBillFile(file) {
  if (/\.pdf$/i.test(file.name)) return (await import('./bankPdfFile.js')).parseBankPdfFile(file);
  if (/\.xlsx$/i.test(file.name)) return parseWechatFile(file);
  if (/\.csv$/i.test(file.name)) return parseAlipayRows(csvRows(decodeCsv(await file.arrayBuffer())), file.name);
  throw new Error('请选择微信 XLSX、支付宝 CSV 或宁波银行文字版 PDF。');
}
