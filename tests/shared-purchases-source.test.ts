import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

describe('shared purchase lifecycle source guards',()=>{
  it('uses explicit owner intent and one durable revision, not repeated event writes',()=>{
    const quick=read('src/components/QuickAdd.tsx'),receipt=read('src/components/ReceiptAwareQuickAdd.tsx'),app=read('src/App.tsx');
    expect(quick).toContain('Άμεση εξυπηρέτηση — τα χρήματα επιστράφηκαν');
    expect(quick).toContain('Προκαταβολή — περιμένω επιστροφή');
    expect(quick).toContain('data-filled="true"><span>Πλήρωσα για άλλον');
    expect(quick).toContain('data-filled={filled(thirdPartyAmount)}><span>Ποσό για άλλον');
    expect(quick).toContain('data-filled="true"><span>Λογαριασμός άμεσης επιστροφής');
    expect(quick).toContain('data-filled={filled(person)}><span>Πρόσωπο {sharedMode');
    expect(quick).toContain('await onCreateSharedPurchase(draft,editingShared?.root.id,editingShared?.root.updatedAt)');
    expect(receipt).toContain('completeWithReceipt(()=>onCreateSharedPurchase(draft,rootId,expectedUpdatedAt))');
    expect(app).toContain('finance.updateDurably(current=>replaceSharedPurchase(current,draft,rootId,expectedUpdatedAt))');
    expect(app).toContain('event?.sharedPurchaseGroupId??event?.feeForEventId??id');
    expect(app).toContain('(!groupId||event.sharedPurchaseGroupId!==groupId)');
  });
  it('shows one explicit group, including its gross payment, own expense and actual returned account',()=>{
    const ledger=read('src/pages/TransactionsPage.tsx'),details=read('src/components/SharedPurchaseDetails.tsx');
    expect(ledger).toContain('sharedPurchaseViews(data)');
    expect(ledger).toContain('amount:grossAmount');
    expect(ledger).toContain('row.sharedPurchase?.own?.id===focusId');
    expect(ledger.match(/<SharedPurchaseDetails/g)).toHaveLength(4);
    expect(ledger.match(/group=\{r\.sharedPurchase\} compact/g)).toHaveLength(2);
    expect(ledger).toContain('group={selected.sharedPurchase} initiallyOpen');
    expect(details).toContain("gridTemplateColumns:'minmax(0,1fr) auto'");
    expect(details).toContain("whiteSpace:'normal',overflowWrap:'anywhere'");
    expect(details).toContain("gridColumn:'1/-1',gridRow:2");
    expect(details).toContain('Άμεση επιστροφή (όχι έσοδο)');
    expect(details).toContain('accountDisplayName(data,root.toAccountId)');
    expect(details).toContain('aria-expanded={open}');
    const dashboard=read('src/pages/DashboardPage.tsx'),search=read('src/lib/commandSearch.ts');
    expect(dashboard).toContain('amount:group.grossAmount');
    expect(dashboard).toContain('Συνολική πληρωμή');
    expect(search).toContain('groups.has(event.sharedPurchaseGroupId)');
    const qa=read('src/qa.tsx'),browser=read('scripts/transactions-scanability-qa.mjs'),real=read('scripts/real-stack-e2e.ts');
    expect(qa).toContain('onCreateSharedPurchase={addSharedPurchaseDurably}');
    expect(browser).toContain('transactions-shared-purchase-mobile');
    expect(browser).toContain('transactions-shared-purchase-tablet');
    expect(browser).toContain('grouped audit labels and context are fully readable');
    expect(browser).toContain('transactions-shared-purchase-narrow');
    expect(browser).toContain('grouped entry controls and personal-share preview are contained');
    expect(real).toContain('shared-purchase-relational-lifecycle');
    expect(real).toContain('shared-group-undo');
    expect(real).toContain('shared-group-redo');
  });
});
