import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page=readFileSync(new URL('../src/pages/TransactionsPage.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/styles/transactions-approved.css',import.meta.url),'utf8');
const qa=readFileSync(new URL('../scripts/transactions-scanability-qa.mjs',import.meta.url),'utf8');

describe('Transactions post-v1.4 remediation contracts',()=>{
  it('keeps action buttons immediately after the selected transaction hero, before long details',()=>{
    const hero=page.indexOf('transactions-detail-hero');
    const actions=page.indexOf('transactions-detail-actions');
    const details=page.indexOf('transactions-detail-list');
    expect(hero).toBeGreaterThan(0);
    expect(actions).toBeGreaterThan(hero);
    expect(details).toBeGreaterThan(actions);
    const css=readFileSync(new URL('../src/styles/transactions-approved.css',import.meta.url),'utf8');
    expect(css).toContain('.transactions-detail-actions{margin:12px 0 4px;padding:0;');
    expect(css).toContain('.transactions-detail-actions button{min-height:44px;');
  });
  it('keeps the desktop filtered-row details button a truthful open/close toggle',()=>{
    const crudQa=readFileSync(new URL('../scripts/completion-functional-crud-qa.mjs',import.meta.url),'utf8');
    expect(page).toContain("if(isSelected){setDetailOpen(false);return}setSelectedId(transactionIdentityKey(r));setDetailOpen(true)");
    expect(crudQa).toContain('deferred Freddo search has settled in the visible ledger');
    expect(crudQa).toContain('selected modern event details close and expose collapsed ARIA state');
    expect(crudQa).toContain('filtered modern event detail panel reopens for edit');
    expect(crudQa).toContain("shot('transactions-filtered-details-toggle')");
  });
  it('guards the owner-approved wide ledger against a hidden 1560px recentering cap',()=>{
    const qa=readFileSync(new URL('../scripts/transactions-scanability-qa.mjs',import.meta.url),'utf8');
    expect(qa).toContain('wide.shell>=wide.workspace-wide.left-wide.right-2');
    expect(qa).toContain('wide.grid<=wide.shell+1');
    expect(qa).not.toContain('wide.shell<=1561');
  });

  it('keeps the functional last-column details affordance visible at 1280–1599px',()=>{
    expect(css).toContain('@media(min-width:1181px) and (max-width:1599px)');
    expect(css).toContain('.transactions-approved-table{min-width:0;table-layout:fixed}');
    expect(css).toContain('.transactions-approved-table td:last-child{width:48px}');
    expect(qa).toContain('visibleActions.scrollWidth<=visibleActions.wrapWidth+2');
    expect(qa).toContain('visibleActions.buttonRight<=visibleActions.wrapRight+1');
  });

  it('uses the available desktop width while retaining readable ledger/detail wrapping',()=>{
    expect(css).toContain('.transactions-approved-shell{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0;width:100%;margin-inline:0}');
    expect(css).toContain('.transactions-approved-table td{height:auto;min-height:48px');
    expect(css).toContain('white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere');
    expect(css).toContain('@media(min-width:1400px){.transactions-approved-grid{grid-template-columns:minmax(0,1fr) minmax(320px,clamp(340px,11vw,420px))}}');
  });

  it('presents desktop row selection as a truthful single-select radio',()=>{
    expect(page).toContain('type="radio" name="desktop-transaction-selection"');
    expect(css).toContain('.transactions-approved-check{appearance:none;box-sizing:border-box;width:24px;height:24px;border:2px solid var(--control-border);border-radius:50%');
    expect(css).toContain('.transactions-approved-check:focus-visible');
    expect(page).not.toContain('<span className="transactions-approved-check" aria-hidden="true"/>');
    expect(page).toContain('event.target===event.currentTarget');
    expect(qa).toContain('keyboard Space selects exactly one native radio');
    expect(qa).toContain('pointer selects exactly one native radio');
    expect(css).toContain('.transactions-approved-check:checked{background:var(--accent)');
  });

  it('shows owner-entered multiline comments in the desktop detail rail',()=>{
    expect(page).toContain('transactions-detail-comment-row');
    expect(page).toContain('<span>Σχόλιο</span>');
    expect(page).toContain('transactionNoteParts(selected).comment');
    expect(css).toContain('.transactions-detail-comment-row b{white-space:pre-line;color:var(--text-secondary)}');
  });

  it('proves first full-page screenshot row count equals the actually painted ledger (#649 I05.04)',()=>{
    const visual=readFileSync(new URL('../scripts/ui-ux-visual-evidence-qa.mjs',import.meta.url),'utf8');
    const probe=readFileSync(new URL('../scripts/transaction-paint-probe.mjs',import.meta.url),'utf8');
    expect(probe).toContain('rows.length===expected&&painted===rows.length');
    expect(probe).toContain('opacity*=value');
    expect(probe).toContain('overlapping===0&&footerAfterRows');
    // A CDP capture of the larger page can rasterize offscreen animated table
    // layers as blank despite DOM opacity=1; neutralize only settled entrance
    // motion during capture, never force content opacity or change product CSS.
    expect(probe).toContain("style.dataset.transactionCaptureOnly='true'");
    expect(probe).toContain('animation:none!important');
    expect(probe).not.toContain('opacity:1!important');
    expect(visual).toContain('await c.call(settleTransactionCapture.toString())');
    expect(visual).toContain('await c.call(releaseTransactionCapture.toString())');
    expect(qa).toContain('await c.call(settleTransactionCapture.toString())');
    expect(qa).toContain('await c.call(releaseTransactionCapture.toString())');
    expect(visual).toContain("lastPaint=await c.call(transactionPaintState.toString())");
    expect(visual).toContain("page!=='transactions'||lastPaint?.ready");
    expect(qa).toContain("await waitForFirstPaint('desktop')");
    expect(qa).toContain("await waitForFirstPaint('mobile')");
    expect(qa).toContain('transactions-first-20-painted-desktop');
    expect(qa).toContain('transactions-first-20-painted-mobile');
  });

  it('renders a progressive continuous ledger without numeric pages or page-size controls',()=>{
    expect(page).toContain('const LEDGER_RENDER_BATCH=28');
    expect(page).toContain('const LEDGER_INITIAL_ROWS=20');
    expect(page).toContain('const [renderLimit,setRenderLimit]=useState(LEDGER_INITIAL_ROWS)');
    expect(page).toContain('Math.max(LEDGER_INITIAL_ROWS,count)+LEDGER_RENDER_BATCH');
    expect(page).toContain('const visibleRows=rows.slice(');
    expect(page).toContain('new IntersectionObserver(');
    expect(page).toContain('desktopLoadRef');
    expect(page).toContain('mobileLoadRef');
    expect(page).toContain('Φόρτωση περισσότερων');
    expect(page).not.toContain('transactions-pagination');
    expect(page).not.toContain('transactions-page-size');
    expect(qa).toContain('continuous ledger reveals additional rows on scroll');
  });

  it('separates the reporting month from the ledger scope and prevents stale date filters',()=>{
    expect(page.match(/<AppSelectInput aria-label="Εύρος περιόδου συναλλαγών"/g)).toHaveLength(1);
    expect(page).toContain('transaction-desktop-scope');
    expect(page).toContain('dateBoundsKey===boundsKey?storedDateStart:activeBounds.start');
    expect(page).toContain('},[boundsKey,activeBounds.start,activeBounds.end])');
    expect(qa).toContain('all-history TXT contains every filtered ledger row in date order');
    expect(qa).toContain('one visible ledger scope per responsive layout');
  });
  it('keeps the desktop history scope label intact and prioritizes long account names without hiding numeric columns',()=>{
    expect(css).toContain('.transaction-desktop-scope>span{white-space:nowrap;flex:none}');
    const intermediate=css.split('@media(min-width:1400px) and (max-width:1599px){')[1]?.split('@media')[0]??'';
    expect(intermediate).toContain('.transactions-approved-table{table-layout:auto}');
    expect(intermediate).toContain('.transactions-approved-table th:is(:nth-child(2),:nth-child(3)){width:20%}');
    expect(intermediate).toContain('.transactions-approved-table th:nth-child(4){width:25%}');
    expect(intermediate).toContain('.transactions-approved-table th:is(:nth-child(5),.amount,.balance){width:1%}');
    expect(qa).toContain('stressOpen.accountWidth>stressOpen.categoryWidth&&stressOpen.accountWidth>stressOpen.dateWidth');
    expect(qa).toContain('stressClosed.accountWidth>=stressOpen.accountWidth');
    expect(qa).toContain('long account ledger allocates readable space without clipping dates, amounts or balance');
    expect(qa).toContain('transactions-long-account-detail-open-${label}');
    expect(qa).toContain('transactions-long-account-detail-closed-${label}');
    expect(qa).toContain("[1440,1000,'normal','desktop']");
  });
  it('locks actual browser end-date/category filters and aligned semantic/footer counts (#649 I05.05)',()=>{
    expect(qa).toContain('Transactions QA: dated and categorized ledger filters');
    expect(qa).toContain('end-date filter preserves exact filtered/semantic rows');
    expect(qa).toContain('exact persisted category option selected');
    expect(qa).toContain('transactions-date-range-filter-desktop');
    expect(qa).toContain('transactions-category-filter-desktop');
    expect(qa).toContain("'category filter reset'");
    const workflow=readFileSync(new URL('../.github/workflows/fb-focused-rendered-qa.yml',import.meta.url),'utf8');
    expect(workflow).toContain('<!-- run-649-transactions-filter-qa -->');
    expect(workflow).toContain("'transactions-scanability command-palette' ||");
    expect(page).toContain('Εμφανίζονται {visibleRows.length} από {rows.length} συναλλαγές');
  });

  it('shares category/date controls across desktop and mobile with reset and narrow-screen QA (#649 I05.05)',()=>{
    expect(page).toContain('const categoryControl=()=>');
    expect(page).toContain('const datePicker=(boundary:');
    expect(page).toContain('dateRangeControl(true)');
    const ownedDate=readFileSync(new URL('../src/components/AppDateInput.tsx',import.meta.url),'utf8');
    expect(ownedDate).toContain("displayFormat='short'");
    expect(ownedDate).toContain("displayFormat==='numeric'?compactGreekDate:greekDate");
    expect(page).toContain("displayFormat={compact?'numeric':'short'}");
    expect(page).toContain("datePicker('start',true)");
    expect(page).toContain("gridTemplateColumns:'repeat(auto-fit,minmax(min(158px,100%),1fr))'");
    expect(page).toContain('<span>Από</span>');
    expect(page).toContain('<span>Έως</span>');
    expect(qa).toContain("Transactions QA 320px date text:");
    expect(qa).toContain("narrowMobile.controls.every(item=>item.fits)");
    expect(page).toContain('dateRangeControl(false)');
    expect(page).toContain('mobile-transaction-filter-reset');
    expect(page).toContain("if(dateEnd&&next>dateEnd)setDateEnd(next)");
    expect(page).toContain("if(dateStart&&next<dateStart)setDateStart(next)");
    expect(page).toContain('className="mobile-transaction-date" role="group"');
    expect(page).toContain('className="transactions-approved-date"');
    expect(page).toContain("'--ux-dense-label-size':'16px'");
    expect(qa).toContain('mobileDate.fonts.length===2&&mobileDate.fonts.every(size=>size>=15.9)');
    expect(qa).toContain('narrowMobile.fonts.length===2&&narrowMobile.fonts.every(size=>size>=15.9)');
    expect(css).toContain('.transactions-approved-date{height:42px;');
    expect(qa).toContain('Transactions QA: mobile category/date parity and explicit reset');
    expect(qa).toContain('transactions-mobile-category-filter-375');
    expect(qa).toContain('transactions-mobile-date-filter-375');
    expect(qa).toContain('transactions-mobile-date-filter-320');
    expect(qa).toContain('320px date controls remain readable without horizontal overflow');
  });

  it('restores keyboard focus on the exact visible command-selected transaction on desktop and mobile',()=>{
    expect(page).toContain('const [pendingCommandFocus,setPendingCommandFocus]');
    expect(page).toContain('sourceRows.find(row=>(row.id===focusId||row.sharedPurchase?.own?.id===focusId)&&row.source===focusSource)');
    expect(page).toContain('setPendingCommandFocus({id:match.id,source:focusSource})');
    expect(page).toContain('target.focus({preventScroll:true})');
    expect(page).toContain("target.scrollIntoView({block:'center',inline:'nearest'})");
    expect(page).toContain('data-transaction-id={r.id}');
    expect(page).toContain('role="listitem" tabIndex={-1}');
    const commandQa=readFileSync(new URL('../scripts/command-palette-qa.mjs',import.meta.url),'utf8');
    expect(commandQa).toContain('exact historic transaction receives keyboard focus');
    expect(commandQa).toContain('exact historic mobile transaction receives keyboard focus');
    expect(commandQa).toContain('command-exact-transaction-focus-mobile');
    expect(commandQa).toContain('focused mobile transaction clears persistent bottom navigation');
  });

  it('keeps canonical modern and historical transaction deletes receipt-aware (#649 I05.06)',()=>{
    const lifecycle=readFileSync(new URL('../scripts/legacy-transaction-management-qa.mjs',import.meta.url),'utf8');
    const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
    const synthetic=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');
    expect(app).toContain('const deleteEventDurably=async(id:string,expected:');
    const durableDelete=app.slice(app.indexOf('const deleteEventDurably='),app.indexOf('const editLegacy='));
    expect(durableDelete).toContain('return finance.updateDurably(current=>withoutReviewedEvent(current,id,expected));');
    expect(durableDelete).toContain('withoutReviewedEvent(current,id,expected)');
    expect(app).toContain('withoutReviewedEvent(current,id,expected)');
    expect(page).toContain("if(target.source==='event')await onDeleteEvent(target.id,target.review)");
    expect(page).toContain('else await onDeleteLegacy(target.id,target.review)');
    expect(page).toContain('deletion.run(async()=>');
    expect(page).toContain('error={deleteError} busy={deleteBusy} confirmDisabled={deletion.unverified}');
    expect(readFileSync(new URL('../src/hooks/useDurableConfirmation.ts',import.meta.url),'utf8')).toContain('setError(userErrorMessage(reason,fallback))');
    expect(synthetic).toContain("params.get('transaction-save-failure')==='1'");
    expect(synthetic).toContain("params.get('transaction-save-pending')==='1'");
    expect(lifecycle).toContain('rejected override preserves draft but never the ledger mutation');
    expect(lifecycle).toContain('pending tombstone does not change history or close');
    expect(lifecycle).toContain('failed modern deletion retains the original canonical event');
    expect(lifecycle).toContain('pending modern deletion retains original event');
    expect(lifecycle).toContain('modern deletion applied only after receipt');
    expect(lifecycle).toContain('transactions-modern-delete-failed-mobile');
    expect(lifecycle).toContain('transactions-modern-delete-pending-mobile');
  });

  it('keeps transaction-count month-over-month movement neutral',()=>{
    expect(page).toContain('const previousMonth=availableReportingMonth(month,-1)');
    expect(page).toContain('const previousCount=previousMonth?transactionCountFor(previousMonth):null');
    expect(page).toContain('const countDelta=previousCount===null?null:monthCount-previousCount');
    expect(page).toContain(`<span className="neutral">{countDelta===null?'— χωρίς προηγούμενη περίοδο':countDelta===0?'→ ίδιο με προηγ. μήνα':`);
    expect(page).toContain("${countDelta>0?'↑':'↓'} ${Math.abs(countDelta)} από προηγ. μήνα");
    expect(page).not.toContain("countDelta<=0?'positive':'negative'");
    expect(css).toContain('.transactions-summary-copy span.neutral{color:var(--text-secondary)}');
  });

  it('exercises 200% mobile zoom, long Greek notes and keyboard reachable action geometry (#649 I05.03)',()=>{
    expect(qa).toContain('Transactions QA: 200% zoom, long Greek notes and keyboard-reachable mobile actions');
    expect(qa).toContain("document.documentElement.style.zoom='200%'");
    expect(qa).toContain("zoom200.clipped.length===0&&!zoom200.overlap&&zoom200.overflow<=1");
    expect(qa).toContain('zoom200.focused');
    expect(qa).toContain('transactions-extreme-200pct-zoom-mobile');
    expect(qa).toContain('zoomHeader.actionContained&&zoomHeader.buttonOrder');
    expect(qa).toContain('zoomHeader.separate&&zoomHeader.mark?.width>=25');
    expect(qa).toContain('transactions-shell-header-');
    const mobileShell=readFileSync(new URL('../src/styles/mobile-app-shell.css',import.meta.url),'utf8');
    expect(mobileShell).toContain('.mobile-brand{min-width:0;container-type:inline-size}');
    expect(mobileShell).toContain('@container (max-width:165px){.mobile-brand .brand-mark-copy{display:none}}');
    expect(mobileShell).not.toContain('.mobile-brand b{font-size:15px;');
  });

  it('raises dense desktop metadata through shared semantic tokens',()=>{
    expect(css).toContain('font-size:var(--ux-dense-data-size);color:var(--ink-2)');
    expect(css).toContain('color:var(--text-secondary);padding:0 8px;border-bottom:1px solid var(--chart-grid)');
    expect(css).toContain('font-size:var(--ux-dense-label-size);background:var(--surface-inset)');
  });
});
