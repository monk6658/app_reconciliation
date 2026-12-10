import './style.css';
import { CATEGORIES, buildReport, formatDate, money, periodRange, visibleKind } from './domain.js';
import { parseWechatFile } from './parser.js';
import { importRecords, loadLedger, saveRecord } from './store.js';
import { coverageStatus } from './coverage.js';
import { Capacitor } from '@capacitor/core';

const app = document.querySelector('#app');
const state = {
  page: 'report', period: { type: 'recent12' }, ledger: { records: [], imports: [], conflicts: [] },
  message: '', selectedRefund: null, search: '', filter: 'all', editId: null, busy: false
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const today = () => formatDate(new Date());
const e = escapeHtml;
const isNative = Capacitor.isNativePlatform();

function topbar(title, subtitle = '') {
  return `<header class="topbar"><div><p class="eyebrow">拾账 · 本机账本</p><h1>${title}</h1>${subtitle ? `<p class="subtitle">${subtitle}</p>` : ''}</div><span class="local-badge">${isNative ? '保存在本机应用' : '仅保存在当前浏览器'}</span></header>`;
}

function nav() {
  return `<nav class="bottom-nav" aria-label="主导航">
    <button data-page="report" class="${state.page === 'report' ? 'active' : ''}"><span class="nav-icon">▣</span>概览</button>
    <button data-page="records" class="${state.page === 'records' ? 'active' : ''}"><span class="nav-icon">☷</span>明细</button>
    <button data-page="review" class="${state.page === 'review' ? 'active' : ''}"><span class="nav-icon">◇</span>待核对</button>
    <button data-page="import" class="${state.page === 'import' ? 'active' : ''}"><span class="nav-icon">＋</span>导入</button>
  </nav>`;
}

function periodPicker(report) {
  const period = state.period;
  return `<section class="period-panel">
    <div class="segmented" role="group" aria-label="统计期间">
      ${[['recent12', '近一年'], ['recent3', '近三个月'], ['custom', '自定义'], ['year', '自然年']].map(([type, label]) => `<button data-period="${type}" class="${period.type === type ? 'selected' : ''}">${label}</button>`).join('')}
    </div>
    ${period.type === 'custom' ? `<div class="date-fields"><label>开始日期<input id="start-date" type="date" value="${e(period.start)}" /></label><label>结束日期<input id="end-date" type="date" value="${e(period.end)}" /></label><button data-action="apply-custom" class="small-button">查看</button></div>` : ''}
    ${period.type === 'year' ? `<div class="year-row"><label>选择年份 <input id="year-select" type="number" min="1900" max="2100" value="${Number(period.year)}" /></label></div>` : ''}
    <p class="period-caption">${e(report.range.start)} — ${e(report.range.end)}${period.type.startsWith('recent') ? ' · 截至昨天 23:59，不含今天' : ''}</p>
  </section>`;
}

function reportPage() {
  const report = buildReport(state.ledger.records, state.period);
  const hasData = state.ledger.records.length > 0;
  const coverage = coverageStatus(state.ledger.imports, report.range);
  const categoryMax = Math.max(1, ...report.categories.map(([, value]) => value));
  const monthMax = Math.max(1, ...report.months.map(([, value]) => value));
  return `${topbar('消费概览', '从已保存的账单中查看每一笔花费')}
    ${periodPicker(report)}
    ${hasData && coverage !== 'complete' ? `<div class="coverage-warning">${coverage === 'unknown' ? '无法从导入文件确认这个期间的完整覆盖范围。' : '导入文件声明的覆盖范围未包含这个期间的全部日期。'} 以下金额仅代表已导入数据。</div>` : ''}
    ${!hasData ? `<section class="empty-state"><div class="empty-illustration">账</div><h2>先导入第一份账单</h2><p>选择微信导出的 XLSX 文件，交易会保存在此浏览器。以后可以补充重叠区间的文件。</p><button class="primary" data-page="import">导入微信账单</button></section>` : `
    <section class="hero-card"><p>当前期间已识别消费净额</p><strong>${money(report.total)}</strong><div class="hero-details"><span>原支付 ${money(report.gross)}</span><span>已确认退款 −${money(report.refunded)}</span></div></section>
    <div class="stat-grid"><div class="stat"><span>待分类消费</span><strong>${money(report.uncategorized)}</strong></div><div class="stat"><span>性质待确认支出</span><strong>${money(report.uncertain)}</strong></div></div>
    ${(report.refundCount || report.paymentStatusCount || state.ledger.conflicts.length) ? `<button class="notice" data-page="review"><strong>有账目需要核对 →</strong><span>${report.refundCount} 笔未关联退款 · ${report.paymentStatusCount} 笔原支付显示退款状态 · ${state.ledger.conflicts.length} 处同单号差异</span><small>未确认退款尚未冲减上方消费额</small></button>` : ''}
    <section class="card"><div class="section-heading"><h2>消费分类</h2><button data-page="records">看明细 →</button></div><p class="muted">关键词分类是待核对建议，可在明细中逐笔修改。</p>${report.categories.length ? report.categories.map(([name, value]) => `<div class="bar-row"><div class="bar-label"><span>${e(name)}</span><b>${money(value)}</b></div><div class="bar-track"><span style="width:${Math.max(0, Math.min(100, value / categoryMax * 100))}%"></span></div></div>`).join('') : `<p class="muted">这个期间还没有可计入的消费。</p>`}</section>
    <section class="card"><div class="section-heading"><h2>月度趋势</h2><span>按支付发生月</span></div>${report.months.length ? `<div class="month-chart">${report.months.map(([month, value]) => `<div class="month-bar" title="${e(month)} ${money(value)}"><b>${money(value)}</b><div style="height:${Math.max(3, Math.min(100, value / monthMax * 100))}%"></div><small>${e(month.slice(5))}月</small></div>`).join('')}</div>` : `<p class="muted">暂无月度数据。</p>`}</section>
    <section class="card"><div class="section-heading"><h2>交易对方</h2><span>当前期间</span></div>${report.merchants.map(([name, value]) => `<div class="list-line"><span>${e(name)}</span><b>${money(value)}</b></div>`).join('') || `<p class="muted">暂无数据。</p>`}</section>
    <p class="footnote">统计只对已识别消费与已确认关联退款计算。转账、红包等性质待确认支出单列；未关联退款和原支付退款状态需要逐笔核对。</p>`}
  `;
}

function importPage() {
  const { imports } = state.ledger;
  return `${topbar('导入账单', '先选来源，再选本机文件')}
    <section class="card source-card"><div class="source-icon wechat">微</div><div><h2>微信</h2><p>当前支持微信支付导出的 XLSX 账单</p></div><button class="small-button" data-action="choose-file">选择文件</button></section>
    <input id="file-input" type="file" accept=".xlsx" hidden />
    <button class="demo-button" data-action="load-demo">先用虚构样本体验（金额仅供演示）</button>
    <div class="source-grid">${[['支付宝', '支'], ['云闪付', '云'], ['银行卡', '银']].map(([name, icon]) => `<div class="source-unavailable"><span>${icon}</span><b>${name}</b><small>待接入真实文件格式</small></div>`).join('')}</div>
    <p class="privacy-note">${isNative ? '文件在设备内解析，账本保存在应用私有文件中。卸载应用会删除账本；当前尚未提供备份迁移。' : '文件在当前设备的浏览器内解析，交易保存在此浏览器的本机存储。请勿清除浏览器站点数据；当前尚未提供备份迁移。'}</p>
    <section class="card"><div class="section-heading"><h2>导入记录</h2><span>${imports.length} 批</span></div>${imports.length ? imports.map(item => `<div class="import-item"><div><b>${e(item.filename)}</b><small>${e(item.at.slice(0, 10))} · ${e(item.coverage.replace(/\[[^\]]*\]/g, '[日期]'))}</small></div><span>新增 ${item.newCount} · 去重 ${item.duplicateCount} · 冲突 ${item.conflictCount} · 异常 ${item.invalidCount}</span></div>${item.problems?.length ? `<details class="import-problems"><summary>查看异常行原因</summary>${item.problems.map(problem => `<p>第 ${problem.row} 行：${e(problem.reason)}</p>`).join('')}</details>` : ''}`).join('') : `<p class="muted">还没有导入记录。</p>`}</section>`;
}

