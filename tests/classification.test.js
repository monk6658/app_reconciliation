import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestCategory, relatedRecords, classificationGroups, canMatchDescription, isBroadMerchant } from '../src/classification.js';
import { parseWechatRows, sameSourceTransaction, WECHAT_HEADERS, sourceRecord } from '../src/parser.js';
import { buildReport } from '../src/domain.js';
import { classifyRecords, editRecord, undoRecords, withHistory, replaceRecords, upgradeClassification } from '../src/recordActions.js';

const scenario = (counterparty, item = '/', type = '商户消费') => ({ counterparty, item, type });
test('recognizes common merchants and actual product purposes without assigning entire marketplaces', () => {
  const cases = [
    [scenario('瑞幸咖啡'), '餐饮'], [scenario('蜜雪冰城'), '餐饮'], [scenario('肯德基'), '餐饮'],
    [scenario('兰州拉面馆'), '餐饮'], [scenario('商户A', '午餐'), '餐饮'], [scenario('商户A', '蛋糕'), '餐饮'],
    [scenario('滴滴出行'), '交通'], [scenario('中国铁路12306'), '交通'], [scenario('商户A', '停车费'), '交通'],
    [scenario('中国石化'), '交通'], [scenario('商户A', '宽带费'), '通讯'], [scenario('中国移动'), '通讯'],
    [scenario('商户A', '物业费'), '居住'], [scenario('国家电网'), '居住'], [scenario('商户A', '燃气费'), '居住'],
    [scenario('全季酒店'), '旅行'], [scenario('商户A', '民宿住宿费'), '旅行'], [scenario('商户A', '健身课程'), '运动'],
    [scenario('迪卡侬'), '运动'], [scenario('商户A', '猫粮'), '宠物'], [scenario('宠物医院'), '宠物'],
    [scenario('老百姓大药房'), '医疗'], [scenario('商户A', '挂号费'), '医疗'], [scenario('万达影城'), '娱乐'],
    [scenario('商户A', '腾讯视频会员'), '娱乐'], [scenario('商户A', '服务手续费'), '金融费用'],
    [scenario('商户A', '洗衣液'), '日用'], [scenario('永辉超市'), '日用'], [scenario('优衣库'), '购物'],
    [scenario('京东', '耳机'), '购物'], [scenario('淘宝', '图书教材'), '教育'], [scenario('新华书店'), '教育'],
    [scenario('京东'), '购物'], [scenario('美团'), '待分类'], [scenario('拼多多', '订单'), '购物'],
    [scenario('虚构好友', '房租', '转账'), '居住'], [scenario('虚构好友', '/', '微信红包'), '待分类'],
    [scenario('虚构医院', '停车费'), '交通'], [scenario('京东', '图书和耳机'), '待分类'],
    [scenario('虚构鲜食坊', '先购后付'), '餐饮'], [scenario('虚构牛肉面馆'), '餐饮'],
    [scenario('虚构羊肉汤店'), '餐饮'], [scenario('虚构炸鸡腿店'), '餐饮'], [scenario('虚构鸭脖店'), '餐饮'],
    [scenario('虚构零食店'), '餐饮'], [scenario('LUCKIN COFFEE', '订单付款'), '餐饮'],
    [scenario('虚构打车服务', '订单付款'), '交通'], [scenario('虚构商户', '先乘车后付款'), '交通'],
    [scenario('特来电', '先充后付'), '交通'], [scenario('虚构商户', '零钱打水'), '日用'],
    [scenario('虚构商户', '桶装饮用水'), '日用'], [scenario('网易云音乐', '黑胶VIP'), '娱乐'],
    [scenario('虚构商户', 'Q币'), '娱乐'], [scenario('虚构商户', '王者荣耀点券'), '娱乐'],
    [scenario('虚构商户', '到付投递'), '日用'], [scenario('虚构瓷砖店', '二维码收款'), '居住'],
    [scenario('虚构商户', '意外伤害保险'), '保险'], [scenario('虚构商户', '居民身份证工本费'), '政务服务'],
    [scenario('虚构滑雪场', '景区服务'), '运动'],
    [scenario('拼多多平台商户', '先用后付'), '购物'], [scenario('智能货柜', '先购后付'), '日用'],
    [scenario('虚构商户', '先充后付'), '待分类'], [scenario('虚构财政部门', '业务类型101'), '待分类']
  ];
  for (const [input, expected] of cases) assert.equal(suggestCategory(input).category, expected, JSON.stringify(input));
});

