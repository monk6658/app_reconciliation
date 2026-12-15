import test from 'node:test';
import assert from 'node:assert/strict';
import { ALIPAY_HEADERS, WECHAT_HEADERS, csvRows, decodeCsv, parseAlipayRows, parseWechatRows, parseBillFile, sameSourceTransaction, sourceRecord } from '../src/parser.js';
import { buildReport, kindOf, visibleKind } from '../src/domain.js';
import { classificationGroups, relatedRecords, suggestCategory, canMatchDescription, CLASSIFIER_VERSION } from '../src/classification.js';
import { classifyRecords, replaceRecords, undoRecords, upgradeClassification, editRecord } from '../src/recordActions.js';
import { createSnapshotStore } from '../src/snapshotStore.js';

const row = (id = '20261201000000000000000001', patch = {}) => {
  const values = ['2026-12-01 12:13:14', '餐饮美食', '虚构商户', 'test***@example.invalid', '午餐', '支出', '12.30', '余额', '交易成功', id + '\t', 'M-' + id + '\t', ''];
  Object.entries(patch).forEach(([index, value]) => { values[Number(index)] = value; });
  return values;
};
const parse = rows => parseAlipayRows([['起始时间：[2026-01-01 00:00:00] 终止时间：[2026-12-31 23:59:59]'], ALIPAY_HEADERS, ...rows], '虚构支付宝.csv');
const period = { type: 'year', year: 2026 };
const encode = rows => rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');

test('Alipay CSV handles BOM, quoted commas/newlines/quotes, trailing column and exact IDs/cents', async () => {
  const input = row(undefined, { 4: '午餐,"套餐"\n第二行', 11: '虚构备注,保持原文' });
  const text = '\uFEFF' + encode([ALIPAY_HEADERS, [...input, '']]);
  const result = await parseBillFile(new File([text], '虚构.csv'));
  assert.equal(result.records.length, 1);
  assert.equal(result.problems.length, 0);
  const r = result.records[0];
  assert.equal(r.txId, '20261201000000000000000001');
  assert.equal(r.amountCents, 1230);
  assert.equal(r.item, input[4]);
  assert.equal(r.note, input[11]);
  assert.equal(r.category, '餐饮');
  assert.equal(sourceRecord({ ...r, amountCents: 1 }).amountCents, 1230);
  assert.equal(csvRows('a,"b,b","c""d"\r\n')[0][2], 'c"d');
  assert.throws(() => csvRows('a,"unfinished'), /引号未闭合/);
  assert.throws(() => parseAlipayRows([['wrong']]), /表头/);
});

test('Chinese legacy decoding and invalid-row reporting never silently coerce amounts or missing IDs', () => {
  // GBK bytes for 支付宝, independently fixed bytes rather than using our encoder.
  assert.equal(decodeCsv(Uint8Array.from([0xd6, 0xa7, 0xb8, 0xb6, 0xb1, 0xa6])), '支付宝');
  assert.equal(decodeCsv(new TextEncoder().encode('支付宝')), '支付宝');
  const p = parse([row('A', { 6: '0.07' }), row('', {}), row('B', { 6: '12.345' }), row('C', { 0: 'not a date' }), row('D', { 5: '?' })]);
  assert.equal(p.records.length, 1);
  assert.equal(p.records[0].amountCents, 7);
  assert.equal(p.problems.length, 4);
  assert.deepEqual(p.problems.map(x => x.row), [4, 5, 6, 7]);
});

test('closed payments, neutral loan repayments, deposit releases and neutral refunds are distinct', () => {
  const records = parse([
    row('PAY'), row('REF', { 1: '退款', 5: '不计收支', 6: '2.30', 8: '退款成功' }),
    row('CLOSE', { 8: '交易关闭' }), row('LOAN', { 1: '信用借还', 5: '不计收支', 8: '还款成功' }),
    row('RELEASE', { 1: '信用借还', 5: '不计收支', 8: '解冻成功' }),
    row('IN', { 1: '收入', 5: '收入', 4: '普通收款' }),
    row('PERSONAL-REF', { 1: '转账红包', 5: '收入', 4: '商品退款' }),
    row('BALANCE-REF', { 1: '转账红包', 5: '收入', 4: '立即销户，自动清退' })
  ]).records;
  assert.deepEqual(records.map(r => r.kind), ['expense', 'refund', 'excluded', 'neutral', 'neutral', 'income', 'refund', 'refund']);
  const report = buildReport(records, period);
  assert.equal(report.total, 1230);
  assert.equal(report.refundCount, 3);
  records[1].mergedPaymentId = records[0].id;
  assert.equal(buildReport(records, period).total, 1000);
});

