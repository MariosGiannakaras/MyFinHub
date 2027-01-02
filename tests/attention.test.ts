import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { qaFinanceData } from '../src/qaFixture.js';
import { allAttentionItems, attentionDismissDecision, attentionSnoozeDate, attentionSnoozeDecision, restoreAttentionDecision, suppressedAttentionItems, withAttentionDecision, visibleAttentionItems } from '../src/lib/attention.js';
import { accountBalances, createEvent } from '../src/lib/domain.js';
import { migrateProductData } from '../src/lib/productMigration.js';

const clone=()=>structuredClone(qaFinanceData());

describe('Needs Attention deterministic engine',()=>{
  it('restores exactly the reviewed suppression without rewriting ledger data or newer decisions',()=>{
    const data=clone();
    const item=allAttentionItems(data,'2026-08-17').find(row=>row.severity!=='danger')!;
    const decision=attentionDismissDecision(item);
    const suppressed={...data,state:{...data.state,attentionDecisions:{[item.id]:decision}}};
    const restored=restoreAttentionDecision(suppressed,item.id,decision);
    expect(restored.state.attentionDecisions?.[item.id]).toBeUndefined();
    expect(restored.state.events).toEqual(data.state.events);
    expect(restored.seed).toEqual(data.seed);
    expect(visibleAttentionItems(restored,'2026-08-17').some(row=>row.id===item.id)).toBe(true);
    const newer={...suppressed,state:{...suppressed.state,attentionDecisions:{[item.id]:{...decision,decidedAt:'2026-08-18T00:00:00.000Z'}}}};
    expect(()=>restoreAttentionDecision(newer,item.id,decision)).toThrow();
    expect(newer.state.attentionDecisions[item.id]).toBeDefined();
  });
  it('surfaces due/upcoming obligations with stable source identities',()=>{
    const items=allAttentionItems(clone(),'2026-08-17');
    expect(items.some(item=>item.id==='recurring:rec-1'&&item.severity==='danger'&&item.recurringId==='rec-1')).toBe(true);
    expect(items.some(item=>item.id==='recurring:rec-2'&&item.severity==='warning')).toBe(true);
    expect(items.some(item=>item.id==='loan:loan-long'&&item.severity==='danger'&&item.loanId==='loan-long')).toBe(true);
    expect(items.some(item=>item.id==='scheduled:qa-scheduled-transfer'&&item.scheduledId==='qa-scheduled-transfer')).toBe(true);
  });

  it('preserves action IDs for recurring, loan, scheduled and credit statement without posting (#649 I13.02)',()=>{
    const data=clone(),before=JSON.stringify(data);
    const items=allAttentionItems(data,'2026-08-17');
    expect(items.find(item=>item.id==='recurring:rec-1')).toMatchObject({action:'pay_recurring',recurringId:'rec-1'});
    expect(items.find(item=>item.id==='loan:loan-long')).toMatchObject({action:'pay_loan',loanId:'loan-long'});
    expect(items.find(item=>item.id==='scheduled:qa-scheduled-transfer')).toMatchObject({action:'complete_scheduled',scheduledId:'qa-scheduled-transfer'});
    expect(items.find(item=>item.id==='credit-statement:qa-card:2026-08-12')).toMatchObject({
      action:'pay_credit',cardId:'qa-card',statementId:'qa-card:2026-08-12',
    });
    expect(JSON.stringify(data)).toBe(before);
  });

  it('never flags an installment overdue before a future first loan payment',()=>{
    const data=clone();
    data.seed.loans=[];
    data.state.loanOverrides={};
    data.state.customLoans=[{
      id:'future-loan',name:'Future loan',total:1200,installment:100,
      installments:12,firstExpectedDate:'2026-12-20',defaultAccountId:'piraeus-payroll',
    }];
    const due=(date:string)=>allAttentionItems(data,date).find(item=>item.id==='loan:future-loan');
    expect(due('2026-10-15')).toBeUndefined();
    expect(due('2026-12-12')).toBeUndefined();
    expect(due('2026-12-15')).toMatchObject({dueDate:'2026-12-20',severity:'warning'});
    expect(due('2026-12-21')).toMatchObject({dueDate:'2026-12-20',severity:'danger'});
    const payment=createEvent({kind:'expense',date:'2026-12-21',amount:100,note:'First loan installment',accountId:'piraeus-payroll'});
    data.state.events=[...(data.state.events??[]),{...payment,loanId:'future-loan'}];
    expect(due('2026-12-22')).toBeUndefined();
  });

  it('matches quarterly recurring cadence instead of inventing monthly overdue reminders',()=>{
    const data=clone();
    data.seed.recurring=[];
    data.state.recurringCustom=[{id:'quarterly-qa',name:'Quarterly service',amount:90,day:10,firstExpectedDate:'2026-01-10',recurrenceUnit:'month',recurrenceInterval:3,accountId:'piraeus-payroll',category:'Τηλεπικοινωνίες',active:true}];
    const paid=createEvent({kind:'expense',date:'2026-01-10',amount:90,note:'Quarterly payment',accountId:'piraeus-payroll'});
    data.state.events=[{...paid,recurringId:'quarterly-qa'}];
    const attention=(date:string)=>allAttentionItems(data,date).find(item=>item.id==='recurring:quarterly-qa');
    expect(attention('2026-02-15')).toBeUndefined();
    expect(attention('2026-03-15')).toBeUndefined();
    expect(attention('2026-04-05')).toMatchObject({dueDate:'2026-04-10',severity:'warning'});
    expect(attention('2026-04-11')).toMatchObject({dueDate:'2026-04-10',severity:'danger'});
    const april=createEvent({kind:'expense',date:'2026-04-12',amount:90,note:'April quarterly payment',accountId:'piraeus-payroll'});
    data.state.events=[...data.state.events,{...april,recurringId:'quarterly-qa'}];
    expect(attention('2026-04-13')).toBeUndefined();
  });

  it('uses the last payment as the previous cycle when no nonmonthly anchor was supplied',()=>{
    const data=clone();
    data.seed.recurring=[];
    data.state.recurringCustom=[{id:'quarterly-last-paid',name:'Quarterly from paid event',amount:60,day:10,recurrenceUnit:'month',recurrenceInterval:3,accountId:'piraeus-payroll',category:'Υπηρεσίες',active:true}];
    const january=createEvent({kind:'expense',date:'2026-01-10',amount:60,note:'Last quarterly installment',accountId:'piraeus-payroll'});
    data.state.events=[{...january,recurringId:'quarterly-last-paid'}];
    const find=(date:string)=>allAttentionItems(data,date).find(item=>item.id==='recurring:quarterly-last-paid');
    expect(find('2026-02-12')).toBeUndefined();
    expect(find('2026-04-05')).toMatchObject({dueDate:'2026-04-10',severity:'warning'});
    expect(find('2026-04-11')).toMatchObject({dueDate:'2026-04-10',severity:'danger'});
    expect(find('2026-04-11')?.reason).not.toContain('τρέχοντα μήνα');
  });

  it('does not invent early monthly Attention items before a future first billing date',()=>{
    const data=clone();
    data.seed.recurring=[];
    data.state.recurringCustom=[{id:'future-monthly',name:'Future monthly service',amount:22,day:20,firstExpectedDate:'2026-12-20',recurrenceUnit:'month',recurrenceInterval:1,accountId:'piraeus-payroll',category:'Υπηρεσίες',active:true}];
    const find=(date:string)=>allAttentionItems(data,date).find(item=>item.id==='recurring:future-monthly');
    expect(find('2026-10-20')).toBeUndefined();
    expect(find('2026-12-12')).toBeUndefined();
    expect(find('2026-12-16')).toMatchObject({dueDate:'2026-12-20',severity:'warning'});
    expect(find('2026-12-21')).toMatchObject({dueDate:'2026-12-20',severity:'danger'});
  });

  it('keeps annual recurring attention anchored to the actual yearly due date',()=>{
    const data=clone();
    data.seed.recurring=[];
    data.state.recurringCustom=[{id:'annual-qa',name:'Annual service',amount:120,day:20,firstExpectedDate:'2026-12-20',recurrenceUnit:'year',recurrenceInterval:1,accountId:'piraeus-payroll',category:'Τηλεπικοινωνίες',active:true}];
    const attention=(date:string)=>allAttentionItems(data,date).find(item=>item.id==='recurring:annual-qa');
    expect(attention('2026-10-10')).toBeUndefined();
    expect(attention('2026-12-16')).toMatchObject({dueDate:'2026-12-20',severity:'warning'});
    expect(attention('2026-12-21')).toMatchObject({dueDate:'2026-12-20',severity:'danger'});
    const paid=createEvent({kind:'expense',date:'2026-12-21',amount:120,note:'Annual payment',accountId:'piraeus-payroll'});
    data.state.events=[{...paid,recurringId:'annual-qa'}];
    expect(attention('2027-01-15')).toBeUndefined();
  });

  it('uses statement due data and carries the exact statement payment target',()=>{
    const upcoming=allAttentionItems(clone(),'2026-08-17').find(row=>row.id==='credit-statement:qa-card:2026-08-12');
    expect(upcoming?.cardId).toBe('qa-card');
    expect(upcoming?.statementId).toBe('qa-card:2026-08-12');
    expect(upcoming?.dueDate).toBe('2026-08-20');
    expect(upcoming?.amount).toBe(90);
    expect(upcoming?.severity).toBe('info');
    const due=allAttentionItems(clone(),'2026-08-20').find(row=>row.id==='credit-statement:qa-card:2026-08-12');
    expect(due?.severity).toBe('danger');
  });

  it('keeps exact card utilization fallback when there is no payable persisted statement',()=>{
    const data=clone();data.state.creditStatements=[];data.state.events=(data.state.events??[]).map(event=>({...event,statementId:undefined}));data.state.cards=(data.state.cards??[]).map(card=>card.id==='qa-card'?{...card,creditLimit:100}:card);
    const item=allAttentionItems(data,'2026-08-17').find(row=>row.id==='credit:qa-card');
    expect(item?.severity).toBe('danger');expect(item?.cardId).toBe('qa-card');expect(item?.reason).toContain('135%');
  });

  it('keeps overdue lending visible until a future repayment actually happens',()=>{
    const data=clone();
    const lend=createEvent({kind:'lending',date:'2026-08-01',amount:60,note:'Due loan',accountId:'piraeus-payroll',person:'Future Test',expectedReturnDate:'2026-08-10'});
    const repayment=createEvent({kind:'repayment',date:'2026-08-29',amount:60,note:'Future settlement',accountId:'piraeus-payroll',person:'Future Test'});
    data.state.events=[...(data.state.events??[]),lend,repayment];
    const now=allAttentionItems(data,'2026-08-17').find(item=>item.id==='lending:Future Test');
    expect(now).toMatchObject({severity:'danger',amount:60,dueDate:'2026-08-10'});
    expect(allAttentionItems(data,'2026-08-30').some(item=>item.id==='lending:Future Test')).toBe(false);
  });

  it('does not settle an overdue loan using a future-dated payment',()=>{
    const data=clone();
    data.state.customLoans=[...(data.state.customLoans??[]),{id:'future-attention-loan',name:'Future paid installment',total:100,installment:100,installments:1,paidCount:0,day:'10',firstExpectedDate:'2026-08-10',defaultAccountId:'piraeus-payroll'}];
    const payment=createEvent({kind:'expense',date:'2026-08-29',amount:100,note:'Paid later',accountId:'piraeus-payroll'});payment.loanId='future-attention-loan';
    data.state.events=[...(data.state.events??[]),payment];
    expect(allAttentionItems(data,'2026-08-17').find(row=>row.id==='loan:future-attention-loan')).toMatchObject({severity:'danger',dueDate:'2026-08-10'});
    expect(allAttentionItems(data,'2026-08-30').some(row=>row.id==='loan:future-attention-loan')).toBe(false);
  });

  it('does not mark an installment completed after an explicitly partial liability payment',()=>{
    const data=clone();
    data.state.customLoans=[{id:'partial-loan',name:'Partial loan',total:120,installment:30,installments:4,day:'10',firstExpectedDate:'2026-08-10',accountingMode:'liability-repayment',defaultAccountId:'piraeus-payroll'}];
    const payment=createEvent({kind:'loan_payment',loanId:'partial-loan',accountId:'piraeus-payroll',date:'2026-08-05',amount:10,note:'',loanAllocation:{principal:10,interest:0,fee:0},installmentCount:0});
    data.state.events=[...(data.state.events??[]),payment];
    expect(allAttentionItems(data,'2026-08-17').find(row=>row.id==='loan:partial-loan')).toMatchObject({severity:'danger',dueDate:'2026-08-10',amount:30});
    data.state.customLoans[0].total=25;
    expect(allAttentionItems(data,'2026-08-17').find(row=>row.id==='loan:partial-loan')).toMatchObject({amount:15});
    data.state.customLoans[0].total=10;
    expect(allAttentionItems(data,'2026-08-17').some(row=>row.id==='loan:partial-loan')).toBe(false);
  });

  it('only marks lending overdue when an explicit expected return date exists and deduplicates by person',()=>{
    const data=clone();
    const first=createEvent({kind:'lending',date:'2026-08-01',amount:20,note:'QA loan',accountId:'piraeus-payroll',person:'Μαρία',expectedReturnDate:'2026-08-10'});
    const second=createEvent({kind:'lending',date:'2026-08-02',amount:10,note:'QA loan 2',accountId:'piraeus-payroll',person:'Μαρία',expectedReturnDate:'2026-08-12'});
    const noDue=createEvent({kind:'lending',date:'2026-08-01',amount:15,note:'No due',accountId:'piraeus-payroll',person:'Άννα'});
    data.state.events=[...(data.state.events??[]),first,second,noDue];
    const lending=allAttentionItems(data,'2026-08-17').filter(item=>item.kind==='lending');
    expect(lending.filter(item=>item.person==='Μαρία')).toHaveLength(1);expect(lending.some(item=>item.person==='Άννα')).toBe(false);
  });

  it('restores concept-backed low balance, categorization, duplicate review and recurring expiry signals from real data',()=>{
    const data=clone();
    data.seed.snapshots=[{date:'2026-08-17',balances:{'piraeus-payroll':48.2,'piraeus-savings':2875,cash:235,'alpha-main':2008.28,'revolut-main':810.2,'national-main':100,'eurobank-main':1450,'viva-main':510,'payzy-main':280,'emergency-savings':950,'holiday-savings':575}}];
    data.state.customTransactions=[
      {id:'qa-uncategorized',date:'2026-08-17',type:'expense',accountId:'piraeus-payroll',amount:18.9,note:'Χωρίς κατηγορία',category:'Άλλο'},
      {id:'qa-duplicate-a',date:'2026-08-17',type:'expense',accountId:'alpha-main',amount:12.34,note:'QA Duplicate Merchant',category:'Αγορές'},
      {id:'qa-duplicate-b',date:'2026-08-17',type:'expense',accountId:'alpha-main',amount:12.34,note:'QA Duplicate Merchant',category:'Αγορές'},
    ];
    data.state.recurringCustom=(data.state.recurringCustom??[]).map(item=>item.id==='rec-2'?Object.assign(item,{endDate:'2026-08-22'}):item);
    const currentPayrollBalance=accountBalances(data,'2026-08-17')['piraeus-payroll'];
    const items=allAttentionItems(data,'2026-08-17');
    expect(items).toContainEqual(expect.objectContaining({id:'current-balance:piraeus-payroll',kind:'account_balance',severity:'danger',action:'open_dashboard',amount:currentPayrollBalance}));
    expect(items).toContainEqual(expect.objectContaining({id:'uncategorized:legacy:qa-uncategorized',kind:'transaction',action:'categorize_transaction',transactionId:'qa-uncategorized',transactionSource:'legacy'}));
    expect(items.some(item=>item.kind==='duplicate'&&item.action==='review_duplicate'&&item.title.includes('QA Duplicate Merchant'))).toBe(true);
    expect(items).toContainEqual(expect.objectContaining({id:'recurring-expiry:rec-2',kind:'recurring_expiry',severity:'warning',action:'open_recurring',dueDate:'2026-08-22'}));
    expect(items.some(item=>item.title.toLocaleLowerCase('el-GR').includes('συγχρονισ'))).toBe(false);
  });

  it('shares transaction candidates without changing advisory identity, date cutoff, or input order',()=>{
    const data=clone();
    data.seed.transactions=[];
    data.state.customTransactions=[
      {id:'qa-a',date:'2026-08-17',type:'expense',accountId:'alpha-main',amount:12.34,note:'QA Shared Merchant',category:'Άλλο'},
      {id:'qa-future',date:'2026-08-18',type:'expense',accountId:'alpha-main',amount:12.34,note:'QA Shared Merchant',category:'Άλλο'},
    ];
    data.state.events=[{...createEvent({kind:'expense',date:'2026-08-17',amount:12.34,note:'qa shared merchant',accountId:'alpha-main',category:'Άλλο'}),id:'qa-b'}];
    const before=JSON.stringify(data);
    const date='2026-08-17';
    const relevant=allAttentionItems(data,date).filter(row=>row.kind==='transaction'||row.kind==='duplicate');
    expect(relevant.filter(row=>row.kind==='transaction').map(row=>row.id).sort()).toEqual(['uncategorized:event:qa-b','uncategorized:legacy:qa-a']);
    const duplicate=relevant.filter(row=>row.kind==='duplicate');
    expect(duplicate).toHaveLength(1);
    expect(duplicate[0]).toMatchObject({id:'duplicate:2026-08-17|alpha-main|12.34|qa shared merchant',transactionId:'qa-a',transactionSource:'legacy',action:'review_duplicate',amount:12.34});
    expect(duplicate[0].reason).toContain('2 κινήσεις');
    const decision=attentionDismissDecision(duplicate[0]);
    const suppressed={...data,state:{...data.state,attentionDecisions:{[duplicate[0].id]:decision}}};
    expect(visibleAttentionItems(suppressed,date).some(row=>row.id===duplicate[0].id)).toBe(false);
    expect(visibleAttentionItems(suppressed,'2026-08-18').some(row=>row.kind==='transaction'&&row.transactionId==='qa-future')).toBe(true);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('builds the shared transaction candidate projection once per attention calculation',()=>{
    const source=readFileSync(new URL('../src/lib/attention.ts',import.meta.url),'utf8');
    expect(source.match(/transactionCandidates\(data,asOf\)/g)).toHaveLength(1);
    expect(source).toContain('const candidates=transactionCandidates(data,asOf)');
    expect(source).toContain('...uncategorizedTransactionAttention(candidates),...duplicateTransactionAttention(candidates)');
  });

  it('shows recurring expiry only inside the 30-day advisory window and keeps it non-destructive',()=>{
    const data=clone();
    data.state.recurringCustom=(data.state.recurringCustom??[]).map(item=>item.id==='rec-2'?{...item,endDate:'2026-10-20'}:item);
    expect(allAttentionItems(data,'2026-08-17').some(item=>item.id==='recurring-expiry:rec-2')).toBe(false);
    const inside=allAttentionItems(data,'2026-09-25').find(item=>item.id==='recurring-expiry:rec-2');
    expect(inside).toMatchObject({kind:'recurring_expiry',action:'open_recurring',dueDate:'2026-10-20'});
    expect(inside?.action).not.toBe('pay_recurring');
  });

  it('rejects unavailable snooze dates and does not hide a legacy malformed snooze',()=>{
    const data=clone();
    const item=allAttentionItems(data,'2026-08-17').find(row=>row.severity==='danger')!;
    expect(attentionSnoozeDate(item,'9999-12-30')).toBe('9999-12-31');
    expect(attentionSnoozeDate(item,'9999-12-31')).toBeNull();
    expect(()=>attentionSnoozeDecision(item,'9999-12-31')).toThrow(/αναβολής/);
    const reviewed=visibleAttentionItems(data,'9999-12-31').find(row=>row.severity==='danger')!;
    expect(reviewed).toBeDefined();
    const invalid={...attentionSnoozeDecision(item,'2026-08-17'),fingerprint:reviewed.fingerprint,snoozedUntil:'10000-01-01'};
    expect(()=>withAttentionDecision(data,'9999-12-31',reviewed,invalid,undefined)).toThrow(/αναβολής/);
    data.state.attentionDecisions={[reviewed.id]:invalid};
    expect(visibleAttentionItems(data,'9999-12-31').some(row=>row.id===reviewed.id)).toBe(true);
  });

  it('snoozes danger temporarily but does not allow permanent dismissal',()=>{
    const item=allAttentionItems(clone(),'2026-08-17').find(row=>row.severity==='danger')!;
    expect(attentionSnoozeDecision(item,'2026-08-17').snoozedUntil).toBe('2026-08-18');
    expect(()=>attentionDismissDecision(item)).toThrow(/δεν μπορεί να κρυφτεί μόνιμα/);
  });

  it('dismisses non-danger only while its fingerprint remains unchanged',()=>{
    const data=clone();const item=allAttentionItems(data,'2026-08-17').find(row=>row.severity==='warning')!;
    data.state.attentionDecisions={[item.id]:attentionDismissDecision(item)};
    expect(visibleAttentionItems(data,'2026-08-17').some(row=>row.id===item.id)).toBe(false);
    const changed=structuredClone(data);const scheduled=changed.state.scheduled?.find(row=>`scheduled:${row.id}`===item.id);if(scheduled)scheduled.amount+=1;
    if(scheduled)expect(visibleAttentionItems(changed,'2026-08-17').some(row=>row.id===item.id)).toBe(true);
  });

  it('preserves attention decisions through migration and defaults legacy state safely',()=>{
    const data=clone();
    const item=allAttentionItems(data,'2026-08-17').find(row=>row.severity==='warning')!;
    data.state.attentionDecisions={[item.id]:attentionDismissDecision(item)};
    expect(migrateProductData(data).state.attentionDecisions?.[item.id]).toEqual(data.state.attentionDecisions[item.id]);
    const legacy=clone();delete legacy.state.attentionDecisions;
    expect(migrateProductData(legacy).state.attentionDecisions).toEqual({});
  });
});

it('applies only the reviewed visible alert and exact decision, with no ledger mutations',()=>{
  const data=clone(),asOf='2026-08-17';
  const item=allAttentionItems(data,asOf).find(row=>row.severity==='warning')!;
  const decision=attentionDismissDecision(item);
  const next=withAttentionDecision(data,asOf,item,decision,undefined);
  expect(suppressedAttentionItems(next,asOf)).toContainEqual({item,decision});
  expect(visibleAttentionItems(next,asOf).some(row=>row.id===item.id)).toBe(false);
  expect(next.state.events).toBe(data.state.events);
  expect(()=>withAttentionDecision(next,asOf,item,decision,undefined)).toThrow();
  expect(()=>withAttentionDecision(next,asOf,item,decision,decision)).toThrow();
  expect(()=>withAttentionDecision(data,asOf,{...item,fingerprint:'stale'},decision,undefined)).toThrow();
  const danger=allAttentionItems(data,asOf).find(row=>row.severity==='danger')!;
  expect(()=>withAttentionDecision(data,asOf,danger,{...decision,fingerprint:danger.fingerprint},undefined)).toThrow();
  const snooze=attentionSnoozeDecision(danger,asOf);
  expect(()=>withAttentionDecision(data,asOf,danger,{...snooze,snoozedUntil:'2026-12-31'},undefined)).toThrow();
  expect(suppressedAttentionItems(withAttentionDecision(data,asOf,danger,snooze,undefined),asOf).some(row=>row.item.id===danger.id)).toBe(true);
});
