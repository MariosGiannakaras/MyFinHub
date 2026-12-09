import {describe,expect,it} from 'vitest';
import { migrateData, createEvent, accountBalances, monthlyFlow, netWorth } from '../src/lib/domain.js';
import { accountRunningBalances } from '../src/lib/accountRunningBalances.js';
import { categoryBudgetSpending } from '../src/lib/budgets.js';
import { categoryTotals } from '../src/lib/financeProjections.js';
import {lendingRows,lendingHistory,lendingOutstandingFor} from '../src/lib/lending.js';
import {replaceSharedPurchase,removeSharedPurchase,linkSharedAdvanceRepayment,sharedAdvanceRepaymentOptions} from '../src/lib/sharedPurchases.js';
import {sharedPurchaseGroupsError,sharedPurchaseTransitionError} from '../src/lib/sharedPurchaseContract.js';
import {validateCompleteFinanceSemantics,validateMutableReceivableChronology} from '../server/financeSemanticValidation.js';
import type {FinanceData} from '../src/types.js';

const day='2026-10-10';
function fixture():FinanceData{
  return migrateData({
    app:'RheomIQ',schemaVersion:3,updatedAt:day+'T00:00:00Z',
    seed:{accounts:[{id:'cash',name:'Cash',kind:'cash'},{id:'bank',name:'Bank',kind:'bank'}],months:['2026-10'],transactions:[],snapshots:[{date:'2026-10-01',balances:{cash:100,bank:100}}],recurring:[],subscriptions:[],loans:[],lending:[],stats:{}},
    state:{customTransactions:[],overrides:{},deleted:[],recurringCustom:[],recurringOverrides:{},loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],events:[],settings:{excludedFromAvailable:[],accountNames:{},expenseCategories:['Food','Coffee'],incomeCategories:['Salary'],customPresets:[],pinnedPresets:[],defaultExpenseAccount:'cash',defaultIncomeAccount:'bank',defaultLoanAccount:'bank'}}
  } as FinanceData);
}
const draft={mode:'immediate' as const,date:day,grossAmount:5,thirdPartyAmount:2.5,paymentAccountId:'cash',reimbursementAccountId:'bank',person:'QA friend',category:'Food',note:''};

