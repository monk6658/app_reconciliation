import './style.css';
import { buildReport, money, periodRange, visibleKind, expenseNet, linkedRefundTotals } from './domain.js';
import { canMatchDescription, classificationGroups, isBroadMerchant, isCategoryConfirmed, isTransfer, relatedRecords } from './classification.js';
import { parseBillFile, sourceRecord } from './parser.js';
import { importRecords, loadLedger, saveRecords, resetLedger } from './store.js';
import { sourceCoverageStatus } from './coverage.js';
import { groupTransactions, utilitySummary, utilityType } from './aggregation.js';
import { classifyRecords, editRecord, replaceRecords, reportImpact, undoRecords, upgradeClassification, withHistory } from './recordActions.js';
import { declaredRefund, canLinkRefund, canManuallyLinkRefund, recommendedRefund, refundLinkEvidence, refundParty } from './settlement.js';
import { emptyPlan, categoryFor, categoryOptions, mergeCategories, removePlanRule, undoPlan, rememberMerchant, createCategory, renameCategory, deleteCategory } from './categoryPlan.js';
import { bankOf, sourceLabel } from './banks.js';
import { spendingSlices, detailSlices, selectChartRecords, pageItems } from './chartData.js';
import { donut, trendMarkup } from './charts.js';
import { fundDirection, fundLabels, selectFundBucket, recordAmounts, searchRecords } from './funds.js';
import { overviewPicker, fundsOverview, recordSummary, recordTools, groupPrimary, recordExplanation } from './fundsUI.js';
import { Capacitor } from '@capacitor/core';

const app = document.querySelector('#app');
const e = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const isNative = Capacitor.isNativePlatform();
const state = {
  page: 'report', period: { type: 'recent1' },
  ledger: { records: [], imports: [], conflicts: [], plan: emptyPlan() }, message: '', busy: false,
  overviewMode: 'spending', fundsFilter: '', fundsBucket: '', recordSort: 'newest', recordsBack: '',
  search: '', filter: 'all', category: '', merchant: '', month: '', source: '', reviewMode: 'classification',
  editId: null, editDraft: null, editDirty: false, selectedRefund: null, selectedPayment: null, manualSearch: '', manualMode: false, categoryDraft: null, resetting: false, dataManagementOpen: false,
  groupSeed: null, groupMode: 'merchant', groupScope: 'all', groupIds: new Set(), groupCategory: '', groupNature: false, groupTreatment: 'expense', classificationView: 'pending',
  periodDraft: null, mergeDraft: null, analysisSelection: {}, chartTab: 'spending', recordPage: 1, reviewPage: 1, importPage: 1, comparePage: 1, classifyPage: 1, groupRemember: false, groupPages: new Map(), filtersOpen: false, confirmation: null, dialogError: '', recordView: 'counterparty', utility: '', expandedGroups: new Set(), collapsedGroups: new Set()
};
let returnFocus = null;
let toastTimer = null, toastKey = '';
const recordById = id => state.ledger.records.find(record => record.id === id);
const report = () => buildReport(state.ledger.records, state.period, new Date(), state.source, state.ledger.plan);
const kinds = { expense: '消费', uncertain: '性质待确认', refund: '待核对收入', returned: '已退回，实际 0', income: '收入', neutral: '中性交易', excluded: '不计入', deleted: '已删除' };
const inPeriod = record => { const range = periodRange(state.period); return record.time.slice(0, 10) >= range.start && record.time.slice(0, 10) <= range.end; };
const displayTime = record => record.timePrecision === 'date' ? `${record.time.slice(0, 10)}（仅日期）` : record.time;

