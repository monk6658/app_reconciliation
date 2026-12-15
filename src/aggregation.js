import { expenseNet, linkedRefundTotals, visibleKind } from './domain.js';
import { normalizedText } from './classification.js';
import { categoryFor, emptyPlan } from './categoryPlan.js';
import { refundParty, canLinkRefund } from './settlement.js';

const utilityRules = [['水费', /水费|水务|供水|自来水/], ['电费', /电费|供电|国家电网|南方电网/], ['燃气费', /燃气|天然气/]];
export function utilityType(record) {
  // Respect a user moving a payment out of housing or out of consumption.
  if (visibleKind(record) !== 'expense' || record.category !== '居住') return '';
  const purpose = `${record.item ?? ''} ${record.note ?? ''}`;
  if (/水电(?:燃气)?费|水电燃气/.test(purpose)) return '水电燃气（未拆分）';
  const hits = utilityRules.filter(([, pattern]) => pattern.test(purpose)).map(([name]) => name);
  const merchantHits = utilityRules.filter(([, pattern]) => pattern.test(record.counterparty ?? '')).map(([name]) => name);
  const types = hits.length ? hits : merchantHits;
  return types.length > 1 ? '水电燃气（未拆分）' : types[0] ?? '';
}

export function utilitySummary(records, context = records) {
  const refunds = linkedRefundTotals(context), types = new Map();
  let total = 0, count = 0;
  for (const record of records) {
    const type = utilityType(record);
    if (!type) continue;
    const net = expenseNet(record, refunds);
    const entry = types.get(type) ?? { type, total: 0, count: 0 };
    entry.total += net; entry.count++; types.set(type, entry);
    total += net; count++;
  }
  const order = ['水费', '电费', '燃气费', '水电燃气（未拆分）'];
  return { total, count, types: [...types.values()].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type)) };
}

const kindLabels = { uncertain: '性质待确认', refund: '待核对收入', returned: '已退回', income: '收入', neutral: '中性交易', excluded: '不计入', deleted: '已删除' };
export function groupTransactions(records, mode = 'counterparty', context = records, plan = emptyPlan()) {
  const refunds = linkedRefundTotals(context), groups = new Map();
  for (const record of records) {
    const kind = visibleKind(record);
    const name = mode === 'category' ? (kind === 'expense' ? categoryFor(record, plan) : kindLabels[kind]) : refundParty(record, context)?.trim() || '未知交易对方';
    // Display aggregation only: same names can span sources; rows retain accounts/IDs.
    const key = JSON.stringify([mode, normalizedText(name), name === '未知交易对方' ? record.id : '']);
    if (!groups.has(key)) groups.set(key, { key, name, records: [], sources: new Set(), net: 0, income: 0, refund: 0, matched: 0, returned: 0, uncertain: 0, neutral: 0, excluded: 0, deleted: 0, latest: '' });
    const group = groups.get(key);
    group.records.push(record); group.sources.add(record.source);
    if (kind === 'expense') group.net += expenseNet(record, refunds);
    else if (kind === 'refund' && canLinkRefund(context.find(item => item.id === record.mergedPaymentId), record)) group.matched += record.amountCents;
    else if (Object.hasOwn(group, kind)) group[kind] += kind === 'uncertain' ? expenseNet(record, refunds) : record.amountCents;
    if (record.time > group.latest) group.latest = record.time;
  }
  return [...groups.values()].map(group => ({ ...group, sources: [...group.sources], records: group.records.sort((a, b) => b.time.localeCompare(a.time)) }))
    .sort((a, b) => b.latest.localeCompare(a.latest) || a.name.localeCompare(b.name));
}
