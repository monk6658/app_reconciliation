import test from 'node:test';
import assert from 'node:assert/strict';
import { canLinkRefund, refundLinkEvidence } from '../src/settlement.js';
import { buildReport } from '../src/domain.js';
import { withHistory, replaceRecords, undoRecords } from '../src/recordActions.js';
import { summarizeFunds } from '../src/funds.js';

const pair = () => [{ id: 'DEMO-P', source: '微信', time: '2026-06-01 06:48:39', type: '转账', counterparty: '虚构家人', item: '转账备注:虚构节日赠予', direction: '支出', amountCents: 88000, method: '虚构银行储蓄卡(9999)', status: '已全额退款', kind: 'returned' },
  { id: 'DEMO-R', source: '微信', time: '2026-06-02 06:48:41', type: '转账-退款', counterparty: '/', item: '转账备注:虚构节日赠予', direction: '收入', amountCents: 88000, method: '虚构银行储蓄卡(9999)', status: '已全额退款', kind: 'refund' }];

test('missing-party returned transfer is reviewable with independent evidence and never double deducted', () => {
  const [payment, incoming] = pair(); assert.ok(canLinkRefund(payment, incoming)); assert.match(refundLinkEvidence(payment, incoming), /缺失对方/);
  const before = buildReport([payment, incoming], { type: 'year', year: 2026 }); assert.equal(before.unlinkedRefund, 88000);
  const linked = withHistory(incoming, { mergedPaymentId: payment.id }); const next = replaceRecords([payment, incoming], [linked]);
  const after = buildReport(next, { type: 'year', year: 2026 }); assert.equal(after.total, 0); assert.equal(after.income, 0); assert.equal(after.unlinkedRefund, 0);
  assert.deepEqual([summarizeFunds(next).in, summarizeFunds(next).out], [88000, 88000]);
  assert.equal(undoRecords(next, linked)[0].mergedPaymentId, null);
  assert.throws(() => replaceRecords(next, [withHistory(payment, { amountCents: 87000 })]), /先取消关联/);
  assert.equal(buildReport(next, { type: 'custom', start: '2026-06-02', end: '2026-06-02' }).unlinkedRefund, 0);
  const second = { ...linked, id: 'DEMO-R2' }; assert.throws(() => replaceRecords([...next, second], []), /不能超过原支付/);
});

test('missing-party fallback rejects conflicting identity, account, bank, amount, status, generic description, timing and source', () => {
  const [payment, incoming] = pair();
  for (const patch of [{ counterparty: '另一个已知人' }, { method: '另一银行储蓄卡(9999)' }, { method: '零钱' }, { amountCents: 87000 }, { item: '其他明确用途' }, { status: '退款成功' },
    { time: '2026-05-31 00:00:00' }, { time: '2026-06-06 00:00:00' }, { source: '支付宝' }, { kind: 'income' }, { deleted: true }]) assert.equal(canLinkRefund(payment, { ...incoming, ...patch }), false);
  assert.equal(canLinkRefund({ ...payment, counterpartyAccount: 'one' }, { ...incoming, counterpartyAccount: 'two' }), false);
  assert.equal(canLinkRefund({ ...payment, item: '转账备注:微信转账' }, { ...incoming, item: '转账备注:微信转账' }), false);
  assert.equal(canLinkRefund({ ...payment, status: '支付成功', kind: 'expense' }, incoming), false);
  assert.equal(canLinkRefund({ ...payment, deleted: true }, incoming), false);
  assert.equal(canLinkRefund({ ...payment, direction: '收入' }, incoming), false);
});
