import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotStore } from '../src/snapshotStore.js';
import { parseWechatRows, WECHAT_HEADERS } from '../src/parser.js';
import { classifyRecords } from '../src/recordActions.js';

function memoryIO() {
  const files = new Map();
  return {
    files,
    read: async path => files.get(path) ?? null,
    write: async (path, data) => { files.set(path, data); }
  };
}

const record = id => ({
  id: `wechat:${id}`, source: '微信', time: '2026-12-01 12:00:00', type: '商户消费',
  counterparty: '虚构商户', item: '图书', direction: '支出', amountCents: 12800,
  method: '零钱', status: '支付成功', merchantId: `M-${id}`, note: '', category: '教育'
});
const parsed = records => ({ records, problems: [], coverage: '起始时间：[2026-01-01 00:00:00] 终止时间：[2026-12-10 23:59:59]' });

test('native snapshot import remains after a new store instance and deduplicates', async () => {
  const io = memoryIO();
  const first = createSnapshotStore(io);
  assert.equal((await first.importRecords(parsed([record('1'), record('2')]), '虚构.xlsx')).newCount, 2);
  const reopened = createSnapshotStore(io);
  assert.equal((await reopened.loadLedger()).records.length, 2);
  const again = await reopened.importRecords(parsed([record('1'), record('2')]), '虚构.xlsx');
  assert.deepEqual([again.newCount, again.duplicateCount, again.conflictCount], [0, 2, 0]);
  assert.equal((await createSnapshotStore(io).loadLedger()).records.length, 2);
});

test('native snapshot retains the previous valid slot if the newest one is corrupt', async () => {
  const io = memoryIO();
  const store = createSnapshotStore(io);
  await store.importRecords(parsed([record('1')]), '虚构.xlsx');
  await store.saveRecord({ ...record('1'), category: '购物' });
  io.files.set('ledger-a.json', '{incomplete');
  const recovered = await createSnapshotStore(io).loadLedger();
  assert.equal(recovered.records.length, 1);
  assert.equal(recovered.records[0].category, '教育');
  io.files.set('ledger-b.json', '{incomplete');
  await assert.rejects(createSnapshotStore(io).loadLedger(), /无法校验/);
});

test('a failed native write does not replace the committed ledger', async () => {
  const io = memoryIO();
  const store = createSnapshotStore(io);
  await store.importRecords(parsed([record('1')]), '虚构.xlsx');
  io.write = async () => { throw new Error('disk failed'); };
  await assert.rejects(store.saveRecord({ ...record('1'), category: '购物' }), /disk failed/);
  assert.equal((await store.loadLedger()).records[0].category, '教育');
});

test('batch classification is persisted atomically and reimport compares original source after edits', async () => {
  const io = memoryIO();
  const store = createSnapshotStore(io);
  const input = parseWechatRows([WECHAT_HEADERS,
    ['2026-12-01 14:20:37', '商户消费', '虚构商户', '图书', '支出', 128, '零钱', '支付成功', 'P1', 'M1', '/'],
    ['2026-12-02 14:20:37', '商户消费', '虚构商户', '图书', '支出', 50, '零钱', '支付成功', 'P2', 'M2', '/']]);
  await store.importRecords(input, '虚构.xlsx');
  const changes = classifyRecords(input.records, input.records.map(record => record.id), '购物');
  changes[0].amountCents = 14000;
  await store.saveRecords(changes);
  const reopened = createSnapshotStore(io);
  const result = await reopened.importRecords(input, '虚构.xlsx');
  assert.deepEqual([result.newCount, result.duplicateCount, result.conflictCount], [0, 2, 0]);
  const saved = await reopened.loadLedger();
  assert.equal(saved.records[0].amountCents, 14000);
  assert.ok(saved.records.every(record => record.category === '购物'));
  await assert.rejects(reopened.saveRecords([{ ...saved.records[0], category: '日用' }, { id: 'missing' }]));
  assert.equal((await reopened.loadLedger()).records[0].category, '购物');
});