function recordRow(record) {
  const kind = visibleKind(record);
  const labels = { expense: '消费', uncertain: '性质待确认', refund: '待关联退款', income: '收入', neutral: '中性', excluded: '未成功', deleted: '已删除' };
  const activeLink = kind === 'refund' && state.ledger.records.some(item => item.id === record.mergedPaymentId && visibleKind(item) === 'expense');
  return `<button class="record-row" data-record="${e(record.id)}"><div class="record-main"><strong>${e(record.counterparty || record.type)}</strong><small>${e(record.time)} · ${e(record.type)}</small></div><div class="record-side"><b class="${kind === 'refund' || kind === 'income' ? 'income' : ''}">${kind === 'refund' || kind === 'income' ? '+' : '−'}${money(record.amountCents)}</b><small>${activeLink ? '已关联退款' : e(labels[kind] ?? kind)}${kind === 'expense' ? ` · ${e(record.category)}` : ''}</small></div></button>`;
}

function recordsPage() {
  const report = buildReport(state.ledger.records, state.period);
  const text = state.search.trim().toLowerCase();
  let records = [...report.all].sort((a, b) => b.time.localeCompare(a.time));
  if (state.filter !== 'all') records = records.filter(record => visibleKind(record) === state.filter || state.filter === 'uncategorized' && visibleKind(record) === 'expense' && record.category === '待分类');
  if (text) records = records.filter(record => `${record.counterparty} ${record.item} ${record.type} ${record.txId}`.toLowerCase().includes(text));
  return `${topbar('交易明细', '点击记录可查看原始字段并逐笔修正')}${periodPicker(report)}
    <div class="search-row"><input id="search" type="search" placeholder="搜索交易对方、商品或单号" value="${e(state.search)}" /><select id="filter"><option value="all">全部状态</option>${[['expense', '消费'], ['uncategorized', '待分类'], ['uncertain', '性质待确认'], ['refund', '退款'], ['deleted', '已删除']].map(([key, label]) => `<option value="${key}" ${state.filter === key ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
    <p class="list-count">${records.length} 笔 · ${e(report.range.start)} — ${e(report.range.end)}</p><section class="record-list">${records.slice(0, 500).map(recordRow).join('') || `<div class="card muted">没有符合条件的记录。</div>`}</section>${records.length > 500 ? `<p class="footnote">当前仅展示前 500 笔；请缩小搜索范围。</p>` : ''}`;
}

function reviewPage() {
  const refunds = state.ledger.records.filter(record => visibleKind(record) === 'refund' && !state.ledger.records.some(payment => payment.id === record.mergedPaymentId && visibleKind(payment) === 'expense')).sort((a, b) => b.time.localeCompare(a.time));
  const status = state.ledger.records.filter(record => visibleKind(record) === 'expense' && /退款|退还/.test(record.status) && !state.ledger.records.some(refund => !refund.deleted && refund.mergedPaymentId === record.id));
  const conflictCount = state.ledger.conflicts.length;
  return `${topbar('待核对', '退款和状态变化由你逐笔决定')}
    <div class="review-summary"><strong>${refunds.length + status.length + conflictCount}</strong><span>处待检查线索</span></div>
    <section class="card"><div class="section-heading"><h2>独立退款记录</h2><span>${refunds.length} 笔</span></div><p class="muted">退款不会自动冲减消费。选择一笔后对照原支付，再决定是否合并。</p>${refunds.map(record => `<button class="review-row" data-refund="${e(record.id)}"><span><b>${e(record.counterparty || record.type)}</b><small>${e(record.time)} · ${e(record.type)}</small></span><strong>+${money(record.amountCents)} →</strong></button>`).join('') || `<p class="muted">暂无未关联退款。</p>`}</section>
    <section class="card"><div class="section-heading"><h2>原支付显示退款状态</h2><span>${status.length} 笔</span></div><p class="muted">这类原支付仍按支付金额暂列，核对独立退款后再决定是否冲减。</p>${status.slice(0, 100).map(record => `<button class="review-row" data-record="${e(record.id)}"><span><b>${e(record.counterparty || record.type)}</b><small>${e(record.time)} · ${e(record.status)}</small></span><strong>${money(record.amountCents)} →</strong></button>`).join('') || `<p class="muted">暂无此类记录。</p>`}</section>
    <section class="card"><div class="section-heading"><h2>同交易单号内容差异</h2><span>${conflictCount} 处</span></div><p class="muted">新内容已保留在本机待核对，没有覆盖原记录，也未重复计额。</p>${state.ledger.conflicts.slice(0, 50).map(conflict => `<div class="conflict"><b>${e(conflict.existing.counterparty)}</b><small>原：${e(conflict.existing.status)} / ${money(conflict.existing.amountCents)}</small><small>新：${e(conflict.incoming.status)} / ${money(conflict.incoming.amountCents)}</small></div>`).join('') || `<p class="muted">暂无差异。</p>`}</section>`;
}

function modal() {
  if (state.selectedRefund) {
    const refund = state.ledger.records.find(record => record.id === state.selectedRefund);
    if (!refund) return '';
    const payments = state.ledger.records.filter(record => visibleKind(record) === 'expense' && record.time <= refund.time && record.amountCents >= refund.amountCents && !state.ledger.records.some(item => !item.deleted && item.mergedPaymentId === record.id))
      .map(payment => ({ payment, score: (payment.counterparty === refund.counterparty ? 2 : 0) + (payment.amountCents >= refund.amountCents ? 1 : 0) }))
      .sort((a, b) => b.score - a.score || b.payment.time.localeCompare(a.payment.time)).slice(0, 60);
    return `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="比对退款"><button class="close" data-action="close-modal">✕</button><p class="eyebrow">存疑订单 · 原始来源可追溯</p><h2>选择对应的原支付</h2><div class="compare-side"><small>微信 · 后续退款</small><strong>${e(refund.counterparty)} · +${money(refund.amountCents)}</strong><span>${e(refund.time)} · ${e(refund.status)}</span><span>交易单号 ${e(refund.txId)}</span></div><p class="muted">下列仅是候选排序，不代表已确认关联。请核对时间、交易对方、订单号和金额。</p><div class="candidate-list">${payments.map(({ payment }) => `<button class="candidate" data-merge="${e(payment.id)}"><span><b>${e(payment.counterparty)}</b><small>${e(payment.time)} · ${e(payment.status)}</small><small>单号 ${e(payment.txId)}</small></span><strong>${money(payment.amountCents)}<small>合并后 ${money(payment.amountCents - refund.amountCents)}</small></strong></button>`).join('') || `<p>没有可选的原支付。</p>`}</div><button class="secondary full" data-action="close-modal">暂不处理</button></div></div>`;
  }
  if (state.editId) {
    const record = state.ledger.records.find(item => item.id === state.editId);
    if (!record) return '';
    return `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="交易详情"><button class="close" data-action="close-modal">✕</button><p class="eyebrow">${e(record.source)}原始账单 · 逐笔处理</p><h2>${e(record.counterparty || record.type)}</h2><div class="detail-grid"><span>交易类型</span><b>${e(record.type)}</b><span>原始金额</span><b>${money(record.raw?.[5] ? Math.round(Number(record.raw[5]) * 100) : record.amountCents)}</b><span>当前状态</span><b>${e(record.status)}</b><span>交易单号</span><b class="break">${e(record.txId)}</b><span>来源文件</span><b class="break">${e(record.sourceFile)}</b></div>
      ${record.mergedPaymentId ? `<p class="link-note">已与原支付合并 · <button data-action="unlink">取消合并</button></p>` : ''}
      <form id="edit-form"><label>当前金额（元）<input name="amount" type="number" step="0.01" min="0" required value="${(record.amountCents / 100).toFixed(2)}" /></label><label>交易日期与时间<input name="time" type="datetime-local" required value="${e(record.time.replace(' ', 'T'))}" /></label><label>消费性质<select name="nature"><option value="auto">按账单识别</option>${[['expense', '消费'], ['uncertain', '性质待确认'], ['refund', '退款'], ['income', '其他收入'], ['neutral', '中性交易'], ['excluded', '不计入']].map(([key, label]) => `<option value="${key}" ${record.natureOverride === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label>消费分类<select name="category">${CATEGORIES.map(category => `<option value="${e(category)}" ${record.category === category ? 'selected' : ''}>${e(category)}</option>`).join('')}</select></label><label>备注<input name="note" value="${e(record.userNote ?? '')}" placeholder="可记录修改原因" /></label><button class="primary full" type="submit">保存此笔修改</button></form>
      <div class="edit-actions"><button data-action="toggle-delete" class="text-button">${record.deleted ? '恢复这笔记录' : '删除这笔记录'}</button>${record.previous ? `<button data-action="undo" class="text-button">撤销上次修改</button>` : ''}</div><p class="footnote">原始账单字段保留；修改只影响这笔交易。删除后仍可从“已删除”筛选中恢复。</p></div></div>`;
  }
  return '';
}

function render() {
  const pages = { report: reportPage, import: importPage, records: recordsPage, review: reviewPage };
  app.innerHTML = `<main class="app-shell">${state.message ? `<div class="toast" role="status">${e(state.message)}<button data-action="dismiss">✕</button></div>` : ''}<div class="page">${pages[state.page]()}</div>${nav()}</main>${modal()}`;
}

async function refresh(message = '') {
  state.ledger = await loadLedger();
  state.message = message;
  render();
}

app.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.page) { state.page = button.dataset.page; state.editId = state.selectedRefund = null; render(); return; }
  if (button.dataset.period) {
    const type = button.dataset.period;
    state.period = type === 'custom' ? { type, start: periodRange({ type: 'recent3' }).start, end: today() } : type === 'year' ? { type, year: new Date().getFullYear() } : { type };
    render(); return;
  }
  if (button.dataset.record) { state.editId = button.dataset.record; render(); return; }
  if (button.dataset.refund) { state.selectedRefund = button.dataset.refund; render(); return; }
  if (button.dataset.merge) {
    const payment = state.ledger.records.find(record => record.id === button.dataset.merge);
    const refund = state.ledger.records.find(record => record.id === state.selectedRefund);
    if (payment && refund && visibleKind(payment) === 'expense' && visibleKind(refund) === 'refund' && payment.amountCents >= refund.amountCents && !state.ledger.records.some(item => !item.deleted && item.mergedPaymentId === payment.id && item.id !== refund.id) && confirm(`确认将退款 ${money(refund.amountCents)} 关联到支付 ${money(payment.amountCents)}？净消费为 ${money(payment.amountCents - refund.amountCents)}。`)) {
      await saveRecord({ ...refund, mergedPaymentId: payment.id });
      state.selectedRefund = null;
      await refresh('已合并支付与退款，报告已更新。');
    }
    return;
  }
  const action = button.dataset.action;
  if (action === 'choose-file') { document.querySelector('#file-input').click(); return; }
  if (action === 'load-demo') {
    if (state.busy) return;
    if (state.ledger.records.some(record => !record.id.startsWith('wechat:DEMO-'))) {
      state.message = '当前账本已有正式数据。请在另一个浏览器配置文件中体验虚构样本。'; render(); return;
    }
    state.busy = true;
    try {
      const response = await fetch('/demo-wechat.xlsx');
      if (!response.ok) throw new Error('示例文件加载失败。');
      const file = new File([await response.blob()], '虚构微信账单.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const parsed = await parseWechatFile(file);
      const result = await importRecords(parsed, file.name);
      state.page = 'report';
      await refresh(`虚构样本：新增 ${result.newCount} 笔，去重 ${result.duplicateCount} 笔。`);
    } catch (error) { state.message = error.message; render(); }
    finally { state.busy = false; }
    return;
  }
  if (action === 'close-modal') { state.editId = state.selectedRefund = null; render(); return; }
  if (action === 'dismiss') { state.message = ''; render(); return; }
  if (action === 'apply-custom') {
    const start = document.querySelector('#start-date').value, end = document.querySelector('#end-date').value;
    if (!start || !end || start > end) { state.message = '请选择有效的开始和结束日期。'; render(); return; }
    state.period = { type: 'custom', start, end }; render(); return;
  }
  const record = state.ledger.records.find(item => item.id === state.editId);
  if (!record) return;
  if (action === 'toggle-delete') {
    if (!record.deleted && !confirm('确定删除这笔记录？删除后可从明细的“已删除”筛选中恢复。')) return;
    await saveRecord({ ...record, deleted: !record.deleted }); state.editId = null; await refresh(record.deleted ? '记录已恢复。' : '记录已删除，可从明细恢复。');
  } else if (action === 'unlink') {
    await saveRecord({ ...record, mergedPaymentId: null }); state.editId = null; await refresh('已取消退款关联。');
  } else if (action === 'undo' && record.previous) {
    const previous = record.previous; await saveRecord({ ...record, ...previous, previous: null }); state.editId = null; await refresh('已撤销上次修改。');
  }
});

