import { describe, expect, it } from 'vitest';
import { qaFinanceData } from '../src/qaFixture.js';
import { financeAccountChoices } from '../src/lib/accountSelection.js';
import { accountDisplayName, effectiveRecurringItems, ratioPercent, transactionNoteParts } from '../src/lib/ui.js';

describe('frontend view semantics',()=>{
  it('derives an honest title without inventing a stored transaction note (#649 M2a)',()=>{
    const row={note:'  ',kind:'expense',category:'Φαγητό',subcategory:'Καφές'};
    expect(transactionNoteParts(row)).toEqual({title:'Καφές',comment:''});
    expect(transactionNoteParts({...row,subcategory:undefined})).toEqual({title:'Φαγητό',comment:''});
    expect(transactionNoteParts({...row,counterpartyName:'Κατάστημα'})).toEqual({title:'Κατάστημα',comment:''});
    expect(transactionNoteParts({...row,kind:'transfer'})).toEqual({title:'Μεταφορά',comment:''});
    expect(transactionNoteParts({...row,kind:'adjustment'})).toEqual({title:'Διόρθωση υπολοίπου',comment:''});
    expect(transactionNoteParts({note:'',kind:'expense',category:'Άλλο'})).toEqual({title:'Έξοδο',comment:''});
    expect(transactionNoteParts({...row,note:'  Πραγματικός τίτλος  \n\n Σχόλιο  '})).toEqual({title:'Πραγματικός τίτλος',comment:'Σχόλιο'});
    expect(row.note).toBe('  ');
  });
  it('applies recurring overrides and custom items consistently',()=>{const data=qaFinanceData();data.state.recurringOverrides['rec-1']={...data.seed.recurring[0],active:false};expect(effectiveRecurringItems(data).map(item=>item.id)).toEqual(['rec-2'])});
  it('keeps friendly account names in user-facing views',()=>{const data=qaFinanceData();expect(accountDisplayName(data,'piraeus-payroll')).toBe('Μισθοδοσία')});
  it('reuses a canonical resolved account without changing name precedence or fallback',()=>{
    const data=qaFinanceData();
    const id='piraeus-payroll';
    const seeded=data.seed.accounts.find(account=>account.id===id)!;
    data.state.settings.accountOverrides={...data.state.settings.accountOverrides,[id]:{...seeded,name:'Ενημερωμένη μισθοδοσία'}};
    const resolved=financeAccountChoices(data).accounts.find(account=>account.id===id)!;
    expect(resolved.name).toBe('Ενημερωμένη μισθοδοσία');
    for(const alias of ['  Προσωπική μισθοδοσία  ','   ','']){
      data.state.settings.accountNames={...data.state.settings.accountNames,[id]:alias};
      expect(accountDisplayName(data,id,resolved)).toBe(alias.trim()||resolved.name);
      expect(accountDisplayName(data,id,resolved)).toBe(accountDisplayName(data,id));
    }
    const updated={...data,state:{...data.state,settings:{...data.state.settings,accountNames:{...data.state.settings.accountNames,[id]:'Νέα ονομασία'}}}};
    expect(accountDisplayName(updated,id,financeAccountChoices(updated).accounts.find(account=>account.id===id))).toBe('Νέα ονομασία');
    expect(accountDisplayName(data,'missing',resolved)).toBe('missing');
    expect(accountDisplayName(data,null,resolved)).toBe('—');
    expect(accountDisplayName(data,id,{...resolved,id:'other'})).toBe(accountDisplayName(data,id));
    for(const account of financeAccountChoices(data).accounts){
      expect(accountDisplayName(data,account.id,account)).toBe(accountDisplayName(data,account.id));
    }
  });
  it('treats a zero target as an explicit no-target state',()=>{expect(ratioPercent(.2,0)).toBeNull();expect(ratioPercent(.1,.2)).toBe(50)});
});
