import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, visibleKind } from '../src/domain.js';
import { groupTransactions, utilitySummary, utilityType } from '../src/aggregation.js';
import { sourceCoverageStatus } from '../src/coverage.js';
import { reportImpact, withHistory } from '../src/recordActions.js';

const period = { type: 'year', year: 2026 };
const row = (id, amount, patch = {}) => ({ id, txId: id, time: '2026-12-01 10:11:12', source: '微信', counterparty: '虚构同一对象', item: '午餐', category: '餐饮', kind: 'expense', amountCents: amount, ...patch });

test('all sources equals individual net totals, including linked refunds outside source and period', () => {
  const records = [row('W', 10000), row('A', 7000, { source: '支付宝' }),
    row('R', 3000, { source: '支付宝', kind: 'refund', time: '2027-01-02 00:00:00', mergedPaymentId: 'W' }),
    row('UNKNOWN', 1000, { source: '支付宝', kind: 'refund' }), row('U', 2000, { kind: 'uncertain' }),
    row('IN', 500, { kind: 'income' }), row('N', 1100, { kind: 'neutral' }), row('D', 900, { deleted: true })];
  const original = JSON.stringify(records);
  const all = buildReport(records, period), wechat = buildReport(records, period, new Date(), '微信'), alipay = buildReport(records, period, new Date(), '支付宝');
  assert.equal(all.total, 14000);
  assert.equal(wechat.total, 7000);
  assert.equal(alipay.total, 7000);
  assert.equal(wechat.total + alipay.total, all.total);
  assert.equal(all.sources.reduce((sum, [, value]) => sum + value, 0), all.total);
  assert.equal(wechat.refunded, 3000);
  assert.equal(alipay.refunded, 0);
  assert.equal(alipay.unlinkedRefund, 1000);
  assert.ok(wechat.all.every(record => record.source === '微信'));
  for (const report of [all, wechat, alipay]) {
    assert.equal(report.categories.reduce((sum, [, amount]) => sum + amount, 0), report.total);
    assert.equal(report.months.reduce((sum, [, amount]) => sum + amount, 0), report.total);
    assert.equal(groupTransactions(report.all, 'counterparty', records).reduce((sum, group) => sum + group.net, 0), report.total);
  }
  assert.equal(buildReport(records, period, new Date(), '未导入来源').total, 0);
  assert.equal(JSON.stringify(records), original);
});

test('same-name display groups preserve original accounts, sources, individual states and all rows', () => {
  const records = [row('W', 10000), row('A', 3000, { source: '支付宝', counterpartyAccount: 'account-a' }),
    row('A2', 700, { source: '支付宝', counterpartyAccount: 'account-b', kind: 'income' }),
    row('U', 500, { kind: 'uncertain' }), row('R', 1000, { kind: 'refund', mergedPaymentId: 'W' }),
    row('N', 200, { kind: 'neutral' }), row('E', 300, { kind: 'excluded' }), row('D', 400, { deleted: true })];
  const groups = groupTransactions(records);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].records.length, 8);
  assert.equal(groups[0].net, 12000);
  assert.deepEqual(groups[0].sources, ['微信', '支付宝']);
  assert.equal(groups[0].income, 700);
  assert.equal(groups[0].refund, 0); // Confirmed returns no longer carry a pending-income label (BR-032).
  assert.equal(groups[0].matched, 1000);
  assert.equal(groups[0].uncertain, 500);
  assert.equal(groups[0].neutral, 200);
  assert.equal(groups[0].excluded, 300);
  assert.equal(groups[0].deleted, 400);
  assert.equal(new Set(groups[0].records.map(r => r.counterpartyAccount).filter(Boolean)).size, 2);
  assert.equal(groupTransactions([row('X', 1, { counterparty: '' }), row('Y', 1, { counterparty: '/' })]).length, 2);
});

