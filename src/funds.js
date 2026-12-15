import { expenseNet, linkedRefundTotals, visibleKind } from './domain.js';
import { canLinkRefund } from './settlement.js';

export const fundLabels = { out: '账面流出', in: '账面流入', other: '未列收支方向', omitted: '已删除 / 失败关闭' };

// A separate view of exported rows. Never infer a refund date or manufacture a
// second movement from a payment's refund status. Nature is not cash direction.
export function fundDirection(record) {
  if (record.deleted || /已关闭|交易关闭|已撤销|交易失败|支付失败/.test(record.status ?? '')) return 'omitted';
  if (record.direction === '支出') return 'out';
  if (record.direction === '收入') return 'in';
  return 'other';
}

function bucketLabel(record, direction, byId) {
  const kind = visibleKind(record);
  return direction === 'omitted' ? '已删除 / 失败关闭' : direction === 'other' ? '未列收支方向' :
    record.bankReference && !record.natureOverride ? '银行卡核对底账' : kind === 'returned' ? '已退回原记录' : kind === 'expense' ? '消费支付记录' : kind === 'uncertain' ? '用途待确认' :
    kind === 'income' ? '已识别收入' : kind === 'refund' ? (canLinkRefund(byId.get(record.mergedPaymentId), record) ? '已匹配退回' : '待核对收入') : '不计消费往来';
}

export function summarizeFunds(records, context = records) {
  const result = { out: 0, in: 0, other: 0, omitted: 0, counts: { out: 0, in: 0, other: 0, omitted: 0 }, buckets: [] };
  const byId = new Map(context.map(record => [record.id, record])), buckets = new Map();
  for (const record of records) {
    const direction = fundDirection(record);
    result[direction] += record.amountCents; result.counts[direction]++;
    const label = bucketLabel(record, direction, byId);
    const key = `${direction}:${label}`;
    if (!buckets.has(key)) buckets.set(key, { key, name: label, direction, amount: 0, count: 0 });
    const bucket = buckets.get(key); bucket.amount += record.amountCents; bucket.count++;
  }
  result.buckets = [...buckets.values()];
  result.balance = result.in - result.out;
  return result;
}

export function fundBucket(record, bucket, context) {
  return summarizeFunds([record], context).buckets[0]?.key === bucket;
}

export function selectFundBucket(records, bucket, context) {
  const byId = new Map(context.map(record => [record.id, record]));
  return records.filter(record => {
    const direction = fundDirection(record);
    return `${direction}:${bucketLabel(record, direction, byId)}` === bucket;
  });
}

export function recordAmounts(record, context) {
  const kind = visibleKind(record), direction = fundDirection(record);
  const net = kind === 'returned' ? 0 : ['expense', 'uncertain'].includes(kind) ? expenseNet(record, linkedRefundTotals(context)) : record.amountCents;
  const sign = direction === 'in' ? '+' : direction === 'out' ? '−' : '';
  return { kind, direction, net, sign };
}

export function searchRecords(records, query) {
  const text = query.trim().toLowerCase();
  if (!text) return records;
  return records.filter(record => [record.counterparty, record.linkedParty, record.counterpartyAccount, record.item, record.note, record.userNote,
    record.type, record.txId, record.merchantId, record.time, (record.amountCents / 100).toFixed(2)]
    .some(value => String(value ?? '').toLowerCase().includes(text)));
}
