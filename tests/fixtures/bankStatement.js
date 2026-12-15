import { BANK_HEADERS } from '../../src/bankPdf.js';

// All financial fields are fictional. Coordinates follow the supported public form layout.
const columns = [27, 83, 135, 186, 243, 306, 403, 516, 626, 734];
const item = (str, x, y) => ({ str, x, y });
export function fictionalBankPages() {
  const header = y => BANK_HEADERS.map((str, index) => item(str, columns[index], y));
  const row = (date, description, amount, balance, name, y, note = '') => [date, description, '人民币', amount, balance, name, '000000000000000001', '虚构银行', note, 'DEMO'].map((str, index) => item(str, columns[index], y));
  return [{ items: [item('宁波银行交易流水', 320, 40), item('2026-01-01 — 2026-12-12', 300, 65),
    item('000000000000009999', 406, 100), item('Card No.', 323, 114), item('人民币', 27, 190),
    item('合并收入（+）', 223, 150), item('合并支出（-）', 423, 150), item('1,250.25', 223, 190), item('80.20', 423, 190),
    ...header(240), ...row('2026-12-01', '工资', '+1,250.25', '2,000.25', '虚构单位', 275),
    ...row('2026-12-02', '网联支付消费', '-50.10', '1950.15', '虚构多行', 310, '虚构支付'), item('商户', 306, 320), item('本交易流水仅供参考', 30, 560)
  ] }, { items: [...header(16), ...row('2026-12-03', '转账支取', '-30.10', '1920.05', '虚构对象', 48), item('本交易流水仅供参考', 30, 560)] }];
}

export function bankPagesHtml(pages) {
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<!doctype html><meta charset="utf-8"><style>@page { size:842px 595px; margin:0 } body {margin:0; font:10px Arial,"Microsoft YaHei"} section {position:relative;width:842px;height:595px;break-after:page} span{position:absolute;white-space:pre}</style>${pages.map(page => `<section>${page.items.map(item => `<span style="left:${item.x}px;top:${item.y}px">${escape(item.str)}</span>`).join('')}</section>`).join('')}`;
}