function topbar(title, subtitle = '') {
  return `<header class="topbar"><div><p class="eyebrow">拾账 · 本机账本</p><h1>${title}</h1><p class="subtitle">${e(subtitle)}</p></div><span class="local-badge">${isNative ? '保存在本机应用' : '仅保存在当前浏览器'}</span></header>`;
}
function nav() {
  return `<nav class="bottom-nav" aria-label="主导航">${[['report', '▣', '概览'], ['records', '☷', '明细'], ['review', '◇', '整理'], ['import', '＋', '导入']].map(([page, icon, title]) => `<button data-page="${page}" ${state.page === page ? 'aria-current="page"' : ''} class="${state.page === page ? 'active' : ''}"><span class="nav-icon" aria-hidden="true">${icon}</span>${title}</button>`).join('')}</nav>`;
}
function periodPicker(value) {
  const labels = { recent1: '近一个月', recent3: '近三个月', recent12: '近一年', year: `${state.period.year} 年`, custom: '自定义期间' };
  return `<button class="period-trigger" data-action="choose-period"><span><b>${e(labels[state.period.type] || '统计期间')}</b><small>${e(value.range.start)} — ${e(value.range.end)}${state.period.type.startsWith('recent') ? ' · 不含今天' : ''}</small></span><span>选择期间⌄</span></button>`;
}
function periodDialog() {
  const draft = state.periodDraft;
  const year = new Date().getFullYear();
  const years = [...new Set([year, ...Array.from({ length: 6 }, (_, i) => year - i), ...state.ledger.records.map(record => Number(record.time.slice(0, 4)))])].sort((a, b) => b - a);
  return wrapDialog('选择统计期间', `<p class="eyebrow">同一套账本，按需查看</p><h2>选择统计期间</h2><div class="period-options">${[['recent1', '近一个月'], ['recent3', '近三个月'], ['recent12', '近一年'], ['year', '自然年'], ['custom', '自定义']].map(([type, label]) => `<button data-period-draft="${type}" aria-pressed="${draft.type === type}" class="${draft.type === type ? 'selected' : ''}">${label}</button>`).join('')}</div>${draft.type === 'year' ? `<label class="period-field">具体年份<select id="period-year">${years.map(value => `<option value="${value}" ${Number(draft.year) === value ? 'selected' : ''}>${value} 年</option>`).join('')}</select></label>` : draft.type === 'custom' ? `<div class="period-dates"><label>开始日期<input id="period-start" type="date" value="${e(draft.start)}" /></label><label>结束日期<input id="period-end" type="date" value="${e(draft.end)}" /></label></div>` : '<p class="muted">按日历月倒推，统计到昨天 23:59，不包含今天。</p>'}<button class="primary full" data-action="apply-period">应用期间</button>`);
}
function sourceNames() { return [...new Set(['微信', '支付宝', '银行卡', ...state.ledger.records.map(record => record.source)])]; }
function sourcePicker() {
  const banks = [...new Set(state.ledger.records.map(record => bankOf(record, state.ledger.records)).filter(Boolean))].sort();
  return `<div class="segmented source-picker" role="group" aria-label="统计来源">${['', ...sourceNames()].map(source => `<button data-report-source="${e(source)}" aria-pressed="${state.source === source || source === '银行卡' && state.source.startsWith('bank:')}" class="${state.source === source || source === '银行卡' && state.source.startsWith('bank:') ? 'selected' : ''}">${e(source || '全部来源')}</button>`).join('')}</div>${state.source === '银行卡' || state.source.startsWith('bank:') ? `<label class="bank-filter">选择银行<select id="bank-filter"><option value="银行卡">全部银行</option>${banks.map(name => `<option value="bank:${e(name)}" ${state.source === 'bank:' + name ? 'selected' : ''}>${e(name)}</option>`).join('')}</select></label><p class="footnote">按支付方式归属银行，同笔消费全局只计一次。银行原始流水在“资金流水”中核对。</p>` : ''}`;
}
function reportPage() {
  const value = report(), hasData = state.ledger.records.length > 0;
  const coverage = sourceCoverageStatus(state.ledger.imports, value.range, state.source, state.ledger.records.map(record => record.source));
  const slices = spendingSlices(value.all, state.ledger.records, state.ledger.plan);
  const chart = state.chartTab === 'trend' ? trendMarkup(value) : state.chartTab === 'flow' ? donut([{ name: '净支出', amount: value.total, selection: {} }, { name: '收入', amount: value.income, selection: { flow: 'income' } }], '已识别收支合计') : donut(slices, '净支出');
  return `${topbar('收支概览', '先看全貌，再看每一笔')}${sourcePicker()}${periodPicker(value)}${overviewPicker(state.overviewMode)}${state.overviewMode === 'spending' && state.source !== '银行卡' && !state.source.startsWith('bank:') && value.all.some(record => record.bankReference) ? '<p class="privacy-note">银行卡先作核对底账，默认不计入消费与已识别收入。请切换“资金流水”查看银行收支；确认是独立交易后，可在详情修改性质。</p>' : ''}${!hasData ? `<section class="empty-state"><div class="empty-illustration">账</div><h2>先导入第一份账单</h2><p>微信 XLSX、支付宝 CSV、宁波/招商银行 PDF，在本机保存和统计。</p><button class="primary" data-page="import">导入账单</button></section>` : state.overviewMode === 'funds' ? fundsOverview(value, state.ledger.records, coverage) : `<section class="overview-summary"><p>${e(sourceLabel(state.source))} · 本期净支出</p><button class="expense-total" data-action="expense-records" aria-label="本期消费净额，查看消费流水"><strong data-report-total>${money(value.total)}</strong><span>查看消费流水 ›</span></button><div class="income-summary"><button data-chart-select='{"flow":"income"}'><span>已识别收入</span><b>${money(value.income)}</b></button><div><span>收入减净支出</span><b>${money(value.balance)}</b></div></div>${coverage !== 'complete' ? '<small class="coverage-inline">金额仅代表已导入数据，当前期间覆盖尚不完整。</small>' : ''}</section><section class="chart-panel"><div class="chart-tabs" role="group" aria-label="图表视角">${[['spending', '支出结构'], ['flow', '收支比例'], ['trend', '月度趋势']].map(([key, label]) => `<button data-chart-tab="${key}" aria-pressed="${state.chartTab === key}" class="${state.chartTab === key ? 'selected' : ''}">${label}</button>`).join('')}</div>${chart}<p class="chart-hint">${state.chartTab === 'trend' ? '图表与当前期间、来源一致。' : '点击扇区或分类，先看构成，再选择查看流水。'}</p></section><p class="footnote">消费净额未含用途待确认支出 ${money(value.uncertain)}；待核对收入 ${money(value.unlinkedRefund)} 单列。借还款等往来可在“资金流水”查看。</p><div class="overview-secondary"><button data-action="all-records">本期流水 <b>${value.all.length} 笔 ›</b></button><button data-review="classification">需要整理 <b>${value.uncategorized || value.uncertain ? money(value.uncategorized + value.uncertain) : '暂无'} ›</b></button><button data-review="rules">分类合并与记忆 <b>›</b></button></div>${value.refundCount ? `<button class="quiet-notice" data-review="refunds">${value.refundCount} 笔带退回线索的收入待核对，未算作普通收入或重复冲减。 ›</button>` : ''}`}`;
}
function analysisPage() {
  const value = report(), selection = state.analysisSelection || {};
  const records = selectChartRecords(value.all, selection, state.ledger.plan);
  const refunds = linkedRefundTotals(state.ledger.records);
  const total = records.reduce((sum, record) => sum + (selection.flow === 'income' ? record.amountCents : expenseNet(record, refunds)), 0);
  const title = selection.merchant || (selection.utility === '*' ? '水电燃气' : selection.utility) || selection.category || (selection.flow === 'income' ? '收入构成' : '全部支出分类');
  const slices = detailSlices(value.all, state.ledger.records, state.ledger.plan, selection);
  return `${topbar(e(title), `${sourceLabel(state.source)} · ${value.range.start} — ${value.range.end}`)}<button class="text-button" data-page="report">‹ 返回概览</button><section class="analysis-heading"><span>${selection.flow === 'income' ? '已识别收入' : '净支出'}</span><strong>${money(total)}</strong><small>${records.length} 笔原始流水</small></section><section class="chart-panel"><div class="section-heading"><h2>${selection.utility ? '费用构成' : selection.category || selection.flow ? '交易对象构成' : '分类构成'}</h2></div>${donut(slices, selection.flow === 'income' ? '收入' : '净支出')}</section><button class="primary full" data-action="analysis-records">查看所选范围的 ${records.length} 笔流水</button><button class="secondary full merge-entry" data-action="open-merge">合并几个分类，建立自己的分类</button>`;
}
function recordRow(record) {
  const { kind, direction, sign } = recordAmounts(record, state.ledger.records), refunds = linkedRefundTotals(state.ledger.records);
  const linked = kind === 'refund' && canLinkRefund(recordById(record.mergedPaymentId), record);
  const amount = state.fundsFilter || state.fundsBucket ? record.amountCents : kind === 'returned' ? 0 : ['expense', 'uncertain'].includes(kind) ? expenseNet(record, refunds) : record.amountCents;
  const adjusted = amount !== record.amountCents;
  return `<button class="record-row" data-record="${e(record.id)}"><span class="record-main"><strong>${e(refundParty(record, state.ledger.records) || record.type)}</strong><small>${e(record.item || record.type)}</small><small>${e(displayTime(record))} · ${e(record.source)}</small>${record.userNote ? `<small>我的备注：${e(record.userNote)}</small>` : ''}${record.counterpartyAccount ? `<small>${e(record.counterpartyAccount)}</small>` : ''}</span><span class="record-side"><b class="${['refund', 'income'].includes(kind) ? 'income' : ''}">${amount === 0 ? '' : sign}${money(amount)}</b><small>${linked ? '已匹配退回' : record.bankReference && !record.natureOverride ? '银行卡核对底账' : e(kinds[kind] ?? kind)}</small>${direction === 'other' || direction === 'omitted' ? `<small>${direction === 'other' ? '账单未列收支方向' : '未计入账面流动'}</small>` : ''}${state.fundsFilter || state.fundsBucket ? '<small>账面方向金额</small>' : ''}${adjusted ? `<small>原金额 ${money(record.amountCents)}</small>` : ''}${kind === 'expense' ? `<small>${e(categoryFor(record, state.ledger.plan))} · ${isCategoryConfirmed(record) ? '已确认' : '系统归类'}</small>` : ''}</span></button>`;
}
function filteredRecords() {
  let records = [...report().all].sort((a, b) => b.time.localeCompare(a.time));
  if (state.filter !== 'all') records = records.filter(record => visibleKind(record) === state.filter || state.filter === 'uncategorized' && visibleKind(record) === 'expense' && categoryFor(record, state.ledger.plan) === '待分类');
  if (state.category) records = records.filter(record => visibleKind(record) === 'expense' && categoryFor(record, state.ledger.plan) === state.category);
  if (state.merchant) records = records.filter(record => refundParty(record, state.ledger.records) === state.merchant);
  if (state.month) records = records.filter(record => record.time.startsWith(state.month));
  if (state.utility) records = records.filter(record => state.utility === '*' ? Boolean(utilityType(record)) : utilityType(record) === state.utility);
  if (state.fundsFilter) records = records.filter(record => fundDirection(record) === state.fundsFilter);
  if (state.fundsBucket) records = selectFundBucket(records, state.fundsBucket, state.ledger.records);
  records = searchRecords(records.map(record => ({ ...record, linkedParty: refundParty(record, state.ledger.records) })), state.search);
  if (state.recordSort === 'oldest') records.sort((a, b) => a.time.localeCompare(b.time));
  const refunds = linkedRefundTotals(state.ledger.records);
  const sortAmount = record => state.fundsFilter || state.fundsBucket ? record.amountCents : visibleKind(record) === 'returned' ? 0 : ['expense', 'uncertain'].includes(visibleKind(record)) ? expenseNet(record, refunds) : record.amountCents;
  if (state.recordSort === 'largest') records.sort((a, b) => sortAmount(b) - sortAmount(a) || b.time.localeCompare(a.time));
  if (state.recordSort === 'smallest') records.sort((a, b) => sortAmount(a) - sortAmount(b) || b.time.localeCompare(a.time));
  return records;
}
function pagination(info, target, key = '') {
  if (info.pages <= 1) return '';
  const button = (number, label, disabled) => `<button id="pager-${target}-${e(encodeURIComponent(key))}-${label}" type="button" data-pagination="${target}" data-page-number="${number}" data-page-key="${e(key)}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  return `<nav class="pagination" aria-label="${target === 'group' ? '组内分页' : '列表分页'}">${button(1, '首页', info.page === 1)}${button(info.page - 1, '上一页', info.page === 1)}<span>第 ${info.page} / ${info.pages} 页<small>${info.start}—${info.end} / ${info.total}</small></span>${button(info.page + 1, '下一页', info.page === info.pages)}${button(info.pages, '末页', info.page === info.pages)}</nav>`;
}
function transactionGroup(group, autoExpand = false) {
  const expanded = state.expandedGroups.has(group.key) || autoExpand && !state.collapsedGroups.has(group.key);
  const info = pageItems(group.records, state.groupPages.get(group.key) ?? 1, 10);
  const counts = [['income', '收入'], ['refund', '待核对收入'], ['matched', '已匹配退回'], ['returned', '已退回，实际 0'], ['uncertain', '性质待确认'], ['neutral', '中性交易'], ['excluded', '不计入'], ['deleted', '已删除']];
  const primary = groupPrimary(group, state.ledger.records, Boolean(state.fundsFilter || state.fundsBucket));
  return `<section class="transaction-group"><button id="group-${e(encodeURIComponent(group.key))}" class="transaction-summary" data-expand-group="${e(group.key)}" aria-expanded="${expanded}"><span><strong>${e(group.name)}</strong><small>${group.records.length} 笔 · ${e(group.sources.join(' / '))}</small><small>${counts.filter(([key]) => group[key]).map(([key, label]) => label + (key === 'returned' ? '' : ' ' + money(group[key]))).join(' · ') || '已识别消费'}</small></span><span class="transaction-total"><b>${money(primary.amount)}</b><small>${e(primary.label)} · ${expanded ? '收起 ▴' : '展开 ▾'}</small></span></button>${expanded ? `<div class="group-transactions">${info.items.map(recordRow).join('')}${pagination(info, 'group', group.key)}</div>` : ''}</section>`;
}
function recordsPage() {
  const records = filteredRecords(), value = report(), groups = groupTransactions(records, state.recordView, state.ledger.records, state.ledger.plan);
  const order = new Map(records.map((record, index) => [record.id, index]));
  for (const group of groups) group.records.sort((a, b) => order.get(a.id) - order.get(b.id));
  if (state.recordSort === 'oldest') groups.sort((a, b) => a.records.at(-1).time.localeCompare(b.records.at(-1).time));
  if (['largest', 'smallest'].includes(state.recordSort)) groups.sort((a, b) => (state.recordSort === 'largest' ? -1 : 1) * (groupPrimary(a, state.ledger.records, Boolean(state.fundsFilter || state.fundsBucket)).amount - groupPrimary(b, state.ledger.records, Boolean(state.fundsFilter || state.fundsBucket)).amount));
  const entries = state.recordView === 'none' ? records : groups, info = pageItems(entries, state.recordPage, 20);
  state.recordPage = info.page;
  const body = state.recordView === 'none' ? info.items.map(recordRow).join('') : info.items.map(group => transactionGroup(group, Boolean(state.search.trim()) && groups.length === 1)).join('');
  const label = [sourceLabel(state.source), state.fundsFilter && fundLabels[state.fundsFilter], state.fundsBucket && state.fundsBucket.split(':')[1], state.month && `${state.month} 月流水（当前期间内）`, state.category, state.utility && (state.utility === '*' ? '水电燃气' : state.utility), state.merchant].filter(Boolean).join(' · ');
  return `${topbar('交易流水', label || '按需要筛选和查看，不必一次看完')}${state.recordsBack ? `<button class="text-button" data-action="records-back">‹ 返回${state.recordsBack === 'analysis' ? '构成分析' : '概览'}</button>` : ''}${periodPicker(value)}${recordSummary(records, state.ledger.records, [state.filter !== 'all' && (kinds[state.filter] || '待分类'), label, state.search && `搜索「${state.search}」`].filter(Boolean).join(' · '))}<div class="search-row"><input id="search" type="search" aria-label="搜索交易" placeholder="搜索对象、金额、日期、备注或单号" value="${e(state.search)}" /><select id="filter" aria-label="交易状态"><option value="all">全部性质</option>${[['expense', '消费'], ['uncategorized', '待分类'], ['uncertain', '性质待确认'], ['income', '收入'], ['refund', '待核对收入/退回'], ['returned', '已退回，实际 0'], ['neutral', '中性交易'], ['excluded', '不计入'], ['deleted', '已删除']].map(([key, name]) => `<option value="${key}" ${state.filter === key ? 'selected' : ''}>${name}</option>`).join('')}</select></div>${recordTools(state.recordSort)}<details class="filter-details" ${state.filtersOpen ? "open" : ""}><summary>筛选来源和分类${state.source || state.category || state.utility ? ' · 已筛选' : ''}</summary><div class="record-filter"><label>来源<select id="source-filter"><option value="">全部来源</option>${[...sourceNames(), ...new Set(state.ledger.records.map(record => bankOf(record, state.ledger.records)).filter(Boolean).map(name => 'bank:' + name))].map(source => `<option value="${e(source)}" ${state.source === source ? 'selected' : ''}>${e(source.replace(/^bank:/, '银行卡 · '))}</option>`).join('')}</select></label><label>分类<select id="category-filter"><option value="">全部分类</option>${categoryOptions(state.ledger.plan, state.ledger.records).map(category => `<option ${state.category === category ? 'selected' : ''}>${e(category)}</option>`).join('')}</select></label><label>费用<select id="utility-filter"><option value="">全部项目</option>${[['*', '水电燃气'], ...['水费', '电费', '燃气费', '水电燃气（未拆分）'].map(type => [type, type])].map(([key, name]) => `<option value="${e(key)}" ${state.utility === key ? 'selected' : ''}>${e(name)}</option>`).join('')}</select></label></div></details><div class="segmented record-views" aria-label="明细显示方式">${[['counterparty', '按对象'], ['category', '按类别'], ['none', '逐笔流水']].map(([key, name]) => `<button data-record-view="${key}" aria-pressed="${state.recordView === key}" class="${state.recordView === key ? 'selected' : ''}">${name}</button>`).join('')}</div><p class="list-count">${records.length} 笔${state.recordView === 'none' ? '' : ' · ' + groups.length + ' 组'} · 每页 ${state.recordView === 'none' ? '20 笔' : '20 组'}</p><section class="${state.recordView === 'none' ? 'record-list' : 'record-groups'}">${body || '<p class="empty-inline">没有符合条件的流水，可切换期间或清除筛选。</p>'}</section>${pagination(info, 'records')}`;
}
function rulesPanel() {
  const plan = state.ledger.plan;
  return `<section class="rules-intro"><h2>按自己的习惯分类</h2><p>新建、改名或删除分类，历史统计和以后导入保持一致。删除时选择接收分类，交易与逐笔确认保留。</p><button class="primary" data-action="create-category">新建分类</button> <button class="secondary" data-action="open-merge">合并分类</button>${plan.previous ? '<button class="secondary full" data-action="undo-plan">撤销上次规则修改</button>' : ''}</section><section class="card"><h2>我的分类</h2>${categoryOptions(plan, state.ledger.records).filter(name => name !== '待分类').map(name => `<div class="rule-row"><div><b>${e(name)}</b><small>${state.ledger.records.filter(record => categoryFor(record, plan) === name).length} 笔历史记录</small></div><div><button class="text-button" data-rename-category="${e(name)}">改名</button><button class="text-button" data-delete-category="${e(name)}">删除</button></div></div>`).join('')}</section><section class="card"><h2>分类合并 · ${plan.merges.length}</h2>${plan.merges.map(rule => `<div class="rule-row"><div><b>${e(categoryFor({category:rule.name}, plan))}</b><small>${e(rule.from.join(' + '))}</small><small>当前及后续导入 · 本机记忆</small></div><button class="text-button" data-remove-rule="${e(rule.id)}" data-collection="merges">删除合并规则</button></div>`).join('') || '<p class="muted">还没有自定义合并。</p>'}</section><section class="card"><h2>对象记忆 · ${plan.merchants.length}</h2>${plan.merchants.map(rule => `<div class="rule-row"><div><b>${e(rule.label)}</b><small>${e(rule.source)} · ${e(rule.direction)} → ${rule.nature === 'neutral' ? '不计消费' : e(categoryFor({category:rule.category}, plan))}</small><small>仅后续新记录；押金、借还款等仍留待核对</small></div><button class="text-button" data-remove-rule="${e(rule.id)}" data-collection="merchants">删除</button></div>`).join('') || '<p class="muted">批量确认分类时，可明确勾选记住同对象规则。</p>'}</section>`;
}

function categoryDialog() {
  const draft = state.categoryDraft, deleting = draft.mode === 'delete', title = deleting ? '删除分类' : draft.name ? '重命名分类' : '新建分类';
  return wrapDialog(title, `<h2>${title}</h2><form id="category-form"><p>${e(draft.name)}</p>${deleting ? `<label>将历史记录和未来归类转到<select name="target">${categoryOptions(state.ledger.plan).filter(name => name !== draft.name).map(name => `<option>${e(name)}</option>`).join('')}</select></label><p class="muted">原始分类及人工确认保留，消费总额不变；可撤销此次分类规则修改。</p>` : '<label>分类名称<input name="name" required maxlength="20" placeholder="例如：家人往来" /></label>'}<button class="primary full" type="submit">预览分类变更</button></form>`);
}
function reviewPage() {
  const pending = classificationGroups(state.ledger.records);
  const refunds = state.ledger.records.filter(record => visibleKind(record) === 'refund' && !canLinkRefund(recordById(record.mergedPaymentId), record)).sort((a, b) => b.time.localeCompare(a.time));
  const tabs = `<div class="segmented review-tabs">${[['classification', '待整理'], ['rules', '分类与记忆'], ['refunds', '退回核对']].map(([key, name]) => `<button data-review="${key}" class="${state.reviewMode === key ? 'selected' : ''}">${name}</button>`).join('')}</div>`;
  if (state.reviewMode === 'rules') return `${topbar('分类与记忆', '明确选择一次，后续沿用同一逻辑')}${tabs}${rulesPanel()}`;
  if (state.reviewMode === 'refunds') {
    const info = pageItems(refunds, state.reviewPage, 10);
    const linked = state.ledger.records.filter(record => visibleKind(record) === 'refund' && canLinkRefund(recordById(record.mergedPaymentId), record));
    return `${topbar('退回核对', '先找到同一交易对象，再确认是否为退款')}${tabs}<p class="muted">以下 ${refunds.length} 笔收入带有退回线索，但尚未匹配原支出，不能直接称为已确认退款。也可把核实后的普通收入改为“收入”。</p><section class="card"><h2>待核对收入</h2>${info.items.map(record => `<button class="review-row" data-refund="${e(record.id)}"><span><b>${e(record.counterparty || '来源未提供对象')}</b><small>${e(displayTime(record))} · ${e(record.source)}</small><small>${e(record.item || record.type)}</small></span><strong>${money(record.amountCents)} ›</strong></button>`).join('') || '<p class="muted">暂无待核对的退回线索。</p>'}</section>${pagination(info, 'review')}<details class="card"><summary>已匹配退回 · ${linked.length} 笔</summary>${pageItems(linked, 1, 10).items.map(recordRow).join('')}<button class="text-button" data-open-filter="refund">在分页流水中查看全部</button></details>${state.ledger.conflicts.length ? `<details class="card"><summary>同单号来源差异 · ${state.ledger.conflicts.length} 处</summary><p class="muted">原始来源变化未自动覆盖。可从流水打开对应记录核对原字段。</p>${state.ledger.conflicts.slice(0, 10).map(conflict => `<button class="review-row" data-record="${e(conflict.existing.id)}">${e(conflict.existing.counterparty)} · 查看记录</button>`).join('')}</details>` : ''}`;
  }
  const groups = state.classificationView === 'recognized' ? classificationGroups(state.ledger.records, true).map(group => ({ ...group, records: group.records.filter(record => visibleKind(record) === 'expense' && record.category && record.category !== '待分类') })).filter(group => group.records.length).map(group => ({ ...group, seed: group.records[0], total: group.records.reduce((sum, record) => sum + record.amountCents, 0) })) : pending;
  const info = pageItems(groups, state.reviewPage, 10);
  return `${topbar('整理账本', '优先处理用途不明的记录，系统分类可随时调整')}${tabs}<div class="segmented"><button data-classification-view="pending" class="${state.classificationView === 'pending' ? 'selected' : ''}">需要处理 · ${pending.length} 组</button><button data-classification-view="recognized" class="${state.classificationView === 'recognized' ? 'selected' : ''}">已分类 · 可调整</button></div><p class="muted">这里处理全部已保存数据；批量确认前会列出范围、例外及是否记忆。</p><section class="card">${info.items.map(group => `<button class="group-card" data-classify="${e(group.seed.id)}"><span><b>${e(group.seed.counterparty || group.seed.type)}</b><small>${e(group.seed.source)} · ${group.records.length} 笔 · 原金额 ${money(group.total)}</small><small>${e(group.seed.item)}</small></span><span>一起整理 ›</span></button>`).join('') || '<p class="muted">当前没有待处理分类，可直接看报告。</p>'}</section>${pagination(info, 'review')}`;
}
function mergeDialog() {
  const draft = state.mergeDraft, categories = categoryOptions(state.ledger.plan).filter(category => category !== '待分类');
  return wrapDialog('合并分类', `<p class="eyebrow">分类逻辑保存在本机</p><h2>建立自己的大类</h2><p class="muted">选择至少两个分类，合并到一个新名字。应用于全部已保存数据的展示，以及以后导入；原类别与逐笔确认保留。</p><form id="merge-form"><label>新分类名称<input id="merge-name" name="mergeName" maxlength="20" required placeholder="例如：固定生活开支" value="${e(draft.name)}" /></label><div class="merge-choices">${categories.map(category => `<label><input type="checkbox" data-merge-category="${e(category)}" ${draft.selected.has(category) ? 'checked' : ''} /><span>${e(category)}</span></label>`).join('')}</div><button type="submit" class="primary full">预览合并与未来应用</button></form>`);
}

function importPage() {
  const { imports: allImports, records } = state.ledger;
  const info = pageItems(allImports, state.importPage, 10), imports = info.items;
  const dates = records.map(record => record.time.slice(0, 10)).sort();
  return `${topbar('导入账单', '导入范围与统计期间分别选择')}
    <section class="card source-card"><div class="source-icon wechat">微</div><div><h2>微信</h2><p>支持微信支付导出的 XLSX 账单</p></div><button class="small-button" data-action="choose-file" ${state.busy ? 'disabled' : ''}>${state.busy ? '读取中…' : '选择文件'}</button></section>
    <section class="card source-card"><div class="source-icon alipay">支</div><div><h2>支付宝</h2><p>支持交易明细 CSV，自动识别中文编码</p></div><button class="small-button" data-action="choose-alipay" ${state.busy ? 'disabled' : ''}>选择文件</button></section>
    <section class="card source-card"><div class="source-icon bank">银</div><div><h2>银行卡</h2><p>自动识别宁波银行、招商银行文字版 PDF</p></div><button class="small-button" data-action="choose-bank" ${state.busy ? 'disabled' : ''}>选择文件</button></section>
    <input id="file-input" type="file" accept=".xlsx" hidden /><input id="alipay-input" type="file" accept=".csv" hidden /><input id="bank-input" type="file" accept=".pdf,application/pdf" hidden />
    <details class="card import-help"><summary>如何找到微信账单文件？</summary><p>在微信的“我 → 服务 → 钱包 → 账单”中找到导出或下载账单入口，按所需日期导出用于个人对账的 Excel 文件。不同微信版本的入口名称可能不同。</p><p>将收到的 XLSX 保存到本机，再点“选择文件”。同一份文件可以重新导入，系统会去重并保留你的分类确认。</p></details>
    <details class="card import-help"><summary>支付宝文件说明</summary><p>选择支付宝导出的交易明细 CSV；支持带导出说明的 12 列格式，文件在本机解码。退款单独核对，交易关闭、不计收支和还款不会混入消费。</p></details>
    <details class="card import-help"><summary>银行卡 PDF 说明</summary><p>支持宁波银行十列、招商银行六列文字版 PDF，自动识别银行，在浏览器内解析。宁波银行校验首页汇总，招商银行校验页码与逐笔余额。银行卡先作为核对底账，默认不纳入消费和已识别收入，避免与微信、支付宝重复。导入后进入银行资金流水，可单独查收支、原始余额与来源页码。</p><p>PDF 只有日期，不推测具体时刻；没有交易单号时，使用卡号、日期、收支金额、余额及同组序次生成去重标识，完整行字段用于来源差异核对。扫描件、密码文件、其他银行版式和 ZIP 暂不支持。后续导出内容发生变化时需核对，不按金额猜测合并。</p></details>
    <button class="demo-button" data-action="load-demo" ${state.busy ? 'disabled' : ''}>先用虚构样本体验（金额仅供演示）</button>
    <div class="source-grid">${['云闪付'].map(name => `<div class="source-unavailable"><b>${name}</b><small>待接入真实文件格式</small></div>`).join('')}</div>
    <p class="privacy-note">${isNative ? '文件在设备内解析，账本保存在应用私有文件中。卸载应用会删除账本。' : '文件在此浏览器内解析，账本保存在当前浏览器。清除站点数据会删除账本。'} 当前尚未提供备份迁移。</p><details class="card data-management" ${state.dataManagementOpen ? 'open' : ''}><summary>数据管理</summary><p>清空当前账本、分类和记忆后重新开始，原始文件保留。操作不可撤销。</p><button class="danger" data-action="reset-data">重置所有数据</button></details>
    ${dates.length ? `<section class="card"><h2>本机已保存 ${records.length} 笔</h2><p class="muted">交易日期 ${dates[0]} — ${dates.at(-1)}。交易首尾日期不等于完整覆盖；各文件声明范围见下方。</p></section>` : ''}
    <section class="card"><div class="section-heading"><h2>导入记录</h2><span>${allImports.length} 批</span></div>${imports.map(item => `<div class="import-item"><div><b>${e(item.filename)}</b><small>导入于 ${e(item.at.slice(0, 10))}</small><small>${e(item.coverage || '文件未声明覆盖日期')}</small></div><span>新增 ${item.newCount} · 去重 ${item.duplicateCount} · 差异 ${item.conflictCount} · 异常 ${item.invalidCount}</span></div>${item.problems?.length ? `<details class="import-problems"><summary>查看异常原因</summary>${item.problems.map(problem => `<p>第 ${problem.row} 行：${e(problem.reason)}</p>`).join('')}</details>` : ''}`).join('') || `<p class="muted">还没有导入记录。</p>`}</section>${pagination(info, "imports")}`;
}

function originalDetails(record) {
  const original = sourceRecord(record);
  return `<dl class="detail-grid"><dt>账单备注</dt><dd>${e(original.note || '未提供')}</dd>${original.sourceCategory ? `<dt>来源分类</dt><dd>${e(original.sourceCategory)}</dd><dt>对方账号</dt><dd>${e(original.counterpartyAccount || '未提供')}</dd>` : ''}<dt>商品 / 描述</dt><dd>${e(original.item || '未提供')}</dd><dt>原始金额</dt><dd>${money(original.amountCents)}</dd><dt>原始时间</dt><dd>${e(displayTime(original))}</dd><dt>账单收支方向</dt><dd>${e(original.direction || '未提供')}</dd><dt>交易类型</dt><dd>${e(original.type)}</dd><dt>原始状态</dt><dd>${e(original.status)}</dd><dt>交易单号</dt><dd class="break">${e(original.txId || (record.bankReference ? 'PDF 未提供，使用日期、金额与余额等去重' : '未提供'))}</dd>${record.bankReference ? `<dt>银行卡</dt><dd>${e(original.bankName)} · 尾号 ${e(original.account?.slice(-4))}</dd><dt>该笔记账后余额</dt><dd>${money(original.balanceCents)}</dd><dt>来源位置</dt><dd>第 ${record.sourcePage} 页 · 第 ${record.sourceRow} 笔</dd><dt>对方账号</dt><dd class="break">${e(original.counterpartyAccount || '未提供')}</dd><dt>对方开户行</dt><dd>${e(original.counterpartyBank || '未提供')}</dd>` : ''}<dt>商户单号</dt><dd class="break">${e(original.merchantId || '未提供')}</dd><dt>支付方式</dt><dd>${e(original.method)}</dd><dt>来源文件</dt><dd class="break">${e(record.sourceFile)}</dd></dl>`;
}
function wrapDialog(label, content) {
  return `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-label="${e(label)}" tabindex="-1"><button class="close" data-action="close-modal" aria-label="关闭${e(label)}">✕</button>${state.dialogError ? `<p class="form-error" role="alert">${e(state.dialogError)}</p>` : ''}${content}</section></div>`;
}
function impactMarkup(changes, nextPlan = null) {
  const affected = nextPlan ? state.ledger.records.filter(record => categoryFor(record, state.ledger.plan) !== categoryFor(record, nextPlan)).length : changes.length;
  const { before } = reportImpact(state.ledger.records, changes, state.period, state.source, state.ledger.plan);
  const after = buildReport(replaceRecords(state.ledger.records, changes), state.period, new Date(), state.source, nextPlan ?? state.ledger.plan);
  const names = new Set([...before.categories, ...after.categories].map(([name]) => name));
  const beforeCategories = new Map(before.categories), afterCategories = new Map(after.categories);
  return `<div class="impact-preview"><h3>操作前预览</h3><p>报告来源：${e(sourceLabel(state.source))}${state.source ? " · 所选记录中另有 " + changes.filter(record => record.source !== state.source).length + " 笔属于其他来源" : ""}</p><p>${nextPlan ? affected + ' 笔展示分类更新；原记录不改写。' : changes.length + ' 笔记录'} · 其中 ${changes.filter(record => !inPeriod(record)).length} 笔在当前期间之外</p><p>当前报告消费 <b>${money(before.total)} → ${money(after.total)}</b></p><p>性质待确认 ${money(before.uncertain)} → ${money(after.uncertain)}</p>${[...names].filter(name => (beforeCategories.get(name) ?? 0) !== (afterCategories.get(name) ?? 0)).map(name => `<p>${e(name)}：${money(beforeCategories.get(name) ?? 0)} → ${money(afterCategories.get(name) ?? 0)}</p>`).join('')}<small>报告期间 ${e(before.range.start)} — ${e(before.range.end)}。预览展示这个期间的变化，所选的期间外记录也会保存。</small></div>`;
}
function groupCandidates() {
  const seed = recordById(state.groupSeed);
  if (!seed) return [];
  return relatedRecords(state.ledger.records, seed, state.groupMode).filter(record => state.groupScope === 'all' || inPeriod(record))
    .sort((a, b) => Number(b.id === seed.id) - Number(a.id === seed.id) || b.time.localeCompare(a.time));
}
function groupDialog() {
  const seed = recordById(state.groupSeed);
  const candidates = groupCandidates();
  const selectionNote = state.groupMode === 'item' && !canMatchDescription(seed.item)
    ? '当前描述只有付款方式或通用收款信息，仅列本笔；可用“同一交易对方”查找更多。'
    : ['merchant', 'transfer'].includes(state.groupMode) && (isBroadMerchant(seed) || isTransfer(seed))
      ? '同一对象也可能包含不同用途，默认仅选本笔；请核对备注后勾选其他记录。'
      : '已有逐笔确认默认不勾选。请按商品与实际用途筛选相关记录。';
  return wrapDialog('确认相关分类', `<p class="eyebrow">把相关记录归到同一分类</p><h2>${e(seed.counterparty || seed.type)}</h2><form id="classify-form"><label>相关记录依据<select id="group-mode"><option value="merchant" ${state.groupMode === 'merchant' ? 'selected' : ''}>同一交易对方</option><option value="transfer" ${state.groupMode === 'transfer' ? 'selected' : ''}>同一转账对象（同来源、账号与收支方向）</option><option value="item" ${state.groupMode === 'item' ? 'selected' : ''}>相同商品描述</option><option value="single" ${state.groupMode === 'single' ? 'selected' : ''}>仅这笔记录</option></select></label><label>记录范围<select id="group-scope"><option value="all" ${state.groupScope === 'all' ? 'selected' : ''}>全部已保存历史</option><option value="current" ${state.groupScope === 'current' ? 'selected' : ''}>当前统计期间</option></select></label><label>所选记录的性质<select id="group-treatment"><option value="expense" ${state.groupTreatment === 'expense' ? 'selected' : ''}>计入消费并分类</option><option value="neutral" ${state.groupTreatment === 'neutral' ? 'selected' : ''}>不计消费（如借还款、本人划转、押金）</option></select></label><label>统一归到<select id="group-category" name="category" ${state.groupTreatment === 'expense' ? 'required' : 'disabled'}><option value="">请选择分类</option>${categoryOptions(state.ledger.plan, state.ledger.records).filter(category => category !== '待分类').map(category => `<option ${state.groupCategory === category ? 'selected' : ''}>${e(category)}</option>`).join('')}</select></label><p class="muted">${e(selectionNote)} 你可以排除任意一笔。</p><div class="selection-tools"><button type="button" class="text-button" data-action="select-unconfirmed">选择未确认记录</button><button type="button" class="text-button" data-action="select-none">全部取消</button></div><div class="classification-list">${pageItems(candidates, state.classifyPage, 20).items.map(record => `<label class="classification-record"><input type="checkbox" data-group-id="${e(record.id)}" ${state.groupIds.has(record.id) ? 'checked' : ''} /><span><b>${e(record.item || record.type)} · ${money(record.amountCents)}</b><small>${e(record.counterparty)} · ${e(record.note && record.note !== '/' ? record.note : '无额外备注')}</small><small>${e(displayTime(record))} · ${e(kinds[visibleKind(record)])} · ${e(record.category || '未分类')}</small><small>${isCategoryConfirmed(record) ? '已确认例外，默认保留' : e(record.categoryReason || '用途待确认')}${!inPeriod(record) ? ' · 当前期间之外' : ''}</small></span></label>`).join('') || '<p class="muted">这个范围没有相关记录，请切换范围。</p>'}</div>${pagination(pageItems(candidates, state.classifyPage, 20), "classify")}<div class="classification-footer"><p id="group-selection-summary" class="selection-summary">已选择 ${state.groupIds.size} / ${candidates.length} 笔；其中 ${candidates.filter(record => state.groupIds.has(record.id) && !inPeriod(record)).length} 笔在当前期间之外</p>${state.groupTreatment === 'expense' && candidates.some(record => visibleKind(record) === 'uncertain') ? `<label class="checkbox-label"><input id="group-nature" type="checkbox" ${state.groupNature ? 'checked' : ''} />我确认所选“性质待确认”记录属于消费</label>` : ''}<label class="checkbox-label"><input id="group-remember" type="checkbox" ${state.groupRemember ? 'checked' : ''} ${state.groupMode === 'single' ? 'disabled' : ''} />记住同对象或明确描述规则，用于以后新导入</label><button type="submit" class="primary full">预览分类影响</button></div></form><p class="footnote">本次只处理明确选中的已保存记录；金额、原始来源和已有退款关联保持可追溯。</p>`);
}
function compareDialog() {
  const incoming = recordById(state.selectedRefund);
  if (!incoming) return '';
  const candidates = searchRecords(state.ledger.records.filter(payment => (state.manualMode ? canManuallyLinkRefund(payment, incoming) : canLinkRefund(payment, incoming) || recommendedRefund(payment, incoming)) &&
    state.ledger.records.filter(record => record.id !== incoming.id && record.mergedPaymentId === payment.id && visibleKind(record) === 'refund' && canLinkRefund(payment, record)).reduce((sum, record) => sum + record.amountCents, incoming.amountCents) <= payment.amountCents)
    .sort((a, b) => b.time.localeCompare(a.time)), state.manualSearch);
  const info = pageItems(candidates, state.comparePage, 10);
  const payment = recordById(state.selectedPayment);
  const side = (record, label) => `<div class="compare-side"><h3>${label} · ${e(record.counterparty || '未提供对象')} ${money(record.amountCents)}</h3><p>${e(record.item || record.type)}</p><small>${e(displayTime(record))} · ${e(record.source)} · ${e(record.status)}</small><details><summary>原字段与来源</summary>${originalDetails(record)}</details><div class="edit-actions"><button class="text-button" data-record="${e(record.id)}">修改这笔</button><button class="text-button" data-delete-record="${e(record.id)}">删除这笔</button></div></div>`;
  return wrapDialog('核对退回线索', `<p class="eyebrow">匹配后归到原付款对象</p><h2>核对退回线索</h2>${side(incoming, '待核对收入')}<p class="muted">推荐包括同对象有据候选，以及七日内同额红包/转账。推荐不是确定关系。手动搜索可选择同来源、发生在收入之前且金额足够的原支出，已有退款会占用可关联金额。</p>${!payment ? `<div class="segmented"><button data-action="recommended-refunds" aria-pressed="${!state.manualMode}">推荐范围</button><button data-action="manual-refunds" aria-pressed="${state.manualMode}">搜索全部可关联订单</button></div><input id="refund-search" type="search" aria-label="搜索关联订单" placeholder="对象、金额、日期、备注或完整单号" value="${e(state.manualSearch)}" /><p class="muted">${state.manualMode ? '全部历史可关联原支出' : '推荐范围'} · ${candidates.length} 笔；不受首页期间限制。</p><div class="candidate-list">${info.items.map(record => `<button class="candidate" data-select-payment="${e(record.id)}"><span><b>${e(record.counterparty)}</b><small>${e(record.item)}</small><small>${e(displayTime(record))} · ${e(record.source)}</small><small>单号 ${e(record.txId || '未提供')}</small><small>${e(refundLinkEvidence(record, incoming) || (recommendedRefund(record, incoming) ? '七日内同额红包/转账，仅供人工核对' : '手动选择；请核实对象、备注与原单'))}</small><small>当前净额 ${money(expenseNet(record, linkedRefundTotals(state.ledger.records)))}</small></span><strong>${money(record.amountCents)}</strong></button>`).join('') || '<p class="empty-inline">当前范围没有匹配记录。可切换“搜索全部可关联订单”，用单号或金额查找；也可保留待核对。</p>'}</div>${pagination(info, 'compare')}` : `${side(payment, '原支出')}<p class="muted">关联依据：${e(refundLinkEvidence(payment, incoming) || '由你核对后手动确认；账单本身未能证明对象关系')}。确认后归到「${e(payment.counterparty)}」，按支出减退回计算净额。</p><button class="text-button" data-action="change-payment">重新选择原支出</button><button class="primary full" data-action="preview-merge">预览匹配后的实际净额</button>`}<button class="secondary full" data-action="mark-income">核实为普通收入</button><button class="text-button full" data-action="close-modal">稍后核对</button>`);
}

function editDialog() {
  const record = recordById(state.editId);
  const draft = state.editDraft ?? { amount: (record.amountCents / 100).toFixed(2), time: record.time.replace(' ', 'T'), nature: record.natureOverride ?? 'auto', category: categoryFor(record, state.ledger.plan), note: record.userNote ?? '' };
  return wrapDialog('交易详情', `<p class="eyebrow">${e(record.source)}原始账单 · 逐笔处理</p><h2>${e(record.counterparty || record.type)}</h2><div class="settlement-info"><span>${visibleKind(record) === 'refund' ? canLinkRefund(recordById(record.mergedPaymentId), record) ? '已匹配退回金额' : '待核对金额' : visibleKind(record) === 'income' ? '收入金额' : ['expense', 'returned', 'uncertain'].includes(visibleKind(record)) ? '实际净额' : '账单金额（不计消费）'}</span><b>${money(visibleKind(record) === 'returned' ? 0 : ['expense', 'uncertain'].includes(visibleKind(record)) ? expenseNet(record, linkedRefundTotals(state.ledger.records)) : record.amountCents)}</b><small>原始金额和状态保留在下方</small></div>${recordExplanation(record, state.ledger.records)}${visibleKind(record) === 'refund' && !canLinkRefund(recordById(record.mergedPaymentId), record) ? `<button class="secondary full" data-refund="${e(record.id)}">查找原支出并关联</button>` : ''}<details class="original-details"><summary>查看原始字段与来源</summary>${originalDetails(record)}</details><p class="muted">分类依据：${e(record.categoryReason || '用途待确认')}${isCategoryConfirmed(record) ? ' · 已由你确认' : ''}</p>${record.mergedPaymentId ? `<p class="link-note">已与原支付合并 · <button data-action="unlink">取消合并</button></p>` : ''}
    ${['expense', 'uncertain'].includes(visibleKind(record)) ? `<button class="secondary full" data-classify="${e(record.id)}">把相关记录归到同一分类</button>` : ''}
    <form id="edit-form"><label>当前金额（元）<input name="amount" type="number" step="0.01" min="0" required value="${e(draft.amount)}" /></label><label>${record.timePrecision === 'date' ? '交易日期（来源未提供时刻）' : '交易日期与时间（保留秒）'}<input name="time" type="${record.timePrecision === 'date' ? 'date' : 'datetime-local'}" step="1" required value="${e(record.timePrecision === 'date' ? draft.time.slice(0, 10) : draft.time)}" /></label><label>消费性质<select name="nature"><option value="auto">按账单识别</option>${Object.entries(kinds).filter(([key]) => key !== 'deleted').map(([key, label]) => `<option value="${key}" ${draft.nature === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label>消费分类<select name="category">${categoryOptions(state.ledger.plan, state.ledger.records).map(category => `<option ${draft.category === category ? 'selected' : ''}>${e(category)}</option>`).join('')}</select></label><label>备注<input name="note" value="${e(draft.note)}" placeholder="记录修改原因" /></label><button class="primary full" type="submit">预览此笔修改</button></form><div class="edit-actions"><button data-delete-record="${e(record.id)}" class="text-button">${record.deleted ? '恢复这笔记录' : '删除这笔记录'}</button>${record.previous ? `<button data-action="undo" class="text-button">撤销上次${(record.lastOperation?.size ?? record.lastOperation?.ids?.length ?? 1) > 1 ? `分类（${(record.lastOperation.size ?? record.lastOperation.ids?.length ?? 1)} 笔）` : '修改'}</button>` : ''}</div><p class="footnote">未修改的字段原样保留。删除可从“已删除”恢复；上次修改或整组分类可撤销，后续已改动的记录会受到保护。</p>`);
}
function modal() {
  if (state.resetting) return wrapDialog('重置所有数据', `<h2>重置所有数据</h2><p>将清除当前账本 ${state.ledger.records.length} 笔交易、${state.ledger.imports.length} 次导入、全部退款关联、分类及记忆规则。原始文件不受影响。</p><p>此操作不可撤销，之后可重新导入。输入“重置”后确认。</p><input id="reset-text" aria-label="输入重置" autocomplete="off" /><button class="danger full" data-action="confirm-reset">确认重置所有数据</button><button class="secondary full" data-action="close-modal">取消</button>`);
  if (state.confirmation) return wrapDialog('确认操作', `<p class="eyebrow">核对影响后再保存</p><h2>${e(state.confirmation.title)}</h2>${impactMarkup(state.confirmation.changes, state.confirmation.plan)}<p>${e(state.confirmation.description)}</p><button class="primary full" data-action="commit-operation" ${state.busy ? 'disabled' : ''}>确认${e(state.confirmation.label)}</button><button class="secondary full" data-action="close-modal">返回检查</button>`);
  if (state.categoryDraft) return categoryDialog();
  if (state.periodDraft) return periodDialog();
  if (state.mergeDraft) return mergeDialog();
  if (state.groupSeed) return groupDialog();
  if (state.editId) return editDialog();
  if (state.selectedRefund) return compareDialog();
  return '';
}
function render() {
  const active = document.activeElement;
  const restoreId = active?.id;
  const restoreName = active?.name;
  const selection = active?.selectionStart;
  const oldLabel = document.querySelector('[role="dialog"]')?.getAttribute('aria-label');
  const pages = { analysis: analysisPage, report: reportPage, import: importPage, records: recordsPage, review: reviewPage };
  const dialog = modal();
  app.innerHTML = `<main class="app-shell" ${dialog ? 'inert' : ''}>${state.message ? `<div class="toast" role="status">${e(state.message)}<button data-action="dismiss" aria-label="关闭提示">✕</button></div>` : ''}<div class="page">${pages[state.page]()}</div>${nav()}</main>${dialog}`;
  const currentDialog = app.querySelector('[role="dialog"]');
  let target = restoreId ? document.getElementById(restoreId) : null;
  if (!target && restoreName && oldLabel === currentDialog?.getAttribute('aria-label')) target = app.querySelector(`[name="${CSS.escape(restoreName)}"]`);
  if (currentDialog) {
    if (target && currentDialog.contains(target)) target.focus({ preventScroll: true });
    else currentDialog.focus({ preventScroll: true });
  } else if (target) target.focus({ preventScroll: true });
  if (target?.type === 'search' && selection !== null) target.setSelectionRange(selection, selection);
  const key = `${state.message}|${state.busy}`;
  if (key !== toastKey) {
    toastKey = key; clearTimeout(toastTimer);
    if (state.message && !state.busy && !/失败|无法|无效|错误|请选择|不支持/.test(state.message)) {
      const current = state.message;
      toastTimer = setTimeout(() => { if (state.message === current) { state.message = ''; render(); } }, 5000);
    }
  }
}
async function refresh(message = '', reclassify = false) {
  state.ledger = await loadLedger();
  if (reclassify) {
    const changes = upgradeClassification(state.ledger.records);
    if (changes.length) { await saveRecords(changes); state.ledger = await loadLedger(); }
  }
  state.message = message;
  render();
}
function rememberFocus() {
  const active = document.activeElement;
  if (active && !active.closest('[role="dialog"]')) {
    returnFocus = active.id ? `#${CSS.escape(active.id)}` : active.dataset.record ? `[data-record="${CSS.escape(active.dataset.record)}"]` : active.dataset.classify ? `[data-classify="${CSS.escape(active.dataset.classify)}"]` : active.dataset.refund ? `[data-refund="${CSS.escape(active.dataset.refund)}"]` : active.dataset.review ? `[data-review="${CSS.escape(active.dataset.review)}"]` : '.bottom-nav [aria-current="page"]';
  }
  state.dialogError = '';
}
function clearEditing() { state.editId = null; state.editDraft = null; state.editDirty = false; }
function closeDialog() {
  if (state.busy) return;
  if (state.resetting) state.resetting = false;
  else if (state.confirmation) state.confirmation = null;
  else if (state.categoryDraft) state.categoryDraft = null;
  else if (state.periodDraft) state.periodDraft = null;
  else if (state.mergeDraft) state.mergeDraft = null;
  else if (state.groupSeed) state.groupSeed = null;
  else if (state.editId) {
    if (state.editDirty && !confirm('还有未保存的修改，确定放弃并返回？')) return;
    clearEditing();
  } else { state.selectedRefund = state.selectedPayment = null; }
  state.dialogError = '';
  render();
  if (!app.querySelector('[role="dialog"]')) app.querySelector(returnFocus ?? '.bottom-nav [aria-current="page"]')?.focus({ preventScroll: true });
}
function resetFilters(keepSource = false) { Object.assign(state, { search: '', filter: 'all', category: '', merchant: '', month: '', source: keepSource ? state.source : '', utility: '', fundsFilter: '', fundsBucket: '', recordSort: 'newest', recordsBack: '', recordPage: 1, expandedGroups: new Set(), collapsedGroups: new Set(), groupPages: new Map() }); }
function goPage(page) { state.page = page; clearEditing(); state.selectedRefund = state.selectedPayment = state.groupSeed = state.confirmation = null; render(); window.scrollTo(0, 0); }
function openRecords(filters = {}) { const back = state.page === 'analysis' ? 'analysis' : 'report'; resetFilters(true); Object.assign(state, { recordsBack: back }, filters); goPage('records'); }
function selectGroupDefaults() {
  const seed = recordById(state.groupSeed);
  state.groupIds = new Set(groupCandidates().filter(record => !isCategoryConfirmed(record) && visibleKind(record) === visibleKind(seed)).map(record => record.id));
  if (['merchant', 'transfer'].includes(state.groupMode) && (isBroadMerchant(seed) || isTransfer(seed))) state.groupIds = new Set(isCategoryConfirmed(seed) ? [] : groupCandidates().filter(record => record.id === seed.id).map(record => record.id));
  if (state.groupMode === 'single' && seed && groupCandidates().length) state.groupIds.add(seed.id);
}
function preview(changes, title, label, description = '', plan = null) {
  replaceRecords(state.ledger.records, changes);
  state.confirmation = { changes, title, label, description, plan };
  state.dialogError = '';
  render();
}
async function commit() {
  if (!state.confirmation || state.busy) return;
  state.busy = true;
  try {
    const { changes, label, plan } = state.confirmation;
    replaceRecords(state.ledger.records, changes);
    await saveRecords(changes, plan ?? undefined);
    state.categoryDraft = null;
    state.confirmation = state.groupSeed = state.selectedRefund = state.selectedPayment = state.mergeDraft = state.periodDraft = null;
    clearEditing();
    await refresh(plan && !changes.length ? '分类规则已保存，当前报告与后续导入将沿用。' : `已${label} ${changes.length} 笔，报告已更新。`);
  } finally { state.busy = false; render(); }
}
function friendlyError(error, importing = false) {
  const message = String(error?.message ?? error);
  if (/xlsx|zip|central directory|signature|corrupt|end of data|invalid|not a valid/i.test(message) && !/微信|仅支持|没有可识别|表头/.test(message)) return '文件不是有效的 Excel 账单，或内容已损坏。请重新导出微信 XLSX、支付宝 CSV 或宁波/招商银行 PDF 后再选择。';
  if (/[\u4e00-\u9fff]/.test(message)) return message;
  return importing ? '账单读取失败。请确认文件已下载完整，并使用微信 XLSX、支付宝 CSV 或宁波/招商银行 PDF 重试。' : '本机账本操作未完成，请重试。原有记录仍保留。';
}
async function handleImport(file, demo = false) {
  if (!file || state.busy) return;
  state.busy = true; state.message = '正在读取账单…'; render();
  try {
    const parsed = await parseBillFile(file);
    if (!parsed.records.length) throw new Error('文件没有可导入交易，请检查账单导出范围和异常行。');
    const hasDemo = !demo && state.ledger.records.some(record => record.id.startsWith('wechat:DEMO-'));
    if (hasDemo && !confirm('当前账本含虚构样本。导入这份文件将移除虚构样本及其导入记录，是否继续？')) {
      state.message = '已取消导入，原有账本保留。'; return;
    }
    const result = await importRecords(parsed, file.name, { removeDemo: hasDemo });
    state.page = 'report';
    if (parsed.source === '银行卡') { state.source = '银行卡'; state.overviewMode = 'funds'; }
    await refresh(`${demo ? '虚构样本：' : ''}已导入 ${result.newCount} 笔，去重 ${result.duplicateCount} 笔；冲突 ${result.conflictCount} 处，异常 ${result.invalidCount} 行。`);
  } catch (error) { state.message = friendlyError(error, true); }
  finally { state.busy = false; render(); }
}

async function handleClick(event) {
  const management = event.target.closest('.data-management summary');
  if (management) { state.dataManagementOpen = !management.closest('details').open; return; }
  const summary = event.target.closest('.filter-details summary');
  if (summary) { state.filtersOpen = !summary.closest('details').open; return; }
  const chart = event.target.closest('[data-chart-select]');
  if (chart && JSON.parse(chart.dataset.chartSelect).fundsBucket) { event.preventDefault(); return openRecords({ fundsBucket: JSON.parse(chart.dataset.chartSelect).fundsBucket }); }
  if (chart) { event.preventDefault(); state.analysisSelection = JSON.parse(chart.dataset.chartSelect); return goPage('analysis'); }
  const button = event.target.closest('button');
  if (!button || state.busy) return;
  if (button.dataset.overviewMode) { state.overviewMode = button.dataset.overviewMode; render(); return; }
  if (button.dataset.fundsFilter) return openRecords({ fundsFilter: button.dataset.fundsFilter });
  if (button.dataset.chartTab) { state.chartTab = button.dataset.chartTab; render(); return; }
  if (button.dataset.periodDraft) { state.periodDraft.type = button.dataset.periodDraft; render(); return; }
  if (button.dataset.pagination) {
    const page = Number(button.dataset.pageNumber), target = button.dataset.pagination;
    if (target === 'group') state.groupPages.set(button.dataset.pageKey, page);
    else state[{ records: 'recordPage', review: 'reviewPage', compare: 'comparePage', classify: 'classifyPage', imports: 'importPage' }[target]] = page;
    render(); if (['records', 'review', 'imports'].includes(target)) window.scrollTo({ top: 0, behavior: 'instant' }); return;
  }
  if (button.dataset.removeRule) {
    const plan = removePlanRule(state.ledger.plan, button.dataset.removeRule, button.dataset.collection);
    return preview([], '删除这条分类规则', '保存规则', '删除后不再用于以后导入；原交易与已确认的逐笔修正保留。分类合并删除后恢复原类别展示。', plan);
  }
  if (button.dataset.renameCategory || button.dataset.deleteCategory) { rememberFocus(); state.categoryDraft = { name: button.dataset.renameCategory || button.dataset.deleteCategory, mode: button.dataset.deleteCategory ? 'delete' : 'rename' }; render(); return; }
  if (button.hasAttribute('data-report-source')) { state.source = button.dataset.reportSource; state.recordPage = 1; render(); return; }
  if (button.dataset.utility) return openRecords({ utility: button.dataset.utility, recordView: 'category' });
  if (button.dataset.recordView) { state.recordView = button.dataset.recordView; state.recordPage = 1; render(); return; }
  if (button.dataset.expandGroup) {
    const key = button.dataset.expandGroup;
    if (button.getAttribute('aria-expanded') === 'true') { state.expandedGroups.delete(key); state.collapsedGroups.add(key); }
    else { state.expandedGroups.add(key); state.collapsedGroups.delete(key); }
    render(); return;
  }
  if (button.dataset.page) return goPage(button.dataset.page);
  if (button.dataset.classificationView) { state.classificationView = button.dataset.classificationView; state.reviewPage = 1; render(); return; }
  if (button.dataset.review) { state.reviewMode = button.dataset.review; state.reviewPage = 1; return goPage('review'); }
  if (button.dataset.openFilter) return openRecords({ filter: button.dataset.openFilter });
  if (button.dataset.category) return openRecords({ category: button.dataset.category });
  if (button.dataset.merchant) return openRecords({ merchant: button.dataset.merchant });
  if (button.dataset.month) return openRecords({ month: button.dataset.month });
  if (button.dataset.record) { if (state.editDirty && !confirm('还有未保存的修改，确定放弃并查看另一笔？')) return; rememberFocus(); state.editId = button.dataset.record; state.editDraft = null; state.editDirty = false; render(); return; }
  if (button.dataset.refund) { if (state.editDirty && !confirm('还有未保存的修改，确定放弃并核对退回？')) return; rememberFocus(); state.editId = null; state.editDraft = null; state.editDirty = false; state.selectedRefund = button.dataset.refund; state.selectedPayment = null; state.manualMode = false; state.manualSearch = ''; state.comparePage = 1; render(); return; }
  if (button.dataset.selectPayment) { state.selectedPayment = button.dataset.selectPayment; render(); return; }
  if (button.dataset.classify) {
    rememberFocus(); state.groupSeed = button.dataset.classify; state.groupMode = 'merchant'; state.groupScope = 'all'; state.groupNature = false; state.groupTreatment = 'expense';
    state.groupRemember = false; state.classifyPage = 1;
    const seed = recordById(state.groupSeed); if (isTransfer(seed)) state.groupMode = 'transfer'; state.groupCategory = categoryFor(seed, state.ledger.plan) === '待分类' ? '' : categoryFor(seed, state.ledger.plan);
    selectGroupDefaults(); render(); return;
  }
  if (button.dataset.deleteRecord) {
    rememberFocus(); const record = recordById(button.dataset.deleteRecord);
    preview([withHistory(record, { deleted: !record.deleted })], `${record.deleted ? '恢复' : '删除'}${record.counterparty || '这笔记录'}`, record.deleted ? '恢复' : '删除', '本次只处理这一笔；删除后仍可从明细的“已删除”筛选恢复。'); return;
  }
  const action = button.dataset.action;
  if (action === 'create-category') { rememberFocus(); state.categoryDraft = { name: '', mode: 'create' }; render(); return; }
  if (action === 'manual-refunds' || action === 'recommended-refunds') { state.manualMode = action === 'manual-refunds'; state.manualSearch = ''; state.comparePage = 1; render(); return; }
  if (action === 'reset-data') { rememberFocus(); state.resetting = true; render(); return; }
  if (action === 'confirm-reset') {
    if (app.querySelector('#reset-text').value !== '重置') throw new Error('请输入“重置”以确认清除。');
    state.busy = true;
    try { await resetLedger(); state.resetting = false; state.categoryDraft = state.mergeDraft = state.groupSeed = state.confirmation = state.selectedRefund = state.selectedPayment = null; clearEditing(); resetFilters(); state.period = { type: 'recent1' }; state.overviewMode = 'spending'; state.page = 'report'; await refresh('所有账本数据已重置，可以重新导入。'); }
    finally { state.busy = false; render(); }
    return;
  }
  if (action === 'choose-period') {
    rememberFocus(); const range = periodRange(state.period);
    state.periodDraft = { ...state.period, year: state.period.year ?? new Date().getFullYear(), start: state.period.start ?? range.start, end: state.period.end ?? range.end };
    render(); return;
  }
  if (action === 'apply-period') {
    const draft = state.periodDraft;
    if (draft.type === 'year') draft.year = Number(app.querySelector('#period-year').value);
    if (draft.type === 'custom') {
      draft.start = app.querySelector('#period-start').value; draft.end = app.querySelector('#period-end').value;
      if (!draft.start || !draft.end || draft.start > draft.end) throw new Error('请选择有效的开始和结束日期。');
    }
    state.period = { ...draft }; state.periodDraft = null; state.month = ''; state.recordPage = 1;
    render(); return;
  }
  if (action === 'open-merge') { rememberFocus(); state.mergeDraft = { name: '', selected: new Set() }; render(); return; }
  if (action === 'undo-plan') return preview([], '撤销上次规则修改', '保存规则', '恢复上一套分类合并与对象记忆规则。原始交易和逐笔确认不被改写。', undoPlan(state.ledger.plan));
  if (action === 'analysis-records') {
    const selection = state.analysisSelection || {};
    return openRecords({ category: selection.category ?? '', utility: selection.utility ?? '', merchant: selection.merchant ?? '', filter: selection.flow === 'income' ? 'income' : 'expense' });
  }
  if (action === 'mark-income') {
    const incoming = recordById(state.selectedRefund);
    return preview([withHistory(incoming, { natureOverride: 'income', mergedPaymentId: null })], '确认这笔为普通收入', '确认收入', '此后计入普通收入，不再列为退回线索；可以撤销。');
  }
  if (action === 'choose-bank') return app.querySelector('#bank-input').click();
  if (action === 'choose-alipay') return app.querySelector('#alipay-input').click();
  if (action === 'choose-file') return app.querySelector('#file-input').click();
  if (action === 'close-modal') return closeDialog();
  if (action === 'commit-operation') return commit();
  if (action === 'dismiss') { state.message = ''; render(); return; }
  if (action === 'records-back') return goPage(state.recordsBack || 'report');
  if (action === 'expense-records') return openRecords({ filter: 'expense' });
  if (action === 'all-records') return openRecords();
  if (action === 'clear-filters') { resetFilters(); render(); return; }
  if (action === 'select-unconfirmed') { state.groupIds = new Set(groupCandidates().filter(record => !isCategoryConfirmed(record)).map(record => record.id)); render(); return; }
  if (action === 'select-none') { state.groupIds.clear(); render(); return; }
  if (action === 'change-payment') { state.selectedPayment = null; render(); return; }
  if (action === 'preview-merge') {
    const payment = recordById(state.selectedPayment), refund = recordById(state.selectedRefund);
    if (!canLinkRefund(payment, refund) && !canManuallyLinkRefund(payment, refund)) throw new Error('该订单不符合收支方向、时间、来源或金额要求，请重新选择。');
    const changes = [withHistory(refund, { mergedPaymentId: payment.id, manualRefundLink: canLinkRefund(payment, refund) ? null : payment.id })];
    const next = replaceRecords(state.ledger.records, changes);
    preview(changes, '确认原支出与退回的关系', '匹配', `原金额 ${money(payment.amountCents)}，匹配后实际净额 ${money(expenseNet(payment, linkedRefundTotals(next)))}。原账单已记退回的金额不重复扣减。`); return;
  }
  if (action === 'load-demo') {
    if (state.ledger.records.some(record => !record.id.startsWith('wechat:DEMO-'))) throw new Error('已有正式账单。请在单独的浏览器配置中体验虚构样本。');
    const response = await fetch('/demo-wechat.xlsx');
    if (!response.ok) throw new Error('虚构样本加载失败，请稍后重试。');
    return handleImport(new File([await response.blob()], '虚构微信账单.xlsx'), true);
  }
  const record = recordById(state.editId);
  if (action === 'unlink' && record) { preview([withHistory(record, { mergedPaymentId: null, manualRefundLink: null })], '取消支付退款关联', '取消关联'); return; }
  if (action === 'undo' && record) { preview(undoRecords(state.ledger.records, record), '撤销上次操作', '撤销', '恢复该次操作前的分类、时间、金额、性质与退款关联。'); }
}
function showError(error, importing = false) {
  if (app.querySelector('[role="dialog"]')) state.dialogError = friendlyError(error, importing);
  else state.message = friendlyError(error, importing);
  render();
}
app.addEventListener('click', event => { handleClick(event).catch(showError); });
app.addEventListener('change', event => {
  const target = event.target;
  if (target.id === 'bank-filter') { state.source = target.value; state.recordPage = 1; render(); return; }
  if (['file-input', 'alipay-input', 'bank-input'].includes(target.id)) { handleImport(target.files?.[0]).catch(error => showError(error, true)); return; }
  if (target.id === 'record-sort') { state.recordSort = target.value; state.recordPage = 1; render(); }
  if (target.id === 'filter') { state.filter = target.value; state.recordPage = 1; render(); }
  if (target.id === 'category-filter') { state.category = target.value; state.recordPage = 1; render(); }
  if (target.id === 'source-filter') { state.source = target.value; state.recordPage = 1; render(); }
  if (target.id === 'utility-filter') { state.utility = target.value; state.recordPage = 1; render(); }
  if (target.id === 'group-mode' || target.id === 'group-scope') { state.classifyPage = 1; if (target.value === 'single') state.groupRemember = false; state[target.id === 'group-mode' ? 'groupMode' : 'groupScope'] = target.value; selectGroupDefaults(); render(); }
  if (target.id === 'group-treatment') { state.groupTreatment = target.value; render(); }
  if (target.id === 'group-category') state.groupCategory = target.value;
  if (target.id === 'group-remember') state.groupRemember = target.checked;
  if (target.dataset.mergeCategory) { if (target.checked) state.mergeDraft.selected.add(target.dataset.mergeCategory); else state.mergeDraft.selected.delete(target.dataset.mergeCategory); }
  if (target.id === 'group-nature') state.groupNature = target.checked;
  if (target.dataset.groupId) {
    if (target.checked) state.groupIds.add(target.dataset.groupId); else state.groupIds.delete(target.dataset.groupId);
    app.querySelector('#group-selection-summary').textContent = `已选择 ${state.groupIds.size} / ${groupCandidates().length} 笔；其中 ${groupCandidates().filter(record => state.groupIds.has(record.id) && !inPeriod(record)).length} 笔在当前期间之外`;
  }
});
let composing = false;
app.addEventListener('compositionstart', () => { composing = true; });
app.addEventListener('compositionend', event => { composing = false; if (event.target.id === 'refund-search') { state.manualSearch = event.target.value; state.comparePage = 1; render(); } if (event.target.id === 'search') { state.search = event.target.value; state.recordPage = 1; render(); } });
app.addEventListener('input', event => {
  if (event.target.id === 'refund-search' && !composing) { state.manualSearch = event.target.value; state.comparePage = 1; render(); }
  if (event.target.id === 'search' && !composing) { state.search = event.target.value; state.recordPage = 1; render(); }
  if (event.target.id === 'merge-name') state.mergeDraft.name = event.target.value;
  if (event.target.closest('#edit-form')) { state.editDirty = true; state.editDraft = Object.fromEntries(new FormData(app.querySelector('#edit-form'))); }
});
app.addEventListener('submit', event => {
  if (!['edit-form', 'classify-form', 'merge-form', 'category-form'].includes(event.target.id)) return;
  event.preventDefault();
  try {
    if (event.target.id === 'category-form') {
      const fields = Object.fromEntries(new FormData(event.target)), draft = state.categoryDraft;
      const plan = draft.mode === 'delete' ? deleteCategory(state.ledger.plan, draft.name, fields.target) : draft.mode === 'rename' ? renameCategory(state.ledger.plan, draft.name, fields.name) : createCategory(state.ledger.plan, fields.name);
      preview([], '更新我的分类', '保存分类', '历史和以后导入使用新分类；保留源记录与人工确认，消费总额不变，可撤销规则修改。', plan);
    } else if (event.target.id === 'merge-form') {
      const plan = mergeCategories(state.ledger.plan, [...state.mergeDraft.selected], state.mergeDraft.name);
      preview([], `合并为「${state.mergeDraft.name.trim()}」`, '保存规则', '应用于全部已保存交易的分类展示及后续导入；原类别和逐笔确认保留，净额不变。可以删除或撤销规则。', plan);
    } else if (event.target.id === 'edit-form') {
      state.editDraft = Object.fromEntries(new FormData(event.target));
      const original = recordById(state.editId);
      if (state.editDraft.category === categoryFor(original, state.ledger.plan)) state.editDraft.category = original.category ?? '待分类';
      preview([editRecord(recordById(state.editId), state.editDraft)], '修改这笔交易', '保存修改', '原始账单字段保留，只有本次填写的修正生效。');
    } else {
      const changes = classifyRecords(state.ledger.records, [...state.groupIds], state.groupCategory, state.groupNature, state.groupTreatment, categoryOptions(state.ledger.plan, state.ledger.records));
      const plan = state.groupRemember ? rememberMerchant(state.ledger.plan, recordById(state.groupSeed), state.groupMode, state.groupCategory, state.groupTreatment) : null;
      preview(changes, state.groupTreatment === 'neutral' ? '所选记录不计消费' : `统一归入${state.groupCategory}`, '分类', `所选记录更新，未选及逐笔例外保留。${plan ? '同时记住本次对象规则，用于以后新导入；押金、借还款等不自动套用。规则可单独删除或撤销。' : '本次不创建未来对象规则。'}本组修改可撤销。`, plan);
    }
  } catch (error) { showError(error); }
});
document.addEventListener('keydown', event => {
  const dialog = app.querySelector('[role="dialog"]');
  if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-chart-select]")) { event.preventDefault(); event.target.dispatchEvent(new MouseEvent("click", { bubbles: true })); return; }
  if (!dialog) return;
  if (event.key === 'Escape') { event.preventDefault(); closeDialog(); }
  if (event.key === 'Tab') {
    const items = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, a[href], [tabindex="0"]')].filter(item => item.getClientRects().length);
    const first = items[0], last = items.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !items.includes(document.activeElement))) { event.preventDefault(); first?.focus(); }
  }
});
refresh('', true).catch(error => { app.textContent = `无法打开本机账本：${friendlyError(error)}`; });
