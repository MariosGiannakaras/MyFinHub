import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

const planning=readFileSync('src/pages/PlanningPage.tsx','utf8');
const attention=readFileSync('src/pages/AttentionPage.tsx','utf8');
const credit=readFileSync('src/pages/CreditCardPage.tsx','utf8');
const cards=readFileSync('src/pages/CardsPage.tsx','utf8');
const app=readFileSync('src/App.tsx','utf8');

describe('optimistic finance edit feedback parity with durable save state (DV-FB07)',()=>{
  it('does not claim successful persistence before queued Planning or Attention writes',()=>{
    // Planning now has receipt-backed completion rather than merely queued copy.
    expect(planning).toContain('Η ενημέρωση της προγραμματισμένης κίνησης αποθηκεύτηκε.');
    expect(planning).toContain('Η ακύρωση αποθηκεύτηκε.');
    expect(planning).toContain('await onUpsertScheduled(next,item.updatedAt)');
    expect(planning).toContain('await onCompleteScheduled(completed, event,complete.updatedAt)');
    expect(planning).not.toContain('Η ενημέρωση της προγραμματισμένης κίνησης αποθηκεύεται.');
    expect(planning).not.toContain('Η ακύρωση αποθηκεύεται.');
    expect(attention).toContain("if(await mutation.run(()=>onFinanceDurably(recipe)");
    expect(attention).toContain("'Η αναβολή αποθηκεύτηκε.'");
    expect(attention).toContain("'Η απόκρυψη αποθηκεύτηκε.'");
    expect(attention).not.toContain('αποθηκεύεται.');
  });
  it('distinguishes confirmed vault writes from still queued card profile changes',()=>{
    expect(credit).toContain('Το προφίλ και τα ασφαλή στοιχεία της πιστωτικής αποθηκεύτηκαν.');
    // No card-edit success banner under the owner-approved icon-only WYSIWYG face.
    // Continue requiring durable finance receipt before dismissing the editor.
    expect(cards).toContain("const saveCardDetails=async(card:PaymentCard)=>{await onUpsertCardDurably(card);setDetailsCard(null);setDetailsIsNew(false);setMessage('')}");
    expect(cards).not.toContain('επιβεβαιώθηκαν ως αποθηκευμένα.');
    expect(cards).toContain('καθαρισμός του ασφαλούς vault ολοκληρώθηκε.');
    expect(credit).toContain('τα ασφαλή στοιχεία καθαρίστηκαν.');
    expect(app).toContain('finance.updateDurably(current=>withCardSecretCleanupPending');
  });
});
