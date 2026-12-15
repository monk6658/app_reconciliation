// A funding dimension, independent of the source that supplied a transaction.
export function bankOf(record, context = []) {
  if (record.bankName) return record.bankName;
  const method = String(record.method ?? '').normalize('NFKC');
  const match = method.match(/([\u4e00-\u9fff]{2,}?银行)(?:储蓄卡|信用卡|借记卡|贷记卡|卡|\s|\(|$)/);
  if (match) return match[1];
  const payment = context.find(item => item.id === record.mergedPaymentId);
  return payment ? bankOf(payment) : '';
}
export function matchesSource(record, source, context = []) {
  if (!source) return true;
  if (source === '银行卡') return Boolean(bankOf(record, context));
  if (source.startsWith('bank:')) return bankOf(record, context) === source.slice(5);
  return record.source === source;
}
export const sourceLabel = source => source?.replace(/^bank:/, '') || '全部来源';
