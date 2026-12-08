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
    expect(dashboard).toContain("receivableCashDirection(item.kind)<0?'negative':receivableCashDirection(item.kind)>0?'positive'");
    expect(dashboard).toContain("privacyVisible?movementAmountLabel(item):'•••••• €'");
    expect(dashboard).toContain("if(item.neutral)return");
    expect(dashboard).toContain("money.format(Math.abs(item.amount))");
  });
});
