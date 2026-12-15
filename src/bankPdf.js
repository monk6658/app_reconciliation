import { cents } from './domain.js';
import { CLASSIFIER_VERSION } from './classification.js';

export const BANK_HEADERS = ['日期', '摘要', '币种', '交易金额', '余额', '对方户名', '对方账号/卡号', '对方开户行', '交易备注', '交易柜员'];
const clean = value => String(value ?? '').normalize('NFKC').replace(/\s+/g, '').trim();
const signedCents = value => {
  const text = clean(value).replaceAll(',', '').replace(/^[+]/, '');
  return (text.startsWith('-') ? -1 : 1) * cents(text.replace(/^-/, ''));
};
const validDate = text => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;
const findLabel = (items, label, baseline) => {
  for (const start of items.filter(item => baseline === undefined || Math.abs(item.y - baseline) < 2)) {
    const line = items.filter(item => Math.abs(item.y - start.y) < 1 && item.x >= start.x - 0.1).sort((a, b) => a.x - b.x);
    let value = '';
    for (const item of line) {
      value += clean(item.str);
      if (value === label) return { ...start, str: label };
      if (!label.startsWith(value)) break;
    }
  }
};
const sha256 = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('');

// Input coordinates are in the displayed page orientation (including PDF rotation).
// Only this bank's ten-column text export is accepted; never guess columns by whitespace.
export async function parseBankPages(pages, filename = '') {
  if (!pages.length) throw new Error('PDF 没有可读取的页面。');
  if (pages[0].items.some(item => clean(item.str).includes('招商银行交易流水'))) return parseCmbPages(pages, filename);
  const first = pages[0].items.filter(item => item.str?.trim());
  if (!first.some(item => clean(item.str) === '宁波银行交易流水')) throw new Error('未识别银行格式。当前支持宁波银行十列、招商银行六列文字版 PDF；扫描件和其他版式尚未接入。');
  const cardLabel = first.find(item => clean(item.str) === 'CardNo.');
  const card = cardLabel && first.find(item => item.y < cardLabel.y && item.y > cardLabel.y - 30 && item.x > cardLabel.x && /^\d{12,22}$/.test(clean(item.str)));
  if (!card) throw new Error('PDF 未找到完整银行卡标识，无法安全去重。');
  const account = clean(card.str);
  const range = first.map(item => item.str).join(' ').match(/(\d{4}-\d{2}-\d{2})\s*[—–-]\s*(\d{4}-\d{2}-\d{2})/);
  if (!range || !validDate(range[1]) || !validDate(range[2]) || range[1] > range[2]) throw new Error('PDF 账单起止日期无效。');
  const summaryLabels = ['合并收入(+)', '合并支出(-)'].map(label => findLabel(first, label));
  const summary = summaryLabels.map(label => {
    const currency = first.find(item => clean(item.str) === '人民币' && item.y > (label?.y ?? Infinity) && item.y < (label?.y ?? 0) + 60);
    const amount = label && currency && first.find(item => Math.abs(item.x - label.x) < 2 && Math.abs(item.y - currency.y) < 2 && /^[\d,.]+$/.test(clean(item.str)));
    return amount ? cents(amount.str) : null;
  });
  if (summary.some(value => value === null)) throw new Error('PDF 缺少人民币收支汇总，不能完成金额校验。');
  const records = [], problems = [], occurrences = new Map();
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const items = pages[pageIndex].items.filter(item => item.str?.trim());
    const dateHeader = items.find(item => clean(item.str) === '日期');
    const headers = BANK_HEADERS.map(label => findLabel(items, label, dateHeader?.y ?? Infinity));
    if (headers.some(item => !item) || headers.some(item => Math.abs(item.y - headers[0].y) > 2)) throw new Error(`PDF 第 ${pageIndex + 1} 页表格结构不受支持，未保存本批数据。`);
    const starts = items.filter(item => Math.abs(item.x - headers[0].x) < 3 && item.y > headers[0].y + 20 && /^\d{4}-\d{2}-\d{2}(?:\s|$)/.test(item.str)).sort((a, b) => a.y - b.y);
    if (!starts.length) throw new Error(`PDF 第 ${pageIndex + 1} 页没有可识别流水，不能确认完整性。`);
    const footer = items.find(item => item.str.startsWith('本交易流水'));
    for (let rowIndex = 0; rowIndex < starts.length; rowIndex++) {
      const start = starts[rowIndex], end = starts[rowIndex + 1]?.y ?? footer?.y - 12;
      if (!Number.isFinite(end)) throw new Error('PDF 页尾结构不受支持，不能安全确定最后一行。');
      const row = Array.from({ length: 10 }, () => []);
      for (const item of items.filter(item => item.y >= start.y - 1 && item.y < end - 1).sort((a, b) => a.y - b.y || a.x - b.x)) {
        const date = item === start ? item.str.match(/^(\d{4}-\d{2}-\d{2})\s*(.*)$/) : null;
        if (date) { row[0].push(date[1]); if (date[2]) row[1].push(date[2]); continue; }
        let column = -1;
        for (let index = 0; index < headers.length; index++) if (item.x >= headers[index].x - 3) column = index;
        if (column >= 0) row[column].push(item.str);
      }
      const cells = row.map(parts => clean(parts.join('')));
      try {
        const [date, description, currency, amount, balance, counterparty, counterpartyAccount, counterpartyBank, note, teller] = cells;
        if (!validDate(date) || date < range[1] || date > range[2]) throw new Error('交易日期超出账单范围或无效');
        if (currency !== '人民币') throw new Error('当前只支持人民币流水');
        const signedAmount = signedCents(amount), balanceCents = signedCents(balance);
        if (!signedAmount) throw new Error('零金额流水无法判定收支方向');
        if (!description) throw new Error('缺少交易摘要');
        // This export has no transaction number. Financial anchors stay stable when
        // notes/names change; full source cells are compared separately as a conflict.
        // Occurrence preserves repeated anchors; page/filename never defines identity.
        const key = JSON.stringify([account, date, signedAmount, balanceCents]);
        const occurrence = (occurrences.get(key) ?? 0) + 1; occurrences.set(key, occurrence);
        const fingerprint = await sha256(key);
        const id = `bank:ningbo:${fingerprint}:${occurrence}`;
        const original = { id, source: '银行卡', bankName: '宁波银行', account, time: `${date} 00:00:00`, timePrecision: 'date',
          type: description, counterparty, counterpartyAccount, counterpartyBank, item: description, note,
          direction: signedAmount < 0 ? '支出' : '收入', amountCents: Math.abs(signedAmount), balanceCents, currency,
          method: `宁波银行储蓄卡(${account.slice(-4)})`, status: '银行已记账', txId: '', merchantId: '', teller, bankReference: true };
        records.push({ ...original, sourceFile: filename, sourcePage: pageIndex + 1, sourceRow: rowIndex + 1,
          raw: { format: 'ningbo-pdf-v1', cells, original }, kind: 'neutral', category: null,
          categoryReason: '银行卡核对底账；未确认前不重复纳入消费或已识别收入', classifierVersion: CLASSIFIER_VERSION });
      } catch (error) { problems.push({ row: records.length + problems.length + 1, reason: `第 ${pageIndex + 1} 页第 ${rowIndex + 1} 笔：${error.message}` }); }
    }
  }
  const totals = records.reduce((result, record) => { result[record.direction === '收入' ? 0 : 1] += record.amountCents; return result; }, [0, 0]);
  // Reject the whole batch if extraction is incomplete; never silently present partial bank totals.
  if (problems.length || totals.some((value, index) => value !== summary[index])) throw new Error(`PDF 流水与首页收支汇总校验不一致${problems.length ? `，有 ${problems.length} 笔异常` : ''}，本批未保存。请使用完整原始 PDF。`);
  return { records, problems, source: '银行卡', coverage: `起始时间：[${range[1]} 00:00:00] 终止时间：[${range[2]} 23:59:59]`,
    bank: { name: '宁波银行', pages: pages.length, accountLast4: account.slice(-4), summaryVerified: true }, headerRow: 1 };
}