const source = (id, amount = 128, time = '2026-12-01 14:20:37') => parseWechatRows([WECHAT_HEADERS,
  [time, '商户消费', '虚构同一商户', '图书', '支出', amount, '零钱', '支付成功', id, `M-${id}`, '/']]).records[0];
const period = { type: 'custom', start: '2026-01-01', end: '2026-12-31' };

test('note-only edits preserve seconds, source values and classification confirmation state', () => {
  const record = source('P', '¥128.00');
  const changed = editRecord(record, { amount: '128.00', time: '2026-12-01T14:20:37', nature: 'auto', category: record.category, note: '备注' });
  assert.equal(changed.time, record.time);
  assert.equal(changed.categoryConfirmed, undefined);
  assert.equal(sourceRecord(changed).amountCents, 12800);
  assert.equal(sameSourceTransaction(changed, source('P', '128.00')), true);
  const amountEdit = editRecord(changed, { amount: '140', time: changed.time.replace(' ', 'T'), nature: 'auto', category: '购物', note: '' });
  assert.equal(sameSourceTransaction(amountEdit, record), true);
  assert.equal(sameSourceTransaction(amountEdit, source('P', 130)), false);
  assert.equal(sameSourceTransaction(amountEdit, source('P', 128, '2026-12-01 14:21:37')), false);
  assert.equal(sameSourceTransaction(record, source('Q', '128.00')), false, 'Distinct transaction IDs never merge just because their other fields match');
});

test('related classification previews preserve exceptions and net total, and undo as an atomic group', () => {
  const first = source('A'), second = source('B', 50, '2025-12-01 10:30:12');
  const confirmed = { ...source('C'), category: '人情', categoryConfirmed: true, categoryReason: '用户逐笔确认' };
  const other = { ...source('D'), counterparty: '另一商户' };
  const records = [first, second, confirmed, other];
  const related = relatedRecords(records, first);
  assert.deepEqual(related.map(record => record.id), [first.id, second.id, confirmed.id]);
  assert.equal(classificationGroups(records).length, 0, 'Recognized categories do not require manual confirmation');
  assert.equal(classificationGroups(records, true).find(group => group.seed.counterparty === first.counterparty).records.length, 2);
  // Selection, not the merchant name, is the authority for changes.
  const changes = classifyRecords(records, [first.id, second.id], '购物');
  const next = replaceRecords(records, changes);
  assert.equal(next[2].category, '人情');
  assert.equal(next[3].category, other.category);
  assert.equal(buildReport(records, period).total, buildReport(next, period).total);
  const undone = replaceRecords(next, undoRecords(next, next[0]));
  assert.equal(undone[0].category, first.category);
  assert.equal(undone[1].category, second.category);
  const later = replaceRecords(next, [withHistory(next[1], { category: '日用' })]);
  assert.throws(() => undoRecords(later, later[0]), /后来已有其他修改/);
});

test('uncertain payments require explicit consumption confirmation and rollback restores their nature', () => {
  const record = { ...source('T'), kind: 'uncertain', type: '转账', category: null };
  assert.throws(() => classifyRecords([record], [record.id], '居住'), /明确确认属于消费/);
  const changes = classifyRecords([record], [record.id], '居住', true);
  assert.equal(buildReport(changes, period).total, 12800);
  const undone = undoRecords(changes, changes[0]);
  assert.equal(buildReport(undone, period).total, 0);
  assert.equal(buildReport(undone, period).uncertain, 12800);
});

