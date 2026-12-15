import test from 'node:test';
import assert from 'node:assert/strict';
import { fictionalBankPages } from './fixtures/bankStatement.js';
import { parseBankPages } from '../src/bankPdf.js';
import { sameSourceTransaction, sourceRecord } from '../src/parser.js';
import { buildReport, kindOf } from '../src/domain.js';
import { summarizeFunds } from '../src/funds.js';
import { editRecord, undoRecords } from '../src/recordActions.js';
import { coverageStatus } from '../src/coverage.js';
import { createSnapshotStore } from '../src/snapshotStore.js';

test('bank pages preserve all rows, wrapped names, exact signed cents, balance, date precision and source evidence', async () => {
  const parsed = await parseBankPages(fictionalBankPages(), 'fictional.pdf');
  assert.equal(parsed.records.length, 3); assert.equal(parsed.bank.summaryVerified, true);
  assert.deepEqual(parsed.records.map(record => record.amountCents), [125025, 5010, 3010]);
  assert.equal(parsed.records[1].counterparty, '虚构多行商户'); assert.equal(parsed.records[2].sourcePage, 2);
  assert.equal(parsed.records[0].timePrecision, 'date'); assert.equal(parsed.records[0].txId, '');
  assert.equal(parsed.records[1].balanceCents, 195015);
  const report = buildReport(parsed.records, { type: 'year', year: 2026 });
  assert.equal(report.total, 0); assert.equal(report.income, 0); assert.equal(report.uncertain, 0);
  assert.deepEqual([summarizeFunds(parsed.records).in, summarizeFunds(parsed.records).out], [125025, 8020]);
  assert.equal(coverageStatus([parsed], { start: '2026-01-01', end: '2026-12-12' }), 'complete');
  assert.equal(kindOf(parsed.records[1]), 'neutral');
});

test('bank reimport identities ignore page/name but preserve amount-equal transactions, manual edits and raw', async () => {
  const parsed = await parseBankPages(fictionalBankPages(), 'first.pdf');
  const renamed = await parseBankPages(fictionalBankPages(), 'renamed.pdf');
  assert.deepEqual(parsed.records.map(record => record.id), renamed.records.map(record => record.id));
  const original = parsed.records[1], edited = editRecord(original, { amount: '55.10', time: '2026-12-02', nature: 'expense', category: '购物', note: '已核对未重复' });
  assert.ok(sameSourceTransaction(edited, renamed.records[1])); assert.equal(sourceRecord(edited).amountCents, 5010);
  assert.equal(buildReport([edited], { type: 'year', year: 2026 }).total, 5510);
  assert.equal(undoRecords([edited], edited)[0].natureOverride, null);
  const files = new Map(); const io = { read: async file => files.get(file) ?? null, write: async (file, data) => files.set(file, data) };
  const store = createSnapshotStore(io); await store.importRecords(parsed, 'first.pdf'); await store.saveRecords([edited]);
  const again = await store.importRecords(renamed, 'renamed.pdf'); assert.equal(again.duplicateCount, 3); assert.equal(again.newCount, 0); assert.equal(again.conflictCount, 0);
  const reopened = await createSnapshotStore(io).loadLedger(); assert.equal(reopened.records[1].amountCents, 5510);
});

test('bank invalid dates, truncated pages, altered summaries, unsupported currency and scanned layouts fail closed', async () => {
  for (const mutate of [pages => pages.pop(), pages => { pages[0].items.find(item => item.str === '1,250.25').str = '1,250.26'; },
    pages => { pages[1].items.find(item => item.str === '2026-12-03').str = '2026-02-30'; },
    pages => { pages[1].items.find(item => item.str === '人民币').str = '美元'; },
    pages => { pages[1].items = []; }, pages => { pages[0].items = []; }]) {
    const pages = fictionalBankPages(); mutate(pages); await assert.rejects(() => parseBankPages(pages));
  }
});

test('bank source note differences become conflicts without duplicating or overwriting confirmed records', async () => {
  const first = await parseBankPages(fictionalBankPages());
  const pages = fictionalBankPages(); pages[1].items.find(item => item.str === '虚构对象').str = '虚构更正对象';
  const changed = await parseBankPages(pages);
  assert.equal(first.records[2].id, changed.records[2].id);
  assert.equal(sameSourceTransaction(first.records[2], changed.records[2]), false);
  const files = new Map(), store = createSnapshotStore({ read: async name => files.get(name) ?? null, write: async (name, value) => files.set(name, value) });
  await store.importRecords(first, 'first.pdf'); const result = await store.importRecords(changed, 'changed.pdf');
  assert.equal(result.conflictCount, 1); assert.equal(result.duplicateCount, 2); assert.equal(result.newCount, 0);
  assert.equal((await store.loadLedger()).records[2].counterparty, '虚构对象');
});

test('two genuine amount-equal bank rows remain distinct by their post-transaction balance', async () => {
  const pages = fictionalBankPages();
  pages[0].items.find(item => item.str === '80.20').str = '100.20';
  pages[1].items.find(item => item.str === '-30.10').str = '-50.10';
  pages[1].items.find(item => item.str === '1920.05').str = '1900.05';
  const parsed = await parseBankPages(pages);
  assert.equal(parsed.records[1].amountCents, parsed.records[2].amountCents);
  assert.notEqual(parsed.records[1].id, parsed.records[2].id);
  assert.equal(summarizeFunds(parsed.records).out, 10020);
});
