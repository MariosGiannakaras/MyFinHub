import { describe, expect, it } from 'vitest';
import { createEvent, netWorth } from '../src/lib/domain.js';
import { isSeededLendingPerson, lendingHistory, lendingOutstandingFor, lendingRepaymentLimit, lendingRows } from '../src/lib/lending.js';
import { legacyLendingSnapshot } from '../src/lib/legacyLendingSnapshot.js';
import type { FinanceData } from '../src/types.js';

function fixture():FinanceData{return {app:'RheomIQ',schemaVersion:3,updatedAt:'2026-08-17T00:00:00.000Z',seed:{accounts:[{id:'cash',name:'Cash',kind:'cash'}],months:[],transactions:[],snapshots:[],recurring:[],subscriptions:[],loans:[],lending:[{person:'Alex',entries:[{date:'2026-01-01',lent:50,repaid:0},{date:'2026-02-01',lent:0,repaid:20}],outstanding:30}],stats:{}},state:{customTransactions:[],overrides:{},deleted:[],recurringCustom:[],recurringOverrides:{},loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],events:[],reviewDecisions:{},settings:{excludedFromAvailable:[],accountNames:{},expenseCategories:['Άλλο'],incomeCategories:['Μισθός'],customPresets:[],pinnedPresets:[],defaultExpenseAccount:'cash',defaultIncomeAccount:'cash',defaultLoanAccount:'cash',motion:'full'}}} as FinanceData}

