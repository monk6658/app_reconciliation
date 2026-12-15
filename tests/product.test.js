import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, kindOf, visibleKind, expenseNet, linkedRefundTotals, periodRange } from '../src/domain.js';
import { canLinkRefund, declaredRefund } from '../src/settlement.js';
import { emptyPlan, categoryFor, mergeCategories, removePlanRule, undoPlan, rememberMerchant, applyRememberedRules, categoryOptions } from '../src/categoryPlan.js';
import { spendingSlices, selectChartRecords, pageItems } from '../src/chartData.js';
import { groupTransactions } from '../src/aggregation.js';
import { replaceRecords, withHistory } from '../src/recordActions.js';
import { createSnapshotStore } from '../src/snapshotStore.js';

const period = { type: 'year', year: 2026 };
const payment = (id, amount = 10000, patch = {}) => ({ id, txId: id, source: '微信', time: '2026-12-01 10:00:00', type: '商户消费', counterparty: '虚构同一商户', direction: '支出', item: '商品', note: '/', status: '支付成功', category: '购物', kind: 'expense', amountCents: amount, ...patch });
const refund = (id, amount, target, patch = {}) => payment(id, amount, { kind: 'refund', direction: '收入', type: '商户-退款', status: '退款成功', time: '2026-12-02 10:00:00', mergedPaymentId: target, ...patch });

test('returned family transfer has zero actual income/expense even in legacy confirmed records, preserving original amount', () => {
  const record = payment('FAMILY', 100000, { type: '转账', counterparty: '虚构家人', item: '节日赠予', status: '已全额退款', category: '人情', categoryConfirmed: true, natureOverride: 'expense' });
  const before = JSON.stringify(record), report = buildReport([record], period);
  assert.equal(visibleKind(record), 'returned');
  assert.equal(report.total, 0); assert.equal(report.income, 0); assert.equal(report.uncertain, 0);
  assert.equal(groupTransactions([record])[0].net, 0);
  assert.equal(record.amountCents, 100000);
  assert.equal(JSON.stringify(record), before);
  assert.equal(kindOf({ ...record, direction: '收入' }), 'returned');
  assert.equal(kindOf({ ...record, type: '转账-退款', direction: '收入' }), 'refund');
});

test('source full/partial refunds and matched return rows deduct once, with no fictitious extra income', () => {
  const p = payment('P', 10000, { status: '已退款(¥20.00)' }), r = refund('R', 2000, 'P');
  assert.equal(declaredRefund(p), 2000);
  assert.equal(buildReport([p], period).total, 8000);
  assert.equal(buildReport([p, r], period).total, 8000);
  assert.equal(buildReport([p, r], period).income, 0);
  const more = refund('R2', 3000, 'P');
  assert.equal(buildReport([p, r, more], period).total, 5000);
  assert.equal(buildReport([{ ...p, status: '已全额退款' }, r, more], period).total, 0);
  assert.equal(buildReport([{ ...p, status: '已全额退款' }, r, more], period).refunded, 10000);
});

test('same amount alone, conflicting accounts and ordinary income never establish refund relationships', () => {
  const p = payment('P'), same = refund('R', 10000, null);
  assert.equal(canLinkRefund(p, same), true);
  const other = { ...same, counterparty: '另一虚构对象', mergedPaymentId: 'P' };
  assert.equal(canLinkRefund(p, other), false);
  assert.equal(canLinkRefund({ ...p, counterpartyAccount: 'one' }, { ...same, counterpartyAccount: 'two' }), false);
  assert.equal(canLinkRefund({ ...p, counterparty: '/' }, { ...same, counterparty: '/' }), false);
  assert.equal(buildReport([p, other], period).total, 10000);
  assert.throws(() => replaceRecords([p, same], [withHistory(same, { counterparty: '另一虚构对象', mergedPaymentId: 'P' })]), /同一交易对象/);
  const ordinary = payment('IN', 10000, { direction: '收入', kind: 'income', type: '转账', status: '已收钱', item: '普通收款' });
  assert.equal(kindOf(ordinary), 'income');
  assert.equal(buildReport([p, ordinary], period).total, 10000);
  assert.equal(buildReport([p, ordinary], period).income, 10000);
});

test('near one month ends yesterday, and pagination replaces content with exact non-overlapping pages', () => {
  assert.deepEqual(periodRange({ type: 'recent1' }, new Date(2026, 11, 11)), { start: '2026-11-11', end: '2026-12-10' });
  const rows = Array.from({ length: 45 }, (_, id) => id);
  assert.deepEqual(pageItems(rows, 1).items, rows.slice(0, 20));
  assert.deepEqual(pageItems(rows, 2).items, rows.slice(20, 40));
  assert.deepEqual(pageItems(rows, 3).items, rows.slice(40));
  assert.equal(new Set([1, 2, 3].flatMap(page => pageItems(rows, page).items)).size, 45);
  assert.equal(pageItems(rows, 999).page, 3); assert.equal(pageItems([], 4).page, 1);
});