test('undo restores refund association and guards against subsequent payment reductions', () => {
  const payment = source('P');
  const refund = { ...source('R', 48), direction: '收入', kind: 'refund', mergedPaymentId: payment.id };
  const edited = editRecord(refund, { amount: '48', time: refund.time.replace(' ', 'T'), nature: 'income', category: '待分类', note: '' });
  assert.equal(edited.mergedPaymentId, null);
  const restored = undoRecords([payment, edited], edited)[0];
  assert.equal(restored.mergedPaymentId, payment.id);
  assert.equal(buildReport([payment, restored], period).total, 8000);
  const smallerPayment = { ...payment, amountCents: 4000 };
  assert.throws(() => undoRecords([smallerPayment, edited], edited), /退款不能超过原支付/);
});

test('classifier upgrades existing suggestions but preserves all previously confirmed exceptions', () => {
  const old = { ...source('A'), counterparty: '虚构鲜食坊', item: '/', category: '待分类', classifierVersion: 2 };
  const manual = { ...source('B'), category: '人情', categoryReason: '用户逐笔修正', classifierVersion: 1 };
  const changes = upgradeClassification([old, manual]);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].category, '餐饮');
  assert.equal(changes[0].id, old.id);
});

test('same-description grouping requires meaningful product text and is always scoped to the user selection', () => {
  const a = { ...source('A'), item: '商品' };
  const b = { ...source('B'), item: '商品', counterparty: '另一个平台商户' };
  assert.deepEqual(relatedRecords([a, b], a, 'item').map(record => record.id), [a.id]);
  const usefulA = { ...a, item: '虚构图书A' }, usefulB = { ...b, item: '虚构图书A' };
  assert.equal(relatedRecords([usefulA, usefulB], usefulA, 'item').length, 2);
  assert.equal(relatedRecords([usefulA, usefulB], usefulA, 'single').length, 1);
});

test('payment-mode and generic collection descriptions never imply same-product grouping', () => {
  for (const item of ['先购后付', '先用后付', '先乘车后付款', '先充后付', '订单付款', '购买商品', '二维码收款', '收款方备注:二维码收款', '收款方备注：二维码收款']) {
    const a = { ...source('A'), item }, b = { ...source('B'), item, counterparty: '不同商户' };
    assert.equal(canMatchDescription(item), false, item);
    assert.equal(relatedRecords([a, b], a, 'item').length, 1);
  }
  assert.equal(isBroadMerchant({ counterparty: '虚构拼多多平台商户' }), true);
  assert.equal(isBroadMerchant({ counterparty: '虚构美团外卖' }), false);
  assert.equal(canMatchDescription('虚构图书A'), true);
});

test('monthly trend includes empty months and does not conflate equal month numbers across years', () => {
  const records = [source('A', 10, '2025-12-01 00:00:00'), source('B', 20, '2026-12-01 00:00:00')];
  const value = buildReport(records, { type: 'custom', start: '2025-12-01', end: '2026-12-31' });
  assert.equal(value.months.length, 13);
  assert.deepEqual(value.months[0], ['2025-12', 1000]);
  assert.deepEqual(value.months[6], ['2026-06', 0]);
  assert.deepEqual(value.months[12], ['2026-12', 2000]);
  assert.equal(value.categories.reduce((sum, [, amount]) => sum + amount, 0), value.total);
});

test('pure batch classification moves confirmed refund net with the payment and never changes the grand total', () => {
  const payment = source('P');
  const refund = { ...source('R', 48), direction: '收入', kind: 'refund', mergedPaymentId: payment.id };
  const records = [payment, refund, source('Q', 50)];
  const before = buildReport(records, period);
  const changes = classifyRecords(records, [payment.id, 'wechat:Q'], '购物');
  const next = replaceRecords(records, changes);
  const after = buildReport(next, period);
  assert.equal(after.total, before.total);
  assert.equal(after.total, 13000);
  assert.deepEqual(after.categories, [['购物', 13000]]);
  assert.equal(next[1].mergedPaymentId, payment.id);
  assert.equal(after.refunded, 4800);
});
