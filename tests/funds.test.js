import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../src/domain.js';
import { summarizeFunds, fundDirection, fundBucket, recordAmounts, searchRecords } from '../src/funds.js';
import { groupPrimary, recordExplanation } from '../src/fundsUI.js';
import { groupTransactions } from '../src/aggregation.js';

const row = (id, amountCents, patch = {}) => ({ id, txId: id, time: '2026-12-01 12:00:00', amountCents, direction: '支出', kind: 'expense', source: '微信', status: '支付成功', type: '商户消费', counterparty: '虚构商户', category: '购物', ...patch });

test('bill direction totals cover consumption, unknown and neutral without fabricating refunds or changing net consumption', () => {
  const rows = [row('P', 10000, { status: '已退款(20.00)' }), row('U', 3000, { kind: 'uncertain' }),
    row('N', 5000, { kind: 'neutral', natureOverride: 'neutral' }), row('T', 4000, { type: '转账', status: '已全额退款' }),
    row('I', 20000, { direction: '收入', kind: 'income' }), row('R', 2000, { direction: '收入', kind: 'refund', type: '商户-退款', status: '退款成功', mergedPaymentId: 'P', time: '2026-12-02 12:00:00' }),
    row('O', 6000, { direction: '不计收支', kind: 'neutral' }), row('F', 7000, { status: '支付失败', kind: 'excluded' }), row('D', 8000, { deleted: true })];
  const before = JSON.stringify(rows), result = summarizeFunds(rows);
  assert.equal(result.out, 22000); assert.equal(result.in, 22000); assert.equal(result.balance, 0);
  assert.equal(result.other, 6000); assert.equal(result.omitted, 15000);
  assert.deepEqual(result.counts, { out: 4, in: 2, other: 1, omitted: 2 });
  for (const dir of ['in', 'out', 'other', 'omitted']) {
    assert.equal(result.buckets.filter(b => b.direction === dir).reduce((s, b) => s + b.amount, 0), result[dir]);
    for (const bucket of result.buckets.filter(b => b.direction === dir)) assert.equal(rows.filter(r => fundBucket(r, bucket.key, rows)).reduce((s, r) => s + r.amountCents, 0), bucket.amount);
  }
  assert.equal(buildReport(rows, { type: 'year', year: 2026 }).total, 8000);
  assert.equal(JSON.stringify(rows), before);
});

test('cross-period refunds affect consumption but do not leak into bill movements outside their own date/source', () => {
  const rows = [row('P', 10000, { time: '2026-11-01 12:00:00' }), row('R', 3000, { source: '支付宝', direction: '收入', type: '商户-退款', kind: 'refund', status: '退款成功', mergedPaymentId: 'P' })];
  const nov = buildReport(rows, { type: 'custom', start: '2026-11-01', end: '2026-11-30' });
  assert.equal(nov.total, 7000); assert.equal(summarizeFunds(nov.all, rows).out, 10000); assert.equal(summarizeFunds(nov.all, rows).in, 0);
  const dec = buildReport(rows, { type: 'custom', start: '2026-12-01', end: '2026-12-31' });
  assert.equal(dec.total, 0); assert.equal(summarizeFunds(dec.all, rows).in, 3000);
  assert.equal(summarizeFunds(dec.all.filter(r => r.source === '微信'), rows).in, 0);
  assert.equal(summarizeFunds(rows.filter(r => r.source === '微信'), rows).out + summarizeFunds(rows.filter(r => r.source === '支付宝'), rows).out, summarizeFunds(rows).out);
});

test('non-directional, failed and deleted rows have no expense sign, returned net stays zero and pure income groups show income', () => {
  assert.equal(recordAmounts(row('N', 500, { direction: '不计收支', kind: 'neutral' }), []).sign, '');
  assert.equal(recordAmounts(row('F', 500, { status: '交易关闭' }), []).sign, '');
  assert.equal(fundDirection(row('D', 500, { deleted: true })), 'omitted');
  const returned = row('T', 1000, { type: '转账', status: '已全额退款' });
  assert.equal(recordAmounts(returned, [returned]).net, 0);
  assert.deepEqual(groupPrimary(groupTransactions([returned])[0], [returned]), { amount: 0, label: '已退回，实际 0' });
  const income = row('I', 12300, { direction: '收入', kind: 'income' });
  assert.deepEqual(groupPrimary(groupTransactions([income])[0], [income]), { amount: 12300, label: '账面流入' });
});

test('search finds exact cent strings, date, user note and long identifiers without mutating records', () => {
  const rows = [row('2026121112345678901234567890', 12345, { userNote: '出差报销' }), row('B', 850)];
  for (const query of ['123.45', '出差报销', '12345678901234567890']) assert.deepEqual(searchRecords(rows, query), [rows[0]]);
  assert.equal(searchRecords(rows, '2026-12-01').length, 2);
  assert.deepEqual(searchRecords(rows, '8.50'), [rows[1]]);
});

test('single-record explanation names confirmed links and keeps raw-only flows distinct from consumption', () => {
  const payment = row('P', 10000), refund = row('R', 2000, { direction: '收入', kind: 'refund', type: '商户-退款', status: '退款成功', mergedPaymentId: 'P', time: '2026-12-02 12:00:00' });
  const html = recordExplanation(payment, [payment, refund]);
  assert.match(html, /¥100.00 − 已知退回 ¥20.00 = 消费净额 ¥80.00/);
  assert.match(html, /data-record="R"/);
  assert.match(recordExplanation(refund, [payment, refund]), /data-record="P"/);
  assert.match(recordExplanation({ ...refund, mergedPaymentId: null }, [payment, refund]), /未计普通收入/);
});
