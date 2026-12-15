import { openDB } from 'idb';
import { sameSourceTransaction } from './parser.js';
import { applyRememberedRules, emptyPlan, validatePlan } from './categoryPlan.js';

const dbPromise = openDB('shizhang-local-ledger', 2, {
  upgrade(db) {
    for (const name of ['records', 'imports', 'conflicts']) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
    if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
  },
  blocking() { dbPromise.then(db => db.close()); }
});

export async function loadLedger() {
  const db = await dbPromise;
  const [records, imports, conflicts, plan] = await Promise.all([
    db.getAll('records'), db.getAll('imports'), db.getAll('conflicts'), db.get('settings', 'classificationPlan')
  ]);
  return { records, plan: validatePlan(plan ?? emptyPlan()), imports: imports.sort((a, b) => b.at.localeCompare(a.at)),
    conflicts: conflicts.filter(item => !sameSourceTransaction(item.existing, item.incoming)) };
}

export async function importRecords(parsed, filename, { removeDemo = false } = {}) {
  const db = await dbPromise;
  const transaction = db.transaction(['records', 'imports', 'conflicts', 'settings'], 'readwrite');
  const plan = validatePlan(await transaction.objectStore('settings').get('classificationPlan') ?? emptyPlan());
  const records = transaction.objectStore('records');
  const conflicts = transaction.objectStore('conflicts');
  if (removeDemo) {
    for (const item of await records.getAll()) if (item.id.startsWith('wechat:DEMO-')) await records.delete(item.id);
    const imports = transaction.objectStore('imports');
    for (const item of await imports.getAll()) if (item.filename === '虚构微信账单.xlsx') await imports.delete(item.id);
    for (const item of await conflicts.getAll()) if (item.existing.id.startsWith('wechat:DEMO-')) await conflicts.delete(item.id);
  }
  const result = { newCount: 0, duplicateCount: 0, conflictCount: 0, invalidCount: parsed.problems.length };
  for (const incoming of parsed.records) {
    const existing = await records.get(incoming.id);
    if (!existing) {
      await records.put(applyRememberedRules(incoming, plan));
      result.newCount++;
    } else if (sameSourceTransaction(existing, incoming)) {
      result.duplicateCount++;
    } else {
      await conflicts.put({ id: `${incoming.id}:${Date.now()}`, existing, incoming, at: new Date().toISOString() });
      result.conflictCount++;
    }
  }
  await transaction.objectStore('imports').put({
    id: crypto.randomUUID(), at: new Date().toISOString(), filename, source: parsed.source ?? '微信',
    coverage: parsed.coverage, ...result, problems: parsed.problems.slice(0, 100)
  });
  await transaction.done;
  return result;
}

export async function saveRecord(record) {
  return saveRecords([record]);
}

export async function saveRecords(records, plan) {
  const db = await dbPromise;
  if (plan) validatePlan(plan);
  const transaction = db.transaction(['records', 'settings'], 'readwrite');
  const store = transaction.objectStore('records');
  try {
    for (const record of records) {
      if (!await store.get(record.id)) throw new Error('账本中找不到待修改记录。');
      await store.put(record);
    }
    if (plan) await transaction.objectStore('settings').put(plan, 'classificationPlan');
    await transaction.done;
  } catch (error) {
    try { transaction.abort(); } catch { /* Already aborted or completed. */ }
    await transaction.done.catch(() => {});
    throw error;
  }
}

export const savePair = (payment, refund) => saveRecords([payment, refund]);

export async function resetLedger() {
  const db = await dbPromise;
  const transaction = db.transaction(['records', 'imports', 'conflicts', 'settings'], 'readwrite');
  for (const name of ['records', 'imports', 'conflicts', 'settings']) await transaction.objectStore(name).clear();
  await transaction.done;
}