test('category merges preserve totals and raw confirmed categories, and automatically apply to later classified input', () => {
  const plan = mergeCategories(emptyPlan(), ['餐饮', '购物'], '日常开销');
  const records = [payment('A', 1200, { category: '餐饮', categoryConfirmed: true }), payment('B', 5000), payment('W', 3000, { category: '居住', item: '水费' })];
  const before = JSON.stringify(records);
  const report = buildReport(records, period, new Date(), '', plan);
  assert.equal(report.total, 9200);
  assert.deepEqual(report.categories, [['日常开销', 6200], ['居住', 3000]]);
  assert.equal(categoryFor(payment('FUTURE', 200, { category: '餐饮' }), plan), '日常开销');
  const slices = spendingSlices(records, records, plan);
  assert.equal(slices.reduce((sum, entry) => sum + entry.amount, 0), 9200);
  assert.equal(slices.find(entry => entry.name === '水电燃气').amount, 3000);
  assert.equal(selectChartRecords(records, { category: '日常开销' }, plan).length, 2);
  assert.equal(JSON.stringify(records), before);
  const removed = removePlanRule(plan, plan.merges[0].id, 'merges');
  assert.equal(categoryFor(records[0], removed), '餐饮');
  assert.equal(categoryFor(records[0], undoPlan(removed)), '日常开销');
});

test('merging a custom class again flattens its roots, rejects cycles/duplicates, and remains reversible', () => {
  const first = mergeCategories(emptyPlan(), ['餐饮', '购物'], '日常开销');
  const next = mergeCategories(first, ['日常开销', '居住'], '生活开销');
  assert.equal(next.merges.length, 1);
  assert.deepEqual(next.merges[0].from, ['餐饮', '购物', '居住']);
  assert.equal(categoryFor(payment('A'), next), '生活开销');
  assert.equal(categoryFor(payment('A'), undoPlan(next)), '日常开销');
  assert.throws(() => mergeCategories(first, ['餐饮', '购物'], '餐饮'), /不重复/);
  assert.throws(() => mergeCategories(first, ['居住'], '房屋'), /至少两个/);
  assert.ok(categoryOptions(next).includes('生活开销'));
});

test('future merchant memory is scoped, protects human exceptions, and skips deposits, loans and returned transactions', () => {
  const seed = payment('S', 1000, { counterpartyAccount: 'account' });
  const plan = rememberMerchant(emptyPlan(), seed, 'merchant', '日用', 'expense');
  const future = payment('F', 500, { counterpartyAccount: 'account', category: '待分类' });
  assert.equal(applyRememberedRules(future, plan).category, '日用');
  assert.equal(applyRememberedRules(future, plan).categoryConfirmed, true);
  assert.equal(applyRememberedRules({ ...future, source: '支付宝' }, plan).category, '待分类');
  assert.equal(applyRememberedRules({ ...future, counterpartyAccount: 'other' }, plan).category, '待分类');
  assert.equal(applyRememberedRules({ ...future, item: '押金' }, plan).category, '待分类');
  assert.equal(applyRememberedRules({ ...future, item: '借款' }, plan).category, '待分类');
  assert.equal(applyRememberedRules({ ...future, category: '人情', categoryConfirmed: true }, plan).category, '人情');
  assert.equal(applyRememberedRules({ ...future, type: '转账', status: '已全额退款' }, plan).category, '待分类');
  assert.throws(() => rememberMerchant(emptyPlan(), seed, 'single', '日用', 'expense'), /仅本笔/);
  assert.throws(() => rememberMerchant(emptyPlan(), { ...seed, item: '微信转账' }, 'item', '日用', 'expense'), /通用或空白/);
});

test('native plan, records and future imports persist atomically, including legacy snapshot defaults', async () => {
  const files = new Map(); let fail = false;
  const io = { read: async key => files.get(key) ?? null, write: async (key, value) => { if (fail) throw new Error('simulated disk failure'); files.set(key, value); } };
  let store = createSnapshotStore(io);
  const seed = payment('S');
  await store.importRecords({ records: [seed], problems: [], source: '微信' }, '虚构');
  assert.deepEqual((await store.loadLedger()).plan, emptyPlan());
  const plan = rememberMerchant(mergeCategories(emptyPlan(), ['餐饮', '购物'], '日常开销'), seed, 'merchant', '日用', 'expense');
  await store.saveRecords([{ ...seed, category: '日用', categoryConfirmed: true }], plan);
  store = createSnapshotStore(io);
  assert.equal((await store.loadLedger()).plan.merges[0].name, '日常开销');
  await store.importRecords({ records: [payment('F')], problems: [] }, '虚构新文件');
  assert.equal((await store.loadLedger()).records.find(record => record.id === 'F').category, '日用');
  assert.equal((await store.importRecords({ records: [seed], problems: [] }, '虚构重导')).duplicateCount, 1);
  fail = true;
  await assert.rejects(store.saveRecords([{ ...seed, category: '其他已知消费' }], emptyPlan()));
  fail = false;
  store = createSnapshotStore(io);
  const after = await store.loadLedger();
  assert.equal(after.plan.merges[0].name, '日常开销');
  assert.equal(after.records.find(record => record.id === 'S').category, '日用');
});
