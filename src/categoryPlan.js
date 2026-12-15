import { CATEGORIES, normalizedText, isCategoryConfirmed, hasUncertainPurpose, canMatchDescription } from './classification.js';
import { isReturnedTransfer } from './settlement.js';

export const emptyPlan = () => ({ merges: [], merchants: [], custom: [], aliases: {}, hidden: [] });
export function validatePlan(plan) {
  if (!plan || !Array.isArray(plan.merges) || !Array.isArray(plan.merchants)) throw new Error('本机分类规则格式无效，已停止修改。');
  if (plan.custom && (!Array.isArray(plan.custom) || plan.custom.some(name => typeof name !== 'string' || !name.trim() || name.length > 20))) throw new Error('自定义分类格式无效。');
  if (plan.aliases && (typeof plan.aliases !== 'object' || Array.isArray(plan.aliases) || Object.entries(plan.aliases).some(([a,b]) => !a || typeof b !== 'string' || !b))) throw new Error('分类映射格式无效。');
  if (plan.hidden && !Array.isArray(plan.hidden)) throw new Error('已删除分类格式无效。');
  const roots = new Set(), names = new Set();
  for (const rule of plan.merges) {
    if (!rule.id || !rule.name?.trim() || rule.name.length > 20 || rule.name === '待分类' || !Array.isArray(rule.from) || rule.from.length < 2 || names.has(rule.name)) throw new Error('合并分类需要名称及至少两个原分类，名称不能重复。');
    names.add(rule.name);
    for (const category of rule.from) {
      if (![...CATEGORIES, ...(plan.custom ?? [])].includes(category) || category === '待分类' || roots.has(category) || category === rule.name) throw new Error('分类规则存在重复或无效范围，请重新选择。');
      roots.add(category);
    }
  }
  for (const rule of plan.merchants) {
    if (!rule.id || !rule.value || !['merchant', 'transfer', 'item'].includes(rule.match) || !['expense', 'neutral'].includes(rule.nature) || typeof rule.category !== 'string') throw new Error('对象记忆规则格式无效。');
  }
  return plan;
}
export function categoryFor(record, plan = emptyPlan()) {
  const base = record.category || '待分类';
  let name = plan.merges.find(rule => rule.from.includes(base))?.name ?? base;
  const seen = new Set();
  while (plan.aliases?.[name] && !seen.has(name)) { seen.add(name); name = plan.aliases[name]; }
  return name;
}
export function categoryOptions(plan = emptyPlan(), records = []) {
  const roots = new Set(plan.merges.flatMap(rule => rule.from));
  return [...new Set([...CATEGORIES.filter(category => !roots.has(category)), ...(plan.custom ?? []), ...plan.merges.map(rule => rule.name), ...records.map(record => categoryFor(record, plan)).filter(Boolean)].map(category => categoryFor({ category }, plan)))].filter(name => !(plan.hidden ?? []).includes(name));
}
const planSnapshot = plan => { const { previous, ...value } = plan; return structuredClone(value); };
export const planChange = (before, next) => validatePlan({ ...next, previous: planSnapshot(before) });

export function mergeCategories(plan, selected, name) {
  name = String(name).trim();
  if (selected.length < 2 || !name || name.length > 20 || CATEGORIES.includes(name) || categoryOptions(plan).includes(name) || Object.hasOwn(plan.aliases ?? {}, name) || (plan.hidden ?? []).includes(name)) throw new Error('请选择至少两个分类，并填写一个不重复的新名称（最多 20 字）。');
  const from = [...new Set(selected.flatMap(category => plan.merges.find(rule => categoryFor({ category: rule.name }, plan) === category)?.from ?? [...CATEGORIES, ...(plan.custom ?? [])].filter(root => categoryFor({ category: root }, plan) === category)))];
  const next = { ...plan, merges: [...plan.merges.filter(rule => !selected.includes(rule.name)), { id: crypto.randomUUID(), name, from }] };
  return planChange(plan, next);
}

export function createCategory(plan, name) {
  name = String(name).trim();
  if (!name || name.length > 20 || categoryOptions(plan).includes(name) || Object.hasOwn(plan.aliases ?? {}, name) || (plan.hidden ?? []).includes(name)) throw new Error('请填写不重复的分类名称（最多 20 字）；历史名称保留用于追溯。');
  return planChange(plan, { ...plan, custom: [...(plan.custom ?? []), name] });
}
export function renameCategory(plan, oldName, name) {
  if (oldName === '待分类' || !categoryOptions(plan).includes(oldName)) throw new Error('请选择可编辑分类。');
  const next = createCategory(plan, name);
  return planChange(plan, { ...next, aliases: { ...(plan.aliases ?? {}), [oldName]: String(name).trim() } });
}
export function deleteCategory(plan, name, target) {
  if (name === '待分类' || name === target || !categoryOptions(plan).includes(name) || !categoryOptions(plan).includes(target)) throw new Error('请选择不同的接收分类；待分类保留。');
  return planChange(plan, { ...plan, aliases: { ...(plan.aliases ?? {}), [name]: target }, hidden: [...(plan.hidden ?? []), name] });
}
export function removePlanRule(plan, id, collection) {
  if (!['merges', 'merchants'].includes(collection)) throw new Error('规则类型无效。');
  return planChange(plan, { ...plan, [collection]: plan[collection].filter(rule => rule.id !== id) });
}
export function undoPlan(plan) {
  if (!plan.previous) throw new Error('没有可撤销的规则修改。');
  return validatePlan({ ...plan.previous, previous: null });
}

export function rememberMerchant(plan, seed, match, category, nature) {
  if (match === 'single') throw new Error('仅本笔不能作为后续导入规则，请选择同一对象或明确描述。');
  const value = match === 'item' ? seed.item : seed.counterparty;
  if (!normalizedText(value) || normalizedText(value) === '/' || match === 'item' && !canMatchDescription(value)) throw new Error('通用或空白描述不能记忆，请改用明确的交易对象。');
  const rule = { id: crypto.randomUUID(), source: seed.source, match, value: normalizedText(value), account: seed.counterpartyAccount ?? '', direction: seed.direction, category: nature === 'neutral' ? '' : category, nature, label: value };
  const sameScope = old => old.source === rule.source && old.match === rule.match && old.value === rule.value && old.account === rule.account && old.direction === rule.direction;
  return planChange(plan, { ...plan, merchants: [...plan.merchants.filter(old => !sameScope(old)), rule] });
}
export function applyRememberedRules(record, plan = emptyPlan()) {
  if (record.deleted || isCategoryConfirmed(record) || isReturnedTransfer(record) || hasUncertainPurpose(record) || !['expense', 'uncertain'].includes(record.natureOverride ?? record.kind)) return record;
  const rules = [...plan.merchants].reverse();
  const rule = rules.find(rule => rule.source === record.source && rule.direction === record.direction &&
    rule.value === normalizedText(rule.match === 'item' ? record.item : record.counterparty) &&
    (rule.match === 'item' || rule.account === (record.counterpartyAccount ?? '')));
  if (!rule) return record;
  return { ...record, category: rule.category || null, natureOverride: rule.nature, categoryConfirmed: true,
    categoryReason: '用户记忆规则', personalRuleId: rule.id };
}
