import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page=readFileSync(new URL('../src/pages/TransactionsPage.tsx',import.meta.url),'utf8');
const split=readFileSync(new URL('../src/components/TransactionSplitDetails.tsx',import.meta.url),'utf8');
const responsiveStyles=readFileSync(new URL('../src/styles/taxonomy-transactions-mobile-layout.css',import.meta.url),'utf8');
const approvedStyles=readFileSync(new URL('../src/styles/transactions-approved.css',import.meta.url),'utf8');
const ledgerQa=readFileSync(new URL('../scripts/ledger-foundations-qa.mjs',import.meta.url),'utf8');
const focusedQa=readFileSync(new URL('../scripts/transactions-scanability-qa.mjs',import.meta.url),'utf8');
const coordinator=readFileSync(new URL('../scripts/run-rendered-qa.mjs',import.meta.url),'utf8');

describe('Transactions scanability source contracts',()=>{
  it('preserves ordinary words and keyboard-reachable ledger columns in intermediate tablet widths',()=>{
    expect(approvedStyles).toContain('@media(min-width:681px) and (max-width:980px)');
    expect(approvedStyles).toContain('.transactions-approved-table{width:100%;min-width:900px;border-collapse:collapse;table-layout:auto');
    expect(approvedStyles).toContain('@media(min-width:981px) and (max-width:1599px){.transactions-approved-table{min-width:0;table-layout:fixed}');
    expect(approvedStyles).toContain('.transactions-approved-table td:nth-child(2){min-width:12rem}');
    expect(page).toContain('role="region" aria-label="Πίνακας συναλλαγών" tabIndex={0}');
    expect(focusedQa).toContain('tablet ordinary category words stay whole in a named bounded scrollport');
    expect(approvedStyles).toContain('.transactions-approved-table-wrap{position:relative;');
    expect(focusedQa).toContain('tablet scrollport contains positioned accessible labels');
    expect(focusedQa).toContain('tablet keyboard horizontal scrolling');
    expect(focusedQa).toContain('tablet rightmost transaction actions remain reachable');
    expect(approvedStyles).toContain('.transactions-approved-summary{grid-template-columns:repeat(2,minmax(0,1fr))}');
    expect(focusedQa).toContain('tablet revealed summary amounts stay within their own cards');
    expect(approvedStyles).toContain('.transactions-approved-table .row-context-button,.transactions-detail-head button{width:30px;height:30px;border:0;background:transparent;border-radius:8px;display:grid;place-items:center;cursor:pointer}');
    expect(approvedStyles).toContain('.transactions-approved-table .row-context-button{color:var(--accent)}');
    expect(approvedStyles).toContain('.transactions-detail-head button{color:var(--text-secondary)}');
    expect(approvedStyles).toContain('.transactions-approved :is(.mobile-transaction-list,.mobile-transaction-filters,.mobile-transaction-progress),.transactions-approved .transaction-searchbar.mobile-only{display:none}');
    expect(approvedStyles).not.toContain('.transactions-approved .mobile-transaction-progress{display:none}');
  });
  it('checks the actual mobile brand accessibility name at zoom',()=>{expect(focusedQa).toContain('Accessibility.getPartialAXTree');expect(focusedQa).toContain("brandName.includes('MyFinHub')&&brandName.includes('Dashboard')")});
  it('shares the optional-note title projection across desktop, semantic and mobile rows, details, search and action labels (#649 M2a)',()=>{
    expect(page).not.toContain('Χωρίς περιγραφή');
    expect(page.match(/const note=transactionNoteParts\(r\)/g)).toHaveLength(3);
    expect(page).toContain('transactionNoteParts(selected).title');
    expect(page).toContain('transactionNoteParts(r).title');
    expect(page).toContain('counterpartyName:e.counterpartyId?counterparties.get(e.counterpartyId):undefined');
    expect(page).toContain('Επιλογή ${note.title}');
    expect(page).toContain('rowActions(r,note.title,true)');
  });
  it('uses confirmed legacy classifications and component categories without grouping unrelated ledger rows (#649 M2b)',()=>{
    expect(page).toContain('const semantic=effectiveLegacySemantics(data,t)');
    expect(page).toContain('kind:semantic.kind,amount:t.amount');
    expect(page).toContain("parts:semantic.parts,legacy:t");
    expect(page).toContain('row.parts.flatMap(part=>[part.category,categoryPath(part.category,part.subcategory)])');
    expect(page).toContain('categoryLabels(r).includes(category)');
    expect(split).toContain("eventKindLabel(part.kind==='saving'?'saving_cash_offset':part.kind)");
  });
  it('removes routine app provenance and replaces internal kind fallbacks with human labels',()=>{expect(page).not.toContain("'MyFinHub'");expect(page).toContain("row.category===row.kind?eventKindLabel(row.kind):categoryPath");expect(page).toContain("if(row.source!=='legacy')return category");expect(page).toContain("row.overridden?'Ιστορικό · διορθωμένο':'Ιστορικό'")});
  it('preserves row IDs and bank-account links instead of grouping equal merchants (#649 I07.04)',()=>{
    const source=page.slice(page.indexOf('const sourceRows=useMemo'),page.indexOf('useEffect(()=>{',page.indexOf('const sourceRows=useMemo')));
    const filtered=page.slice(page.indexOf('const rows=useMemo'),page.indexOf('const firstComment='));
    for(const token of ['effectiveLegacyTransactions(data)','id:t.id,date:t.date','id:e.id,date:e.date',
      'accountIds:[t.accountId,t.fromAccountId,t.toAccountId].filter(Boolean)',
      "accountIds:[...new Set(e.legs.map(l=>l.accountId))]",
      "const creditHistory=e.kind==='card_purchase'||e.kind==='card_payment'",'return [...legacy,...events]'])expect(source).toContain(token);
    expect(page).toContain('row.creditHistory?creditAction(row)');
    expect(page).toContain('selected.creditHistory?creditAction(selected)');
    expect(filtered).toContain("(account==='all'||r.accountIds.includes(account))");
    expect(filtered).toContain('sourceRows.filter(r=>');
    expect(page).toContain('<tr key={transactionIdentityKey(r)}');
    expect(page).toContain('<article key={transactionIdentityKey(r)}');
    expect(page).toContain('transactionIdentityKey(selected)===transactionIdentityKey(r)');
    expect(page).toContain('key={`semantic-${transactionIdentityKey(r)}`}');
  });

  it('proves exact canonical credit/date identities in both rendered ledgers',()=>{
    const frontend=readFileSync(new URL('../scripts/frontend-qa.mjs',import.meta.url),'utf8');
    expect(frontend).toContain('exact credit purchase in canonical ledger');
    expect(frontend).toContain('credit history cannot be changed through generic transaction actions');
    expect(focusedQa).toContain("['approved-24-dei','approved-25-salary','approved-payroll-payment-24']");
    expect(focusedQa).toContain('desktop dated ledger retains all three exact fixture records');
    expect(focusedQa).toContain('mobile date range keeps three exact existing records');
    expect(focusedQa).toContain('Εμφανίζονται 3 από 3 συναλλαγές');
    expect(focusedQa).toContain('visible group detail actions');
    expect(focusedQa).toContain('.app-confirm-dialog[role=alertdialog]');
  });
  it('keeps desktop table headers semantic and gives mobile filters readable width instead of forcing truncation',()=>{expect(page).toContain("mobile?'mobile-transaction-filters':'desktop-finance-table'");expect(page).toContain('transaction-filter-controls');const head=page.match(/<thead>[\s\S]*?<\/thead>/)?.[0]||'';expect(head).not.toContain('AppSelectInput');expect(head).toContain('Ημερομηνία');expect(head).toContain('Περιγραφή');expect(head).toContain('Λογαριασμός');expect(head).toContain('Ποσό');expect(responsiveStyles).toContain('.transactions-workspace .mobile-transaction-filters{grid-template-columns:1fr}')});
  it('keeps the desktop date range readable and reflows filters before labels collide',()=>{expect(approvedStyles).toContain('minmax(240px,1.15fr) 42px');expect(approvedStyles).toContain('.transactions-approved{gap:12px;min-width:0;max-width:100%;grid-template-columns:minmax(0,1fr)');expect(approvedStyles).toContain('.transactions-approved-shell{display:grid;grid-template-columns:minmax(0,1fr)');expect(approvedStyles).toContain('@media(max-width:1180px){.transactions-approved-grid{grid-template-columns:minmax(0,1fr)}');expect(approvedStyles).toContain('@media(min-width:981px) and (max-width:1599px){.transactions-approved-table{min-width:0;table-layout:fixed}');expect(approvedStyles).toContain('.transactions-approved-date .owned-input{min-width:0;width:100%;border:0;background:transparent!important;color:var(--ink);outline:0;padding:0 2px;font-size:var(--ux-dense-label-size)!important}');expect(approvedStyles).toContain('@media(max-width:1180px)');expect(approvedStyles).toContain('.transactions-approved-filters{grid-template-columns:repeat(2,1fr);align-items:center}');expect(approvedStyles).toContain('@media(max-width:980px){.transactions-approved-table th{height:48px;white-space:normal;overflow-wrap:anywhere;line-height:1.2}}');
    /* Tablet inherits the intrinsic-width table and the stacked grid, while
       intermediate desktop retains fixed layout. No duplicate width rules. */
    expect(approvedStyles).toContain('.transactions-approved-table{min-width:0;table-layout:fixed}');expect(approvedStyles).toContain('.transactions-approved-table td:is(:nth-child(2),:nth-child(3),:nth-child(4)){min-width:0}');expect(approvedStyles).toContain('.transactions-approved-table th{height:48px;white-space:normal;overflow-wrap:anywhere;line-height:1.2}');expect(focusedQa).toContain("find(node=>!node.classList.contains('owned-date-shell'))");expect(focusedQa).toContain('desktop date range keeps both full date controls separated and readable');expect(focusedQa).toContain('tablet-width desktop filters reflow without crowding the date range');expect(focusedQa).toContain('await viewport(834,1112)');expect(approvedStyles).toContain('overflow-x:auto;overscroll-behavior-inline:contain;contain:inline-size');expect(focusedQa).toContain('tablet transaction table stacks details, scrolls inside its own region when needed, and keeps headers readable')});
  it('reserves intrinsic date and monetary widths instead of clipping unbroken finance values in intermediate desktop ledgers',()=>{
    const intermediate=approvedStyles.split('@media(min-width:1400px) and (max-width:1599px){')[1]?.split('@media')[0]??'';
    expect(intermediate).toContain('.transactions-approved-table{table-layout:auto}');
    expect(intermediate).toContain('th:is(:nth-child(5),.amount,.balance){width:1%}');
    expect(intermediate).toContain('th:nth-child(4){width:25%}');
    expect(approvedStyles).toContain('td.amount{font-weight:800;text-align:right;white-space:nowrap}');
    expect(approvedStyles).toContain('td.balance{font-weight:650;color:var(--text-secondary);text-align:right;white-space:nowrap}');
    expect(focusedQa).toContain("[1440,1000,'normal','desktop'],[2560,1080,'large','2560x1080'],[3840,2160,'large','3840x2160']");
    expect(focusedQa).toContain('tbody td:nth-child(5),tbody td.amount,tbody td.balance');
    expect(focusedQa).toContain('stressOpen.largeBalances>0');
    expect(focusedQa).toContain('stressClosed.largeBalances>0');
    expect(focusedQa).toContain('stressOpen.actionsContained&&stressOpen.scroll<=2');
    expect(focusedQa).toContain('stressClosed.actionsContained&&stressClosed.scroll<=2');
    expect(focusedQa).toContain('stressFailures.length===0');
  });
  it('uses canonical account balances and a truthful date-sort affordance',()=>{expect(page).toContain('accountRunningBalances(data,month)');expect(page).toContain('runningBalances.get(row.source+\':\'+row.id)');expect(page).not.toContain('legacyBalanceDeltas');expect(page).not.toContain('balanceDeltas');expect(page).toContain('<ArrowUpDown size={17}/>');expect(page).not.toContain('SlidersHorizontal');expect(page).toContain('Εναλλαγή ταξινόμησης κατά ημερομηνία')});
  it('keeps split details compact by default, resets disclosure after data changes and exposes accessible semantics',()=>{expect(split).toContain('useState(false)');expect(split).toContain('useEffect(()=>setOpen(false),[parts])');expect(split).toContain('aria-expanded={open}');expect(split).toContain('aria-controls={open?contentId:undefined}');expect(split).toContain('type="button"');expect(split).toContain('<span>{parts.length} μέρη</span>');expect(split).toContain("open?'Απόκρυψη':'Προβολή ανάλυσης'");expect(ledgerQa).toContain('split details are compact by default');expect(ledgerQa).toContain('saved split amount follows edited parts and returns compact');expect(ledgerQa).toContain('mobile transaction list preserves transfer and compact split disclosure')});
  it('keeps edit/delete parity, shared destructive confirmation and an actionable empty state',()=>{expect(page).toContain("compact?'mobile-row-actions':'row-actions'");expect(page).toContain('Επεξεργασία ${title}');expect(page).toContain('Διαγραφή ${title}');expect(page).toContain('<ConfirmDialog');expect(page).toContain('tone="destructive"');expect(page).toContain('transaction-empty-state');expect(page).toContain('Επαναφορά φίλτρων');expect(page).toContain('const resetFilters=()=>');expect(approvedStyles).toContain('.transaction-empty-state{min-height:330px')});
  it('allows full account-route and long-form metadata wrapping inside the dedicated detail panel',()=>{expect(page).toContain('<span>{accountText(selected.accountIds)}</span>');expect(approvedStyles).toContain('.transactions-detail-row b{color:var(--ink-2);overflow:visible;text-overflow:clip;white-space:normal;overflow-wrap:anywhere');expect(approvedStyles).toContain('.transactions-detail-row .detail-account span{color:inherit;overflow-wrap:anywhere}')});
  it('verifies 100 durable snapshot points with semantic copy, scroll containment and screenshot evidence',()=>{
    const history=readFileSync(new URL('../src/components/HistoryDialog.tsx',import.meta.url),'utf8');
    expect(history).toContain("visibleHistory.length+' αποθηκευμένα σημεία'");
    expect(history).toContain('classifyHistoryPoints(history.slice(0,100))');
    expect(focusedQa).toContain("historyState.text.includes('100 αποθηκευμένα σημεία')");
    expect(focusedQa).not.toContain('100 πρόσφατες εγγραφές');
    expect(focusedQa).toContain('historyState.rows===100');
    expect(focusedQa).toContain('historyState.scrollable&&historyState.contained&&!historyState.overflow');
    expect(focusedQa).toContain("shot('transactions-large-history-100-snapshots')");
  });
  it('protects the categorized grouped receipt, responsive details and complete history lifecycle',()=>{
    for(const evidence of ['all six grouped allocation rows','grouped split masks all six amounts','grouped conflict causes no posting','pending grouped operation cannot double-submit','grouped split commits once with stable root identity','undo restores both categorized parts and entire group','grouped split deletion redo','ambiguous grouped receipt prevents replay'])expect(focusedQa).toContain(evidence);
  });
  it('runs dedicated rendered coverage with evidence cropped to the actual target cases',()=>{expect(coordinator).toContain("path:'scripts/transactions-scanability-qa.mjs'");expect(focusedQa).toContain('desktop baseline hierarchy');expect(focusedQa).toContain('filter controls remain functional');expect(focusedQa).toContain('large split disclosure');expect(focusedQa).toContain("shotElement('transactions-large-split-desktop','[data-transaction-kind=split]')");expect(focusedQa).toContain("shotElement('transactions-large-split-mobile','[data-mobile-transaction-kind=split]')");expect(focusedQa).toContain("shotElement('transactions-extreme-mobile','[data-qa-extreme-target=\"true\"]')");expect(focusedQa).toContain('mobile filters include 3 full-width selects, date range and reset within 390px without overflow');expect(focusedQa).toContain('empty state');expect(focusedQa).toContain('Δεν υπάρχουν συναλλαγές σε αυτή την περίοδο');expect(focusedQa).not.toContain("empty.state.includes('Δεν υπάρχουν κινήσεις')")});
});
