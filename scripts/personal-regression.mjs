// Isolated browser contexts only. Real files remain local; outputs contain counts
// and booleans only. No real screenshots, identifiers, names, paths or amounts.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';
import { WECHAT_HEADERS, parseWechatRows } from '../src/parser.js';
import { buildReport, money } from '../src/domain.js';
import { recommendedRefund, canLinkRefund } from '../src/settlement.js';
import { categoryFor } from '../src/categoryPlan.js';
import { groupTransactions } from '../src/aggregation.js';
import { fictionalCmbPages } from '../tests/fixtures/cmbStatement.js';
import { fictionalBankPages, bankPagesHtml } from '../tests/fixtures/bankStatement.js';

const real=process.argv.includes('--real'), base=process.env.APP_URL??'http://127.0.0.1:5178/';
const out=new URL(process.env.QA_OUTPUT??'../docs/qa/T-028/',import.meta.url); await mkdir(out,{recursive:true});
const result={appVersion:'0.8.0',realInput:real,errors:0,externalRequests:0,checks:[]};
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH??'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai'});
const page=await context.newPage();result.browser=browser.version();
page.on('pageerror',()=>result.errors++);
page.on('request',r=>{if(!['data:','blob:','about:'].includes(new URL(r.url()).protocol)&&new URL(r.url()).origin!==new URL(base).origin)result.externalRequests++;});
const pass=name=>result.checks.push({name,passed:true});
const nav=name=>page.locator(`.bottom-nav [data-page="${name}"]`).click();
const close=()=>page.getByRole('dialog').locator('.close').click();
const commit=async()=>{await page.locator('[data-action="commit-operation"]').click();await page.getByRole('dialog').waitFor({state:'detached'});};
const year=async()=>{await page.locator('[data-action="choose-period"]').click();await page.locator('[data-period-draft="year"]').click();await page.locator('#period-year').selectOption('2026');await page.locator('[data-action="apply-period"]').click();};
const ledger=()=>page.evaluate(async()=>{const store=await import('/src/store.js');return store.loadLedger();});
// Production bundles have no source modules, so read IDB through its public schema.
const readLedger=()=>page.evaluate(async()=>{
 const db=await new Promise((ok,no)=>{const r=indexedDB.open('shizhang-local-ledger');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
 const read=(s,k)=>new Promise((ok,no)=>{const st=db.transaction(s).objectStore(s),r=k?st.get(k):st.getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
 const [records,imports,conflicts,plan]=await Promise.all([read('records'),read('imports'),read('conflicts'),read('settings','classificationPlan')]);db.close();return {records,imports,conflicts,plan:plan??{merges:[],merchants:[],custom:[],aliases:{},hidden:[]}};
});
const shot=async name=>{if(!real)await page.screenshot({path:fileURLToPath(new URL(name,out)),fullPage:!await page.getByRole('dialog').count()});};
const report=rows=>buildReport(rows,{type:'year',year:2026});
const upload=async(selector,buffer,name,mimeType)=>{await nav('import');await page.locator(selector).setInputFiles({name,mimeType,buffer});await page.waitForFunction(()=>document.querySelector('.overview-summary,.funds-summary')||document.querySelector('.toast')&&!document.querySelector('.toast').textContent.includes('正在读取'));if(!await page.locator('.overview-summary,.funds-summary').count())throw new Error(await page.locator('.toast').innerText());};
const open=async id=>{await nav('records');await page.locator('[data-action="clear-filters"]').click();await page.locator('[data-record-view="none"]').click();await page.locator('#search').fill(id.replace(/^wechat:/,''));await page.locator(`[data-record="${id}"]`).click();};
let stage='prepare';
try{
 const workbook=new ExcelJS.Workbook();let wxBuffer,cmbBuffer,nbBuffer;
 if(real){
  const files=await readdir(new URL('../public/',import.meta.url));
  const wx=files.find(n=>n.endsWith('.xlsx')&&!n.startsWith('demo')&&!n.startsWith('~'));
  const cmb=files.find(n=>n.startsWith('招商')&&n.endsWith('.pdf'));
  const nb=files.find(n=>!n.startsWith('招商')&&n.endsWith('.pdf'));
  assert.ok(wx&&cmb&&nb,'local input exports required');
  wxBuffer=await readFile(new URL('../public/'+wx,import.meta.url));cmbBuffer=await readFile(new URL('../public/'+cmb,import.meta.url));nbBuffer=await readFile(new URL('../public/'+nb,import.meta.url));
  await workbook.xlsx.load(wxBuffer);
 }else{
  const row=(time,type,who,amount,status,id,item='红包',method='宁波银行储蓄卡(9999)',direction='支出')=>[time,type,who,item,direction,amount,method,status,id,'','/'];
  workbook.addWorksheet('虚构').addRows([WECHAT_HEADERS,
   row('2026-12-01 10:00:00','微信红包（单发）','虚构朋友','100','已全额退款','TEST-RED-P'),
   row('2026-12-02 10:00:00','微信红包-退款','/','100','退款成功','TEST-RED-R','红包','零钱','收入'),
   row('2026-12-01 08:00:00','转账','虚构家人','80','已全额退款','TEST-FAMILY-P','转账备注:虚构节日赠予'),
   row('2026-12-02 08:00:00','转账-退款','/','80','已全额退款','TEST-FAMILY-R','转账备注:虚构节日赠予','宁波银行储蓄卡(9999)','收入'),
   row('2026-11-01 08:00:00','商户消费','虚构商场','50','支付成功','TEST-SEARCH-P','商品','招商银行储蓄卡(8888)'),
   row('2026-12-03 08:00:00','商户-退款','/','20','退款成功','TEST-SEARCH-R','原路退回','零钱','收入'),
   row('2026-12-01 09:00:00','商户消费','虚构餐厅','30','支付成功','TEST-FOOD','午餐','招商银行储蓄卡(8888)'),
   row('2026-12-01 09:00:00','商户消费','虚构食堂','20','支付成功','TEST-FOOD2','午餐','招商银行储蓄卡(8888)')]);
  wxBuffer=Buffer.from(await workbook.xlsx.writeBuffer());
  const printer=await context.newPage();await printer.setContent(bankPagesHtml(fictionalCmbPages()));await printer.evaluate(()=>document.fonts.ready);cmbBuffer=await printer.pdf({printBackground:true,preferCSSPageSize:true});
  await printer.setContent(bankPagesHtml(fictionalBankPages()));await printer.evaluate(()=>document.fonts.ready);nbBuffer=await printer.pdf({printBackground:true,preferCSSPageSize:true});await printer.close();
 }
 const rows=[];workbook.worksheets[0].eachRow(row=>rows.push(row.values.slice(1)));const source=parseWechatRows(rows).records;
 await page.goto(base);await page.getByRole('heading',{name:'先导入第一份账单'}).waitFor();
 assert.equal(await page.locator('[data-report-source="银行卡"]').count(),1);
 await upload('#file-input',wxBuffer,'本机微信验证.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');await year();
 let data=await readLedger();assert.equal(data.records.length,source.length);const baseline=report(data.records);pass('first-use bank entry and WeChat import');
 stage='red-packet-link';
 const redIncoming=source.find(r=>r.type==='微信红包-退款'&&source.some(p=>recommendedRefund(p,r)));
 assert.ok(redIncoming);const redPayment=source.find(p=>recommendedRefund(p,redIncoming));assert.ok(redPayment);
 await nav('review');await page.locator('[data-review="refunds"]').click();await page.locator(`[data-refund="${redIncoming.id}"]`).click();
 assert.equal(await page.locator(`[data-select-payment="${redPayment.id}"]`).count(),1);await shot('01-red-packet-recommendation.png');
 await page.locator(`[data-select-payment="${redPayment.id}"]`).click();await page.locator('[data-action="preview-merge"]').click();await commit();
 data=await readLedger();let linked=data.records.find(r=>r.id===redIncoming.id);assert.equal(linked.mergedPaymentId,redPayment.id);assert.equal(linked.manualRefundLink,redPayment.id);
 assert.equal(report(data.records).total,baseline.total);assert.equal(report(data.records).unlinkedRefund,baseline.unlinkedRefund-redIncoming.amountCents);
 assert.equal(groupTransactions(data.records,'counterparty',data.records).find(g=>g.name===redPayment.counterparty).records.some(r=>r.id===redIncoming.id),true);
 await page.reload();await page.locator('[data-report-total]').waitFor();await year();
 await nav('records');await page.locator('#search').fill(redPayment.counterparty);assert.equal(await page.locator('.transaction-group').count(),1);await shot('02-grouped-net.png');
 pass('real-pattern red packet recommendation, explicit manual evidence, zero double deduction, object group and reload');
 stage='family-link';const familyPayment=source.find(p=>p.type==='转账'&&p.status==='已全额退款'&&source.some(r=>canLinkRefund(p,r)));
 assert.ok(familyPayment);const familyRefund=source.find(r=>canLinkRefund(familyPayment,r));
 await open(familyRefund.id);await page.locator(`[data-refund="${familyRefund.id}"]`).click();await page.locator(`[data-select-payment="${familyPayment.id}"]`).click();await page.locator('[data-action="preview-merge"]').click();await commit();
 assert.equal(report((await readLedger()).records).total,baseline.total);pass('full returned transfer is linked without changing zero actual consumption');
 if(!real){
  stage='manual-search';await open('wechat:TEST-SEARCH-R');await page.locator('[data-refund="wechat:TEST-SEARCH-R"]').click();
  assert.equal(await page.locator('[data-select-payment="wechat:TEST-SEARCH-P"]').count(),0);
  await page.locator('[data-action="manual-refunds"]').click();await page.locator('#refund-search').fill('TEST-SEARCH-P');assert.equal(await page.locator('.candidate').count(),1);await shot('03-precise-search.png');
  await page.locator('[data-select-payment="wechat:TEST-SEARCH-P"]').click();await page.locator('[data-action="preview-merge"]').click();await commit();assert.equal(report((await readLedger()).records).total,baseline.total-2000);
  await open('wechat:TEST-SEARCH-R');await page.locator('[data-action="unlink"]').click();await commit();assert.equal(report((await readLedger()).records).total,baseline.total);
  await open('wechat:TEST-SEARCH-R');await page.locator('[data-action="undo"]').click();await commit();assert.equal(report((await readLedger()).records).total,baseline.total-2000);
  pass('no recommendation: exact-ID historical search, partial refund, unlink, undo and amount preview');
 }
 stage='categories';await nav('review');await page.locator('[data-review="rules"]').click();await page.locator('[data-action="create-category"]').click();await page.locator('#category-form [name="name"]').fill('自定义生活');await page.locator('#category-form button[type="submit"]').click();await commit();
 if(!real){
  await open('wechat:TEST-FOOD');await page.locator('[data-classify="wechat:TEST-FOOD"]').click();await page.locator('#group-category').selectOption('自定义生活');await page.locator('#group-remember').check();await page.locator('#classify-form button[type="submit"]').click();await commit();
  let current=await readLedger();assert.equal(current.records.find(r=>r.id==='wechat:TEST-FOOD').category,'自定义生活');assert.equal(current.records.find(r=>r.id==='wechat:TEST-FOOD').categoryConfirmed,true);
  const future=new ExcelJS.Workbook();future.addWorksheet('虚构未来').addRows([WECHAT_HEADERS,['2026-12-04 09:00:00','商户消费','虚构餐厅','午餐','支出','5.50','招商银行储蓄卡(8888)','支付成功','TEST-FUTURE','','/']]);
  await upload('#file-input',Buffer.from(await future.xlsx.writeBuffer()),'虚构后续导入.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  current=await readLedger();assert.equal(current.records.find(r=>r.id==='wechat:TEST-FUTURE').category,'自定义生活');assert.equal(current.records.find(r=>r.id==='wechat:TEST-FOOD').categoryConfirmed,true);
  await nav('review');await page.locator('[data-review="rules"]').click();pass('new custom category can classify selected history and explicitly remembered future imports without overwriting confirmation');
 }
 await page.locator('[data-rename-category="餐饮"]').click();await page.locator('#category-form [name="name"]').fill('我的餐费');await page.locator('#category-form button[type="submit"]').click();await commit();
 data=await readLedger();assert.equal(categoryFor({category:'餐饮'},data.plan),'我的餐费');
 await page.locator('[data-delete-category="我的餐费"]').click();await page.locator('#category-form [name="target"]').selectOption('自定义生活');await page.locator('#category-form button[type="submit"]').click();await commit();
 assert.equal(categoryFor({category:'餐饮'},(await readLedger()).plan),'自定义生活');await page.locator('[data-action="undo-plan"]').click();await commit();
 assert.equal(categoryFor({category:'餐饮'},(await readLedger()).plan),'我的餐费');await shot('04-my-categories.png');
 await page.reload();await page.locator('[data-report-total]').waitFor();await year();assert.equal(categoryFor({category:'餐饮'},(await readLedger()).plan),'我的餐费');
 pass('category creation, rename, deletion with reassignment, undo and persistent historical mapping');
 stage='cmb-import';const beforeBanks=await readLedger(), netBefore=report(beforeBanks.records).total;
 await upload('#bank-input',cmbBuffer,'本机银行卡验证.pdf','application/pdf');data=await readLedger();const cmbRows=data.records.filter(r=>r.bankName==='招商银行');assert.equal(cmbRows.length,real?10:3);result.cmbCount=cmbRows.length;
 assert.equal(report(data.records).total,netBefore);assert.ok(beforeBanks.records.every(r=>JSON.stringify(r)===JSON.stringify(data.records.find(n=>n.id===r.id))));
 await upload('#bank-input',cmbBuffer,'更名银行卡验证.pdf','application/pdf');assert.equal((await readLedger()).records.length,data.records.length);
 if(real){
  const files=await readdir(new URL('../public/',import.meta.url)), filename=fileURLToPath(new URL('../public/'+files.find(n=>n.startsWith('招商')&&n.endsWith('.pdf')),import.meta.url));
  const python="import sys,json,re\nfrom pypdf import PdfReader\nrows=[]\nfor p in PdfReader(sys.argv[1]).pages:\n for m in re.finditer(r'(\\d{4}-\\d{2}-\\d{2})\\s+CNY\\s+([+-]?[\\d,]+\\.\\d{2})\\s+([+-]?[\\d,]+\\.\\d{2})',p.extract_text()):rows.append(list(m.groups()))\nprint(json.dumps(rows))";
  const oracle=spawnSync('py',['-3.8','-c',python,filename],{encoding:'utf8',windowsHide:true});assert.equal(oracle.status,0);const independent=JSON.parse(oracle.stdout);assert.equal(independent.length,cmbRows.length);
  const integer=s=>{const negative=s.startsWith('-'),[whole,fraction]=s.replaceAll(',','').replace(/^[+-]/,'').split('.');return (Number(whole)*100+Number(fraction))*(negative?-1:1);};
  assert.ok(cmbRows.sort((a,b)=>a.sourcePage-b.sourcePage||a.sourceRow-b.sourceRow).every((r,i)=>r.time.slice(0,10)===independent[i][0]&&r.amountCents*(r.direction==='支出'?-1:1)===integer(independent[i][1])&&r.balanceCents===integer(independent[i][2])));
  pass('independent pypdf compares every actual CMB date, signed amount and balance');
 }
 pass('CMB auto-detection, exact count, no extra consumption, old rows unchanged and renamed reimport deduplicates');
 stage='bank-dimension';await upload('#bank-input',nbBuffer,'本机另一银行.pdf','application/pdf');data=await readLedger();assert.equal(data.records.filter(r=>r.bankName==='宁波银行').length,real?289:3);
 await page.locator('[data-overview-mode="spending"]').click();await year();await page.locator('#bank-filter').selectOption('bank:宁波银行');
 const nbExpected=buildReport(data.records,{type:'year',year:2026},new Date(),'bank:宁波银行',data.plan);assert.equal(await page.locator('[data-report-total]').innerText(),money(nbExpected.total));
 assert.ok(nbExpected.all.some(r=>r.source==='微信'));await shot('05-bank-dimension.png');
 await page.locator('#bank-filter').selectOption('bank:招商银行');const cmbExpected=buildReport(data.records,{type:'year',year:2026},new Date(),'bank:招商银行',data.plan);assert.equal(await page.locator('[data-report-total]').innerText(),money(cmbExpected.total));
 await page.locator('[data-report-source=""]').click();assert.equal(await page.locator('[data-report-total]').innerText(),money(netBefore));
 pass('two banks share one compact entry and funding filter; platform consumption appears under bank without duplicating global total');
 stage='layout';if(!real){for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});await page.locator('[data-report-source="银行卡"]').click();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shot(`layout-${width}.png`);}await page.setViewportSize({width:390,height:844});pass('bank selector responsive layouts 320/390/768/1440');}
 stage='privacy';
 for(const name of (await readdir(new URL('../public/',import.meta.url))).filter(name=>name.endsWith('.pdf'))){
  const raw=await readFile(new URL('../public/'+name,import.meta.url));
  for(const path of ['/public/'+encodeURIComponent(name),'/'+encodeURIComponent(name),'/@fs/'+fileURLToPath(new URL('../public/'+name,import.meta.url)).replaceAll('\\','/')]){
   const response=await context.request.get(new URL(path,base).href),body=await response.body();assert.ok(!body.equals(raw)&&!body.subarray(0,5).equals(Buffer.from('%PDF-')));
  }
 }
 assert.equal(result.errors,0);assert.equal(result.externalRequests,0);pass('no browser errors or external requests; actual private PDF URLs never return source bytes');
 stage='reset';const count=data.records.length;await nav('import');await page.getByText('数据管理',{exact:true}).click();await page.locator('[data-action="reset-data"]').click();await shot('06-reset-scope.png');await close();assert.equal((await readLedger()).records.length,count);
 await page.locator('[data-action="reset-data"]').click();await page.locator('[data-action="confirm-reset"]').click();assert.equal((await readLedger()).records.length,count);assert.match(await page.getByRole('dialog').innerText(),/请输入/);
 await page.locator('#reset-text').fill('重置');await page.locator('[data-action="confirm-reset"]').click();await page.getByRole('heading',{name:'先导入第一份账单'}).waitFor();data=await readLedger();assert.equal(data.records.length,0);assert.equal(data.imports.length,0);assert.equal(data.conflicts.length,0);assert.equal(data.plan.merges.length,0);assert.equal(data.plan.custom.length,0);
 await page.reload();await page.getByRole('heading',{name:'先导入第一份账单'}).waitFor();await upload('#file-input',wxBuffer,'重导验证.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');assert.equal((await readLedger()).records.length,source.length);
 pass('isolated reset cancel/input guard, atomic scope, empty reload and clean reimport');
 result.passed=true;
}catch(error){result.passed=false;result.failedStage=stage;result.failure=real?'assertion failed; inspect local execution without persisting private values':String(error.stack);if(!real)await shot('failure.png');process.exitCode=1;}
finally{await writeFile(new URL(real?'real-results.json':'browser-results.json',out),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));await context.close();await browser.close();}
