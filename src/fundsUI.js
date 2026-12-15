import { sourceLabel } from './banks.js';
import { money, expenseNet, linkedRefundTotals, visibleKind } from './domain.js';
import { canLinkRefund } from './settlement.js';
import { fundLabels, summarizeFunds, recordAmounts } from './funds.js';
import { donut } from './charts.js';

const e = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function overviewPicker(mode) {
  return `<div class="segmented overview-picker" aria-label="总览方式">${[['spending', '消费分析'], ['funds', '资金流水']].map(([key, name]) => `<button data-overview-mode="${key}" aria-pressed="${mode === key}" class="${mode === key ? 'selected' : ''}">${name}</button>`).join('')}</div>`;
}

export function fundsOverview(value, context, coverage) {
  const funds = summarizeFunds(value.all, context);
  const slices = funds.buckets.filter(bucket => ['in', 'out'].includes(bucket.direction)).map(bucket => ({ name: `${bucket.direction === 'out' ? '出' : '入'} · ${bucket.name}`, amount: bucket.amount, selection: { fundsBucket: bucket.key } }));
  return `<section class="funds-summary card"><p class="eyebrow">按账单收支方向 · ${e(sourceLabel(value.source))}</p><div class="funds-totals">${['in', 'out'].map(key => `<button data-funds-filter="${key}"><span>${fundLabels[key]} ›</span><strong data-funds-total="${key}">${money(funds[key])}</strong><small>${funds.counts[key]} 笔 · 点击核对</small></button>`).join('')}</div><p class="funds-difference">账面流入减流出 <b>${money(funds.balance)}</b></p><p class="footnote">按账单方向合计当前金额，含不计消费往来和待核对记录。这是账单行合计，不是账户余额或实际结余；退款状态不另造收入，原始字段在详情保留。</p>${value.all.some(record => record.bankReference) ? `<p class="coverage-inline">银行卡是核对底账，默认不计消费或已识别收入。${value.source ? '当前单独查看银行收支。' : '全部来源含银行与支付平台重复呈现的流水，请切换银行卡单独核对；合计不是去重资金流。'}</p>` : ''}${coverage !== 'complete' ? '<p class="coverage-inline">当前期间覆盖尚不完整，仅代表已导入账单。</p>' : ''}</section><section class="chart-panel"><h2>每一部分都能追到流水</h2>${donut(slices, '方向记录合计')}<p class="chart-hint">“消费支付记录”按当前支付金额列示；消费净额在“消费分析”中扣除已知退回。</p></section><div class="overview-secondary">${['other', 'omitted'].map(key => `<button data-funds-filter="${key}">${fundLabels[key]} <b>${funds.counts[key]} 笔 · ${money(funds[key])} ›</b></button>`).join('')}<button data-action="all-records">本期全部流水 <b>${value.all.length} 笔 ›</b></button></div>`;
}

export function recordSummary(records, context, conditions) {
  const funds = summarizeFunds(records, context), refunds = linkedRefundTotals(context);
  const expense = records.filter(record => visibleKind(record) === 'expense').reduce((sum, record) => sum + expenseNet(record, refunds), 0);
  return `<section class="record-summary" aria-label="筛选结果合计"><p>${records.length} 笔匹配 · 合计包含全部分页</p><div><span>账面流入 <b data-filtered-total="in">${money(funds.in)}</b></span><span>账面流出 <b data-filtered-total="out">${money(funds.out)}</b></span><span>消费净额 <b>${money(expense)}</b></span></div>${funds.counts.other || funds.counts.omitted ? `<small>另有未列方向 ${funds.counts.other} 笔、删除/失败关闭 ${funds.counts.omitted} 笔，未计入账面流入流出。</small>` : ''}${records.some(record => record.bankReference) ? `<small>银行卡默认作为核对底账；全部来源可能包含支付平台的同笔呈现，方向合计未作跨来源去重。</small>` : ''}${conditions ? `<small>当前条件：${e(conditions)}</small>` : ''}</section>`;
}

export function recordTools(sort) {
  return `<div class="record-tools"><label>排序<select id="record-sort">${[['newest', '最新在前'], ['oldest', '最早在前'], ['largest', '金额从大到小'], ['smallest', '金额从小到大']].map(([key, label]) => `<option value="${key}" ${sort === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label><button class="text-button" data-action="clear-filters">清除全部筛选</button></div>`;
}

export function groupPrimary(group, context, directionView = false) {
  const funds = summarizeFunds(group.records, context);
  if (group.records.some(record => record.mergedPaymentId && canLinkRefund(context.find(item => item.id === record.mergedPaymentId), record))) return { amount: funds.out - funds.in, label: '净支出（支出−收入）' };
  if (!directionView && group.records.every(record => visibleKind(record) === 'returned')) return { amount: 0, label: '已退回，实际 0' };
  if (!directionView && group.net) return { amount: group.net, label: '消费净额' };
  if (funds.in && !funds.out) return { amount: funds.in, label: '账面流入' };
  if (funds.out && !funds.in) return { amount: funds.out, label: '账面流出' };
  if (funds.in || funds.out) return { amount: funds.in - funds.out, label: '账面流入减流出' };
  return { amount: funds.other || funds.omitted, label: '未计入账面流动' };
}

export function recordExplanation(record, context) {
  const { kind, direction } = recordAmounts(record, context);
  const target = context.find(payment => payment.id === record.mergedPaymentId);
  const linked = kind === 'refund' && canLinkRefund(target, record);
  const net = expenseNet(record, linkedRefundTotals(context));
  const explanation = record.bankReference && !record.natureOverride ? '银行卡核对底账：保留银行收支，默认不计消费或已识别收入，避免与支付平台重复。确认是未计入的独立消费后，可在下方修改性质与分类。' : kind === 'expense' ? `当前支付 ${money(record.amountCents)} − 已知退回 ${money(record.amountCents - net)} = 消费净额 ${money(net)}` : kind === 'returned' ? '账单明确全额退回，消费与已识别收入均为 0。原金额保留，资金视角不推造额外退回行。' : kind === 'uncertain' ? '用途尚未确认，未计入消费净额；账单方向仍可在资金流水中核对。' : kind === 'refund' ? linked ? '已匹配原支付；原单已全额退回时净额仍为 0，不重复冲减或计普通收入。' : '有退回线索但关系未确认，未计普通收入，也不自动冲减消费。' : kind === 'income' ? '计入已识别收入，不计为消费。' : '未计入消费净额；账面资金是否计入由账单方向与交易状态决定。';
  const returns = context.filter(incoming => incoming.mergedPaymentId === record.id && canLinkRefund(record, incoming));
  return `<section class="record-explanation"><h3>这笔钱怎么计入？</h3><p>${e(explanation)}</p><p>资金流水：${e(fundLabels[direction])}${['in', 'out'].includes(direction) ? ` ${money(record.amountCents)}` : '，不加入流入流出合计'}。</p>${linked ? `<button class="text-button" data-record="${e(target.id)}">查看关联原支付 · ${money(target.amountCents)} ›</button>` : ''}${returns.map(incoming => `<button class="text-button" data-record="${e(incoming.id)}">查看已匹配退回 · ${money(incoming.amountCents)} ›</button>`).join('')}</section>`;
}
