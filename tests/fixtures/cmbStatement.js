import { CMB_HEADERS } from '../../src/bankPdf.js';
const columns=[36,99,156,235,308,418];
const item=(str,x,y)=>({str,x,y});
export function fictionalCmbPages(){
  const row=(values,y)=>values.map((str,i)=>item(str,columns[i],y));
  return [{items:[item('招商银行交易流水',200,50),item('2026-01-01 -- 2026-12-10',150,80),item('账号：0000********8888',250,120),
    ...row(CMB_HEADERS,250),...row(['2026-12-01','CNY','500.00','600.00','银联代付','虚构对象'],300),
    ...row(['2026-12-02','CNY','-80.20','519.80','快捷支付','虚构商店'],330),
    ...row(['2026-12-03','CNY','80.20','600.00','快捷退款','虚构商店'],360),item('温馨提示：',35,550),item('1/1',540,580)]}];
}
