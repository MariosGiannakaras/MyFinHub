import {describe,expect,it} from 'vitest';
import {createEvent,monthlyFlow} from '../src/lib/domain.js';
import {financialPosition} from '../src/lib/financialPosition.js';
import {selectFinancialPosition} from '../src/lib/selectors.js';
import {qaFinanceData} from '../src/qaFixture.js';
import type {Loan} from '../src/types.js';

const opened='2026-11-30',day='2026-12-01',tomorrow='2026-12-02';
const loan:Loan={id:'external',name:'QA external',kind:'loan',accountingMode:'liability-repayment',total:2500,installment:250,installments:10,principalBaseline:{date:opened,principal:2000}};
function fixture(){
  const data=qaFinanceData();
  data.seed.accounts=[{id:'bank',name:'QA bank',kind:'bank'},{id:'savings',name:'QA savings',kind:'savings'}];
  data.seed.snapshots=[{date:opened,balances:{bank:4300,savings:1000}}];
  data.seed.transactions=[];data.seed.lending=[];data.seed.loans=[];
  data.state.events=[];data.state.customTransactions=[];data.state.deleted=[];data.state.overrides={};
  data.state.loanOverrides={};data.state.loanExtra={};data.state.customLoans=[loan];
  data.state.settings.customAccounts=[];data.state.settings.accountOverrides={};
  data.state.settings.excludedFromAvailable=['savings'];
  return data;
}

describe('date-scoped financial position (E8)',()=>{
  it('counts receivables as assets, verified principal as debt, and preserves available-money exclusions',()=>{
    const data=fixture();
    data.state.events=[createEvent({kind:'lending',date:day,amount:300,note:'QA advance',person:'QA friend',accountId:'bank'})];
    const before=JSON.stringify(data);
    expect(financialPosition(data,day)).toMatchObject({available:4000,cashAssets:5000,receivables:300,assets:5300,knownLiabilities:2000,externalPrincipal:2000,knownSubtotal:3300,netWorth:3300,complete:true});
    expect(financialPosition(data,opened)).toMatchObject({available:4300,receivables:0,assets:5300,netWorth:3300});
    expect(selectFinancialPosition(data,day)).toEqual(financialPosition(data,day));
    expect(selectFinancialPosition(data,day)).toBe(selectFinancialPosition(data,day));
    expect(JSON.stringify(data)).toBe(before);
  });

  it('deducts principal only once, treats interest/fees as actual spending, and keeps repayment and internal transfers neutral',()=>{
    const data=fixture();
    data.state.customLoans!.push({id:'self',name:'QA self-loan',kind:'self-loan',total:500,installment:500,installments:1});
    data.state.events=[
      createEvent({kind:'lending',date:day,amount:300,note:'QA',person:'QA friend',accountId:'bank'}),
      createEvent({kind:'loan_payment',loanId:loan.id,date:tomorrow,amount:210.5,note:'QA',category:'Άλλο',accountId:'bank',loanAllocation:{principal:200,interest:10,fee:.5},installmentCount:0}),
      createEvent({kind:'repayment',date:tomorrow,amount:100,note:'QA',person:'QA friend',accountId:'bank'}),
      createEvent({kind:'transfer',loanId:'self',date:tomorrow,amount:50,note:'QA self',fromAccountId:'savings',toAccountId:'bank'}),
      createEvent({kind:'card_purchase',cardId:'qa-card',date:tomorrow,amount:50,note:'QA',category:'Άλλο'}),
      createEvent({kind:'card_payment',cardId:'qa-card',date:tomorrow,amount:20,note:'QA',fromAccountId:'bank'}),
    ];
    expect(financialPosition(data,day)).toMatchObject({assets:5300,knownLiabilities:2000,netWorth:3300});
    expect(financialPosition(data,tomorrow)).toMatchObject({assets:5069.5,receivables:200,externalPrincipal:1800,creditDebt:30,knownLiabilities:1830,netWorth:3239.5,complete:true});
    expect(monthlyFlow(data,'2026-12',tomorrow).expense).toBe(60.5);
    const restored=structuredClone(data);restored.state.events=restored.state.events!.filter(event=>event.date<=day);
    expect(selectFinancialPosition(restored,tomorrow).netWorth).toBe(3300);
    expect(selectFinancialPosition(data,tomorrow).netWorth).toBe(3239.5);
  });

  it('never promotes a gross schedule, missing allocation or later baseline into exact current or historical debt',()=>{
    const data=fixture();
    expect(financialPosition(data,'2026-11-29')).toMatchObject({netWorth:null,complete:false,unknownLoans:[loan.id]});
    data.state.customLoans=[{...loan,principalBaseline:undefined}];
    expect(financialPosition(data,day)).toMatchObject({assets:5300,externalPrincipal:0,knownSubtotal:5300,netWorth:null,complete:false,unknownLoans:[loan.id]});
    data.state.customLoans=[loan,{id:'legacy',name:'QA installments',total:600,installment:100,installments:6,paidCount:2,accountingMode:'expense-per-installment'}];
    expect(financialPosition(data,day)).toMatchObject({knownLiabilities:2000,knownSubtotal:3300,netWorth:null,unknownLoans:['legacy']});
    data.state.customLoans=[loan];data.state.events=[{...createEvent({kind:'expense',date:day,amount:25,note:'QA prior payment',accountId:'bank'}),loanId:loan.id}];
    expect(financialPosition(data,day)).toMatchObject({externalPrincipal:0,netWorth:null,unknownLoans:[loan.id]});
  });

  it('does not net a positive balance on one card against another card debt or double-count the aggregate credit account',()=>{
    const data=fixture();
    data.state.customLoans=[];
    const first=createEvent({kind:'card_purchase',cardId:'qa-card',date:day,amount:60,note:'QA'});
    const second=createEvent({kind:'card_purchase',cardId:'qa-settled-card',date:day,amount:20,note:'QA'});
    const paid=createEvent({kind:'card_payment',cardId:'qa-settled-card',date:day,amount:30,note:'QA',fromAccountId:'bank'});
    data.state.events=[first,second];
    expect(financialPosition(data,day)).toMatchObject({creditDebt:80,knownLiabilities:80,netWorth:5220,complete:true});
    data.state.events.push(paid);
    expect(financialPosition(data,day)).toMatchObject({assets:5270,creditDebt:60,knownLiabilities:60,knownSubtotal:5210,netWorth:null,uncertainCredit:true});
    data.state.cards=[];data.state.events=[{...first,cardId:undefined}];
    expect(financialPosition(data,day)).toMatchObject({assets:5300,creditDebt:60,netWorth:5240,complete:true});
  });
});
