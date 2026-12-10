import { openDB } from 'idb';
import { sameSourceTransaction } from './parser.js';

const dbPromise = openDB('shizhang-local-ledger', 1, {
  upgrade(db) {
    db.createObjectStore('records', { keyPath: 'id' });
    db.createObjectStore('imports', { keyPath: 'id' });
    db.createObjectStore('conflicts', { keyPath: 'id' });
  }
});

export async function loadLedger() {
  const db = await dbPromise;
  const [records, imports, conflicts] = await Promise.all([
    db.getAll('records'), db.getAll('imports'), db.getAll('conflicts')
  ]);
  return { records, imports: imports.sort((a, b) => b.at.localeCompare(a.at)), conflicts };
}

export async function importRecords(parsed, filename, { removeDemo = false } = {}) {
  const db = await dbPromise;
  const transaction = db.transaction(['records', 'imports', 'conflicts'], 'readwrite');
  const records = transaction.objectStore('records');
  const conflicts = transaction.objectStore('conflicts');
  if (removeDemo) {
    for (const item of await records.getAll()) if (item.id.startsWith('wechat:DEMO-')) await records.delete(item.id);
    const imports = transaction.objectStore('imports');
    for (const item of await imports.getAll()) if (item.filename === '虚构微信账单.xlsx') await imports.delete(item.id);
  }
  const result = { newCount: 0, duplicateCount: 0, conflictCount: 0, invalidCount: parsed.problems.length };
  for (const incoming of parsed.records) {
    const existing = await records.get(incoming.id);
    if (!existing) {
      await records.put(incoming);
      result.newCount++;
    } else if (sameSourceTransaction(existing, incoming)) {
      result.duplicateCount++;
    } else {
      await conflicts.put({ id: `${incoming.id}:${Date.now()}`, existing, incoming, at: new Date().toISOString() });
      result.conflictCount++;
    }
  }
  await transaction.objectStore('imports').put({
    id: crypto.randomUUID(), at: new Date().toISOString(), filename, source: '微信',
    coverage: parsed.coverage, ...result, problems: parsed.problems.slice(0, 100)
  });
  await transaction.done;
  return result;
}

export async function saveRecord(record) {
  const db = await dbPromise;
  await db.put('records', record);
}

export async function savePair(payment, refund) {
  const db = await dbPromise;
  const transaction = db.transaction('records', 'readwrite');
  await transaction.store.put(payment);
  await transaction.store.put(refund);
  await transaction.done;
}
