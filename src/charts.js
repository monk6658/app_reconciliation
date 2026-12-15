import { money, visibleKind } from './domain.js';
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const palette = ['#17756b', '#d39d4b', '#668cba', '#b07881', '#7e9b66', '#8c82ad', '#65a6ab', '#a58c68'];
const knownColors = { 餐饮: '#17756b', 购物: '#d39d4b', 交通: '#668cba', 居住: '#b07881', 水电燃气: '#65a6ab', 日用: '#7e9b66', 娱乐: '#8c82ad', 净支出: '#17756b', 收入: '#d39d4b' };
export const chartColor = name => knownColors[name] ?? palette[[...name].reduce((sum, char) => sum + char.codePointAt(0), 0) % palette.length];
export function donut(entries, caption = '净支出') {
  entries = entries.filter(entry => entry.amount > 0);
  const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
  let offset = 0;
  const circles = entries.map((entry, index) => {
    const percent = entry.amount / total * 100, start = offset; offset += percent;
    return `<circle cx="100" cy="100" r="78" fill="none" stroke="${chartColor(entry.name)}" stroke-width="23" pathLength="100" stroke-dasharray="${percent} ${100 - percent}" stroke-dashoffset="${-start}" transform="rotate(-90 100 100)" data-chart-select="${escape(JSON.stringify(entry.selection))}" role="button" tabindex="0" aria-label="${escape(entry.name)} ${money(entry.amount)}，占 ${percent.toFixed(1)}%，点击查看" style="cursor:pointer;pointer-events:stroke"><title>${escape(entry.name)} ${money(entry.amount)}</title></circle>`;
  }).join('');
  return `<div class="donut-layout"><div class="donut-figure"><svg viewBox="0 0 200 200" aria-label="${escape(caption)}比例图"><circle cx="100" cy="100" r="78" fill="none" stroke="#edf2ef" stroke-width="23" />${circles}</svg><div class="donut-center"><small>${escape(total ? caption : '暂无数据')}</small><strong>${money(total)}</strong></div></div><div class="chart-legend">${entries.map(entry => `<button data-chart-select="${escape(JSON.stringify(entry.selection))}"><i style="background:${chartColor(entry.name)}"></i><span>${escape(entry.name)}<small>${(entry.amount / total * 100).toFixed(1)}%</small></span><b>${money(entry.amount)}</b><em>›</em></button>`).join('') || '<p class="muted">这个期间没有可绘制的已识别收支，可以切换期间或导入更多账单。</p>'}</div></div>`;
}
export function trendMarkup(report) {
  const income = new Map();
  for (const record of report.all) if (visibleKind(record) === 'income') income.set(record.time.slice(0, 7), (income.get(record.time.slice(0, 7)) ?? 0) + record.amountCents);
  const maximum = Math.max(1, ...report.months.map(([, amount]) => amount), ...income.values());
  return `<div class="trend-key"><span><i></i>净支出</span><span><i></i>收入</span></div><div class="trend-chart">${report.months.map(([month, amount]) => `<button data-month="${month}" aria-label="${month}，支出 ${money(amount)}，收入 ${money(income.get(month) ?? 0)}，查看该月流水"><b>${money(amount)}</b><span class="trend-columns"><i style="height:${Math.max(2, amount / maximum * 100)}%"></i><i style="height:${Math.max(2, (income.get(month) ?? 0) / maximum * 100)}%"></i></span><small>${month.replace('-', '.')}</small></button>`).join('')}</div><p class="chart-hint">点月份查看该月在当前统计期间内的流水。</p>`;
}
