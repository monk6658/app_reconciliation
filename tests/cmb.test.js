import test from 'node:test';import assert from 'node:assert/strict';
import {parseBankPages} from '../src/bankPdf.js';import {fictionalCmbPages} from './fixtures/cmbStatement.js';
import {sourceRecord,sameSourceTransaction} from '../src/parser.js';
import {buildReport} from '../src/domain.js';

test('CMB adapter recognises bank from content and preserves exact signed amounts, balances, source and stable IDs',async()=>{
 const parsed=await parseBankPages(fictionalCmbPages(),'虚构.pdf');assert.equal(parsed.bank.name,'招商银行');assert.equal(parsed.bank.balanceVerified,true);assert.equal(parsed.records.length,3);
 assert.deepEqual(parsed.records.map(r=>[r.direction,r.amountCents,r.balanceCents]),[['收入',50000,60000],['支出',8020,51980],['收入',8020,60000]]);
 assert.equal(buildReport(parsed.records,{type:'year',year:2026}).total,0);assert.equal(buildReport(parsed.records,{type:'year',year:2026}).income,0);
 const again=await parseBankPages(fictionalCmbPages(),'改名.pdf');assert.ok(parsed.records.every((r,i)=>sameSourceTransaction(r,again.records[i])));
 assert.equal(sourceRecord({...parsed.records[1],amountCents:1}).amountCents,8020);
});
test('CMB incomplete pages, bad currency/range/amount and missing balance continuity reject whole batch',async()=>{
 for(const [old,value] of [['1/1','1/2'],['CNY','USD'],['519.80','519.81'],['-80.20','80.20'],['2026-12-02','2027-12-02'],['账号：0000********8888','缺账号']]){
  const pages=fictionalCmbPages();pages[0].items.find(i=>i.str===old).str=value;await assert.rejects(parseBankPages(pages));
 }
 const pages=fictionalCmbPages();pages[0].items=pages[0].items.filter(i=>i.y!==330);await assert.rejects(parseBankPages(pages),/余额校验/);
});
