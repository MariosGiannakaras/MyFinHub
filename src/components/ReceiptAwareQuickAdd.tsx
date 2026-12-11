import { ReceiptText } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { assertReceiptDraftUnposted, reserveReceiptDraftForPosting, releaseReceiptDraftPosting, deleteReceiptDraft, markReceiptDraftPosted, type ReceiptProposal } from '../lib/receiptDrafts';
import { financeWriteDefinitelyRejected } from '../lib/financeWriteOutcome';
import { receiptSplitParts } from '../lib/receiptItemReview';
import { saveFinanceThenCleanupReceipt } from '../lib/receiptPostSave';
import type { FinanceData, FinanceEvent, EventKind } from '../types';
import { QuickAdd, type QuickPrefill } from './QuickAdd';
import { assertReviewedLinkedFee, linkedFeeFor, type LinkedFeeExpectation } from '../lib/linkedFees';
import type { SharedPurchaseDraft } from '../lib/sharedPurchases';
import { ConfirmDialog } from './ConfirmDialog';
const ReceiptInbox=lazy(async()=>({default:(await import('./ReceiptInbox')).ReceiptInbox}));

export function ReceiptAwareQuickAdd({
  open,
  data,
  asOf,
  initial:incomingInitial,
  initialKind = 'expense',
  prefill = null,
  motionMode = 'system',
  onClose,
  onCreate,
  onCreateLinkedTransfer,
  onCreateSharedPurchase,
  onReceiptCleanupFailure,
  onOpenLending,
  currentBalance,
}: {
  open: boolean;
  data: FinanceData;
  asOf: string;
  initial?: FinanceEvent | null;
  initialKind?: EventKind;
  prefill?: QuickPrefill | null;
  motionMode?: 'system' | 'reduced' | 'full';
  onClose: () => void;
  onCreate: (event: FinanceEvent,expectedUpdatedAt?:string) => Promise<void>;
  onCreateLinkedTransfer?: (principal: FinanceEvent, fee: FinanceEvent | null,expected?:LinkedFeeExpectation) => Promise<void>;
  onCreateSharedPurchase?: (draft:SharedPurchaseDraft,rootId?:string,expectedUpdatedAt?:string)=>Promise<void>;
  onReceiptCleanupFailure?: (draftId: string) => void;
  onOpenLending?: (action:'lend'|'repay')=>void;
  currentBalance: (accountId: string) => number;
}) {
  // ContextualQuickAdd keys this owner by the reviewed editor token.
  const [initial]=useState(()=>incomingInitial??null);
  const [feeExpectation]=useState<LinkedFeeExpectation>(()=>{const fee=initial?linkedFeeFor(data,initial.id):null;return {principalUpdatedAt:initial?.updatedAt??null,feeId:fee?.id??null,feeUpdatedAt:fee?.updatedAt??null}});
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptDraftId, setReceiptDraftId] = useState<string | null>(null);
  const [receiptProposal, setReceiptProposal] = useState<ReceiptProposal | null>(null);
  const [receiptSession, setReceiptSession] = useState(0);
  const [receiptHost, setReceiptHost] = useState<HTMLElement | null>(null);
  const [quickDirty, setQuickDirty] = useState(false);
  const [receiptSwitchConfirmOpen, setReceiptSwitchConfirmOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setReceiptOpen(false);
      setReceiptDraftId(null);
      setReceiptProposal(null);
      setReceiptHost(null);
      setQuickDirty(false);
      setReceiptSwitchConfirmOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || receiptOpen || initial) {
      setReceiptHost(null);
      return;
    }
    setReceiptHost(document.querySelector<HTMLElement>('[aria-labelledby="quick-add-title"] > footer'));
    return () => setReceiptHost(null);
  }, [open, receiptOpen, initial, receiptSession]);

  const receiptPrefill = useMemo<QuickPrefill | null>(() => {
    if (!receiptDraftId) return null;
    const explicitNonEur = Boolean(receiptProposal?.currency && receiptProposal.currency !== 'EUR');
    return {
      note: receiptProposal?.merchant ?? '',
      amount: explicitNonEur ? 0 : (receiptProposal?.total ?? 0),
      category: receiptProposal?.category,
      subcategory: receiptProposal?.subcategory,
      parts:receiptProposal?.reviewedSplit?receiptSplitParts(receiptProposal,data.state.settings)??undefined:undefined,
    };
  }, [receiptDraftId, receiptProposal,data.state.settings]);

  const launchReceipt = () => {
    setReceiptSwitchConfirmOpen(false);
    setQuickDirty(false);
    setReceiptOpen(true);
  };
  const requestReceiptOpen = () => {
    if (quickDirty) { setReceiptSwitchConfirmOpen(true); return; }
    launchReceipt();
  };

  const applyReceipt = (draftId: string, proposal: ReceiptProposal) => {
    if(proposal.reviewedSplit&&!receiptSplitParts(proposal,data.state.settings))throw new Error('Η κατανομή δεν συμφωνεί με τα ελεγμένα ποσά και τις τρέχουσες κατηγορίες.');
    setReceiptDraftId(draftId);
    setReceiptProposal(proposal);
    setReceiptOpen(false);
    setReceiptSession((value) => value + 1);
  };

  const verifyReceiptBeforeFinance=async()=>{
    if(initial)assertReviewedLinkedFee(data,initial.id,feeExpectation);
    if(receiptDraftId)await assertReceiptDraftUnposted(receiptDraftId);
    if(receiptDraftId)await reserveReceiptDraftForPosting(receiptDraftId);
  };
  const completeWithReceipt = async (saveFinance:()=>Promise<void>) => {
    const handledId=receiptDraftId;
    // The finance save is acknowledged first. A later local IndexedDB failure
    // must not cause QuickAdd to report a false finance error or post twice.
    try{
      await saveFinanceThenCleanupReceipt(
        saveFinance,
        handledId?async()=>{await markReceiptDraftPosted(handledId);await deleteReceiptDraft(handledId)}:null,
        ()=>{if(handledId)onReceiptCleanupFailure?.(handledId)},
      );
    }catch(reason){
      // Only the canonical writer's definite 409 precommit rejection
      // permits local retry. A lost or postcommit receipt retains the claim.
      if(handledId&&financeWriteDefinitelyRejected(reason)){
        try{await releaseReceiptDraftPosting(handledId)}
        catch{/* An unavailable local store keeps the claim fail-closed. */}
      }
      throw reason;
    }
    if(handledId){
      setReceiptDraftId(null);
      setReceiptProposal(null);
    }
  };
  const create = async (event:FinanceEvent)=>completeWithReceipt(()=>onCreate(event,initial?.updatedAt));
  const createLinked = onCreateLinkedTransfer
    ? (principal:FinanceEvent,fee:FinanceEvent|null)=>completeWithReceipt(()=>onCreateLinkedTransfer(principal,fee,feeExpectation))
    : undefined;

  if (!open) return null;

  return <>
    {!receiptOpen ? <>
      <QuickAdd
        key={`quick-${receiptSession}`}
        open={open}
        data={data}
        asOf={receiptProposal?.date ?? asOf}
        initial={initial}
        initialKind={receiptDraftId ? (receiptProposal?.reviewedSplit?'split':'expense') : initialKind}
        prefill={receiptDraftId ? receiptPrefill : prefill}
        motionMode={motionMode}
        externalConfirmationOpen={receiptSwitchConfirmOpen}
        allowSaveAndNew={!receiptDraftId&&!prefill&&!initial}
        onDraftDirtyChange={setQuickDirty}
        onClose={onClose}
        onCreate={create}
        onCreateLinkedTransfer={createLinked}
        onCreateSharedPurchase={onCreateSharedPurchase?(draft,rootId,expectedUpdatedAt)=>completeWithReceipt(()=>onCreateSharedPurchase(draft,rootId,expectedUpdatedAt)):undefined}
        onBeforeFinanceWrite={verifyReceiptBeforeFinance}
        onOpenLending={!initial&&!receiptDraftId&&!prefill?onOpenLending:undefined}
        currentBalance={currentBalance}
      />
      {!initial && receiptHost ? createPortal(<button type="button" className="receipt-quick-launch surface-raised" aria-label="Φωτογράφιση ή σάρωση απόδειξης" onClick={requestReceiptOpen}><ReceiptText size={18}/><span>Απόδειξη</span><small>Σάρωση & αυτόματη συμπλήρωση</small></button>, receiptHost) : null}
    </> : null}
    <ConfirmDialog open={receiptSwitchConfirmOpen} title="Απόρριψη αλλαγών πριν από τη σάρωση απόδειξης;" description="Οι μη αποθηκευμένες αλλαγές στην καταχώριση θα χαθούν αν μεταβείς στις αποδείξεις. Καμία οικονομική κίνηση δεν θα καταχωριστεί." confirmLabel="Απόρριψη αλλαγών" tone="destructive" motionMode={motionMode} onConfirm={launchReceipt} onCancel={() => setReceiptSwitchConfirmOpen(false)}/>
    {receiptOpen?<Suspense fallback={<div className="modal-backdrop receipt-inbox-backdrop" role="status" aria-live="polite">Φόρτωση αποδείξεων…</div>}><ReceiptInbox open={receiptOpen} data={data} onClose={() => setReceiptOpen(false)} onApply={applyReceipt}/></Suspense>:null}
  </>;
}
