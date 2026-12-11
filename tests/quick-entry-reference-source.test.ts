import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const quick=readFileSync('src/components/QuickAdd.tsx','utf8');
const receiptAware=readFileSync('src/components/ReceiptAwareQuickAdd.tsx','utf8');
const css=readFileSync('src/styles/quick-entry-desktop-composition.css','utf8');
const receipt=readFileSync('src/styles/receipt-launch.css','utf8');
const popovers=readFileSync('src/styles/owned-entry-popovers.css','utf8');
const runner=readFileSync('scripts/run-rendered-qa.mjs','utf8');
const rendered=readFileSync('scripts/quick-entry-reference-qa.mjs','utf8');
describe('Quick Entry owner-reference contract',()=>{
  it('preserves credit payment/purchase identity across same-kind edits instead of orphaning card statements',()=>{
    expect(quick).toContain("import { preserveCreditEventEditLink } from '../lib/creditEventEdit'");
    expect(quick).toContain('preserveCreditEventEditLink(event,initial)');
    const helper=readFileSync('src/lib/creditEventEdit.ts','utf8');
    expect(helper).toContain("next.kind==='card_payment'||next.date===previous.date");
    expect(helper).toContain('next.cardId=previous.cardId');
  });
  it('brings large-form finance errors onscreen while preserving keyboard focus',()=>{
    const focus=readFileSync('src/hooks/useQuickEntryErrorFocus.ts','utf8');
    expect(quick).toContain("useQuickEntryErrorFocus('quick-add-error',visibleError,open&&!saving)");
    expect(focus).toContain('const alert=document.getElementById(id)');
    expect(focus).toContain("alert.closest('[inert]')");
    expect(focus).toContain("alert.scrollIntoView({block:'center',behavior:'instant'})");
    expect(focus).toContain('alert.focus({preventScroll:true})');
    expect(focus.indexOf('alert.scrollIntoView(')).toBeLessThan(focus.indexOf('alert.focus('));
    expect(rendered).toContain('nested discard keyboard Tab stays in topmost alertdialog');
    const context=readFileSync('scripts/action-center-context-qa.mjs','utf8');
    expect(context).toContain('multi-source validation focus and alert are actually onscreen');
    expect(context).toContain('quick-entry-multi-funding-invalid-subtotal-preview-desktop');
  });

  it('keeps the production flow on shared React controls',()=>{for(const p of ['MoneyInput','AppTextInput','AppSelectInput','AppDateInput','CategorySelectInput','DialogShell'])expect(quick).toContain(p);expect(quick).not.toMatch(/<select\b/);expect(quick).not.toMatch(/<input\b[^>]*type=["']date["']/);expect(quick).toContain('className="generic-quick-modal"');expect(quick).toContain('className="quick-field"');expect(quick).toContain('data-filled=');expect(quick).toContain('--quick-intent-bg')});
  it('awaits exact finance receipts and preserves scanned receipt drafts on rejected writes',()=>{
    const app=readFileSync('src/App.tsx','utf8');
    const contextual=readFileSync('src/components/ContextualQuickAdd.tsx','utf8');
    const qa=readFileSync('src/qa.tsx','utf8');
    const negative=readFileSync('scripts/budget-rules-qa.mjs','utf8');
    expect(app).toContain('onCreate={addEventDurably}');
    expect(app).toContain('const addEventDurably=async(event:FinanceEvent,expectedUpdatedAt?:string)=>{');
    expect(app).toContain('assertReviewedEvent(current,event.id,expectedUpdatedAt);assertWriteoffEdit(current,event,expectedUpdatedAt);const previous=');
    expect(app).toContain('return finance.updateDurably(current=>withExplicitLoanPayment(current,event,expectedUpdatedAt));');
    expect(quick).toContain('await onCreate(event)');
    expect(quick).toContain('busy={saving}');
    expect(quick).toContain('inert={saving}');
    expect(contextual).toContain('await onCreate(event)');
    expect(contextual).toContain('busy={saving}');
    expect(receiptAware).toContain('const create = async (event:FinanceEvent)=>completeWithReceipt(()=>onCreate(event,initial?.updatedAt))');
    expect(receiptAware).toContain('await saveFinanceThenCleanupReceipt(');
    const postSave=readFileSync('src/lib/receiptPostSave.ts','utf8');
    expect(postSave.indexOf('await saveFinance();')).toBeLessThan(postSave.indexOf('await deleteLocalDraft()'));
    expect(postSave).toContain('try{onCleanupFailure();}');
    expect(postSave).toContain('catch{/* The durable finance receipt remains authoritative. */}');
    expect(receiptAware).toContain('handledId?async()=>{await markReceiptDraftPosted(handledId);await deleteReceiptDraft(handledId)}:null');
    expect(receiptAware).not.toContain('void deleteReceiptDraft(handledId)');
    expect(qa).toContain("params.get('quick-event-save-failure')==='1'");
    expect(negative).toContain('quick-entry-finance-receipt-failure-mobile');
    expect(negative).toContain('quick-entry-finance-receipt-pending-desktop');
  });
  it('keeps intent selection visibly distinct and transient presets restrained',()=>{
    expect(css).toContain('.generic-kind-grid button[aria-pressed=true]{background:var(--surface-selected)');
    expect(css).toContain('.frequent-strip button{flex:0 0 auto;min-height:44px;border:1px solid var(--control-border)');
    expect(rendered).toContain('selected intent visually differs from every resting intent');
    expect(rendered).toContain('selected intent paint follows income selection');
    expect(rendered).toContain('selected intent paint follows expense selection');
  });
  it('keeps frequent actions transient rather than selected controls',()=>{const frequent=quick.slice(quick.indexOf("kind==='expense'?<div className=\"frequent-strip\""),quick.indexOf('<div className="form-grid"'));expect(frequent).toContain('onClick=');expect(frequent).not.toContain('aria-pressed');expect(css).toContain('.frequent-strip button:active');expect(css).toContain('.frequent-strip>span{display:none}');expect(rendered).toContain('does not retain selection state')});
  it('matches owner desktop/tablet composition and floating-field grammar',()=>{expect(css).toContain('width:min(1020px,calc(100vw - 40px))');expect(css).toContain('grid-template-columns:repeat(4,minmax(0,1fr))');expect(css).toContain('grid-template-columns:repeat(6,minmax(0,1fr))');expect(css).toContain('grid-template-columns:repeat(3,minmax(0,1fr))');expect(css).toContain('grid-template-columns:repeat(2,minmax(0,1fr))');expect(css).toContain('.quick-field[data-filled="true"]:not(:focus-within)>span:first-child');expect(css).toContain('padding:15px 39px 4px 11px!important')});
  it('keeps receipt action semantic and footer-owned',()=>{expect(receiptAware).toContain('<small>Σάρωση & αυτόματη συμπλήρωση</small>');expect(receipt).toContain('min-width:280px;min-height:46px');expect(receipt).toContain('.quick-modal>footer .receipt-quick-launch{position:static')});
  it('proves nested confirmation Tab, Escape, dirty draft and launcher focus (#649 I20.01)',()=>{
    expect(quick).toContain('focusActive={!discardOpen&&!externalConfirmationOpen}');
    expect(quick).toContain('<ConfirmDialog open={discardOpen}');
    expect(rendered).toContain('await nestedDiscard(theme)');
    expect(rendered).toContain('nested discard keyboard Tab stays in topmost alertdialog');
    expect(rendered).toContain('Escape cancels only nested confirmation and restores editor focus');
    expect(rendered).toContain('Escape preserves unsaved finance draft');
    expect(rendered).toContain('nested discard restores original launcher focus');
  });
  it('blocks duplicate contextual submissions and preserves a single revisioned event receipt (#649 I19.02)',()=>{
    const contextual=readFileSync('src/components/ContextualQuickAdd.tsx','utf8');
    const app=readFileSync('src/App.tsx','utf8');
    expect(contextual).toContain('if(saving||submitInFlight.current||receiptUnverifiedRef.current)return;');
    expect(contextual).toContain('financeDispatched&&!financeWriteDefinitelyRejected(reason)');
    expect(contextual).toContain('submitInFlight.current=true;setSaving(true);');
    expect(contextual).toContain('finally{submitInFlight.current=false;setSaving(false)}');
    expect(contextual).toContain('await onCreate(event);');
    expect(contextual).toContain('await onCreateLinkedTransfer(event,fee);');
    expect(contextual).toContain("event=createEvent({kind:'expense',date,amount:numeric,note:note.trim()||`Πληρωμή: ${recurring.name}`");
    expect(contextual).toContain('event.loanId=loan.id;');
    expect(contextual).toContain("event=createEvent({kind:'repayment',date,amount:numeric");
    expect(contextual).toContain("event=createEvent({kind:'card_payment',date,amount:numeric");
    expect(app).toContain('const exists=events.some(existing=>existing.id===event.id);');
    expect(app).toContain('events:exists?events.map(existing=>existing.id===event.id?prepared.event:existing):[...events,prepared.event]');
    expect(app).toContain('assertReviewedEvent(current,event.id,expectedUpdatedAt);assertWriteoffEdit(current,event,expectedUpdatedAt);const previous=');
    expect(app).toContain('return finance.updateDurably(current=>withExplicitLoanPayment(current,event,expectedUpdatedAt));');
    expect(contextual).toContain('if(editingPayment)await onCreate(event,editingPayment.updatedAt);');
    expect(app).toContain('finance.updateDurably(current=>{const prepared=prepareCreditStatementEvent(current,principal);return replaceLinkedTransferWithFee({...current,state:{...current.state,creditStatements:prepared.statements}},prepared.event,fee,expected)})');
  });

  it('covers actual shortcut postings, contextual lending and safe receipt outcomes',()=>{
    const ledger=readFileSync('scripts/ledger-foundations-qa.mjs','utf8');
    for(const evidence of ['reverse exchange pending dispatched once','reverse transfer uses cash source and stays masked after save','acknowledged reverse exchange is neutral','gift/refund posts exactly one selected canonical kind','explicit lending/repayment uses the canonical signed cash direction once','ambiguous exchange receipt blocks replay'])expect(ledger).toContain(evidence);
  });
  it('keeps owned popovers shared and viewport-safe',()=>{expect(popovers).toContain('max-height:min(72dvh,620px)');expect(popovers).toContain('border-radius:20px 20px 0 0');expect(popovers).toContain('@media(prefers-reduced-motion:reduce)')});
  it('registers focused rendered visual regression',()=>{expect(runner).toContain('scripts/quick-entry-reference-qa.mjs');expect(rendered).toContain("for(const theme of ['light','dark'])");expect(rendered).toContain('1440,1000');expect(rendered).toContain('820,900');expect(rendered).toContain('375,812');expect(rendered).toContain('mobile footer actions share one row')});
});