app.addEventListener('change', async event => {
  if (event.target.id === 'file-input') {
    const file = event.target.files?.[0];
    if (!file || state.busy) return;
    state.busy = true; state.message = '正在读取账单…'; render();
    try {
      const parsed = await parseWechatFile(file);
      if (!parsed.records.length) throw new Error('文件没有可导入的交易；请检查导出范围。');
      const hasDemo = state.ledger.records.some(record => record.id.startsWith('wechat:DEMO-'));
      if (hasDemo && !confirm('当前账本含虚构样本。导入真实账单时将先移除虚构样本及其导入记录，是否继续？')) return;
      const result = await importRecords(parsed, file.name, { removeDemo: hasDemo });
      state.page = 'report';
      await refresh(`已导入 ${result.newCount} 笔，去重 ${result.duplicateCount} 笔；冲突 ${result.conflictCount} 处，异常 ${result.invalidCount} 行。`);
    } catch (error) { state.message = error.message; render(); }
    finally { state.busy = false; }
  }
  if (event.target.id === 'year-select') { const year = Number(event.target.value); if (year >= 1900 && year <= 2100) { state.period = { type: 'year', year }; render(); } }
  if (event.target.id === 'filter') { state.filter = event.target.value; render(); }
});

app.addEventListener('input', event => {
  if (event.target.id === 'search') {
    const cursor = event.target.selectionStart;
    state.search = event.target.value;
    render();
    const input = document.querySelector('#search'); input.focus(); input.setSelectionRange(cursor, cursor);
  }
});

