import {describe,expect,it} from 'vitest';
import {activeBudgetPath,copyableBudgetDefinitions,withCopiedBudgetDefinitions,withBudgetDefinition,withoutBudgetDefinition,matchingBudget,budgetProgress,budgetProjectedCommitments,budgetStableId,categoryBudgetSpending,normalizeBudget,subcategoryBudgetSpending} from '../src/lib/budgets.js';
import {ensureCategoryIdentities,resolveCategoryIdentity,resolveSubcategoryIdentity,renameCategoryIdentity,retireSubcategoryIdentity} from '../src/lib/categoryIdentity.js';
import {createEvent,migrateData} from '../src/lib/domain.js';
import {expenseAllocations} from '../src/lib/financeProjections.js';
import {validateFinanceData} from '../server/validation.js';
import type {FinanceData,MonthlyBudget} from '../src/types.js';

const stamp='2026-08-01T00:00:00Z';
// The canonical event factory owns money movement metadata. Subcategory is an
// optional persisted classification assigned after creation by the editor.
const classifiedEvent=(args:Parameters<typeof createEvent>[0]&{subcategory?:string})=>{
  const {subcategory,...draft}=args;
  return {...createEvent(draft),...(subcategory?{subcategory}:{})};
};
function fixture():FinanceData{
  return migrateData({
    app:'MyFinHub',schemaVersion:3,updatedAt:stamp,
    seed:{accounts:[{id:'bank',kind:'bank',name:'Bank'}],months:[],transactions:[],
      snapshots:[{date:'2026-07-01',balances:{bank:1000}}],recurring:[],subscriptions:[],loans:[],lending:[],stats:{}},
    state:{customTransactions:[],overrides:{},deleted:[],recurringCustom:[],recurringOverrides:{},
      loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],events:[],scheduled:[],budgets:[],
      settings:{excludedFromAvailable:[],accountNames:{},expenseCategories:['Τρόφιμα','Άλλο'],incomeCategories:['Μισθός'],
        expenseCategoryTree:[{name:'Τρόφιμα',subcategories:['Σούπερ μάρκετ','Λαϊκή']}],
        customPresets:[],pinnedPresets:[],defaultExpenseAccount:'bank',
        defaultIncomeAccount:'bank',defaultLoanAccount:'bank'},
      reviewDecisions:{}}
  } as FinanceData);
}
const budget=(month:string,scope:MonthlyBudget['scope'],amount:number,category?:string,subcategory?:string,carryover=false):MonthlyBudget=>({
  id:budgetStableId(month,scope,category,subcategory),month,scope,category,subcategory,carryover,amount,
  alertThreshold:.8,createdAt:stamp,updatedAt:stamp
});
describe('#588 enhanced budgets: subcategory, rollover, nonposting commitments',()=>{
 it('uses the real early-year calendar and never carries an unavailable previous month',()=>{
  const data=fixture();
  data.state.budgets=[budget('0001-01','overall',100,undefined,undefined,true),budget('0099-01','overall',100),budget('0099-02','overall',50,undefined,undefined,true)];
  data.state.events=[createEvent({kind:'expense',date:'0099-01-12',amount:30,note:'Synthetic',category:'Τρόφιμα',accountId:'bank'})];
  expect(budgetProgress(data,'0001-01')[0]).toMatchObject({carried:0,limit:100});
  expect(budgetProgress(data,'0099-02')[0]).toMatchObject({carried:70,limit:120});
  expect(()=>normalizeBudget(budget('0000-12','overall',100))).toThrow(/μήνα/);
  data.state.scheduled=[{id:'early-leap',kind:'expense',dueDate:'0004-02-29',amount:20,accountId:'bank',category:'Τρόφιμα',status:'pending',createdAt:stamp,updatedAt:stamp} as NonNullable<FinanceData['state']['scheduled']>[number]];
  expect(budgetProjectedCommitments(data,'0004-02','0004-02-28')).toContainEqual(expect.objectContaining({id:'early-leap',date:'0004-02-29',amount:20}));
 });

 it('keeps subcategory limits separate while parent and overall count expense only once',()=>{
  const d=fixture();
  d.state.events=[
    classifiedEvent({kind:'expense',date:'2026-08-04',amount:50,accountId:'bank',note:'Market',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ'}),
    classifiedEvent({kind:'refund',date:'2026-08-05',amount:10,accountId:'bank',note:'Return',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ'}),
    classifiedEvent({kind:'expense',date:'2026-08-06',amount:15,accountId:'bank',note:'Street',category:'Τρόφιμα',subcategory:'Λαϊκή'}),
    classifiedEvent({kind:'transfer',date:'2026-08-06',amount:30,fromAccountId:'bank',toAccountId:'bank2',note:'internal'})
  ];
  d.state.budgets=[
    budget('2026-08','subcategory',100,'Τρόφιμα','Σούπερ μάρκετ'),
    budget('2026-08','category',100,'Τρόφιμα'),
    budget('2026-08','overall',200)
  ];
  const rows=budgetProgress(d,'2026-08','2026-08-17');
  expect(rows.find(x=>x.scope==='subcategory')).toMatchObject({used:40,limit:100,remaining:60});
  expect(rows.find(x=>x.scope==='category')).toMatchObject({used:55});
  expect(rows.find(x=>x.scope==='overall')).toMatchObject({used:55});
  expect(categoryBudgetSpending(d,'2026-08').get('Τρόφιμα')).toBe(55);
  expect(subcategoryBudgetSpending(d,'2026-08').get('Τρόφιμα › Σούπερ μάρκετ')).toBe(40);
 });
 it('rolls forward only unused previous allowance, bounded to the intended scope, not income',()=>{
  const d=fixture();
  d.state.events=[
    classifiedEvent({kind:'expense',date:'2026-07-05',amount:70,accountId:'bank',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',note:'July'}),
    classifiedEvent({kind:'expense',date:'2026-08-05',amount:60,accountId:'bank',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',note:'August'})
  ];
  d.state.budgets=[
    budget('2026-07','subcategory',100,'Τρόφιμα','Σούπερ μάρκετ'),
    budget('2026-08','subcategory',80,'Τρόφιμα','Σούπερ μάρκετ',true),
    budget('2026-08','category',80,'Τρόφιμα')
  ];
  const sub=budgetProgress(d,'2026-08','2026-08-17').find(row=>row.scope==='subcategory');
  expect(sub).toMatchObject({baseLimit:80,carried:30,limit:110,used:60,remaining:50,carryover:true});
  expect(budgetProgress(d,'2026-08').find(row=>row.scope==='category')).toMatchObject({limit:80,carried:0,used:60});
  d.state.events.push(classifiedEvent({kind:'expense',date:'2026-07-09',amount:100,accountId:'bank',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',note:'More spent'}));
  expect(budgetProgress(d,'2026-08').find(row=>row.scope==='subcategory')).toMatchObject({carried:0,limit:80});
 });
 it('resolves historical category aliases through durable identity IDs',()=>{
  const d=fixture();
  d.state.settings.categoryIdentities={
    'cat-food':{id:'cat-food',kind:'expense',label:'Τρόφιμα',aliases:['Φαγητό']},
    'sub-store':{id:'sub-store',kind:'expense',label:'Σούπερ μάρκετ',aliases:['Μάρκετ'],parentId:'cat-food'}
  };
  d.state.budgets=[{...budget('2026-08','subcategory',50,'Τρόφιμα','Σούπερ μάρκετ'),
    categoryIdentityId:'cat-food',subcategoryIdentityId:'sub-store'}];
  d.state.events=[classifiedEvent({kind:'expense',date:'2026-08-05',amount:12.5,
    accountId:'bank',category:'Φαγητό',subcategory:'Μάρκετ',note:'Before rename'})];
  expect(budgetProgress(d,'2026-08')[0]).toMatchObject({used:12.5});
 });
 it('preserves historical parent attribution after a child moves, including retired aliases and signed refunds',()=>{
  const d=fixture();
  // Retired labels survive as identity evidence even when absent from the active tree.
  d.state.settings.categoryIdentities={
    old:{id:'old',kind:'expense',label:'Old parent',aliases:['Former parent']},
    next:{id:'next',kind:'expense',label:'New parent',aliases:[]},
    child:{id:'child',kind:'expense',label:'Child',aliases:['Former child'],parentId:'next',parentAliases:['old']}
  };
  d.state.events=[
    classifiedEvent({kind:'expense',date:'2026-08-01',amount:12.51,accountId:'bank',note:'',category:'Former parent',subcategory:'Former child'}),
    classifiedEvent({kind:'refund',date:'2026-08-02',amount:2.01,accountId:'bank',note:'',category:'Old parent',subcategory:'Child'}),
    classifiedEvent({kind:'expense',date:'2026-08-03',amount:3.33,accountId:'bank',note:'',category:'New parent',subcategory:'Child'}),
    classifiedEvent({kind:'expense',date:'2026-08-20',amount:5,accountId:'bank',note:'',category:'New parent',subcategory:'Child'})
  ];
  d.state.budgets=[
    {...budget('2026-08','subcategory',50,'Old parent','Child'),categoryIdentityId:'old',subcategoryIdentityId:'child'},
    {...budget('2026-08','subcategory',50,'New parent','Child'),categoryIdentityId:'next',subcategoryIdentityId:'child'},
    budget('2026-08','overall',100)
  ];
  const before=JSON.stringify(d),asOf='2026-08-17';
  expect(categoryBudgetSpending(d,'2026-08',asOf)).toEqual(new Map([['Old parent',10.5],['New parent',3.33]]));
  expect(subcategoryBudgetSpending(d,'2026-08',asOf)).toEqual(new Map([['Old parent › Child',10.5],['New parent › Child',3.33]]));
  const rows=budgetProgress(d,'2026-08',asOf);
  expect(rows.find(row=>row.category==='Old parent')?.rawUsed).toBe(10.5);
  expect(rows.find(row=>row.category==='New parent')?.rawUsed).toBe(3.33);
  expect(rows.find(row=>row.scope==='overall')?.rawUsed).toBe(13.83);
  expect(categoryBudgetSpending(d,'2026-08').get('New parent')).toBe(8.33);
  expect(JSON.stringify(d)).toBe(before);
 });
 it('reuses exact allocation label pairs without losing ambiguity, history, cents or fresh identity edits',()=>{
  const d=fixture();
  const identities={
    old:{id:'old',kind:'expense' as const,label:'Current parent',aliases:['Former parent','FORMER PARENT','Παλιός γονέας']},
    next:{id:'next',kind:'expense' as const,label:'New parent',aliases:[]},
    child:{id:'child',kind:'expense' as const,label:'Current child',aliases:['Former child','FORMER CHILD','Παλιό παιδί'],parentId:'next',parentAliases:['old']},
    collision1:{id:'collision1',kind:'expense' as const,label:'Collision one',aliases:['Ambiguous parent']},
    collision2:{id:'collision2',kind:'expense' as const,label:'Collision two',aliases:['AMBIGUOUS PARENT']},
    sibling1:{id:'sibling1',kind:'expense' as const,label:'One child',aliases:['Ambiguous child'],parentId:'old'},
    sibling2:{id:'sibling2',kind:'expense' as const,label:'Two child',aliases:['AMBIGUOUS CHILD'],parentId:'old'}
  };
  d.state.settings.categoryIdentities=identities;
  const entry=(kind:'expense'|'refund',amount:number,category:string,subcategory?:string)=>
    classifiedEvent({kind,amount,category,subcategory,date:'2026-08-05',accountId:'bank',note:'QA'});
  d.state.events=[
    entry('expense',12.51,'Former parent','Former child'),
    entry('refund',2.01,'Former parent','Former child'),
    entry('expense',3.33,'New parent','Former child'),
    entry('expense',4,'Former parent','Ambiguous child'),
    entry('expense',5,'Ambiguous parent','Former child'),
    entry('expense',6,'Unknown'),
    entry('expense',7,'unknown'),
    entry('expense',8,'Unknown','Unresolved child'),
    entry('expense',9,'Unknown'),
    entry('expense',10.23,'ΠΑΛΙΟΣ ΓΟΝΕΑΣ','παλιο παιδι'),
    entry('refund',1.23,'Παλιός γονέας','ΠΑΛΙΟ ΠΑΙΔΙ')
  ];
  const before=JSON.stringify(d);
  const rows=()=>expenseAllocations(d,'2026-08','2026-08-17');
  expect(rows().map(({category,subcategory,cents})=>[category,subcategory,cents])).toEqual([
    ['Current parent','Current child',1251],
    ['Current parent','Current child',-201],
    ['New parent','Current child',333],
    ['Current parent','Ambiguous child',400],
    ['Ambiguous parent','Former child',500],
    ['Unknown',undefined,600],
    ['unknown',undefined,700],
    ['Unknown','Unresolved child',800],
    ['Unknown',undefined,900],
    ['Current parent','Current child',1023],
    ['Current parent','Current child',-123]
  ]);
  expect(rows().map(row=>row.sourceId)).toEqual(d.state.events.map(event=>'event:'+event.id));
  expect(JSON.stringify(d)).toBe(before);
  identities.old={...identities.old,label:'Renamed parent'};
  expect(rows()[0]).toMatchObject({category:'Renamed parent',subcategory:'Current child',cents:1251});
  expect(rows()[1]).toMatchObject({category:'Renamed parent',subcategory:'Current child',cents:-201});
  identities.child={...identities.child,label:'Renamed child',aliases:['Former child','Παλιό παιδί']};
  expect(rows()[9]).toMatchObject({category:'Renamed parent',subcategory:'Renamed child',cents:1023});
  expect(rows()[10]).toMatchObject({category:'Renamed parent',subcategory:'Renamed child',cents:-123});
 });
 it('projects known due scheduled expense once without booking it or counting future cash as actual',()=>{
  const d=fixture();
  d.state.events=[classifiedEvent({kind:'expense',date:'2026-08-05',amount:20,accountId:'bank',
    category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',note:'Paid'})];
  d.state.scheduled=[{id:'sch-1',dueDate:'2026-08-20',status:'pending',kind:'expense',amount:30,
    note:'Grocery bill',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',accountId:'bank',
    createdAt:stamp,updatedAt:stamp}];
  d.state.budgets=[budget('2026-08','subcategory',60,'Τρόφιμα','Σούπερ μάρκετ')];
  const row=budgetProgress(d,'2026-08','2026-08-17')[0];
  expect(row).toMatchObject({used:20,projectedDue:30,projectedUsed:50,remaining:40,projectedRemaining:10});
  const statusOnly=budgetProgress(d,'2026-08','2026-08-17',false)[0];
  // Same actual expense, limit, status and carryover; skip due obligations
  // that neither Dashboard nor Attention display on their first paint.
  expect(statusOnly).toMatchObject({used:20,limit:60,remaining:40,status:row.status,
    projectedDue:0,projectedUsed:20,projectedRemaining:40});
  expect(row.projectedDue).toBe(30);
  expect(d.state.events).toHaveLength(1);
  expect(budgetProjectedCommitments(d,'2026-08','2026-08-24')).toHaveLength(0);
  d.state.scheduled[0]!.status='completed';
  expect(budgetProgress(d,'2026-08','2026-08-17')[0].projectedDue).toBe(0);
 });
 it('does not hide two independent obligations with equal merchant-like labels and cents',()=>{
  const d=fixture();
  d.state.scheduled=[{id:'sch-1',dueDate:'2026-08-20',status:'pending',kind:'expense',amount:30,
    note:'Grocery',category:'Τρόφιμα',accountId:'bank',createdAt:stamp,updatedAt:stamp}];
  d.state.recurringCustom=[{id:'rec-1',name:'Grocery',category:'Τρόφιμα',accountId:'bank',
    day:20,amount:30,active:true}];
  d.state.budgets=[budget('2026-08','category',40,'Τρόφιμα')];
  // These rows have no stable shared obligation identity. Their coincident
  // amounts and labels must not suppress a second real bill.
  expect(budgetProjectedCommitments(d,'2026-08','2026-08-17')).toHaveLength(2);
  expect(budgetProgress(d,'2026-08','2026-08-17')[0].projectedDue).toBe(60);
 });
 it('projects recurring child-category charges independently of unlinked scheduled charges',()=>{
  const d=fixture();
  d.state.recurringCustom=[{id:'rec-child',name:'Grocery',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',
    accountId:'bank',day:20,amount:30,active:true}];
  d.state.budgets=[
    budget('2026-08','subcategory',70,'Τρόφιμα','Σούπερ μάρκετ'),
    budget('2026-08','category',120,'Τρόφιμα')
  ];
  const due=()=>budgetProjectedCommitments(d,'2026-08','2026-08-17');
  const sub=()=>budgetProgress(d,'2026-08','2026-08-17').find(row=>row.scope==='subcategory');
  expect(due()).toMatchObject([{id:'rec-child',subcategory:'Σούπερ μάρκετ',source:'recurring',amount:30}]);
  expect(sub()).toMatchObject({used:0,projectedDue:30,projectedUsed:30});
  expect(d.state.events).toHaveLength(0);

  d.state.scheduled=[{id:'scheduled-child',dueDate:'2026-08-20',status:'pending',kind:'expense',
    amount:30,note:'Grocery',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',
    accountId:'bank',createdAt:stamp,updatedAt:stamp}];
  expect(due()).toHaveLength(2);
  expect(sub()?.projectedDue).toBe(60);

  d.state.scheduled[0]!.subcategory='Λαϊκή';
  expect(due()).toHaveLength(2);
  expect(due().find(item=>item.id==='rec-child')?.subcategory).toBe('Σούπερ μάρκετ');
  expect(sub()?.projectedDue).toBe(30);
  expect(budgetProgress(d,'2026-08','2026-08-17').find(row=>row.scope==='category')?.projectedDue).toBe(60);
  expect(d.state.events).toHaveLength(0);
 });
 it('keeps projected cents, aliases and independent obligations exact across many budget scopes',()=>{
  const d=fixture(),month='2026-08',asOf='2026-08-17';
  const categories=Array.from({length:80},(_,i)=>i===0?'Current parent':`QA Category ${i}`);
  d.state.settings.categoryIdentities={
    parent:{id:'parent',kind:'expense',label:'Current parent',aliases:['Former parent']},
    child:{id:'child',kind:'expense',label:'Current child',aliases:['Former child'],parentId:'parent'}
  };
  d.state.budgets=[
    ...categories.map((category,i)=>({...budget(month,'category',100,category),...(i===0?{categoryIdentityId:'parent'}:{})})),
    {...budget(month,'subcategory',100,'Current parent','Current child'),categoryIdentityId:'parent',subcategoryIdentityId:'child'},
    budget(month,'subcategory',100,'Current parent','Unmatched child'),
    budget(month,'overall',1000)
  ];
  d.state.scheduled=categories.flatMap((category,i)=>[1.01,2.02,3.03].map((amount,j)=>({
    id:`scheduled-${i}-${j}`,dueDate:'2026-08-20',status:'pending' as const,kind:'expense' as const,
    amount,note:'Independent obligation',category:i===0&&j===0?'Former parent':category,
    ...(i===0&&j<2?{subcategory:j===0?'Former child':'Current child'}:{}),
    accountId:'bank',createdAt:stamp,updatedAt:stamp
  })));
  const before=JSON.stringify(d);
  const rows=()=>budgetProgress(d,month,asOf);
  expect(budgetProjectedCommitments(d,month,asOf)).toHaveLength(240);
  expect(rows().filter(row=>row.scope==='category').map(row=>row.projectedDue)).toEqual(Array(80).fill(6.06));
  expect(rows().find(row=>row.subcategory==='Current child')?.projectedDue).toBe(3.03);
  expect(rows().find(row=>row.subcategory==='Unmatched child')?.projectedDue).toBe(0);
  expect(rows().find(row=>row.scope==='overall')).toMatchObject({used:0,projectedDue:484.8});
  expect(budgetProgress(d,month,asOf,false).every(row=>row.projectedDue===0)).toBe(true);
  expect(JSON.stringify(d)).toBe(before);
  d.state.scheduled[0]!.status='completed';
  expect(rows().find(row=>row.subcategory==='Current child')?.projectedDue).toBe(2.02);
  expect(rows().find(row=>row.scope==='overall')?.projectedDue).toBe(483.79);
 });
 it('projects a later selected month by real recurring cadence and omits variable estimates from known due',()=>{
  const d=fixture(),asOf='2026-08-17',month='2026-09';
  d.state.recurringCustom=[
    {id:'monthly',name:'Monthly',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',accountId:'bank',
      day:10,firstExpectedDate:'2026-01-10',recurrenceUnit:'month',recurrenceInterval:1,amount:25,active:true},
    {id:'annual',name:'Annual',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',accountId:'bank',
      day:12,firstExpectedDate:'2025-09-12',recurrenceUnit:'year',recurrenceInterval:1,amount:70,active:true},
    {id:'variable',name:'Electricity estimate',category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',
      accountId:'bank',day:15,firstExpectedDate:'2026-01-15',amount:30,amountMode:'variable',
      estimateMin:20,estimateMax:40,active:true}
  ];
  d.state.budgets=[budget(month,'subcategory',100,'Τρόφιμα','Σούπερ μάρκετ')];
  const original=JSON.stringify(d);
  const commitments=budgetProjectedCommitments(d,month,asOf);
  expect(commitments.map(c=>({id:c.id,date:c.date,amount:c.amount}))).toEqual([
    {id:'monthly',date:'2026-09-10',amount:25},
    {id:'annual',date:'2026-09-12',amount:70}
  ]);
  expect(budgetProgress(d,month,asOf)[0]).toMatchObject({used:0,projectedDue:95,projectedUsed:95});
  expect(JSON.stringify(d)).toBe(original);
  // A linked actual September payment removes that recurrence, not the other bill.
  d.state.events=[{...createEvent({kind:'expense',date:'2026-09-03',amount:25,
    note:'Paid early',accountId:'bank',category:'Τρόφιμα'}),recurringId:'monthly'}];
  expect(budgetProjectedCommitments(d,month,asOf).map(c=>c.id)).toEqual(['annual']);
  expect(budgetProgress(d,month,asOf)[0].projectedDue).toBe(70);
  // Variable estimates are still present in Cash Flow, explicitly labeled estimates,
  // but may not be represented as guaranteed known amounts in a budget.
 });
 it('projects recognized fixed arrears and today due once without rewriting a closed period',()=>{
  const d=fixture(),asOf='2026-08-20';
  d.state.recurringCustom=[{id:'fixed-carry',name:'QA plan',category:'Τρόφιμα',accountId:'bank',day:20,amount:35,firstExpectedDate:'2026-07-20',active:true}];
  const paid=createEvent({kind:'expense',date:'2026-08-05',amount:10,note:'QA',accountId:'bank',category:'Τρόφιμα',recurringId:'fixed-carry',recurringCycle:{dueDate:'2026-07-20',settled:false}});
  d.state.events=[paid];
  const original=JSON.stringify(d);
  expect(budgetProjectedCommitments(d,'2026-08',asOf).map(c=>[c.originalDueDate??c.date,c.date,c.amount])).toEqual([['2026-07-20',asOf,25],[asOf,asOf,35]]);
  expect(budgetProjectedCommitments(d,'2026-07',asOf)).toEqual([]);
  expect(categoryBudgetSpending(d,'2026-08',asOf).get('Τρόφιμα')).toBe(10);
  expect(JSON.stringify(d)).toBe(original);
  d.state.events.push(createEvent({kind:'expense',date:asOf,amount:25,note:'QA',accountId:'bank',category:'Τρόφιμα',recurringId:'fixed-carry',recurringCycle:{dueDate:'2026-07-20',settled:true}}));
  expect(budgetProjectedCommitments(d,'2026-08',asOf).map(c=>c.amount)).toEqual([35]);
 });
 it('rejects subcategory-free and sub-cent budgets without changing existing typed categories',()=>{
  expect(()=>normalizeBudget(budget('2026-08','subcategory',40,'Τρόφιμα'))).toThrow(/υποκατηγορία/);
  expect(()=>normalizeBudget(budget('2026-08','category',40.001,'Τρόφιμα'))).toThrow(/λεπτά/);
  expect(()=>normalizeBudget(budget('2026-13','overall',40))).toThrow(/μήνα/);
  expect(normalizeBudget(budget('2026-08','overall',40))).toMatchObject({scope:'overall',carryover:false});
 });
 it('enforces budget-only identity and carryover types at the canonical server boundary',()=>{
  const d=fixture();
  d.state.budgets=[budget('2026-08','subcategory',100,'Τρόφιμα','Σούπερ μάρκετ',true)];
  expect(()=>validateFinanceData(d)).not.toThrow();
  d.state.budgets=[{...d.state.budgets[0],carryover:'yes'} as unknown as MonthlyBudget];
  expect(()=>validateFinanceData(d)).toThrow(/carryover/);
  d.state.budgets=[{...d.state.budgets[0],carryover:true,categoryIdentityId:22} as unknown as MonthlyBudget];
  expect(()=>validateFinanceData(d)).toThrow(/categoryIdentityId/);
  d.state.budgets=[{...budget('2026-08','overall',100),categoryIdentityId:'cat-food'}];
  expect(()=>validateFinanceData(d)).toThrow(/categoryIdentityId/);
  d.state.budgets=[{...budget('2026-08','category',100,'Τρόφιμα'),subcategory:'Σούπερ μάρκετ'}];
  expect(()=>validateFinanceData(d)).toThrow(/subcategory/);
  d.state.budgets=[budget('2026-08','category',100,'Τρόφιμα')];
  expect(()=>validateFinanceData(d)).not.toThrow();
 });
  it('preserves two legitimate separate commitments with equal cents when their names differ',()=>{
  const d=fixture();
  d.state.scheduled=[{id:'s1',dueDate:'2026-08-20',status:'pending',kind:'expense',amount:30,
    note:'Grocery',category:'Τρόφιμα',accountId:'bank',createdAt:stamp,updatedAt:stamp}];
  d.state.recurringCustom=[{id:'r1',name:'Another bill',category:'Τρόφιμα',accountId:'bank',
    day:20,amount:30,active:true}];
  const due=budgetProjectedCommitments(d,'2026-08','2026-08-17');
  expect(due).toHaveLength(2);
  expect(due.reduce((sum,item)=>sum+item.amount,0)).toBe(60);
 });
 it('recognizes a confirmed legacy split with a subcategory absent from current taxonomy',()=>{
  const d=fixture();
  d.seed.transactions=[{id:'legacy',date:'2026-08-11',type:'expense',amount:16,
    accountId:'bank',note:'Old split',category:'Άλλο'}];
  d.state.reviewDecisions={'legacy':{status:'confirmed',semanticKind:'split',decidedAt:stamp,
    parts:[{id:'a',label:'Food',category:'Ιστορικά τρόφιμα',subcategory:'Παλιά αγορά',amount:16}]}};
  expect(categoryBudgetSpending(d,'2026-08').get('Ιστορικά τρόφιμα')).toBe(16);
  expect(subcategoryBudgetSpending(d,'2026-08').get('Ιστορικά τρόφιμα › Παλιά αγορά')).toBe(16);
 });

});

describe('reviewed budget definition lifecycle',()=>{
 it('copies renamed active identities once, retaining existing mixed legacy/current limits',()=>{
  const d=fixture();
  d.state.settings=ensureCategoryIdentities(d.state.settings);
  const parent=resolveCategoryIdentity(d.state.settings,'expense','Τρόφιμα')!,child=resolveSubcategoryIdentity(d.state.settings,'expense','Τρόφιμα','Λαϊκή')!;
  const old={...budget('2026-08','subcategory',100,'Τρόφιμα','Λαϊκή',true),categoryIdentityId:parent.id};
  d.state.settings=renameCategoryIdentity(d.state.settings,'expense',parent.id,'QA νέα κατηγορία');
  const current={...budget('2026-09','subcategory',200,'QA νέα κατηγορία','Λαϊκή'),categoryIdentityId:parent.id,subcategoryIdentityId:child.id};
  d.state.budgets=[old,current];
  expect(matchingBudget(d,old,current)).toBe(true);
  expect(copyableBudgetDefinitions(d,'2026-08','2026-09')).toEqual([]);
  d.state.budgets=[old];
  const copied=withCopiedBudgetDefinitions(d,'2026-08','2026-09','2026-09-01T00:00:00Z');
  expect(copied.state.budgets?.[1]).toMatchObject({category:'QA νέα κατηγορία',subcategory:'Λαϊκή',categoryIdentityId:parent.id,subcategoryIdentityId:child.id,amount:100,carryover:true});
  expect(copied.state.budgets?.[0]).toEqual(old);
  d.state.settings=retireSubcategoryIdentity(d.state.settings,'expense',child.id);
  expect(copyableBudgetDefinitions(d,'2026-08','2026-09')).toEqual([]);
 });
 it('replaces only the reviewed definition and never overwrites a different or stale target',()=>{
  const d=fixture();
  const original=budget('2026-08','category',100,'Τρόφιμα');
  const other=budget('2026-08','subcategory',20,'Τρόφιμα','Λαϊκή');
  d.state.budgets=[original,other];
  const edit={...original,amount:130,updatedAt:'2026-08-02T00:00:00Z'};
  const saved=withBudgetDefinition(d,edit,original);
  expect(saved.state.budgets?.map(row=>row.amount)).toEqual([130,20]);
  expect(()=>withBudgetDefinition(saved,edit,original)).toThrow();
  expect(()=>withoutBudgetDefinition(saved,original)).toThrow();
  expect(()=>withBudgetDefinition(d,{...other,amount:45},original)).toThrow();
  expect(()=>withBudgetDefinition(d,{...original,id:'different-id'},null)).toThrow();
  const changed=withBudgetDefinition(d,budget('2026-08','overall',80),original);
  expect(changed.state.budgets?.map(row=>row.scope)).toEqual(['overall','subcategory']);
  expect(changed.state.events).toEqual(d.state.events);
  expect(withoutBudgetDefinition(d,original).state.budgets).toEqual([other]);
  expect(activeBudgetPath(d,{scope:'category',category:'Missing'})).toBeNull();
 });
});
