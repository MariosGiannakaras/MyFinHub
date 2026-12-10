import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root=process.cwd();
const contextual=fs.readFileSync(path.join(root,'src/components/ContextualQuickAdd.tsx'),'utf8');
const taxonomy=fs.readFileSync(path.join(root,'src/components/CategoryIconsWorkspace.tsx'),'utf8');
const receipts=fs.readFileSync(path.join(root,'src/components/ReceiptInbox.tsx'),'utf8');
const receiptCamera=fs.readFileSync(path.join(root,'src/components/ReceiptQrCamera.tsx'),'utf8');

describe('consolidated Stage 2 shared action adoption',()=>{
  it('moves ContextualQuickAdd generic dialog actions to shared primitives only',()=>{
    expect(contextual).toContain("from './Button'");
    expect(contextual).toContain("from './IconButton'");
    expect(contextual.match(/<Button/g)).toHaveLength(2);
    expect(contextual.match(/<IconButton/g)).toHaveLength(1);
    expect(contextual.match(/<Button[^>]+variant="primary"/g)).toHaveLength(1);
    expect(contextual.match(/<Button[^>]+variant="secondary"/g)).toHaveLength(1);
    expect(contextual).toContain('<IconButton type="button" aria-label="Κλείσιμο contextual καταχώρισης" disabled={saving} onClick={requestClose}>');
    expect(contextual).toContain('<Button type="button" variant="secondary" disabled={saving} onClick={requestClose}>Ακύρωση</Button>');
    expect(contextual).toContain('<Button type="button" variant="primary" disabled={saving||receiptUnverified} onClick={()=>void submit()}>');
    expect(contextual).not.toContain('className="icon-button"');
    expect(contextual).not.toContain('className="secondary"');
    expect(contextual).not.toContain('className="save-button"');
  });

  it('preserves ContextualQuickAdd focus and finance completion semantics',()=>{
    expect(contextual).toContain('motionMode="none"');
    expect(contextual).toContain("preferredFocus='[data-autofocus=\"true\"]'");
    expect(contextual).toContain('onRequestClose={requestClose}');
    expect(contextual).toContain('focusActive={!discardOpen}');
    expect(contextual).toContain('onConfirm={()=>{setDiscardOpen(false);onClose()}}');
    expect(contextual).toContain('busy={saving}');
    expect(contextual).toContain('inert={saving}');
    expect(contextual).toContain('if(saving)return;');
    expect(contextual).toContain("event=scheduledToEvent(data,scheduled,{date,amount:numeric,accountId,fromAccountId,toAccountId})");
    expect(contextual).toContain("await onCompleteScheduled(transitionScheduled(scheduled,'completed',event.id),event,scheduled.updatedAt);");
    expect(contextual).toContain("onClose();return;");
    expect(contextual.indexOf("await onCompleteScheduled(transitionScheduled(scheduled,'completed',event.id),event,scheduled.updatedAt);")).toBeLessThan(contextual.indexOf("onClose();return;"));
    expect(contextual).toContain('await onCreate(event);');
    expect(contextual).toContain('if(editingPayment)await onCreate(event,editingPayment.updatedAt);');
    expect(contextual.indexOf('await onCreate(event,editingPayment.updatedAt);')).toBeLessThan(contextual.indexOf('onClose();\n    }catch(reason)'));
    expect(contextual).toContain('setSaving(true);');
    expect(contextual).toContain('if(saving||submitInFlight.current||receiptUnverifiedRef.current)return;');
    expect(contextual).toContain('financeDispatched&&!financeWriteDefinitelyRejected(reason)');
    expect(contextual).toContain('submitInFlight.current=true;setSaving(true);');
    expect(contextual).toContain('finally{submitInFlight.current=false;setSaving(false)}');
    expect(contextual.indexOf('await onCreate(event);')).toBeLessThan(contextual.indexOf('onClose();\n    }catch(reason)'));
    expect(contextual).toContain("event.savingSource=context.savingSource??'manual_transfer'");
  });

  it('moves nine taxonomy form/editor actions while retaining raw taxonomy composites',()=>{
    expect(taxonomy).toContain("from './Button'");
    expect(taxonomy.match(/<Button/g)).toHaveLength(11);
    expect(taxonomy.match(/<Button[^>]+variant="primary"/g)).toHaveLength(4);
    expect(taxonomy.match(/<Button[^>]+variant="secondary"/g)).toHaveLength(7);
    expect(taxonomy).not.toContain('className="save-button"');
    expect(taxonomy).not.toContain('className="secondary"');
    expect(taxonomy).toContain('CATEGORY_ICON_PACKS.map(item=><button type="button"');
    expect(taxonomy).toContain('className="segmented-control"');
    expect(taxonomy).toContain('className="taxonomy-row-actions"');
    expect(taxonomy).toContain("type:'reorder-category'");
    expect(taxonomy).toContain("type:'reorder-subcategory'");
    expect(taxonomy).toContain("type:'retire-category'");
    expect(taxonomy).toContain("type:'retire-subcategory'");
  });

  it('retains taxonomy keyboard/edit and stable-identity operation behavior',()=>{
    expect(taxonomy).toContain("if(event.key==='Enter'){event.preventDefault();addCategory()}");
    expect(taxonomy).toContain("if(event.key==='Enter'){event.preventDefault();saveEdit()}if(event.key==='Escape')setEditing(null)");
    expect(taxonomy).toContain("type:'move-subcategory'");
    expect(taxonomy).toContain('taxonomyRetirementDependencies(snapshot,operation,asOf)');
    expect(taxonomy).toContain('<ConfirmDialog');
  });

  it('keeps ReceiptInbox capture, review and apply actions on shared primitives',()=>{
    expect(receipts).toContain("from './Button'");
    expect(receipts).toContain("from './IconButton'");
    expect(receipts.match(/<Button/g)).toHaveLength(17);
    expect(receipts.match(/<IconButton/g)).toHaveLength(1);
    expect(receipts.match(/<Button[^>]+variant="primary"/g)).toHaveLength(2);
    expect(receipts.match(/<Button[^>]+variant="secondary"/g)).toHaveLength(12);
    expect(receiptCamera).toContain("from './Button'");
    expect(receiptCamera.match(/<Button/g)).toHaveLength(1);
    expect(receiptCamera).toContain('variant="secondary" onClick={onCancel}>Κλείσιμο κάμερας</Button>');
    expect(receiptCamera).not.toContain('<button');
    expect(receipts.match(/<Button[^>]+variant="ghost"/g)).toHaveLength(3);
    expect(receipts).toContain('<IconButton type="button" aria-label="Κλείσιμο αποδείξεων σε αναμονή" disabled={reviewSaving||deleting||loading} onClick={requestClose}>');
    expect(receipts).toContain('variant="primary" disabled={loading || scanning || reviewDirty || reviewSaving || deleting || liveCamera}');
    expect(receipts).toContain('variant="secondary" disabled={loading || scanning || reviewDirty || reviewSaving || deleting || liveCamera}');
    expect(receipts).toContain('variant="primary" disabled={scanning||reviewSaving||reviewTotalInvalid||reviewLinesInvalid||needsEurTotal||Boolean(linkedPurchase)||needsQrReview||needsDuplicateReview}');
    expect(receipts).toContain('onClick={addReviewLine}>Προσθήκη γραμμής</Button>');
    expect(receipts).toContain('onClick={()=>removeReviewLine(item.id)}>Αφαίρεση γραμμής');
    expect(receipts).toContain('<Button type="button" variant="ghost" className="danger" onClick={requestRemoveSelected}>');
    expect(receipts).toContain('<Button type="button" variant="secondary" className="danger" disabled={scanning} onClick={() => requestRemoveOne(selected)}>');
    expect(receipts).toContain('onClick={()=>void saveReview(false)}>Αποθήκευση διορθώσεων</Button>');
    expect(receipts).toContain('onClick={()=>void saveReview(true)}><Check size={16}/> Χρήση στη Γρήγορη Κίνηση</Button>');
    expect(receipts).not.toContain('className="save-button"');
    expect(receipts).not.toContain('className="icon-button"');
  });

  it('keeps ReceiptInbox domain composites raw and async OCR semantics intact',()=>{
    expect(receipts).not.toContain('<button type="button" className="text-button danger"');
    expect(receipts).not.toContain('<button type="button" className="secondary danger"');
    expect(receipts).toContain('className="receipt-draft-open"');
    expect(receipts).toContain('const module=receiptOcrModulePromise;');
    expect(receipts).toContain('if(module)await module.then(value=>value.cancelReceiptOcr()).catch(()=>{});');
    expect(receipts).toContain('scanAbort.current?.abort()');
    expect(receipts).toContain('const needsDuplicateReview=(purchaseMatches.length>0||duplicateQrDraft)&&!reviewNewPurchaseConfirmed;');
    expect(receipts).toContain('if(apply&&needsQrReview)');
    expect(receipts).toContain('if(apply&&needsDuplicateReview)');
    expect(receipts).toContain('await saveReceiptProposal(draft.id, proposal)');
    expect(receipts).toContain('await deleteReceiptDrafts(request.ids)');
    expect(receipts).toContain('<ConfirmDialog open={Boolean(deleteRequest)}');
  });
});
