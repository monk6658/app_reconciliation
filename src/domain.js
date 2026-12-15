export { CATEGORIES, suggestCategory } from './classification.js';
import { hasUncertainPurpose, isTransfer, suggestCategory } from './classification.js';
import { canLinkRefund, declaredRefund, isRefundEntry, isReturnedTransfer } from './settlement.js';
import { categoryFor, emptyPlan } from './categoryPlan.js';
import { matchesSource } from './banks.js';

export function cents(value) {
  const text = String(value ?? '').replace(/[¥￥,\s]/g, '');
  const match = text.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error(`金额格式无效：${text}`);
  const result = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(result)) throw new Error('金额超出可精确处理范围');
  return result;
}

export function money(value) {
  return `¥${(value / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function dateText(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace('T', ' ');
  return String(value ?? '').trim().replace('T', ' ').slice(0, 19);
}

export function kindOf(record) {
  if (/已关闭|交易关闭|已撤销|交易失败|支付失败/.test(record.status)) return 'excluded';
  if (record.bankReference) return 'neutral';
  if (isReturnedTransfer(record)) return 'returned';
  if (isRefundEntry(record)) return 'refund';
  if (['中性交易', '不计收支'].includes(record.direction)) return 'neutral';
  if (record.direction === '收入') return /退款|退还|退费/.test(`${record.type} ${record.status}`) ? 'refund' : 'income';
  if (record.direction !== '支出') return 'uncertain';
  if (/已关闭|已撤销|交易失败|支付失败/.test(record.status)) return 'excluded';
  if (hasUncertainPurpose(record)) return 'uncertain';
  if (isTransfer(record) && suggestCategory(record).category === '待分类') return 'uncertain';
  return 'expense';
}

export function visibleKind(record) {
  if (record.deleted) return 'deleted';
  if (isReturnedTransfer(record)) return 'returned';
  return record.natureOverride ?? record.kind;
}

export function periodRange(period, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (['recent12', 'recent3', 'recent1'].includes(period.type)) {
    const months = period.type === 'recent12' ? 12 : period.type === 'recent3' ? 3 : 1;
    const year = today.getFullYear();
    const month = today.getMonth() - months;
    const day = today.getDate();
    const lastDay = new Date(year, month + 1, 0).getDate();
    const start = new Date(year, month, Math.min(day, lastDay));
    const end = new Date(today.getTime() - 86400000);
    return { start: formatDate(start), end: formatDate(end) };
  }
  if (period.type === 'year') return { start: `${period.year}-01-01`, end: `${period.year}-12-31` };
  return { start: period.start, end: period.end };
}

export function formatDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function linkedRefundTotals(records) {
  const totals = new Map();
  const byId = new Map(records.map(record => [record.id, record]));
  for (const record of records) {
    if (visibleKind(record) === 'refund' && canLinkRefund(byId.get(record.mergedPaymentId), record)) totals.set(record.mergedPaymentId, (totals.get(record.mergedPaymentId) ?? 0) + record.amountCents);
  }
  return totals;
}

export const expenseNet = (record, refunds) => isReturnedTransfer(record) ? 0 : record.amountCents - Math.max(declaredRefund(record), refunds.get(record.id) ?? 0);

export function buildReport(records, period, now = new Date(), source = '', plan = emptyPlan()) {
  const range = periodRange(period, now);
  const inRange = records.filter(record => record.time.slice(0, 10) >= range.start && record.time.slice(0, 10) <= range.end);
  const all = inRange.filter(record => matchesSource(record, source, records));
  const byId = new Map(records.map(record => [record.id, record]));
  const categories = new Map();
  const months = new Map();
  const merchants = new Map();
  // Keep the entire ledger as refund context even when filtering dates or sources.
  const refundTotals = linkedRefundTotals(records);
  const sources = new Map();
  for (const record of inRange) {
    if (!sources.has(record.source)) sources.set(record.source, 0);
    if (visibleKind(record) === 'expense') sources.set(record.source, sources.get(record.source) + expenseNet(record, refundTotals));
  }
  let gross = 0;
  let refunded = 0;
  let uncertain = 0;
  let unlinkedRefund = 0;
  let uncategorized = 0;
  let refundCount = 0;
  let paymentStatusCount = 0;
  let income = 0;
  let returnedCount = 0;
  for (const record of all) {
    const kind = visibleKind(record);
    if (kind === 'uncertain') uncertain += expenseNet(record, refundTotals);
    if (kind === 'income') income += record.amountCents;
    if (kind === 'returned') returnedCount++;
    const linkedPayment = byId.get(record.mergedPaymentId);
    if (kind === 'refund' && !canLinkRefund(linkedPayment, record)) { unlinkedRefund += record.amountCents; refundCount++; }
    if (kind !== 'expense') continue;
    gross += record.amountCents;
    const linkedAmount = refundTotals.get(record.id) ?? 0;
    if (/退款|退还/.test(record.status) && linkedAmount === 0 && declaredRefund(record) === 0) paymentStatusCount++;
    refunded += Math.max(linkedAmount, declaredRefund(record));
    const net = expenseNet(record, refundTotals);
    const category = categoryFor(record, plan);
    if (net > 0) categories.set(category, (categories.get(category) ?? 0) + net);
    months.set(record.time.slice(0, 7), (months.get(record.time.slice(0, 7)) ?? 0) + net);
    merchants.set(record.counterparty || '未知交易对方', (merchants.get(record.counterparty || '未知交易对方') ?? 0) + net);
    if (category === '待分类') uncategorized += net;
  }
  // Include zero months so gaps in time do not look like adjacent months.
  const endMonth = range.end.slice(0, 7);
  let month = range.start.slice(0, 7);
  for (let count = 0; month <= endMonth && count < 2400; count++) {
    if (!months.has(month)) months.set(month, 0);
    const [year, number] = month.split('-').map(Number);
    month = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
  }
  return {
    range, all, source, sources: [...sources].sort((a, b) => b[1] - a[1]), total: gross - refunded, gross, refunded, income, balance: income - gross + refunded, returnedCount, uncertain, unlinkedRefund, uncategorized,
    refundCount, paymentStatusCount, categories: [...categories].sort((a, b) => b[1] - a[1]),
    months: [...months].sort((a, b) => a[0].localeCompare(b[0])),
    merchants: [...merchants].sort((a, b) => b[1] - a[1]).slice(0, 8), byId
  };
}