export const CMB_HEADERS = ['记账日期', '货币', '交易金额', '联机余额', '交易摘要', '对手信息'];
export async function parseCmbPages(pages, filename = '') {
  const text = pages[0].items.map(item => clean(item.str)).join(' ');
  const account = text.match(/账号[:：]\s*([\d*]{12,24})/)?.[1];
  const range = text.match(/(\d{4}-\d{2}-\d{2})\s*--\s*(\d{4}-\d{2}-\d{2})/);
  if (!account || !range || !validDate(range[1]) || !validDate(range[2]) || range[1] > range[2]) throw new Error('招商银行账单缺少有效账号或期间，本批未保存。');
  const records = [], occurrences = new Map();
  let previousBalance = null;
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const items = pages[pageIndex].items.filter(item => item.str?.trim());
    const marker = items.map(item => clean(item.str)).find(value => /^\d+\/\d+$/.test(value));
    if (marker !== `${pageIndex + 1}/${pages.length}`) throw new Error('招商银行页码不完整或顺序不正确，本批未保存。');
    const startHeader = findLabel(items, CMB_HEADERS[0]);
    const headers = CMB_HEADERS.map(label => findLabel(items, label, startHeader?.y ?? Infinity));
    if (headers.some(item => !item)) throw new Error('招商银行 PDF 不是受支持的六列文字版，本批未保存。');
    const footer = items.find(item => clean(item.str).startsWith('温馨提示'))?.y;
    if (!footer) throw new Error('招商银行 PDF 页尾缺失，不能确认完整性。');
    const starts = items.filter(item => Math.abs(item.x - headers[0].x) < 3 && item.y > headers[0].y + 20 && item.y < footer && /^\d{4}-\d{2}-\d{2}$/.test(clean(item.str))).sort((a,b) => a.y - b.y);
    if (!starts.length) throw new Error('招商银行页内没有可识别交易，本批未保存。');
    for (let rowIndex = 0; rowIndex < starts.length; rowIndex++) {
      const start = starts[rowIndex], end = starts[rowIndex + 1]?.y ?? footer - 10;
      const cells = CMB_HEADERS.map(() => []);
      for (const item of items.filter(item => item.y >= start.y - 1 && item.y < end - 1).sort((a,b) => a.y - b.y || a.x - b.x)) {
        let column = -1;
        for (let i = 0; i < headers.length; i++) if (item.x >= headers[i].x - 3) column = i;
        if (column >= 0) cells[column].push(item.str);
      }
      const raw = cells.map(parts => clean(parts.join('')));
      const [date, currency, amount, balance, description, counterparty] = raw;
      if (!validDate(date) || date < range[1] || date > range[2] || currency !== 'CNY' || !description) throw new Error('招商银行交易日期、币种或摘要异常，本批未保存。');
      const signedAmount = signedCents(amount), balanceCents = signedCents(balance);
      if (!signedAmount || previousBalance !== null && previousBalance + signedAmount !== balanceCents || records.at(-1)?.time.slice(0,10) > date) throw new Error('招商银行流水顺序或逐笔余额校验不一致，本批未保存。请使用完整原始 PDF。');
      previousBalance = balanceCents;
      const key = JSON.stringify([account, date, signedAmount, balanceCents]);
      const occurrence = (occurrences.get(key) ?? 0) + 1; occurrences.set(key, occurrence);
      const id = `bank:cmb:${await sha256(key)}:${occurrence}`;
      const original = { id, source: '银行卡', bankName: '招商银行', account, time: `${date} 00:00:00`, timePrecision: 'date',
        type: description, item: description, counterparty, counterpartyAccount: '', counterpartyBank: '', note: '',
        direction: signedAmount < 0 ? '支出' : '收入', amountCents: Math.abs(signedAmount), balanceCents, currency: '人民币',
        method: `招商银行储蓄卡(${account.slice(-4)})`, status: '银行已记账', txId: '', merchantId: '', bankReference: true };
      records.push({ ...original, sourceFile: filename, sourcePage: pageIndex + 1, sourceRow: rowIndex + 1,
        raw: { format: 'cmb-pdf-v1', cells: raw, original }, kind: 'neutral', category: null,
        categoryReason: '银行卡核对底账；未确认前不重复纳入消费或已识别收入', classifierVersion: CLASSIFIER_VERSION });
    }
  }
  return { records, problems: [], source: '银行卡', headerRow: 1, coverage: `起始时间：[${range[1]} 00:00:00] 终止时间：[${range[2]} 23:59:59]`,
    bank: { name: '招商银行', pages: pages.length, accountLast4: account.slice(-4), balanceVerified: true, summaryVerified: false } };
}
