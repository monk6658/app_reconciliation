import { sameSourceTransaction } from './parser.js';
import { applyRememberedRules, emptyPlan, validatePlan } from './categoryPlan.js';

const FILES = ['ledger-a.json', 'ledger-b.json'];
const emptyLedger = () => ({ version: 1, revision: 0, records: [], imports: [], conflicts: [] });

async function digest(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function decode(text) {
  try {
    const envelope = JSON.parse(text);
    const data = envelope?.data;
    if (data?.version !== 1 || !Number.isSafeInteger(data.revision) || data.revision < 0 ||
      !Array.isArray(data.records) || !Array.isArray(data.imports) || !Array.isArray(data.conflicts)) return null;
    return await digest(data) === envelope.sha256 ? data : null;
  } catch { return null; }
}

export function createSnapshotStore(io) {
  let cache;
  let work = Promise.resolve();

  async function load() {
    if (cache) return cache;
    const raw = await Promise.all(FILES.map(file => io.read(file)));
    const decoded = await Promise.all(raw.map(value => value === null ? null : decode(value)));
    const valid = decoded.filter(Boolean).sort((a, b) => b.revision - a.revision);
    if (!valid.length && raw.some(value => value !== null)) throw new Error('本机账本文件无法校验；已停止写入，避免覆盖原数据。');
    cache = valid[0] ?? emptyLedger();
    return cache;
  }

  async function commit(next) {
    const file = FILES[next.revision % 2];
    const serialized = JSON.stringify({ data: next, sha256: await digest(next) });
    await io.write(file, serialized);
    const checked = await io.read(file);
    const decoded = checked === null ? null : await decode(checked);
    if (!decoded || decoded.revision !== next.revision) throw new Error('本机账本写入校验失败；请重试。');
    cache = next;
  }

  function mutate(change) {
    const running = work.then(async () => {
      const next = structuredClone(await load());
      const result = change(next);
      next.revision++;
      await commit(next);
      return result;
    });
    work = running.then(() => {}, () => {});
    return running;
  }

  return {
    async loadLedger() {
      await work;
      const data = structuredClone(await load());
      return { records: data.records, plan: validatePlan(data.plan ?? emptyPlan()), imports: data.imports.sort((a, b) => b.at.localeCompare(a.at)),
        conflicts: data.conflicts.filter(item => !sameSourceTransaction(item.existing, item.incoming)) };
    },
    importRecords(parsed, filename, { removeDemo = false } = {}) {
      return mutate(data => {
        if (removeDemo) {
          data.records = data.records.filter(item => !item.id.startsWith('wechat:DEMO-'));
          data.imports = data.imports.filter(item => item.filename !== '虚构微信账单.xlsx');
          data.conflicts = data.conflicts.filter(item => !item.existing.id.startsWith('wechat:DEMO-'));
        }
        const byId = new Map(data.records.map(item => [item.id, item]));
        const result = { newCount: 0, duplicateCount: 0, conflictCount: 0, invalidCount: parsed.problems.length };
        for (const incoming of parsed.records) {
          const existing = byId.get(incoming.id);
          if (!existing) {
            const classified = applyRememberedRules(incoming, data.plan ?? emptyPlan());
            data.records.push(classified);
            byId.set(incoming.id, classified);
            result.newCount++;
          } else if (sameSourceTransaction(existing, incoming)) {
            result.duplicateCount++;
          } else {
            data.conflicts.push({ id: crypto.randomUUID(), existing, incoming, at: new Date().toISOString() });
            result.conflictCount++;
          }
        }
        data.imports.push({
          id: crypto.randomUUID(), at: new Date().toISOString(), filename, source: parsed.source ?? '微信',
          coverage: parsed.coverage, ...result, problems: parsed.problems.slice(0, 100)
        });
        return result;
      });
    },
    resetLedger() {
      // Two verified empty revisions prevent the older private snapshot from
      // restoring the old ledger if the newest snapshot later becomes corrupt.
      return mutate(data => { data.records = []; data.imports = []; data.conflicts = []; data.plan = emptyPlan(); })
        .then(() => mutate(data => { data.records = []; data.imports = []; data.conflicts = []; data.plan = emptyPlan(); }));
    },
    saveRecord(record) {
      return mutate(data => {
        const index = data.records.findIndex(item => item.id === record.id);
        if (index < 0) throw new Error('账本中找不到这笔记录。');
        data.records[index] = record;
      });
    },
    savePair(payment, refund) {
      return mutate(data => {
        for (const record of [payment, refund]) {
          const index = data.records.findIndex(item => item.id === record.id);
          if (index < 0) throw new Error('账本中找不到待合并记录。');
          data.records[index] = record;
        }
      });
    },
    saveRecords(records, plan) {
      return mutate(data => {
        if (plan) validatePlan(plan);
        for (const record of records) {
          const index = data.records.findIndex(item => item.id === record.id);
          if (index < 0) throw new Error('账本中找不到待修改记录。');
          data.records[index] = record;
        }
        if (plan) data.plan = structuredClone(plan);
      });
    }
  };
}
