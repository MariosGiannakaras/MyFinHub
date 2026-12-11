import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
describe('linked transfer fee rendered and revision contract (#588 B2)',()=>{
  it('persists the principal and fee through one revisioned state recipe, not sequential saves',()=>{
    const app=readFileSync('src/App.tsx','utf8');
    const qa=readFileSync('src/qa.tsx','utf8');
    const browser=readFileSync('scripts/ledger-foundations-qa.mjs','utf8');
    const wrapper=readFileSync('src/components/ReceiptAwareQuickAdd.tsx','utf8');
    expect(app).toContain('finance.updateDurably(current=>{const prepared=prepareCreditStatementEvent(current,principal);return replaceLinkedTransferWithFee({...current,state:{...current.state,creditStatements:prepared.statements}},prepared.event,fee,expected)})');
    const reducer=readFileSync('src/lib/reviewedEventDeletion.ts','utf8');
    expect(reducer).toContain('removeSharedPurchase(data,event.sharedPurchaseGroupId)');
    expect(reducer).toContain('if(event.loanId)assertLoanLiabilityMutation(data,next);');
    expect(app).toContain('const deleteEventDurably=async(id:string,expected:');
    expect(app).toContain('return finance.updateDurably(current=>withoutReviewedEvent(current,id,expected));');
    expect(app).toContain('withoutReviewedEvent(current,id,expected)');
    expect(reducer).toContain('row.id!==id&&row.feeForEventId!==id');
    expect(qa).toContain('update(current=>withoutReviewedEvent(current,id,expected))');
    expect(qa).toContain('update(current=>{const prepared=prepareCreditStatementEvent(current,principal);return replaceLinkedTransferWithFee({...current,state:{...current.state,creditStatements:prepared.statements}},prepared.event,fee,expected)})');
    expect(wrapper).toContain('onCreateLinkedTransfer={createLinked}');
    expect(wrapper).toContain('completeWithReceipt(()=>onCreateLinkedTransfer(principal,fee,feeExpectation))');
    const receiptSave=readFileSync('src/lib/receiptPostSave.ts','utf8');
    expect(receiptSave.indexOf('await saveFinance();')).toBeLessThan(receiptSave.indexOf('await deleteLocalDraft()'));
    expect(receiptSave).toContain('catch{');
    const generic=readFileSync('src/components/QuickAdd.tsx','utf8');
    const contextual=readFileSync('src/components/ContextualQuickAdd.tsx','utf8');
    expect(generic).toContain("await import('../lib/linkedFees')");
    expect(contextual).toContain("await import('../lib/linkedFees')");
    expect(generic).not.toContain("from '../lib/linkedFees'");
    expect(contextual).not.toContain("from '../lib/linkedFees'");
    expect(browser).toContain('one Undo removes fee and associated transfer atomically');
    expect(browser).toContain(".transactions-approved-table tbody tr[data-transaction-kind=expense]");
    expect(browser).toContain("const table=document.querySelector('.transactions-approved-table tbody')");
    // The hidden accessibility/semantic mirror is a second DOM node, not a second fee.
    const feeGroupSource=browser.match(/const feeGroup=.*\n/)?.[0]??'';
    expect(feeGroupSource).toContain("const table=document.querySelector('.transactions-approved-table tbody')");
    expect(feeGroupSource).not.toContain("document.querySelectorAll('[data-transaction-kind=expense][data-transaction-source=event]')");
    expect(browser).toContain('one Redo restores transfer and commission');
    expect(browser).toContain('ledger-linked-fee-desktop.png');
  });
});

it('passes exact reviewed principal and fee versions through the durable boundary',()=>{
  const wrapper=readFileSync('src/components/ReceiptAwareQuickAdd.tsx','utf8');
  const app=readFileSync('src/App.tsx','utf8');
  const qa=readFileSync('src/qa.tsx','utf8');
  expect(wrapper).toContain('const [initial]=useState(()=>incomingInitial??null)');
  expect(wrapper).toContain('if(initial)assertReviewedLinkedFee(data,initial.id,feeExpectation)');
  expect(wrapper).toContain('completeWithReceipt(()=>onCreate(event,initial?.updatedAt))');
  expect(app).toContain('assertReviewedEvent(current,event.id,expectedUpdatedAt)');
  expect(qa).toContain('assertReviewedEvent(current,event.id,expectedUpdatedAt)');
});
