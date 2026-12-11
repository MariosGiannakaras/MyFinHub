import { qaFinanceData } from '../src/qaFixture.js';
import { createEvent } from '../src/lib/domain.js';
import { frequentDescriptions } from '../src/lib/financeProjections.js';
import { describe, expect, it } from 'vitest';
import { ENTRY_INTENTS, ENTRY_SHORTCUTS, entryIntentForKind, entryKindForIntent, structuredPresetFromFrequent } from '../src/lib/entryIntents.js';

describe('Quick Entry user intents',()=>{
  it('maps every approved user intent deterministically to one canonical event kind',()=>{
    expect(ENTRY_INTENTS.map(item=>[item.label,item.kind])).toEqual([
      ['Έξοδο','expense'],
      ['Έσοδο','income'],
      ['Μεταφορά','transfer'],
      ['Ανάληψη','withdrawal'],
      ['Αποταμίευση','saving_cash_offset'],
      ['Επιστροφή','refund'],
      ['Διόρθωση','reconciliation'],
      ['Σύνθετη αγορά','split'],
    ]);
    for(const item of ENTRY_INTENTS){
      expect(entryKindForIntent(item.intent)).toBe(item.kind);
      expect(entryIntentForKind(item.kind)).toBe(item.intent);
    }
  });

  it('does not pretend specialized finance-event kinds are generic entry intents',()=>{
    expect(entryIntentForKind('card_purchase')).toBeNull();
    expect(entryIntentForKind('card_payment')).toBeNull();
    expect(entryIntentForKind('lending')).toBeNull();
    expect(entryIntentForKind('repayment')).toBeNull();
  });

  it('keeps explicit cash exchanges, gifts, refunds and lending shortcuts on canonical kinds',()=>{
    expect(ENTRY_SHORTCUTS.map(item=>[item.id,item.kind])).toEqual([
      ['bank-to-cash','transfer'],['cash-to-bank','transfer'],['lend','lending'],['repay','repayment'],
      ['store-refund','refund'],['gift-given','expense'],['gift-received','income'],
    ]);
    expect(ENTRY_SHORTCUTS.filter(item=>item.lendingAction).map(item=>item.lendingAction)).toEqual(['lend','repay']);
    expect(ENTRY_SHORTCUTS.filter(item=>item.cashDirection).map(item=>item.cashDirection)).toEqual(['bank-to-cash','cash-to-bank']);
  });

  it('turns frequent suggestions into structured fields without manufacturing a user comment',()=>{
    const preset=structuredPresetFromFrequent({lastAmount:12.4,category:'Φαγητό',subcategory:'Καφές',accountId:'cash'});
    expect(preset).toEqual({amount:12.4,category:'Φαγητό',subcategory:'Καφές',accountId:'cash'});
    expect('note' in preset).toBe(false);
  });
});

it('uses only eligible ordinary booked presets and resolves same-date history deterministically',()=>{
  const data=structuredClone(qaFinanceData());
  data.seed.transactions=[];data.state.customTransactions=[];data.state.overrides={};data.state.deleted=[];data.state.reviewDecisions={};
  data.state.settings.expenseCategoryTree=[{name:'QA groceries',subcategories:['Market']}];data.state.settings.expenseCategories=['QA groceries'];
  data.state.settings.accountOverrides={...(data.state.settings.accountOverrides??{}),'alpha-main':{id:'alpha-main',name:'Alpha Bank',kind:'bank',showInQuickChoices:false}};
  const base=createEvent({kind:'expense',date:'2026-08-15',amount:12,note:'QA shop',category:'QA groceries',accountId:'piraeus-payroll'});
  const old={...base,id:'a',subcategory:'Market',createdAt:'2026-08-15T10:00:00Z'};
  const newest={...createEvent({kind:'expense',date:'2026-08-15',amount:18,note:'QA shop',category:'QA groceries',accountId:'piraeus-payroll'}),id:'b',subcategory:'Market',createdAt:'2026-08-15T11:00:00Z'};
  const future={...newest,id:'future',date:'2026-08-19'};
  const hidden={...newest,id:'hidden',accountId:'alpha-main',legs:[{accountId:'alpha-main',amount:-18}]};
  const scheduled={...newest,id:'scheduled'};
  data.state.scheduled=[{id:'done',kind:'expense',dueDate:'2026-08-15',amount:18,note:'QA shop',status:'completed',completedEventId:scheduled.id,createdAt:base.createdAt,updatedAt:base.updatedAt}];
  data.state.events=[newest,old,future,hidden,scheduled,{...newest,id:'fee',feeForEventId:'transfer'},{...newest,id:'retired',subcategory:'Old'},{...newest,id:'multi',funding:[{kind:'account',sourceId:'piraeus-payroll',amount:18}]},{...newest,id:'bad',amount:18.001}];
  const result=frequentDescriptions(data,'expense',10,'2026-08-17');
  expect(result).toEqual([{label:'QA shop',count:2,category:'QA groceries',subcategory:'Market',accountId:'piraeus-payroll',lastAmount:18,lastDate:'2026-08-15'}]);
  data.state.events.reverse();expect(frequentDescriptions(data,'expense',10,'2026-08-17')).toEqual(result);
});
