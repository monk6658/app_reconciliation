export const CATEGORIES = ['餐饮', '购物', '交通', '居住', '日用', '医疗', '娱乐', '教育', '人情', '其他已知消费', '待分类'];

export function cents(value) {
  const text = String(value ?? '').replace(/[¥￥,\s]/g, '');
  const match = text.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error(`金额格式无效：${text}`);
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export function money(value) {
  return `¥${(value / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function dateText(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace('T', ' ');
  return String(value ?? '').trim().replace('T', ' ').slice(0, 19);
}

export function kindOf(record) {
  if (record.direction === '中性交易') return 'neutral';
  if (record.direction === '收入') return /退款|退还|退费/.test(`${record.type} ${record.status}`) ? 'refund' : 'income';
  if (record.direction !== '支出') return 'uncertain';
  if (/已关闭|已撤销|交易失败|支付失败/.test(record.status)) return 'excluded';
  if (/转账|红包|亲属卡|群收款/.test(record.type)) return 'uncertain';
  return 'expense';
}

export function suggestCategory(record) {
  const text = `${record.counterparty} ${record.item} ${record.type}`;
  const rules = [
    ['餐饮', /餐饮|咖啡|茶饮|奶茶|饭店|餐厅|外卖|食堂|鲜食|面包|早餐/],
    ['交通', /地铁|公交|滴滴|打车|高铁|火车|铁路|停车|加油|充电桩/],
    ['居住', /房租|物业|水费|电费|燃气/],
    ['医疗', /医院|药房|药店|诊所/],
    ['教育', /学费|学校|培训|书店/],
    ['娱乐', /电影|影院|游戏|滑雪|景区/],
    ['日用', /超市|便利店|生活用品/]
  ];
  const hits = rules.filter(([, pattern]) => pattern.test(text));
  return hits.length === 1 ? { category: hits[0][0], reason: '关键词建议，待核对' } : { category: '待分类', reason: hits.length ? '线索冲突' : '未找到明确线索' };
}

export function visibleKind(record) {
  if (record.deleted) return 'deleted';
  return record.natureOverride ?? record.kind;
}

export function periodRange(period, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period.type === 'recent12' || period.type === 'recent3') {
    const months = period.type === 'recent12' ? 12 : 3;
    const year = today.getFullYear();
    const month = today.getMonth() - months;
    const day = today.getDate();
    const lastDay = new Date(year, month + 1, 0).getDate();
    const start = new Date(year, month, Math.min(day, lastDay));
    const end = new Date(today.getTime() - 86400000);
    return { start: formatDate(start), end: formatDate(end) };
  }
  if (period.type === 'year') return { start: `${period.year}-01-01`, end: `${period.year}-12-31` };
  return { start: period.start, end: period.end };
}

export function formatDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function buildReport(records, period, now = new Date()) {
  const range = periodRange(period, now);
  const all = records.filter(record => record.time.slice(0, 10) >= range.start && record.time.slice(0, 10) <= range.end);
  const byId = new Map(records.map(record => [record.id, record]));
  const categories = new Map();
  const months = new Map();
  const merchants = new Map();
  let gross = 0;
  let refunded = 0;
  let uncertain = 0;
  let unlinkedRefund = 0;
  let uncategorized = 0;
  let refundCount = 0;
  let paymentStatusCount = 0;
  for (const record of all) {
    const kind = visibleKind(record);
    if (kind === 'uncertain') uncertain += record.amountCents;
    const linkedPayment = byId.get(record.mergedPaymentId);
    if (kind === 'refund' && (!linkedPayment || visibleKind(linkedPayment) !== 'expense')) { unlinkedRefund += record.amountCents; refundCount++; }
    if (kind !== 'expense') continue;
    gross += record.amountCents;
    const linked = records.filter(item => item.mergedPaymentId === record.id && visibleKind(item) === 'refund');
    const linkedAmount = linked.reduce((sum, item) => sum + item.amountCents, 0);
    if (/退款|退还/.test(record.status) && linkedAmount === 0) paymentStatusCount++;
    refunded += linkedAmount;
    const net = record.amountCents - linkedAmount;
    const category = record.category ?? '待分类';
    categories.set(category, (categories.get(category) ?? 0) + net);
    months.set(record.time.slice(0, 7), (months.get(record.time.slice(0, 7)) ?? 0) + net);
    merchants.set(record.counterparty || '未知交易对方', (merchants.get(record.counterparty || '未知交易对方') ?? 0) + net);
    if (category === '待分类') uncategorized += net;
  }
  return {
    range, all, total: gross - refunded, gross, refunded, uncertain, unlinkedRefund, uncategorized,
    refundCount, paymentStatusCount, categories: [...categories].sort((a, b) => b[1] - a[1]),
    months: [...months].sort((a, b) => a[0].localeCompare(b[0])),
    merchants: [...merchants].sort((a, b) => b[1] - a[1]).slice(0, 8), byId
  };
}
