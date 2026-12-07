import { describe, expect, it } from 'vitest';
import { qaFinanceData } from '../src/qaFixture.js';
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
  it('treats a zero target as an explicit no-target state',()=>{expect(ratioPercent(.2,0)).toBeNull();expect(ratioPercent(.1,.2)).toBe(50)});
});
