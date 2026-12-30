import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { transformSync } from 'esbuild';
import { runInNewContext } from 'node:vm';

const source=readFileSync('scripts/real-stack-browser-e2e.ts','utf8');

describe('actual-browser real-stack source contract',()=>{
  it('parses the entire real-stack browser runner before expensive container/browser startup',()=>{
    expect(()=>transformSync(source,{
      sourcefile:'scripts/real-stack-browser-e2e.ts',
      loader:'ts',
      format:'esm',
      target:'es2022'
    })).not.toThrow();
  });

  it('waits for painted Recurring collection rows before capturing real-stack evidence',()=>{
    const settled=source.indexOf("'recurring screenshot content entrance visually settled'");
    const picture=source.indexOf("await shot('recurring-domain-persisted')");
    expect(settled).toBeGreaterThan(0);
    expect(picture).toBeGreaterThan(settled);
    expect(source).toContain("root.getAnimations({subtree:true})");
    expect(source).toContain("anim.animationName==='rh-bank-in'||anim.animationName==='rh-backdrop-in'");
    expect(source).toContain("items.length>=3&&!running");
    expect(source).toContain("items.every(node=>Number(getComputedStyle(node).opacity)>=.995)");
    expect(source).toContain("'recurring screenshot content entrance visually settled'");
    expect(source).not.toContain("await sleep(600);await shot('recurring-domain-persisted')");
  });
  it('waits for the Reports-to-Credit Framer Motion route to be visually opaque before evidence',()=>{
    const drill=source.indexOf("'correct credit card and original purchase in drilldown'");
    const settled=source.indexOf("'credit drillthrough route transition and purchase row visually settled'");
    const picture=source.indexOf("await shot('reports-credit-drillthrough')");
    expect(drill).toBeGreaterThan(0);
    expect(settled).toBeGreaterThan(drill);
    expect(picture).toBeGreaterThan(settled);
    const guard=source.slice(drill,settled);
    expect(guard).toContain("document.querySelector('#main-workspace')");
    expect(guard).toContain("firstElementChild");
    expect(guard).toContain(".credit-card-redesign-page");
    expect(guard).toContain(".credit-purchases-table tbody tr");
    expect(guard).toContain("getComputedStyle(route).opacity");
    expect(guard).toContain("getComputedStyle(purchase).opacity");
    expect(guard).toContain("route.getAnimations({subtree:true})");
    expect(guard).toContain("!entranceRunning");
    expect(source.slice(drill,picture)).not.toContain('await sleep(');
  });

  it('proves actual App lazy not-found and repeated command focus without changing finance revision',()=>{
    const start=source.indexOf("stage app-route-focus-and-not-found");
    const end=source.indexOf("Read-only route/focus proof changed canonical finance revision.");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const stage=source.slice(start,end);
    expect(stage).toContain("await selectAccountCommand('Imported QA Cash','qa-cash')");
    expect(stage.match(/await selectAccountCommand\('Imported QA Cash','qa-cash'\)/g)).toHaveLength(2);
    expect(stage).toContain("await selectAccountCommand('Synthetic QA Bank Account','qa-bank-account')");
    expect(stage).toContain("row.dataset.accountId===id");
    expect(stage).toContain("Input.dispatchMouseEvent");
    expect(stage).toContain("document.activeElement===input");
    expect(stage).toContain("command autofocus diagnostic");
    expect(stage).toContain("await shot('app-command-autofocus-failure-'+id)");
    expect(stage).not.toContain("input.focus(");
    expect(stage).toContain("document.activeElement?.matches('.not-found-screen[aria-labelledby=not-found-title]')");
    expect(stage).toContain("!document.querySelector('.app-shell')");
    expect(stage).toContain("await shot('app-not-found-desktop')");
    expect(stage).toContain("await shot('app-not-found-mobile')");
    expect(stage).toContain("await clickText('.not-found-actions button','Dashboard')");
    expect(stage).toContain("await currentRevision()===routeRevision");
  });

  it('uses the real app UI and same-origin API without fetch interception',()=>{
    expect(source).toContain("origin+'/#/transactions'");
    expect(source).toContain('/json/new?about:blank');
    expect(source).toContain("const navigation=await c!.send('Page.navigate',{url:loginUrl})");
    expect(source).toContain('await navigateLogin()');
    expect(source).toContain("if(navigation.errorText)throw new Error('Real browser login navigation failed: '");
    expect(source).toContain("location.protocol!=='about:'");
    expect(source).toContain('bounded explicit-navigation retry');
    expect(source).toContain("document.querySelector('#login-title')");
    expect(source).toContain("document.querySelector('#mfa-title')");
    expect(source).not.toContain("clickText('.login-submit','Επαλήθευση')");
    expect(source).toContain('[data-global-quick-entry]');
    expect(source).toContain("querySelectorAll('label')");
    expect(source).toContain("wrapper?.querySelector('input,textarea,select')");
    expect(source).toContain("getAttribute('aria-label')===label");
    expect(source).toContain("fetch('/api/data'");
    expect(source).toContain('Page.reload');
    expect(source).not.toContain('globalThis.fetch=');
    expect(source).not.toContain('SUPABASE_ACCESS_TOKEN');
    expect(source).toContain('attempt<=2');
    expect(source).toContain("stdio:['ignore','pipe','pipe']");
    expect(source).toContain('child.exitCode!==null');
    expect(source).toContain('Chromium bootstrap attempt');
    expect(source).toContain('await stopBrowser(child)');
  });
  it('bounds CDP WebSocket handshake and every command, rejecting stalled sessions before CI timeout',()=>{
    expect(source).toContain('WebSocket handshake timed out after 15s');
    expect(source).toContain('Browser CDP command timed out after 25s: ');
    expect(source).toContain('this.rejectAll(error)');
    expect(source).toContain('clearTimeout(timer)');
    expect(source).toContain('this.ws.readyState!==WebSocket.OPEN');
    expect(source).toContain('this.pending.delete(id)');
  });
  it('requires a new authenticated document and the actual chosen readability controls after reload',()=>{
    const marker='const readabilityReloadProbe=String.raw'+String.fromCharCode(96);
    const start=source.indexOf(marker);
    const end=source.indexOf(String.fromCharCode(96)+';',start+marker.length);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const expression='('+source.slice(start+marker.length,end)+')';
    const origin='http://127.0.0.1:4317';
    const makeProbe=({root={dataset:{textSize:'large',themePreference:'dark'}},timeOrigin=2,actualOrigin=origin,size='Μεγάλο',theme='Σκούρο',stored='dark'}:{root?:{dataset:{textSize:string;themePreference:string}}|null;timeOrigin?:number;actualOrigin?:string;size?:string|null;theme?:string|null;stored?:string|null}={})=>
      runInNewContext(expression,{
        document:{documentElement:root,querySelector:(selector:string)=>{
          const label=selector.includes('Μέγεθος κειμένου')?size:theme;
          return label===null?null:{textContent:label};
        }},
        location:{origin:actualOrigin},performance:{timeOrigin},localStorage:{getItem:()=>stored},
      });
    const check=(options:Parameters<typeof makeProbe>[0])=>makeProbe(options)('large','dark',1,origin);
    expect(check({})).toBe(true);
    for(const options of [{root:null},{timeOrigin:1},{timeOrigin:NaN},{actualOrigin:'https://other.invalid'},{size:null},{size:'Κανονικό'},{theme:'Φωτεινό'},{stored:'light'},{root:{dataset:{textSize:'normal',themePreference:'dark'}}}]){
      expect(check(options)).toBe(false);
    }
    const before=source.indexOf('const previousDocument=await c.call<number>');
    const reload=source.indexOf("await c.send('Page.reload'",before);
    const proof=source.indexOf('await waitFor(readabilityReloadProbe',reload);
    const capture=source.indexOf("await shot('settings-readability-reload-failure')",proof);
    expect(before).toBeGreaterThan(0);
    expect(reload).toBeGreaterThan(before);
    expect(proof).toBeGreaterThan(reload);
    expect(capture).toBeGreaterThan(proof);
    expect(source.slice(proof,capture)).toContain('safeCdpFailureKind');
    expect(source.slice(capture,capture+120)).toContain('throw error;');
    expect(source.slice(reload,capture).match(/Page.reload/g)).toHaveLength(1);
    expect(source.slice(reload,capture)).not.toContain('await chooseSize(');
  });

  it('covers modern and legacy durable mutation lifecycles across hard reload',()=>{
    expect(source).toContain('stage modern-create-reload');
    expect(source).toContain('stage modern-edit-delete-undo');
    expect(source).toContain('stage quick-entry-intent-matrix-reload');
    expect(source).toContain("waitApiEventKind(note,kind)");
    expect(source).toContain("['Real Browser Quick Income','income']");
    expect(source).toContain("['Real Browser Quick Transfer','transfer']");
    expect(source).toContain("['Real Browser Quick Withdrawal','withdrawal']");
    expect(source).toContain("['Real Browser Quick Saving','saving_cash_offset']");
    expect(source).toContain("['Real Browser Quick Refund','refund']");
    expect(source).toContain("['Real Browser Quick Reconciliation','reconciliation']");
    expect(source).toContain("setByLabel('Επαληθευμένο υπόλοιπο στη συγκεκριμένη ημερομηνία','123.45')");
    expect(source).toContain('unconfirmed reconciliation must fail closed');
    expect(source).toContain('Real owner review checkbox could not be confirmed.');
    expect(source).not.toContain("setByLabel('Πραγματικό υπόλοιπο'");
    expect(source).toContain("['Real Browser Quick Split','split']");
    expect(source).toContain('quick-entry-intents-persisted');
    expect(source).toContain('Withdrawal defaults must use bank-to-cash roles');
    expect(source).toContain('Withdrawal exposes an incompatible account role.');
    expect(source).toContain('withdrawal same-ID exact legs after edit and reload');
    expect(source).toContain('quick-entry-withdrawal-edit-persisted');
    expect(source).toContain('stage remaining-quick-intent-edit-exact-legs');
    expect(source).toContain('assertIntentIdentity(before,after)');
    expect(source).toContain("assertIntentLegs(income,2111,[['qa-bank-account',2111]])");
    expect(source).toContain("assertIntentLegs(transfer,511,[['qa-cash',-511],['qa-savings',511]])");
    expect(source).toContain("assertIntentLegs(saving,731,[['qa-bank-account',-731],['qa-savings',731]])");
    expect(source).toContain("assertIntentLegs(refund,841,[['qa-cash',841]])");
    expect(source).toContain("assertIntentLegs(split,801,[['qa-cash',-801]])");
    expect(source).toContain('split.parts[0].id===beforeSplit.parts[0].id');
    expect(source).toContain('edited reconciliation rejects unconfirmed adjustment');
    expect(source).toContain('correctionTargetCents-baseBankCents');
    expect(source).toContain('quick-entry-six-edits-persisted');
    expect(source).toContain('confirmed reconciliation create clears stale confirmation error');
    expect(source).toContain('confirmed reconciliation edit clears stale confirmation error');
    expect(source).toContain("await settledIntentShot('quick-entry-reconciliation-confirmed-edit',true)");
    expect(source).toContain("await settledIntentShot('quick-entry-six-edits-persisted',false)");
    expect(source).toContain("name+' visually settled',[modal]");
    expect(source).toContain("const root=[...document.querySelectorAll('.quick-modal')].find(visible)||document");
    expect(source).toContain("label+' own options',[triggerId]");
    expect(source).toContain("input.getAttribute('aria-haspopup')==='dialog'");
    expect(source).toContain("popup?.matches('[role=dialog][aria-modal=true]')");
    expect(source).toContain("popup.querySelector('[role=listbox]')");
    expect(source).toContain("label+' committed selected value '+optionText,[triggerId,controlId,optionText]");
    expect(source).toContain("!input.hasAttribute('aria-controls')&&!document.getElementById(popupId)&&document.activeElement===input");
    expect(source).toContain('reconciliation confirmed on intended bank before write');
    expect(source).toContain('Reconciliation create must settle the intended bank to 123.45');
    expect(source).toContain("moneyToCents(accountBalances(originalCorrectionData,originalCorrection.date)['qa-bank-account'])===12345");
    expect(source).toContain("await clickText('.transactions-detail-panel button.edit','Επεξεργασία')");
    expect(source).toContain('stage legacy-edit-delete-undo');
    expect(source).toContain("const seedPeriod=");
    expect(source).toContain("2026-10-01T00:00:00.000Z");
    expect(source).toContain("selectPeriod(seedPeriod,'previous')");
    expect(source).toContain("selectPeriod(previousPeriod,'next')");
    // The first direct span is Tooltip, not the month label.
    expect(source).toContain("querySelector('.period-control>span:not(.app-tooltip)')");
    expect(source).not.toContain("querySelector('.period-control>span')");
    const monthControl=readFileSync('src/components/PeriodControl.tsx','utf8');
    expect(monthControl).toContain('<Tooltip label="Προηγούμενος μήνας">');
    expect(monthControl).toContain('<span className="period-label">{monthLabel(month)}</span>');
    expect(source).toContain('reporting period navigation');
    expect(source).toContain('stage credit-purchase-payment-reload');
    expect(source).toContain('Real Browser Credit Purchase');
    expect(source).toContain('waitCreditState(false)');
    expect(source).toContain('waitCreditState(true)');
    expect(source).toContain('stage savings-goal-transfer-reload');
    expect(source).toContain('stage loan-create-reload');
    expect(source).toContain('stage lending-repayment-reload');
    expect(source).toContain('stage recurring-create-pause-reload');
    expect(source).toContain('stage planning-create-complete-reload');
    expect(source).toContain('stage attention-decisions-reload');
    expect(source).toContain('chooseOwnedDateOffset');
    expect(source).toContain("chooseOwnedDateOffset('Προγραμματισμένη ημερομηνία',4)");
    expect(source).toContain(".owned-date-popover[role=dialog]");
    expect(source).toContain("[role=gridcell][aria-selected=true]");
    expect(source).not.toContain("new Date(input.value+'T12:00:00Z')");
    expect(source).not.toContain("setByLabel('Προγραμματισμένη ημερομηνία',attentionDismissDue)");
    expect(source).toContain('Real Browser Attention Dismiss');
    expect(source).toContain("waitAttentionDecision(snoozedAttentionId,'snoozed')");
    expect(source).toContain('waitAttentionDecision(snoozedAttentionId,null)');
    expect(source).toContain("waitAttentionDecision(dismissedAttentionId,'dismissed')");
    expect(source).toContain('attention-decisions-persisted');
    expect(source).toContain('stage budget-create-reload');
    expect(source).toContain('stage rule-create-apply-reload');
    expect(source).toContain('readability preferences survive authenticated reload');
    expect(source).toContain('durable text-size ');
    expect(source).toContain('await chooseSize(oldTextSize);await chooseTheme(oldTheme)');
    expect(source).toContain('stage cards-lifecycle-reload');
    // The accepted inline debit-card editor uses an icon-only Save control. The
    // actual-browser flow must find it by accessible name, not visible text.
    expect(source).toContain("await clickAria('Αποθήκευση στοιχείων κάρτας')");
    expect(source).not.toContain("clickText('.app-card-details-inline button','Αποθήκευση στοιχείων')");
    expect(readFileSync('src/components/CardDetailsDialog.tsx','utf8')).toContain('aria-label="Αποθήκευση στοιχείων κάρτας"');
    expect(source).toContain("await waitCardState('Real Browser Lifecycle Card',true,true,'4242')");
    expect(source).toContain('new card details closed after final durable save');
    expect(source).toContain('card.last4===last4&&card.vaultRef===card.id');
    expect(source).toContain('Real Browser Lifecycle Card');
    expect(source).toContain("querySelector('button[aria-label=\\\"Αρχειοθέτηση κάρτας\\\"]')");
    expect(source).not.toContain("clickAria('Αρχειοθέτηση κάρτας Real Browser Lifecycle Card')");
    expect(source).not.toContain('aria-label=\\\"Αρχειοθέτηση κάρτας Real Browser Lifecycle Card\\\"');
    expect(source).toContain("waitCardState('Real Browser Lifecycle Card',false,false)");
    expect(source).toContain('stage taxonomy-icons-reload');
    expect(source).toContain('Real Browser Taxonomy');
    expect(source).toContain('Real Browser Target');
    expect(source).toContain('Real Browser Sub');
    expect(source).toContain('waitExpenseCategory');
    expect(source).toContain('waitIconChoice');
    expect(source).toContain("getAttribute('data-category-id')===id");
    expect(source).not.toContain('CSS.escape(id)');
    expect(source).toContain("iconChoice.startsWith('phosphor:')");
    expect(source).toContain('Phosphor catalog choices loaded');
    expect(source).toContain('Real Browser Scheduled');
    expect(source).toContain('waitBudgetAmount(777)');
    expect(source).toContain('Real Browser Rule Match');
    expect(source).toContain("waitApiEventCategory('Real Browser Rule Match','Rule Applied')");
    expect(source).toContain('stage provider-storage-create-bind-reload');
    expect(source).toContain("'verified provider catalog enables new provider'");
    expect(source).toContain("button instanceof HTMLButtonElement&&!button.disabled");
    expect(source).toContain("'new provider editor'");
    expect(source).toContain('Real Browser Provider');
    expect(source).toContain('real-browser-provider.svg');
    expect(source).toContain('provider-storage-persisted');
    expect(source).toContain("await sleep(240);await shot('provider-storage-persisted')");
    expect(source).toContain("resource=financial-providers");
    expect(source).toContain("/storage/v1/object/public/financial-provider-assets/providers/real-browser-provider/");
    expect(source).toContain('stage account-create-delete-reload');
    expect(source).toContain('waitRecurringStatus');
    expect(source).toContain('Real Browser Savings Transfer');
    expect(source).toContain('Real Browser Loan');
    expect(source).toContain('Real Browser Repayment');
    expect(source).toContain('Real Browser Recurring');
    expect(source).toContain('Real Browser Temp Cash');
    expect(source).toContain('stage data-management-backup-import');
    expect(source).toContain('Import boundary must disable unsafe history Undo.');
    expect(source).toContain('Import guide should expose JSON structure and irreversible contract.');
    expect(source).toContain('Backup & λήψη');
    expect(source).toContain('invalid import rejected in client preview before destructive confirmation');
    // Shared OperationFeedback maps error/warning to role=alert; success alone uses status.
    expect(readFileSync('src/components/OperationFeedback.tsx','utf8')).toContain("role={failure?'alert':'status'}");
    expect(source).toContain(".operation-feedback[data-feedback-tone=error][role=alert]");
    expect(source).toContain('data-management-invalid-import-preview-rejected');
    expect(source).toContain('Malformed import rejection must be visibly painted within the screenshot viewport.');
    expect(source).toContain("alert.scrollIntoView({block:'center',behavior:'instant'})");
    expect(source).not.toContain(".logic-note[role=status]')?.textContent||'').includes('Δεν έγινε εισαγωγή')");
    expect(source).toContain("importResponsesAfter===importResponsesBefore");
    expect(source).toContain('Malformed preview changed the canonical finance revision.');
    expect(source).toContain('Malformed preview exposed an actionable import confirmation.');
    expect(source).not.toContain('invalid import confirmation');
    expect(source).not.toContain("expectedInvalidImport=true");
    expect(source).toContain('Imported QA Cash');
    expect(source).toContain('change-history-title');
    expect(source).toContain("'history dialog visually settled after import'");
    expect(source).toContain("backdrop.getAnimations({subtree:true})");
    expect(source).toContain("Number(getComputedStyle(dialog).opacity)>=.995");
    expect(source).toContain("Number(getComputedStyle(backdrop).opacity)>=.995");
    const settledAt=source.indexOf("'history dialog visually settled after import'");
    const screenshotAt=source.indexOf("await shot('data-management-import-history-persisted')");
    expect(settledAt).toBeGreaterThan(0);
    expect(screenshotAt).toBeGreaterThan(settledAt);
    expect(source).toContain('Durable modern undo is unavailable after reload.');
    expect(source).toContain('Durable legacy undo is unavailable after reload.');
    expect(source).toContain('actual browser auth + modern/legacy/quick-intents/credit/savings/loans/lending/recurring/planning/attention/budgets/rules/cards/taxonomy/icons/providers/accounts/data-management persistence across hard reload');
  });
});