describe('explicit shared purchase accounting (#649 M1)',()=>{
  it('records only the personal cost, preserves both accounts and creates no lending balance or history',()=>{
    const before=fixture();
    const data=replaceSharedPurchase(before,draft);
    expect(before.state.events).toEqual([]);
    expect(data.state.events).toHaveLength(2);
    const root=data.state.events![0]!,own=data.state.events![1]!;
    expect(root).toMatchObject({kind:'transfer',amount:2.5,sharedPurchaseGroupId:root.id,legs:[{accountId:'cash',amount:-2.5},{accountId:'bank',amount:2.5}],receivableDelta:0});
    expect(own).toMatchObject({kind:'expense',amount:2.5,sharedPurchaseGroupId:root.id,legs:[{accountId:'cash',amount:-2.5}]});
    expect(accountBalances(data,day)).toMatchObject({cash:95,bank:102.5});
    expect(monthlyFlow(data,'2026-10')).toMatchObject({income:0,expense:2.5,saving:0,refunds:0});
    expect(categoryTotals(data,'2026-10')).toEqual([{name:'Food',value:2.5}]);
    expect(netWorth(data,day)).toBe(197.5);
    expect(lendingRows(data,day)).toEqual([]);
    expect(lendingHistory(data,day)).toEqual([]);
    expect(()=>validateCompleteFinanceSemantics(data)).not.toThrow();
    const roundtrip=JSON.parse(JSON.stringify(data)) as FinanceData;
    expect(sharedPurchaseGroupsError(roundtrip.state.events??[])).toBeNull();
    expect(accountBalances(roundtrip,day)).toEqual(accountBalances(data,day));
  });
  it('combines multiple personal categories with an immediate pass-through in one atomic group',()=>{
    const personalParts=[{id:'food',label:'Food',category:'Food',amount:12},{id:'coffee',label:'Coffee',category:'Coffee',amount:3}];
    const data=replaceSharedPurchase(fixture(),{...draft,grossAmount:20,thirdPartyAmount:5,personalParts});
    const [root,own]=data.state.events!;
    expect(own).toMatchObject({kind:'split',amount:15,sharedPurchaseGroupId:root.id,parts:personalParts});
    expect(accountBalances(data,day)).toMatchObject({cash:80,bank:105});
    expect(accountRunningBalances(data,'2026-10').get('event:'+root.id)).toEqual({cash:80,bank:105});
    expect(accountRunningBalances(data,'2026-10').has('event:'+own.id)).toBe(false);
    expect(monthlyFlow(data,'2026-10')).toMatchObject({income:0,expense:15,refunds:0});
    expect(categoryTotals(data,'2026-10')).toEqual([{name:'Food',value:12},{name:'Coffee',value:3}]);
    const spending=categoryBudgetSpending(data,'2026-10');
    expect(spending.get('Food')).toBe(12);
    expect(spending.get('Coffee')).toBe(3);
    expect(lendingRows(data,day)).toEqual([]);
    expect(()=>validateCompleteFinanceSemantics(JSON.parse(JSON.stringify(data)))).not.toThrow();
    const edited=replaceSharedPurchase(data,{...draft,grossAmount:20,thirdPartyAmount:5,personalParts:[{...personalParts[0],amount:11},{...personalParts[1],amount:4}]},root.id,root.updatedAt);
    expect(edited.state.events![1].id).toBe(own.id);
    expect(sharedPurchaseTransitionError(data.state.events!,edited.state.events!)).toBeNull();
    expect(sharedPurchaseTransitionError(data.state.events!,[root,{...own,parts:edited.state.events![1].parts}])).toMatch(/shared purchase editor/);
    expect(categoryTotals(edited,'2026-10')).toEqual([{name:'Food',value:11},{name:'Coffee',value:4}]);
    expect(accountBalances(removeSharedPurchase(edited,root.id),day)).toMatchObject({cash:100,bank:100});
    expect(accountBalances(data,day)).toMatchObject({cash:80,bank:105});
    for(const invalid of [[{...personalParts[0],amount:11},personalParts[1]],[{...personalParts[0],amount:12.001},personalParts[1]],[personalParts[0],{...personalParts[1],id:'food'}],[personalParts[0],{...personalParts[1],kind:'refund' as const}]]){
      expect(()=>replaceSharedPurchase(fixture(),{...draft,grossAmount:20,thirdPartyAmount:5,personalParts:invalid})).toThrow();
    }
    expect(sharedPurchaseGroupsError([root,{...own,parts:undefined}])).toMatch(/split/);
    expect(sharedPurchaseGroupsError([root,{...own,parts:[{...personalParts[0],kind:'refund'},personalParts[1]]}])).toMatch(/split/);
  });
  it('keeps categorized personal spending separate from genuine advance and linked later repayment',()=>{
    const data=replaceSharedPurchase(fixture(),{...draft,mode:'advance',grossAmount:20,thirdPartyAmount:5,reimbursementAccountId:undefined,personalParts:[{id:'food',label:'Food',category:'Food',amount:12},{id:'coffee',label:'Coffee',category:'Coffee',amount:3}]});
    const root=data.state.events![0];
    const repayment=linkSharedAdvanceRepayment(data,createEvent({kind:'repayment',date:'2026-10-12',amount:2,note:'',person:'QA friend',accountId:'bank'}),root.id);
    data.state.events!.push(repayment);
    expect(lendingOutstandingFor(data,'QA friend','2026-10-12')).toBe(3);
    expect(monthlyFlow(data,'2026-10')).toMatchObject({income:0,expense:15,refunds:0});
    expect(accountRunningBalances(data,'2026-10').get('event:'+root.id)).toEqual({cash:80});
    expect(accountRunningBalances(data,'2026-10').get('event:'+repayment.id)).toEqual({bank:102});
    expect(()=>removeSharedPurchase(data,root.id)).toThrow();
    expect(()=>validateCompleteFinanceSemantics(data)).not.toThrow();
  });
  it('supports direct same-account reimbursement including a fully third-party purchase',()=>{
    const data=replaceSharedPurchase(fixture(),{...draft,grossAmount:2.5,reimbursementAccountId:'cash'});
    const root=data.state.events![0]!;
    expect(data.state.events).toHaveLength(1);
    expect(root.legs).toEqual([{accountId:'cash',amount:-2.5},{accountId:'cash',amount:2.5}]);
    expect(accountBalances(data,day)).toMatchObject({cash:100,bank:100});
    expect(monthlyFlow(data,'2026-10')).toMatchObject({income:0,expense:0,refunds:0});
    expect(lendingHistory(data,day)).toEqual([]);
    expect(()=>validateCompleteFinanceSemantics(data)).not.toThrow();
    expect(()=>createEvent({kind:'transfer',date:day,amount:2.5,note:'',fromAccountId:'cash',toAccountId:'cash'})).toThrow();
  });
  it('keeps an actual advance and subsequent partial repayments separate from personal spending',()=>{
    const data=replaceSharedPurchase(fixture(),{...draft,mode:'advance',grossAmount:25,thirdPartyAmount:20,reimbursementAccountId:undefined});
    expect(lendingOutstandingFor(data,'QA friend',day)).toBe(20);
    const repayment=createEvent({kind:'repayment',date:'2026-10-12',amount:8,note:'',person:'QA friend',accountId:'bank'});
    data.state.events!.push(repayment);
    expect(lendingOutstandingFor(data,'QA friend','2026-10-11')).toBe(20);
    expect(lendingOutstandingFor(data,'QA friend','2026-10-12')).toBe(12);
    expect(lendingHistory(data,'2026-10-12')).toHaveLength(2);
    expect(monthlyFlow(data,'2026-10')).toMatchObject({income:0,expense:5,refunds:0});
    expect(accountBalances(data,'2026-10-12')).toMatchObject({cash:75,bank:108});
    const root=data.state.events![0]!;
    expect(()=>validateMutableReceivableChronology(removeSharedPurchase(data,root.id),data)).toThrow(/exceeds outstanding/);
  });
  it('allows explicit partial repayments only within the selected dated advance and rejects excess or orphan links',()=>{
    const data=replaceSharedPurchase(fixture(),{...draft,mode:'advance',grossAmount:25,thirdPartyAmount:20,reimbursementAccountId:undefined});
    const root=data.state.events![0]!;
    const event=createEvent({kind:'repayment',date:'2026-10-12',amount:8,note:'',person:'QA friend',accountId:'bank'});
    expect(sharedAdvanceRepaymentOptions(data,'QA friend','2026-10-09')).toEqual([]);
    const repayment=linkSharedAdvanceRepayment(data,event,root.id);
    data.state.events!.push(repayment);
    expect(sharedAdvanceRepaymentOptions(data,'QA friend','2026-10-12')[0]?.available).toBe(12);
    expect(()=>linkSharedAdvanceRepayment(data,{...event,id:'excess',amount:13,receivableDelta:-13,legs:[{accountId:'bank',amount:13}]},root.id)).toThrow();
    expect(()=>linkSharedAdvanceRepayment(data,{...event,id:'wrong-person',person:'Other'},root.id)).toThrow();
    expect(()=>removeSharedPurchase(data,root.id)).toThrow(/συνδεδεμένες επιστροφές/);
    expect(linkSharedAdvanceRepayment(data,{...repayment,amount:10,receivableDelta:-10,legs:[{accountId:'bank',amount:10}]},root.id,repayment.id).amount).toBe(10);
    expect(sharedPurchaseTransitionError(data.state.events!,data.state.events!.map(row=>row.id===repayment.id?{...row,repaymentForEventId:undefined}:row))).toMatch(/attribution/);
  });
  it('rejects partial deletion or stripped grouping while allowing a deliberate atomic edit and group removal',()=>{
    const data=replaceSharedPurchase(fixture(),draft);
    const root=data.state.events![0]!,own=data.state.events![1]!;
    expect(sharedPurchaseTransitionError(data.state.events!,[root])).toMatch(/shared purchase editor/);
    expect(sharedPurchaseTransitionError(data.state.events!,[{...root,sharedPurchaseGroupId:undefined},{...own,sharedPurchaseGroupId:undefined}])).toMatch(/membership/);
    expect(sharedPurchaseGroupsError([root,{...own,updatedAt:'2026-10-10T12:00:00Z'}])).toMatch(/personal expense/);
    const changed=replaceSharedPurchase(data,{...draft,grossAmount:2.5},root.id,root.updatedAt);
    expect(changed.state.events).toHaveLength(1);
    expect(sharedPurchaseTransitionError(data.state.events!,changed.state.events!)).toBeNull();
    expect(sharedPurchaseTransitionError(data.state.events!,[])).toBeNull();
    expect(()=>replaceSharedPurchase(data,draft,root.id,'2026-01-01T00:00:00Z')).toThrow();
  });
  it('keeps stable group and posting IDs on edit, removes only selected group, rejects orphan and invalid money',()=>{
    const data=replaceSharedPurchase(fixture(),draft);
    const root=data.state.events![0]!,own=data.state.events![1]!;
    const independent=createEvent({kind:'expense',date:day,amount:4,note:'',accountId:'cash'});
    data.state.events!.push(independent);
    const edited=replaceSharedPurchase(data,{...draft,grossAmount:6,thirdPartyAmount:3},root.id);
    expect(edited.state.events!.find(event=>event.id===root.id)?.createdAt).toBe(root.createdAt);
    expect(edited.state.events!.find(event=>event.id===own.id)?.amount).toBe(3);
    expect(edited.state.events).toHaveLength(3);
    expect(removeSharedPurchase(edited,root.id).state.events).toEqual([independent]);
    expect(()=>replaceSharedPurchase(data,{...draft,mode:'advance',reimbursementAccountId:undefined},root.id)).toThrow();
    expect(()=>replaceSharedPurchase(data,{...draft,thirdPartyAmount:2.501})).toThrow();
    expect(()=>replaceSharedPurchase(data,{...draft,thirdPartyAmount:6})).toThrow();
    expect(()=>validateCompleteFinanceSemantics({...data,state:{...data.state,events:[own]}})).toThrow(/shared purchase root/);
    const tampered={...root,legs:[{accountId:'cash',amount:-2.501},{accountId:'bank',amount:2.5}]};
    expect(()=>validateCompleteFinanceSemantics({...data,state:{...data.state,events:[tampered,own]}})).toThrow();
  });
});