test('utilities aggregate only housing consumption, keep combined bills once, preserve confirmed overrides and refund net', () => {
  const records = [row('W', 5000, { category: '居住', item: '水费' }), row('E', 8000, { category: '居住', item: '电费' }),
    row('G', 4000, { category: '居住', item: '/', counterparty: '虚构燃气公司' }),
    row('BOTH', 2000, { category: '居住', item: '水电费' }),
    row('RENT', 200000, { category: '居住', item: '房租' }),
    row('CAR', 600, { category: '交通', item: '电动车充电费' }),
    row('EXCEPTION', 1000, { category: '购物', item: '电费', categoryConfirmed: true }),
    row('U', 3000, { category: '居住', item: '水费', kind: 'uncertain' }),
    row('N', 3000, { category: '居住', item: '水费', natureOverride: 'neutral' }),
    row('D', 3000, { category: '居住', item: '水费', deleted: true }),
    row('REF', 1000, { kind: 'refund', mergedPaymentId: 'E' })];
  const before = JSON.stringify(records), utility = utilitySummary(records);
  assert.equal(utility.total, 18000);
  assert.equal(utility.count, 4);
  assert.equal(utility.types.reduce((sum, type) => sum + type.total, 0), 18000);
  assert.equal(utility.types.find(type => type.type === '电费').total, 7000);
  assert.equal(utilityType(records[3]), '水电燃气（未拆分）');
  assert.equal(utilityType(records[5]), '');
  assert.equal(utilityType(records[6]), '');
  const categories = groupTransactions(records, 'category');
  assert.equal(categories.find(group => group.name === '居住').net, 218000);
  assert.equal(categories.flatMap(group => group.records).length, records.length);
  assert.equal(JSON.stringify(records), before);
});

test('filtering groups to a month or search retains linked refund context and respects deleted refunds', () => {
  const payment = row('P', 10000), refund = row('R', 4000, { kind: 'refund', time: '2027-01-01 00:00:00', mergedPaymentId: 'P' });
  assert.equal(groupTransactions([payment], 'counterparty', [payment, refund])[0].net, 6000);
  assert.equal(groupTransactions([payment], 'counterparty', [payment, { ...refund, deleted: true }])[0].net, 10000);
  assert.equal(visibleKind(payment), 'expense');
});

test('source coverage never uses one source to conceal another source missing dates', () => {
  const range = { start: '2026-01-01', end: '2026-12-31' };
  const imports = [{ source: '微信', coverage: '起始时间：[2026-06-01 00:00:00] 终止时间：[2026-12-31 23:59:59]' },
    { source: '支付宝', coverage: '起始时间：[2026-01-01 00:00:00] 终止时间：[2026-12-31 23:59:59]' }];
  assert.equal(sourceCoverageStatus(imports, range), 'partial');
  assert.equal(sourceCoverageStatus(imports, range, '支付宝'), 'complete');
  assert.equal(sourceCoverageStatus(imports, range, '微信'), 'partial');
  assert.equal(sourceCoverageStatus(imports, range, '未导入'), 'unknown');
  assert.equal(sourceCoverageStatus(imports, range, '', ['银行卡']), 'unknown');
  assert.equal(sourceCoverageStatus([{ coverage: imports[1].coverage }], range, '微信'), 'complete');
});

test('edit impact uses the selected source without dropping other-source refund links', () => {
  const payment = row('P', 10000), other = row('A', 5000, { source: '支付宝' });
  const refund = row('R', 3000, { source: '支付宝', kind: 'refund', mergedPaymentId: 'P' });
  const records = [payment, other, refund];
  const changes = [withHistory(payment, { amountCents: 12000 })];
  const wechat = reportImpact(records, changes, period, '微信');
  const alipay = reportImpact(records, changes, period, '支付宝');
  assert.equal(wechat.before.total, 7000); assert.equal(wechat.after.total, 9000);
  assert.equal(alipay.before.total, 5000); assert.equal(alipay.after.total, 5000);
});