test('explicit transfer purpose uses merchant, item or note; deposits and repayments never inherit merchant category', () => {
  const cases = [
    [{ type: '转账', counterparty: '虚构房东', item: '转账备注:房租' }, 'expense', '居住'],
    [{ type: '转账', counterparty: '虚构朋友', item: '/', note: '宽带费' }, 'expense', '通讯'],
    [{ type: '转账', counterparty: '虚构租车门店', item: '微信转账' }, 'expense', '交通'],
    [{ type: '转账', counterparty: '虚构租车门店', item: '押金' }, 'uncertain', '待分类'],
    [{ type: '商户消费', counterparty: '虚构租车门店', item: '租车押金' }, 'uncertain', '待分类'],
    [{ type: '转账', counterparty: '虚构租车门店', item: '借款' }, 'uncertain', '待分类'],
    [{ type: '转账', counterparty: '虚构朋友', item: '微信转账' }, 'uncertain', '待分类'],
    [{ type: '微信红包', counterparty: '虚构家人', item: '/' }, 'uncertain', '待分类'],
    [{ type: '转账', counterparty: '虚构家人', item: '父亲节快乐' }, 'expense', '人情']
  ];
  for (const [fields, kind, category] of cases) {
    const r = { direction: '支出', status: '支付成功', ...fields };
    assert.equal(kindOf(r), kind);
    assert.equal(suggestCategory(r).category, category);
  }
  assert.equal(suggestCategory({ source: '支付宝', sourceCategory: '日用百货', counterparty: '未知商户', item: '商品' }).category, '日用');
  assert.equal(canMatchDescription('转账备注:微信转账'), false);
});

test('transfer grouping separates accounts, directions and sources; batch neutral and category actions preserve exceptions and undo', () => {
  const first = parse([row('A', { 1: '转账红包', 4: '转账' }), row('B', { 1: '转账红包', 4: '转账' })]).records;
  const otherAccount = { ...first[0], id: 'alipay:C', counterpartyAccount: 'different' };
  const otherSource = { ...first[0], id: 'wechat:A', source: '微信' };
  const income = { ...first[0], id: 'alipay:IN', direction: '收入', kind: 'income' };
  const known = { ...first[0], id: 'alipay:KNOWN', categoryConfirmed: true, category: '人情' };
  const records = [...first, otherAccount, otherSource, income, known];
  assert.deepEqual(relatedRecords(records, first[0], 'transfer').map(r => r.id), [...first.map(r => r.id), known.id]);
  assert.equal(classificationGroups(records).flatMap(g => g.records).length, 4);
  const neutral = classifyRecords(records, first.map(r => r.id), '', false, 'neutral');
  let next = replaceRecords(records, neutral);
  assert.ok(next.slice(0, 2).every(r => visibleKind(r) === 'neutral'));
  assert.equal(next.at(-1).category, '人情');
  assert.equal(buildReport(next, period).total, 0);
  next = replaceRecords(next, undoRecords(next, next[0]));
  assert.equal(buildReport(next, period).uncertain, buildReport(records, period).uncertain);
  const consumption = classifyRecords(next, first.map(r => r.id), '居住', true);
  assert.equal(buildReport(replaceRecords(next, consumption), period).total, 2460);
});

test('legacy inference upgrades explicit purposes but preserves human nature/category, cents, source and refund links', () => {
  const records = parseWechatRows([WECHAT_HEADERS, ['2026-12-01 12:13:14', '转账', '虚构房东', '转账备注:房租', '支出', '10', '零钱', '支付成功', 'T', 'M', '/']]).records;
  const old = { ...records[0], kind: 'uncertain', category: null, classifierVersion: 3, mergedPaymentId: 'keep' };
  const manual = { ...old, id: 'manual', natureOverride: 'neutral', categoryReason: '用户逐笔确认' };
  const natureOnly = { ...old, id: 'nature', natureOverride: 'uncertain' };
  const changes = upgradeClassification([old, manual, natureOnly]);
  assert.equal(changes.length, 2);
  assert.equal(changes[0].kind, 'expense');
  assert.equal(changes[0].category, '居住');
  assert.equal(changes[0].mergedPaymentId, 'keep');
  assert.equal(changes[0].amountCents, old.amountCents);
  assert.deepEqual(changes[0].raw, old.raw);
  assert.equal(visibleKind(changes[1]), 'uncertain');
  assert.equal(upgradeClassification([{ ...changes[0], classifierVersion: CLASSIFIER_VERSION }]).length, 0);
});

test('Alipay original-source comparison survives edits, detects account/status differences and snapshot reload keeps source', async () => {
  const original = parse([row()]);
  const r = original.records[0];
  const changed = editRecord(r, { amount: '50', time: r.time.replace(' ', 'T'), nature: 'auto', category: '人情', note: '' });
  assert.equal(sameSourceTransaction(r, changed), true);
  assert.equal(sameSourceTransaction(r, parse([row(undefined, { 3: 'other-account' })]).records[0]), false);
  assert.equal(sameSourceTransaction(r, parse([row(undefined, { 8: '交易关闭' })]).records[0]), false);
  const files = new Map();
  const io = { read: async key => files.get(key) ?? null, write: async (key, value) => files.set(key, value) };
  let store = createSnapshotStore(io);
  assert.equal((await store.importRecords(original, '虚构.csv')).newCount, 1);
  await store.saveRecords([changed]);
  store = createSnapshotStore(io);
  assert.equal((await store.importRecords(original, '虚构.csv')).duplicateCount, 1);
  const saved = await store.loadLedger();
  assert.equal(saved.imports[0].source, '支付宝');
  assert.equal(saved.records[0].category, '人情');
  assert.equal(saved.records[0].amountCents, 5000);
});
