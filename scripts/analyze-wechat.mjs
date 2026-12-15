// Local-only analysis. Output contains counts, never merchants, IDs or amounts.
import readXlsxFile from 'read-excel-file/node';
import { writeFile } from 'node:fs/promises';
import { parseWechatRows } from '../src/parser.js';
import { buildReport } from '../src/domain.js';
import { suggestCategory, CLASSIFIER_VERSION } from '../src/classification.js';

const path = process.argv[2];
if (!path) throw new Error('用法：node scripts/analyze-wechat.mjs <本机微信账单.xlsx>');
const sheets = await readXlsxFile(path, { getSheets: true });
let parsed;
for (const sheet of sheets) {
  try { parsed = parseWechatRows(sheet.data); break; }
  catch (error) { if (!error.message.startsWith('未找到微信')) throw error; }
}
if (!parsed?.records.length) throw new Error('没有可识别的微信账单交易。');
const expense = parsed.records.filter(record => record.kind === 'expense');
const oldRules = [
  ['餐饮', /餐饮|咖啡|茶饮|奶茶|饭店|餐厅|外卖|食堂|鲜食|面包|早餐/],
  ['交通', /地铁|公交|滴滴|打车|高铁|火车|铁路|停车|加油|充电桩/],
  ['居住', /房租|物业|水费|电费|燃气/], ['医疗', /医院|药房|药店|诊所/],
  ['教育', /学费|学校|培训|书店/], ['娱乐', /电影|影院|游戏|滑雪|景区/],
  ['日用', /超市|便利店|生活用品/]
];
function previousCategory(record) {
  const text = `${record.counterparty} ${record.item} ${record.type}`;
  const hits = oldRules.filter(([, pattern]) => pattern.test(text));
  return hits.length === 1 ? hits[0][0] : '待分类';
}
const countCategories = records => Object.fromEntries([...records.reduce((map, record) => {
  const category = record.category;
  return map.set(category, (map.get(category) ?? 0) + 1);
}, new Map())].sort((a, b) => b[1] - a[1]));
const before = expense.map(record => ({ ...record, category: previousCategory(record) }));
const after = expense.map(record => ({ ...record, category: suggestCategory(record).category }));
const dates = parsed.records.map(record => record.time.slice(0, 10)).sort();
const period = { type: 'custom', start: dates[0], end: dates.at(-1) };
const beforeReport = buildReport(before, period), afterReport = buildReport(after, period);
if (beforeReport.total !== afterReport.total || afterReport.categories.reduce((sum, [, value]) => sum + value, 0) !== afterReport.total) throw new Error('分类金额不变量验证失败。');
const result = {
  classifierVersion: CLASSIFIER_VERSION, records: parsed.records.length, uniqueIds: new Set(parsed.records.map(record => record.id)).size,
  invalidRows: parsed.problems.length, expenseRecords: expense.length,
  previousCategories: countCategories(before), currentCategories: countCategories(after),
  newSuggestions: after.filter((record, index) => before[index].category === '待分类' && record.category !== '待分类').length,
  becameUnclassified: after.filter((record, index) => before[index].category !== '待分类' && record.category === '待分类').length,
  amountInvariants: true, note: '仅为分类建议覆盖计数，不代表准确率；没有输出商户、商品、交易号或金额。'
};
if (process.argv[3]) await writeFile(process.argv[3], JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
