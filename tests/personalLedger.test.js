import test from 'node:test';
import assert from 'node:assert/strict';
import { canLinkRefund, canManuallyLinkRefund, recommendedRefund, refundParty } from '../src/settlement.js';
import { buildReport, linkedRefundTotals, expenseNet } from '../src/domain.js';
import { groupTransactions } from '../src/aggregation.js';
import { groupPrimary } from '../src/fundsUI.js';
import { withHistory, replaceRecords, undoRecords } from '../src/recordActions.js';
import { emptyPlan, createCategory, renameCategory, deleteCategory, categoryFor, categoryOptions, undoPlan, mergeCategories, rememberMerchant, applyRememberedRules } from '../src/categoryPlan.js';
import { bankOf, matchesSource } from '../src/banks.js';
import { createSnapshotStore } from '../src/snapshotStore.js';

const payment = (id='P', patch={}) => ({ id, source:'微信', type:'微信红包', time:'2026-12-01 10:00:00', direction:'支出', amountCents:10000, counterparty:'虚构朋友', item:'红包', method:'宁波银行储蓄卡(9999)', status:'支付成功', kind:'expense', category:'人情', ...patch });
const incoming = (patch={}) => payment('R', { type:'微信红包-退款', time:'2026-12-02 10:00:00', direction:'收入', counterparty:'/', kind:'refund', status:'退款成功', ...patch });
const period = {type:'year',year:2026};

test('ambiguous red packet is only a recommendation until explicit confirmation, then groups by original party and nets to zero', () => {
  const p=payment(), r=incoming(); assert.ok(recommendedRefund(p,r)); assert.equal(canLinkRefund(p,r),false);
  assert.equal(buildReport([p,r],period).total,10000);
  const linked=withHistory(r,{mergedPaymentId:p.id,manualRefundLink:p.id});
  const rows=replaceRecords([p,r],[linked]);
  assert.equal(buildReport(rows,period).total,0); assert.equal(buildReport(rows,period).unlinkedRefund,0);
  assert.equal(refundParty(linked,rows),'虚构朋友'); assert.equal(linked.counterparty,'/');
  const groups=groupTransactions(rows,'counterparty',rows); assert.equal(groups.length,1);
  assert.deepEqual(groupPrimary(groups[0],rows),{amount:0,label:'净支出（支出−收入）'});
  assert.equal(undoRecords(rows,linked)[0].manualRefundLink,null);
});

test('manual search allows distant and different-name same-source refund, but prevents invalid source, date, direction and excess', () => {
  const p=payment(), r=incoming({time:'2026-12-11 10:00:00',counterparty:'另一来源名称',amountCents:4000});
  assert.equal(recommendedRefund(p,r),false); assert.ok(canManuallyLinkRefund(p,r));
  for(const patch of [{source:'支付宝'},{bankReference:true},{direction:'支出'},{amountCents:10001},{time:'2026-11-30 00:00:00'},{kind:'income'},{deleted:true}]) assert.equal(canManuallyLinkRefund(p,{...r,...patch}),false);
  const linked={...r,mergedPaymentId:p.id,manualRefundLink:p.id}; const next=replaceRecords([p,r],[linked]);
  assert.equal(buildReport(next,period).total,6000);
  assert.throws(()=>replaceRecords([...next,incoming({id:'R2',amountCents:7000})],[{...incoming({id:'R2',amountCents:7000}),mergedPaymentId:p.id,manualRefundLink:p.id}]),/不能超过/);
  assert.throws(()=>replaceRecords(next,[{...p,amountCents:3000}]),/先取消关联/);
  assert.equal(bankOf(linked,next),'宁波银行');
});

test('full returned transfer, multiple partial refunds and cross-period context never double deduct or fabricate incoming rows', () => {
  const p=payment('P',{type:'转账',kind:'returned',status:'已全额退款'}), r=incoming({amountCents:3000,mergedPaymentId:'P',manualRefundLink:'P'});
  const r2=incoming({id:'R2',amountCents:7000,mergedPaymentId:'P',manualRefundLink:'P',time:'2027-01-01 00:00:00'}), rows=[p,r,r2];
  assert.equal(expenseNet(p,linkedRefundTotals(rows)),0);assert.equal(buildReport(rows,period).total,0);assert.equal(buildReport(rows,period).unlinkedRefund,0);
  assert.equal(groupPrimary(groupTransactions([r2],'counterparty',rows)[0],rows).amount,-7000);
});

test('custom categories rename/delete/reassign both confirmed history and future rules while preserving source and totals', () => {
  const p=payment('P',{category:'购物',categoryConfirmed:true,raw:['source']}), original=JSON.stringify(p);
  let plan=createCategory(emptyPlan(),'我的采购');plan=renameCategory(plan,'购物','买东西');
  assert.equal(categoryFor(p,plan),'买东西');assert.ok(!categoryOptions(plan,[p]).includes('购物'));
  plan=rememberMerchant(plan,p,'merchant','买东西','expense');plan=deleteCategory(plan,'买东西','我的采购');
  assert.equal(categoryFor(p,plan),'我的采购');assert.equal(categoryFor(applyRememberedRules(payment('NEXT',{counterparty:p.counterparty}),plan),plan),'我的采购');
  assert.equal(buildReport([p],period,new Date(),'',plan).total,10000);assert.equal(JSON.stringify(p),original);
  assert.equal(categoryFor(p,undoPlan(plan)),'买东西');
  assert.throws(()=>createCategory(plan,'购物'),/历史名称/);assert.throws(()=>deleteCategory(plan,'待分类','我的采购'),/接收分类/);
  const merged=mergeCategories(plan,['我的采购','餐饮'],'生活账');assert.ok(categoryOptions(merged).includes('生活账'));
});

test('bank funding overlaps source filters while global consumption and distinct bank references never duplicate', () => {
  const wx=payment(), ali=payment('A',{source:'支付宝',method:'招商银行信用卡(8888)',amountCents:2000}), b=payment('B',{source:'银行卡',bankReference:true,bankName:'宁波银行',kind:'neutral',amountCents:10000});
  const rows=[wx,ali,b]; assert.equal(bankOf(wx),'宁波银行'); assert.equal(bankOf(ali),'招商银行'); assert.equal(bankOf({...wx,method:'零钱'}),'');
  assert.equal(buildReport(rows,period).total,12000); assert.equal(buildReport(rows,period,new Date(),'微信').total,10000);
  assert.equal(buildReport(rows,period,new Date(),'bank:宁波银行').total,10000);assert.equal(buildReport(rows,period,new Date(),'银行卡').total,12000);
  assert.equal(matchesSource(wx,'bank:招商银行',rows),false);assert.equal(rows.length,3);
});

test('snapshot reset clears transactions, conflicts, imports and taxonomy in both recovery slots', async () => {
  const files=new Map(),io={read:async name=>files.get(name)??null,write:async(name,value)=>files.set(name,value)};
  const store=createSnapshotStore(io);await store.importRecords({records:[payment()],problems:[],coverage:''},'虚构.xlsx');await store.saveRecords([],createCategory(emptyPlan(),'自建'));
  await store.resetLedger();const next=await createSnapshotStore(io).loadLedger();assert.equal(next.records.length,0);assert.equal(next.imports.length,0);assert.equal(next.conflicts.length,0);assert.deepEqual(next.plan,emptyPlan());
  for(const value of files.values()){const raw=JSON.parse(value).data;assert.equal(raw.records.length,0);assert.deepEqual(raw.plan,emptyPlan());}
});
