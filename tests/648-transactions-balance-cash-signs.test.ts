import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {accountRunningBalances} from '../src/lib/accountRunningBalances.js';
import {accountBalances,createEvent,flowImpactEvent} from '../src/lib/domain.js';
import {qaFinanceData} from '../src/qaFixture.js';
import {receivableCashDirection} from '../src/lib/receivableCashDirection.js';

const page=readFileSync(new URL('../src/pages/TransactionsPage.tsx',import.meta.url),'utf8');
const dashboard=readFileSync(new URL('../src/pages/DashboardPage.tsx',import.meta.url),'utf8');

describe('calculated running balances and lending cash signs (#648, #649)',()=>{
  it('labels the deterministic projection as calculated, not verified bank chronology',()=>{
    expect(page).toContain('accountRunningBalances(data,month)');
    expect(page).toContain('Υπόλ. μετά');
    expect(page).toContain('aria-label="Υπολογισμένο υπόλοιπο μετά τη συναλλαγή"');
    expect(page).toContain('Υπολογισμένο υπόλοιπο μετά τη συναλλαγή</span>');
    expect(page).toContain('data-balance-account={rowBalanceAccount(r)}');
    expect(page).toContain('data-balance-account={rowBalanceAccount(selected)}');
    const rendered=readFileSync(new URL('../scripts/transactions-scanability-qa.mjs',import.meta.url),'utf8');
    for(const proof of ['selected cash account chooses the other transfer leg','running balance undo','running balance redo','masked mobile running balances','running balance survives responsive'])expect(rendered).toContain(proof);
  });
  it('anchors same-day rows to canonical closing balance and recalculates without mutating history',()=>{
    const data=structuredClone(qaFinanceData());
    data.seed.transactions=[];data.seed.snapshots=[{date:'2026-08-16',balances:{cash:1000}}];
    data.state.customTransactions=[];data.state.overrides={};data.state.deleted=[];
    const first={...createEvent({kind:'expense',date:'2026-08-17',amount:80,note:'QA',accountId:'cash'}),id:'qa-a'};
    const second={...createEvent({kind:'income',date:'2026-08-17',amount:1500,note:'QA',accountId:'cash'}),id:'qa-b'};
    const third={...createEvent({kind:'expense',date:'2026-08-17',amount:50,note:'QA',accountId:'cash'}),id:'qa-c'};
    data.state.events=[third,first,second];
    const before=JSON.stringify(data);
    const balances=accountRunningBalances(data,'2026-08');
    expect(['qa-a','qa-b','qa-c'].map(id=>balances.get('event:'+id)?.cash)).toEqual([920,2420,2370]);
    expect(balances.get('event:qa-c')?.cash).toBe(accountBalances(data,'2026-08-17').cash);
    expect(JSON.stringify(data)).toBe(before);
    data.state.events=[third,{...first,date:'2026-08-16'},second];
    expect(accountRunningBalances(data,'2026-08').get('event:qa-b')?.cash).toBe(2420);
    data.state.events=[third,first,second];
    expect(accountRunningBalances(data,'2026-08')).toEqual(balances);
    data.state.events=[third,second];
    expect(accountRunningBalances(data,'2026-08').get('event:qa-b')?.cash).toBe(2500);
  });
  it('reconciles both legs of a bank-for-cash transfer, exact cents and revision changes',()=>{
    const data=structuredClone(qaFinanceData());
    data.seed.transactions=[];data.seed.snapshots=[{date:'2026-08-16',balances:{cash:100,'piraeus-payroll':200}}];
    data.state.customTransactions=[];data.state.overrides={};data.state.deleted=[];
    const transfer={...createEvent({kind:'transfer',date:'2026-08-17',amount:5,note:'QA',fromAccountId:'piraeus-payroll',toAccountId:'cash'}),id:'qa-a'};
    const expense={...createEvent({kind:'expense',date:'2026-08-17',amount:2.01,note:'QA',accountId:'cash'}),id:'qa-b'};
    data.state.events=[expense,transfer];
    const balance=()=>accountRunningBalances(data,'2026-08');
    expect(balance().get('event:qa-a')).toEqual({cash:105,'piraeus-payroll':195});
    expect(balance().get('event:qa-b')?.cash).toBe(102.99);
    expect(flowImpactEvent(transfer)).toEqual({income:0,expense:0,saving:0,refund:0});
    data.state.events=[expense];
    expect(balance().get('event:qa-b')?.cash).toBe(97.99);
    data.state.events=[transfer,expense];
    expect(balance().get('event:qa-b')?.cash).toBe(102.99);
    // A moved legacy override subtracts its original posting on the old
    // date. Do not invent a reconciled intermediate balance on that day.
    data.seed.transactions=[{id:'legacy-a',date:'2026-08-17',type:'expense',amount:10,note:'QA',accountId:'cash',category:'Άλλο'}];
    data.state.overrides={'legacy-a':{...data.seed.transactions[0],date:'2026-08-18'}};
    expect(balance().get('event:qa-b')?.cash).toBeUndefined();
    expect(balance().get('legacy:legacy-a')?.cash).toBeCloseTo(accountBalances(data,'2026-08-18').cash,2);
  });
  it('reconciles separate fee, credit settlement, lending, split and same-day snapshot legs',()=>{
    const data=structuredClone(qaFinanceData());
    data.seed.transactions=[];data.seed.snapshots=[{date:'2026-08-16',balances:{cash:100,'piraeus-payroll':200}},{date:'2026-08-18',balances:{cash:90,'piraeus-payroll':200}}];
    data.state.customTransactions=[];data.state.overrides={};data.state.deleted=[];
    const day='2026-08-17';
    const make=(id:string,args:Parameters<typeof createEvent>[0])=>({...createEvent(args),id});
    const transfer=make('a',{kind:'transfer',date:day,amount:20,note:'QA',fromAccountId:'piraeus-payroll',toAccountId:'cash'});
    const fee={...make('b',{kind:'expense',date:day,amount:.35,note:'QA',accountId:'piraeus-payroll'}),feeForEventId:transfer.id};
    const purchase=make('c',{kind:'card_purchase',date:day,amount:10,note:'QA'});
    const repayment=make('d',{kind:'card_payment',date:day,amount:6.25,note:'QA',fromAccountId:'piraeus-payroll'});
    const advance=make('e',{kind:'lending',date:day,amount:5,note:'QA',accountId:'cash',person:'QA'});
    const split=make('f',{kind:'split',date:day,amount:4.75,note:'QA',accountId:'cash',parts:[{id:'1',label:'QA',category:'Άλλο',amount:2},{id:'2',label:'QA',category:'Άλλο',amount:2.75}]});
    const adjusted=make('g',{kind:'reconciliation',date:'2026-08-18',amount:3,note:'QA',accountId:'cash',actualBalance:93,currentBalance:90});
    data.state.events=[adjusted,split,advance,repayment,purchase,fee,transfer];
    const balances=accountRunningBalances(data,'2026-08');
    expect(balances.get('event:a')).toEqual({cash:120,'piraeus-payroll':180});
    expect(balances.get('event:b')).toEqual({'piraeus-payroll':179.65});
    expect(balances.get('event:c')).toEqual({'credit-card':-10});
    expect(balances.get('event:d')).toEqual({'piraeus-payroll':173.4,'credit-card':-3.75});
    expect(balances.get('event:e')).toEqual({cash:115});
    expect(balances.get('event:f')).toEqual({cash:110.25});
    expect(balances.get('event:g')?.cash).toBeCloseTo(accountBalances(data,'2026-08-18').cash,2);
    expect(accountRunningBalances(JSON.parse(JSON.stringify(data)),'2026-08')).toEqual(balances);
    // Seed close drops the old account: a later legacy amount does not prove a new opening balance.
    data.seed.snapshots=[{date:'2026-08-16',balances:{'piraeus-payroll':200}}];
    data.state.events=[advance];
    expect(accountRunningBalances(data,'2026-08').get('event:e')?.cash).toBeUndefined();
  });
  it('uses signed account cash direction in desktop and mobile without changing operational flow',()=>{
    expect(page).toContain("receivableCashDirection(row.kind)<0?'−':receivableCashDirection(row.kind)>0?'+':row.kind==='transfer'?'↔ '");
    expect(page).toContain("receivableCashDirection(row.kind)<0?'negative':receivableCashDirection(row.kind)>0?'positive'");
    expect(receivableCashDirection('lending')).toBe(-1);
    expect(receivableCashDirection('repayment')).toBe(1);
    expect(receivableCashDirection('lending_writeoff')).toBe(0);
    expect(receivableCashDirection('transfer')).toBe(0);
    expect(receivableCashDirection('card_payment')).toBe(0);
    expect(page.match(/amountPrefix\(r\)/g)?.length).toBeGreaterThanOrEqual(3);
    for(const [kind,sign,receivableDelta] of [
      ['lending',-1,1],['repayment',1,-1],
    ] as const){
      const event=createEvent({kind,date:'2026-08-17',amount:37.25,note:'Test cash movement',accountId:'cash',person:'QA'});
      expect(event.legs).toEqual([{accountId:'cash',amount:sign*37.25}]);
      expect(event.receivableDelta).toBe(receivableDelta*37.25);
      expect(flowImpactEvent(event)).toEqual({income:0,expense:0,saving:0,refund:0});
    }
  });
  it('uses the same cash-direction owner in Dashboard, preserving neutral noncash movements and privacy',()=>{
    expect(dashboard).toContain("const cashDirection=receivableCashDirection(item.kind)");
    expect(dashboard).toContain("if(cashDirection)return");
    expect(dashboard).toContain("cashDirection<0?'−':'+'");
    expect(dashboard).toContain("receivableCashDirection(item.kind)<0?'expense':receivableCashDirection(item.kind)>0?'income'");
    expect(dashboard).toContain("privacyVisible?movementAmountLabel(item):'•••••• €'");
    expect(dashboard).toContain("if(item.neutral)return");
    expect(dashboard).toContain("money.format(Math.abs(item.amount))");
  });
});
