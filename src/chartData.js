import { expenseNet, linkedRefundTotals, visibleKind } from './domain.js';
import { categoryFor, emptyPlan } from './categoryPlan.js';
import { utilitySummary, utilityType } from './aggregation.js';

export function selectChartRecords(records, selection = {}, plan = emptyPlan()) {
  return records.filter(record => {
    const kind = visibleKind(record);
    if (selection.flow === 'income' ? kind !== 'income' : kind !== 'expense') return false;
    if (selection.category && categoryFor(record, plan) !== selection.category) return false;
    if (selection.utility && (selection.utility === '*' ? !utilityType(record) : utilityType(record) !== selection.utility)) return false;
    return !selection.merchant || record.counterparty === selection.merchant;
  });
}
export function spendingSlices(records, context, plan = emptyPlan(), limit = 6) {
  const refunds = linkedRefundTotals(context), entries = new Map();
  for (const record of records) {
    if (visibleKind(record) !== 'expense') continue;
    const value = expenseNet(record, refunds);
    if (value <= 0) continue;
    const category = categoryFor(record, plan), utility = category === '居住' && utilityType(record);
    const name = utility ? '水电燃气' : category;
    if (!entries.has(name)) entries.set(name, { name, amount: 0, selection: utility ? { utility: '*' } : { category } });
    entries.get(name).amount += value;
  }
  const sorted = [...entries.values()].sort((a, b) => b.amount - a.amount);
  if (sorted.length <= limit) return sorted;
  return [...sorted.slice(0, limit - 1), { name: '其他分类', amount: sorted.slice(limit - 1).reduce((sum, entry) => sum + entry.amount, 0), selection: {} }];
}
export function detailSlices(records, context, plan, selection) {
  const selected = selectChartRecords(records, selection, plan);
  if (selection.utility) return utilitySummary(selected, context).types.map(type => ({ name: type.type, amount: type.total, selection: { ...selection, utility: type.type } }));
  if (!selection.category && !selection.flow && !selection.merchant) return spendingSlices(selected, context, plan, Infinity);
  const totals = new Map(), refunds = linkedRefundTotals(context);
  for (const record of selected) {
    const name = record.counterparty || '未知对象', amount = selection.flow === 'income' ? record.amountCents : expenseNet(record, refunds);
    totals.set(name, (totals.get(name) ?? 0) + amount);
  }
  return [...totals].map(([name, amount]) => ({ name, amount, selection: { ...selection, merchant: name } })).sort((a, b) => b.amount - a.amount);
}
export function pageItems(items, page = 1, size = 20) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.max(1, Math.min(pages, Number(page) || 1));
  return { items: items.slice((current - 1) * size, current * size), page: current, pages, total: items.length, start: items.length ? (current - 1) * size + 1 : 0, end: Math.min(current * size, items.length) };
}
