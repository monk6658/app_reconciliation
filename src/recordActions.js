import { cents, visibleKind, buildReport, kindOf } from './domain.js';
import { CATEGORIES, CLASSIFIER_VERSION, isCategoryConfirmed, suggestCategory } from './classification.js';
import { canLinkRefund, refundLinkEvidence, sameRefundParty } from './settlement.js';

const editableFields = ['amountCents', 'time', 'natureOverride', 'category', 'categoryReason', 'categoryConfirmed', 'classifierVersion', 'userNote', 'mergedPaymentId', 'manualRefundLink', 'deleted'];
const snapshot = record => Object.fromEntries(editableFields.map(key => [key, record[key] ?? null]));

export function withHistory(record, patch, operation = null) {
  return { ...record, ...patch, previous: snapshot(record), lastOperation: operation ?? { id: crypto.randomUUID(), size: 1, label: '逐笔修改' } };
}

export function normalizeInputTime(value) {
  const text = String(value ?? '').replace('T', ' ');
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text) ? `${text}:00` : text;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(normalized) || Number.isNaN(Date.parse(normalized.replace(' ', 'T')))) throw new Error('请选择有效的交易日期与时间。');
  return normalized;
}

export function editRecord(record, fields) {
  const natureOverride = fields.nature === 'auto' ? null : fields.nature;
  const categoryChanged = fields.category !== record.category;
  return withHistory(record, {
    amountCents: cents(fields.amount), time: normalizeInputTime(record.timePrecision === 'date' ? `${fields.time.slice(0, 10)} 00:00:00` : fields.time), natureOverride,
    category: fields.category, userNote: String(fields.note ?? ''),
    ...(categoryChanged ? { categoryConfirmed: true, categoryReason: '用户逐笔确认' } : {}),
    mergedPaymentId: natureOverride === null || natureOverride === 'refund' ? record.mergedPaymentId ?? null : null
  });
}

export function validateLinks(records) {
  const byId = new Map(records.map(record => [record.id, record]));
  const totals = new Map();
  for (const record of records) {
    if (visibleKind(record) !== 'refund' || !record.mergedPaymentId) continue;
    const payment = byId.get(record.mergedPaymentId);
    if (!payment || payment.deleted || !['expense', 'uncertain', 'returned', 'neutral'].includes(visibleKind(payment)) || !(refundLinkEvidence(payment, record) || record.manualRefundLink === payment.id)) continue;
    // Preserve old evidence, but never create a new unrelated-party association.
    const sum = (totals.get(payment.id) ?? 0) + record.amountCents;
    if (sum > payment.amountCents) throw new Error('已合并退款不能超过原支付金额；请先取消合并或调整关联记录。');
    totals.set(payment.id, sum);
  }
}

export function replaceRecords(records, changes) {
  const byId = new Map(changes.map(record => [record.id, record]));
  const next = records.map(record => byId.get(record.id) ?? record);
  const oldById = new Map(records.map(record => [record.id, record])), nextById = new Map(next.map(record => [record.id, record]));
  // Missing-party links rely on multiple exact fields. Editing that evidence must
  // not silently turn a previously confirmed relationship back into an orphan.
  for (const old of records.filter(record => record.mergedPaymentId)) {
    const oldPayment = oldById.get(old.mergedPaymentId);
    const current = nextById.get(old.id), payment = nextById.get(current?.mergedPaymentId);
    if (canLinkRefund(oldPayment, old) && !sameRefundParty(oldPayment, old) && current?.mergedPaymentId === old.mergedPaymentId &&
        !current.deleted && payment && !payment.deleted && !canLinkRefund(payment, current)) throw new Error('已关联退回的核对依据发生变化；请先取消关联，再修改并重新核对。');
  }
  validateLinks(next);
  for (const record of changes) {
    const previous = records.find(item => item.id === record.id);
    if (record.mergedPaymentId && record.mergedPaymentId !== previous?.mergedPaymentId && !canLinkRefund(next.find(item => item.id === record.mergedPaymentId), record)) throw new Error('只能匹配同一交易对象且账号不冲突的原支出，或符合完整退回依据的缺失对象记录。');
  }
  return next;
}

export function undoRecords(records, record) {
  if (!record.previous) throw new Error('这笔记录没有可撤销的修改。');
  const size = record.lastOperation?.size ?? record.lastOperation?.ids?.length ?? 1;
  const members = size > 1 ? records.filter(item => item.lastOperation?.id === record.lastOperation.id) : [record];
  if (members.length !== size || members.some(item => !item?.previous)) {
    throw new Error('这组记录后来已有其他修改，不能整组撤销。请逐笔核对当前分类，避免覆盖后续确认。');
  }
  const changes = members.map(item => ({ ...item, ...item.previous, previous: null, lastOperation: null }));
  replaceRecords(records, changes);
  return changes;
}

export function classifyRecords(records, ids, category, includeUncertain = false, treatment = 'expense', categories = CATEGORIES) {
  if (!['expense', 'neutral'].includes(treatment)) throw new Error('请选择消费或不计消费。');
  if (treatment === 'expense' && (!categories.includes(category) || category === '待分类')) throw new Error('请选择一个明确的消费分类。');
  if (!ids.length) throw new Error('请至少选择一笔要确认的记录。');
  const operation = { id: crypto.randomUUID(), size: ids.length, label: '分类确认' };
  return ids.map(id => {
    const record = records.find(item => item.id === id);
    if (!record || record.deleted || !['expense', 'uncertain'].includes(visibleKind(record))) throw new Error('选中的记录状态已改变，请重新选择。');
    if (treatment === 'expense' && visibleKind(record) === 'uncertain' && !includeUncertain) throw new Error('选中的转账等记录需先明确确认属于消费。');
    return withHistory(record, { category: treatment === 'neutral' ? null : category,
      categoryReason: treatment === 'neutral' ? '用户分组确认不计消费' : '用户分组确认', categoryConfirmed: true,
      ...(treatment === 'neutral' || visibleKind(record) === 'uncertain' ? { natureOverride: treatment } : {}) }, operation);
  });
}

export function upgradeClassification(records) {
  return records.filter(record => !isCategoryConfirmed(record) && record.classifierVersion !== CLASSIFIER_VERSION && !record.deleted)
    .map(record => {
      const kind = record.natureOverride ? record.kind : kindOf(record);
      const next = { ...record, kind };
      const suggestion = visibleKind(next) === 'expense' ? suggestCategory(next) : null;
      return { ...next, category: suggestion?.category ?? null, categoryReason: suggestion?.reason ?? '', classifierVersion: CLASSIFIER_VERSION };
    });
}

export function reportImpact(records, changes, period, source = '', plan) {
  const before = buildReport(records, period, new Date(), source, plan);
  const after = buildReport(replaceRecords(records, changes), period, new Date(), source, plan);
  return { before, after };
}