app.addEventListener('submit', async event => {
  if (event.target.id !== 'edit-form') return;
  event.preventDefault();
  const record = state.ledger.records.find(item => item.id === state.editId);
  const form = new FormData(event.target);
  const amountCents = Math.round(Number(form.get('amount')) * 100);
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) { state.message = '金额无效。'; render(); return; }
  const linkedPayment = state.ledger.records.find(item => item.id === record.mergedPaymentId);
  const linkedRefund = state.ledger.records.find(item => item.mergedPaymentId === record.id && visibleKind(item) === 'refund');
  if (linkedPayment && amountCents > linkedPayment.amountCents || linkedRefund && amountCents < linkedRefund.amountCents) {
    state.message = '已合并记录的退款不能超过原支付；请先取消合并再修改。'; render(); return;
  }
  const previous = { amountCents: record.amountCents, time: record.time, natureOverride: record.natureOverride, category: record.category, categoryReason: record.categoryReason, userNote: record.userNote };
  const nature = form.get('nature');
  await saveRecord({ ...record, previous, amountCents, time: String(form.get('time')).slice(0, 16).replace('T', ' ') + ':00', natureOverride: nature === 'auto' ? null : nature, mergedPaymentId: nature === 'auto' || nature === 'refund' ? record.mergedPaymentId : null, category: form.get('category'), categoryReason: '用户逐笔修正', userNote: String(form.get('note')) });
  state.editId = null;
  await refresh('已保存这笔交易的修改。');
});

refresh().catch(error => { app.textContent = `无法打开本机账本：${error.message}`; });