describe('receivables history',()=>{
 it('combines legacy history with new events and running outstanding',()=>{const data=fixture();const event=createEvent({kind:'lending',date:'2026-03-01',amount:10,note:'Lunch',accountId:'cash',person:'Alex'});data.state.events=[event];expect(lendingRows(data)[0]?.outstanding).toBe(40);const rows=lendingHistory(data).filter(row=>row.person==='Alex');expect(rows.map(row=>row.action)).toEqual(['lent','repaid','lent']);expect(rows[0]?.runningOutstanding).toBe(40);expect(rows[1]?.runningOutstanding).toBe(30);expect(rows[2]?.runningOutstanding).toBe(50)});
 it('excludes future-dated receivables from current Lending balances and dated history',()=>{
  const data=fixture();
  const repayment=createEvent({kind:'repayment',date:'2026-08-29',amount:20,note:'Later repayment',accountId:'cash',person:'Alex'});
  const lending=createEvent({kind:'lending',date:'2026-08-30',amount:25,note:'Later lending',accountId:'cash',person:'Alex'});
  data.state.events=[repayment,lending];
  expect(lendingRows(data,'2026-08-17')[0]).toMatchObject({person:'Alex',outstanding:30,events:2});
  expect(lendingOutstandingFor(data,'Alex','2026-08-17')).toBe(30);
  expect(lendingHistory(data,'2026-08-17').some(item=>item.date.startsWith('2026-08'))).toBe(false);
  expect(lendingRows(data,'2026-08-31')[0]).toMatchObject({person:'Alex',outstanding:35,events:4});
  expect(lendingOutstandingFor(data,'Alex','2026-08-31')).toBe(35);
  expect(lendingHistory(data,'2026-08-31').filter(item=>item.date.startsWith('2026-08'))).toHaveLength(2);
 });
 it('reconstructs complete imported receivables at historical dates consistently with net worth',()=>{
  const data=fixture();
  expect(lendingOutstandingFor(data,'Alex','2025-12-31')).toBe(0);
  expect(lendingOutstandingFor(data,'Alex','2026-01-15')).toBe(50);
  expect(lendingOutstandingFor(data,'Alex','2026-02-15')).toBe(30);
  expect(lendingRows(data,'2026-01-15')[0]).toMatchObject({person:'Alex',outstanding:50,events:1});
  expect(netWorth(data,'2026-01-15')).toBe(50);
  expect(netWorth(data,'2026-02-15')).toBe(30);
  expect(data.seed.lending[0].outstanding).toBe(30);
 });
 it('preserves imported summary when dated legacy entries are incomplete or inconsistent',()=>{
  const data=fixture();
  data.seed.lending[0].outstanding=35;
  expect(lendingOutstandingFor(data,'Alex','2026-01-15')).toBe(35);
  expect(netWorth(data,'2026-01-15')).toBe(35);
  data.seed.lending[0].entries[0].date='2026-99-99';
  expect(lendingOutstandingFor(data,'Alex','2026-01-15')).toBe(35);
  expect(data.seed.lending[0].entries[0].date).toBe('2026-99-99');
 });
 it('preserves the summary when a legacy array contains non-records and excludes impossible dated history',()=>{
  const data=fixture();
  const valid=data.seed.lending[0];
  const malformedEntries=[valid.entries[0],null,[],42,{date:'2026-02-31',lent:90,repaid:0},valid.entries[1]];
  const legacy={...valid,entries:malformedEntries};
  // Legacy reconstruction must not silently discard a malformed row and then
  // claim a verified historical balance. Keep the existing summary fallback.
  expect(legacyLendingSnapshot(legacy,'2026-01-15')).toEqual({outstanding:30,events:6,reconstructed:false});
  data.seed.lending=[null,[],42,legacy] as unknown as FinanceData['seed']['lending'];
  const previous=JSON.stringify(data);
  expect(lendingRows(data,'2026-01-15')).toEqual([{person:'Alex',outstanding:30,events:6}]);
  expect(lendingOutstandingFor(data,'Alex','2026-01-15')).toBe(30);
  expect(netWorth(data,'2026-01-15')).toBe(30);
  expect(isSeededLendingPerson(data,'Alex')).toBe(true);
  expect(lendingRepaymentLimit(data,'Alex','2026-01-15')).toBe(30);
  expect(lendingHistory(data).map(row=>[row.date,row.amount,row.id])).toEqual([
    ['2026-02-01',20,'legacy-Alex-2026-02-01-5-repaid'],
    ['2026-01-01',50,'legacy-Alex-2026-01-01-0-lent'],
  ]);
  expect(JSON.stringify(data)).toBe(previous);
 });
 it('keeps malformed event records out of dated lending views without changing canonical data',()=>{
  const data=fixture();
  data.seed.lending=[];
  const valid=createEvent({kind:'lending',date:'2026-03-01',amount:10,note:'Valid',accountId:'cash',person:'Alex'});
  data.state.events=[null,[],42,{...valid,id:'bad-date',date:'2026-02-30'},valid] as unknown as FinanceData['state']['events'];
  const previous=JSON.stringify(data);
  expect(lendingRows(data,'2026-03-01')).toEqual([{person:'Alex',outstanding:10,events:1}]);
  expect(lendingHistory(data).map(row=>row.id)).toEqual([valid.id]);
  expect(JSON.stringify(data)).toBe(previous);
 });
 it('does not infer lending from IRIS or cash reimbursement notes',()=>{const data=fixture();const expense=createEvent({kind:'expense',date:'2026-03-02',amount:25,note:'Πλήρωσα εγώ, θα μου τα στείλει με IRIS',accountId:'cash',person:'Nikos'});const repaymentContext=createEvent({kind:'income',date:'2026-03-03',amount:25,note:'IRIS επιστροφή από Νίκο',accountId:'cash',person:'Nikos'});data.state.events=[expense,repaymentContext];expect(lendingRows(data)).toHaveLength(1);expect(lendingRows(data)[0]?.person).toBe('Alex');expect(lendingRows(data)[0]?.outstanding).toBe(30);expect(lendingHistory(data).some(row=>row.person==='Nikos')).toBe(false)});
 it('skips malformed legacy rows instead of crashing the Lending workspace',()=>{const data=fixture() as unknown as Record<string,any>;data.seed.lending=[{person:null,entries:null,outstanding:'NaN'},{person:42,entries:[],outstanding:10},{person:'  Alex  ',entries:[{date:null,lent:100,repaid:0},{date:'bad-date',lent:50,repaid:0},{date:'2026-04-01',lent:'oops',repaid:0},{date:'2026-04-02',lent:15,repaid:0}],outstanding:15},{person:'Broken entries',entries:{date:'2026-01-01'},outstanding:5}];expect(()=>lendingRows(data as FinanceData)).not.toThrow();expect(()=>lendingHistory(data as FinanceData)).not.toThrow();expect(lendingRows(data as FinanceData).map(row=>row.person)).toEqual(['Alex','Broken entries']);expect(lendingHistory(data as FinanceData)).toEqual([expect.objectContaining({person:'Alex',date:'2026-04-02',action:'lent',amount:15,runningOutstanding:15})]);expect(lendingOutstandingFor(data as FinanceData,'  Alex  ')).toBe(15)});
 it('keeps minimal summary events while excluding malformed rows from dated history',()=>{const data=fixture() as unknown as Record<string,any>;data.seed.lending=[];data.state.events=[{id:'bad-person',date:'2026-05-01',kind:'lending',amount:10,person:{name:'Alex'},receivableDelta:10},{id:'bad-date',date:null,kind:'lending',amount:20,person:'Alex',receivableDelta:20},{id:'bad-amount',date:'2026-05-02',kind:'lending',amount:'oops',person:'Alex',receivableDelta:'oops'},{id:'valid',date:'2026-05-03',kind:'lending',amount:25,note:'Valid',accountId:'cash',person:'Alex',receivableDelta:25}];expect(lendingRows(data as FinanceData)).toEqual([{person:'Alex',outstanding:45,events:2}]);expect(lendingHistory(data as FinanceData)).toEqual([expect.objectContaining({id:'valid',person:'Alex',date:'2026-05-03',amount:25,runningOutstanding:25})])});
});
