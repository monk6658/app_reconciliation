import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, cents, periodRange } from '../src/domain.js';
import { parseWechatRows, sameSourceTransaction, WECHAT_HEADERS } from '../src/parser.js';
import { coverageStatus } from '../src/coverage.js';

function rows() {
  return [
    ['微信支付账单明细'],
    WECHAT_HEADERS,
    ['2026-12-01 14:20:00', '商户消费', '虚构书店', '图书', '支出', 128, '零钱', '支付成功', 'P-001', 'M-001', '/'],
    ['2026-12-05 11:08:00', '虚构书店-退款', '虚构书店', '图书', '收入', 48, '零钱', '退款成功', 'R-001', 'M-002', '/'],
    ['2026-12-03 09:00:00', '转账', '虚构好友', '/', '支出', 20, '零钱', '对方已收钱', 'T-001', 'M-003', '/'],
    ['2026-12-10 08:00:00', '商户消费', '虚构餐厅', '早餐', '支出', 12, '零钱', '支付成功', 'P-002', 'M-004', '/']
  ];
}

test('parses WeChat layout and preserves transaction IDs and cents', () => {
  const parsed = parseWechatRows(rows(), 'fictional.xlsx');
  assert.equal(parsed.headerRow, 2);
  assert.equal(parsed.records.length, 4);
  assert.equal(parsed.problems.length, 0);
  assert.equal(parsed.records[0].id, 'wechat:P-001');
  assert.equal(parsed.records[0].amountCents, 12800);
  assert.equal(cents('0.07'), 7);
  assert.equal(sameSourceTransaction(parsed.records[0], { ...parsed.records[0], category: '购物' }), true);
  // A changed source row, rather than a change to the editable projection.
  const changedRows = rows();
  changedRows[2][7] = '交易关闭';
  assert.equal(sameSourceTransaction(parsed.records[0], parseWechatRows(changedRows).records[0]), false);
});

test('near periods end yesterday and exclude today', () => {
  const now = new Date(2026, 11, 10, 16);
  assert.deepEqual(periodRange({ type: 'recent12' }, now), { start: '2025-12-10', end: '2026-12-09' });
  assert.deepEqual(periodRange({ type: 'recent3' }, now), { start: '2026-09-10', end: '2026-12-09' });
  const report = buildReport(parseWechatRows(rows()).records, { type: 'recent12' }, now);
  assert.equal(report.all.length, 3);
  assert.equal(report.total, 12800);
  assert.equal(report.uncertain, 2000);
  assert.equal(report.unlinkedRefund, 4800);
  assert.equal(report.refundCount, 1);
});

test('confirmed refund is deducted once from payment category and total', () => {
  const records = parseWechatRows(rows()).records;
  records[1].mergedPaymentId = records[0].id;
  const report = buildReport(records, { type: 'recent12' }, new Date(2026, 11, 10));
  assert.equal(report.total, 8000);
  assert.equal(report.refunded, 4800);
  assert.equal(report.unlinkedRefund, 0);
  assert.equal(report.paymentStatusCount, 0);
  assert.equal(report.categories.reduce((sum, [, amount]) => sum + amount, 0), report.total);
  records[0].deleted = true;
  const afterDelete = buildReport(records, { type: 'recent12' }, new Date(2026, 11, 10));
  assert.equal(afterDelete.total, 0);
  assert.equal(afterDelete.unlinkedRefund, 4800);
});

test('coverage uses the declared full-day intervals and exposes gaps', () => {
  const range = { start: '2026-01-01', end: '2026-12-09' };
  const full = [{ coverage: '起始时间：[2026-01-01 00:00:00] 终止时间：[2026-12-10 16:44:09]' }];
  assert.equal(coverageStatus(full, range), 'complete');
  assert.equal(coverageStatus(full, { start: '2026-01-01', end: '2026-12-10' }), 'partial');
  assert.equal(coverageStatus([{ coverage: '起始时间：[2026-01-01 00:00:00] 终止时间：[2026-06-30 23:59:59]' }, { coverage: '起始时间：[2026-07-02 00:00:00] 终止时间：[2026-12-10 23:59:59]' }], range), 'partial');
});
