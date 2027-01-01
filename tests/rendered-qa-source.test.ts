import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const coordinator = readFileSync('scripts/run-rendered-qa.mjs', 'utf8');
const hardening = readFileSync('scripts/ui-ux-hardening-qa.mjs', 'utf8');
const mobileAppShell = readFileSync('src/styles/mobile-app-shell.css', 'utf8');
const recovered = readFileSync('scripts/recovered-surface-qa.mjs', 'utf8');
const completionFunctional = readFileSync('scripts/completion-functional-crud-qa.mjs', 'utf8');
const largeData = readFileSync('scripts/large-data-boundaries-qa.mjs', 'utf8');
const notFoundAccessibility = readFileSync('scripts/not-found-accessibility-qa.mjs', 'utf8');
const cardVaultRuntime = readFileSync('scripts/card-vault-runtime-qa.mjs', 'utf8');
const desktopHostVisual = readFileSync('scripts/desktop-host-visual-qa.mjs', 'utf8');
const frontendQa = readFileSync('scripts/frontend-qa.mjs', 'utf8');
const planningQa = readFileSync('scripts/planning-forecast-qa.mjs', 'utf8');
const primitivesQa = readFileSync('scripts/primitives-adoption-qa.mjs', 'utf8');
const receiptQa = readFileSync('scripts/receipt-local-ocr-qa.mjs', 'utf8');
const settingsTabsQa = readFileSync('scripts/settings-tabs-qa.mjs', 'utf8');
const confirmDialogCss = readFileSync('src/styles/confirm-dialog.css', 'utf8');
const moneyEditDialogCss = readFileSync('src/styles/money-edit-dialog.css', 'utf8');
const receiptInboxCss = readFileSync('src/styles/receipt-inbox.css', 'utf8');
const qaWorkspace = readFileSync('src/qa.tsx', 'utf8');
const qaRunner = readFileSync('scripts/qa-script-runner.mjs', 'utf8');
const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const packageScripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
const finalVisualWorkflow = readFileSync('.github/workflows/final-visual-qa.yml', 'utf8');
const finalScreenshots = readFileSync('scripts/final-screenshots-qa.mjs', 'utf8');
const refreshRouteQa = readFileSync('scripts/refresh-route-qa.mjs', 'utf8');
const sessionRuntimeQa = readFileSync('scripts/session-runtime-qa.mjs', 'utf8');
const qaHtml = readFileSync('qa.html', 'utf8');

describe('rendered browser QA reliability contract', () => {
  it('binds routine and final evidence to the actual checkout, PR head/base and image bytes',()=>{
    const store=readFileSync('scripts/visual-evidence-store.mjs','utf8');
    expect(store).toContain('source.pullRequestHead=pr.head.sha;source.pullRequestBase=pr.base.sha');
    expect(store).toContain("checksums[output]=createHash('sha256').update(readFileSync(target)).digest('hex')");
    expect(finalScreenshots).toContain('source:context.source,baseUrl,count:screenshots.length,screenshots');
    expect(finalScreenshots).toContain('fixture:{path:evidence.fixturePath,query:evidence.fixtureQuery}');
    expect(finalScreenshots).toContain('privacyControls:evidence.privacyControls');
    expect(finalScreenshots).toContain("if(initialPrivacy==='false')");
    expect(finalScreenshots).toContain('.dashboard-approved .privacy-toggle[aria-pressed="false"]');
    expect(finalScreenshots).toContain('Dashboard synthetic amounts explicitly revealed');
    expect(finalScreenshots).toContain('Dashboard deferred charts');
    expect(finalScreenshots).toContain('Dashboard painted charts');
    expect(finalScreenshots).toContain('Dashboard mobile collapsed analytics and summary');
    expect(finalScreenshots).toContain("const {qaFinanceData}=await import('/src/qaFixture.ts')");
    expect(finalScreenshots).toContain('data import confirmation with synthetic preview counts');
    expect(finalScreenshots).toContain('data import confirmation close and preview cleanup');
    expect(finalScreenshots).toContain('await settleCapture(surface,state,mode)');
    expect(finalScreenshots).toContain('finite entrance motion settled before final capture');
    expect(finalScreenshots).toContain('visible synthetic rows fully painted');
    expect(finalScreenshots).toContain("requiresStaticTableCapture(page,'page',item.mode)");
    expect(finalScreenshots).toContain("name:'prefers-reduced-motion',value:'reduce'");
    expect(finalScreenshots).toContain("if(staticTable||staticDashboard)await c.send('Emulation.setEmulatedMedia',{features:[]})");
    expect(finalScreenshots).toContain("const staticDashboard=page==='dashboard'&&item.width>680");
    expect(finalScreenshots).toContain('await captureSettledDashboardFullDocument(c,width,height)');
    expect(finalScreenshots).toContain('Final Dashboard PNG has missing capture preparation proof');
    expect(finalScreenshots).toContain('await c.call(assertRowsInPng.toString(),[surface,shot.data])');
    expect(finalScreenshots).toContain('rowPixelProof.count<2||rowPixelProof.failures.length');
    expect(finalScreenshots).toContain('motionPreference:evidence.motionPreference,dashboardCapturePreparation,dashboardChartPixels,rowPixelProof');
    expect(finalScreenshots).toContain('Final PNG has missing synthetic table row text');
    expect(finalScreenshots).toContain('await assertCaptureContrast(surface,state,mode)');
    expect(finalScreenshots).toContain('pair.ratio<pair.required');
    expect(finalScreenshots).not.toContain("new File(['{}']");
    expect(finalScreenshots).toContain("sha256:createHash('sha256').update(bytes).digest('hex')");
  });
  it('preflights primary Chromium through an isolated fixed headless CDP endpoint with diagnostics', () => {
    expect(coordinator).toContain("'--headless=new'");
    expect(coordinator).toContain('const port=9300+attempt');
    expect(coordinator).toContain('`--remote-debugging-port=${port}`');
    expect(coordinator).toContain("'--remote-debugging-address=127.0.0.1'");
    expect(coordinator).not.toContain('DevToolsActivePort');
    expect(coordinator).toContain('trimDiagnostics');
    expect(coordinator).toContain('Primary Chromium preflight passed');
    expect(coordinator).toContain('const startupDeadline=Date.now()+40_000');
    expect(coordinator).toContain('while(Date.now()<startupDeadline)');
    expect(coordinator).toContain("DBUS_SESSION_BUS_ADDRESS:''");
    expect(coordinator).toContain('`/tmp/myfinhub-primary-browser-preflight-${process.pid}-${attempt}`');
  });

  it('isolates sibling remediation browser launches and honors the configured executable (#655 FP-089)',()=>{
    const helper=readFileSync('scripts/remediation-browser-bootstrap.mjs','utf8');
    for(const [label,file] of [
      ...['loans','lending','cards','credit-stack'].map(label=>[label,label+'-remediation-qa.mjs']),
      ['shell-dashboard-hierarchy','shell-dashboard-hierarchy-qa.mjs'],
      ['account-metadata','account-metadata-qa.mjs'],
    ]){
      const suite=readFileSync('scripts/'+file,'utf8');
      expect(suite).toContain("await startRemediationBrowser('"+label+"')");
      expect(suite).not.toMatch(/const port=\d+|--user-data-dir=\/tmp/);
      expect(suite).toContain("child.kill('SIGTERM')");
    }
    expect(helper).toContain('MYFINHUB_QA_PRIMARY_BROWSER');
    expect(helper).toContain('MYFINHUB_QA_FALLBACK_BROWSER');
    expect(helper).toContain("listener.listen(0,'127.0.0.1'");
    expect(helper).toContain('mkdtempSync(join(tmpdir()');
    expect(helper).toContain("'--disable-dev-shm-usage'");
    expect(helper).toContain("child.stderr?.on('data'");
    expect(helper).toContain('child.signalCode!==null');
    expect(helper).toContain("child.once('close'");
  });

  it('retries only recognized bootstrap failures on primary before any fallback', () => {
    expect(coordinator).toContain('isBrowserBootstrapFailure(result.output)');
    expect(coordinator).toContain('retrying once with primary Chromium');
    expect(coordinator).toContain('FALLBACK ACTIVATED');
    expect(coordinator).toContain('127\\.0\\.0\\.1:\\d+');
    expect(coordinator).toMatch(/process\.env\.MYFINHUB_QA_REQUIRE_PRIMARY\s*===\s*'1'/);
  });

  it('keeps the shared primitive adoption suite in the rendered merge gate',()=>{
    expect(coordinator).toContain("scripts/primitives-adoption-qa.mjs");
    expect(coordinator).toContain("scripts/desktop-backup-rendered-qa.mjs");
    expect(coordinator).toContain("'scripts/completion-functional-crud-qa.mjs',\n  'scripts/large-data-boundaries-qa.mjs'");
    expect(coordinator).toContain("/tmp/myfinhub-primitives-adoption-qa-chrome");
  });

  it('waits for the committed URL and mounted React root before rendered assertions',()=>{
    expect(hardening).toContain('location.href===target');
    expect(hardening).toContain("document.readyState!=='loading'");
    expect(hardening).toContain("Boolean(document.querySelector('#root>*'))");
    expect(qaHtml).toContain("document.querySelector('#root>*')");
    expect(qaHtml).toContain('QA React surface did not mount before document readiness.');
  });

  it('enforces primary Chromium in pull-request CI', () => {
    expect(ci).toContain('export MYFINHUB_QA_REQUIRE_PRIMARY=1');
    expect(ci).toContain('${MYFINHUB_QA_REQUIRE_PRIMARY:-0}');
  });

  it('builds and synchronizes OCR assets before starting the active rendered QA Vite servers',()=>{
    const checkIndex=ci.indexOf('- run: npm run check\n');
    const viteIndex=ci.indexOf('- name: Rendered frontend QA');
    expect(checkIndex).toBeGreaterThan(-1);
    expect(viteIndex).toBeGreaterThan(checkIndex);
    expect(packageScripts.check).toContain('npm run build');
    expect(packageScripts.prebuild).toBe('node scripts/desktop-dist-provenance.mjs --invalidate && node scripts/source-quality-preflight.mjs && node scripts/sync-ocr-assets.mjs');
    expect(packageScripts['predev:web']).toBe('node scripts/sync-ocr-assets.mjs');
    expect(ci).toContain('npm run dev:web > /tmp/rheomiq-vite.log');
    expect(finalVisualWorkflow).toContain('npm run dev:web > /tmp/myfinhub-final-visual-vite.log');
  });

  it('keeps final screenshot capture opt-in and fail-closed without the retired branch-only audit triggers',()=>{
    const captureIndex=finalVisualWorkflow.indexOf('- name: Capture complete final visual set');
    const uploadIndex=finalVisualWorkflow.indexOf('- name: Upload complete immutable visual evidence');
    expect(captureIndex).toBeGreaterThan(-1);
    expect(uploadIndex).toBeGreaterThan(captureIndex);
    const captureBlock=finalVisualWorkflow.slice(captureIndex,uploadIndex);
    expect(captureBlock).toContain('export MYFINHUB_FINAL_SCREENSHOTS=1');
    expect(captureBlock).toContain('npm run qa:final-screenshots');
    expect(finalScreenshots).toContain("process.env.MYFINHUB_FINAL_SCREENSHOTS!=='1'");
    expect(finalScreenshots).toContain('Final screenshot capture requires MYFINHUB_FINAL_SCREENSHOTS=1.');
    expect(existsSync('.audit/run-final-visual-review')).toBe(false);
    expect(existsSync('.audit/run-rendered-review')).toBe(false);
    expect(existsSync('.github/workflows/audit-rendered-review.yml')).toBe(false);
  });
  it('requires exactly 216 read-only final screenshots as opt-in CI artifacts, not a git commit',()=>{
    expect(finalVisualWorkflow).toContain('workflow_call:');
    expect(finalVisualWorkflow).not.toContain('workflow_dispatch:');
    expect(finalVisualWorkflow).toContain('permissions:\n  contents: read');
    expect(finalVisualWorkflow).toContain('MYFINHUB_FINAL_SCREENSHOTS=1');
    expect(finalVisualWorkflow).toContain('npm run qa:final-screenshots');
    expect(finalVisualWorkflow).toContain('if [ "$COUNT" -ne 216 ]');
    expect(finalVisualWorkflow).toContain('actions/upload-artifact@');
    expect(finalVisualWorkflow).not.toContain('git push');
    expect(finalVisualWorkflow).not.toContain('contents: write');
    expect(ci).toContain('uses: ./.github/workflows/final-visual-qa.yml');
    expect(ci).toContain("contains(github.event.pull_request.labels.*.name, 'final-visual-qa')");
    expect(finalVisualWorkflow).not.toContain("- '.audit/run-final-visual-review'");
  });
  it('records the in-place refresh transition atomically before the transient skeleton can disappear',()=>{
    expect(refreshRouteQa).toContain("const key='__MYFINHUB_REFRESH_ROUTE_QA__'");
    expect(refreshRouteQa).toContain('const observer=new MutationObserver(sample)');
    expect(refreshRouteQa).toContain("snapshot.skeletonPage==='reports'");
    expect(refreshRouteQa).toContain("snapshot.refreshDisabled");
    expect(refreshRouteQa).toContain("globalThis.__MYFINHUB_REFRESH_ROUTE_QA__?.record?.observed");
    expect(refreshRouteQa).toContain("observer?.disconnect?.()");
    expect(refreshRouteQa).not.toContain("await waitFor(\"function(){return Boolean(document.querySelector('.page-skeleton[role=\\\"status\\\"][aria-label=\\\"Ανανέωση δεδομένων\\\"]'))}\",'in-place PageSkeleton')");
  });
  it('executes each session-runtime browser probe in one CDP evaluation context',()=>{
    expect(sessionRuntimeQa).toContain("const expression=`(${fn})(...${JSON.stringify(args)})`");
    expect(sessionRuntimeQa).toContain("this.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})");
    expect(sessionRuntimeQa).not.toContain("expression:'globalThis'");
    expect(sessionRuntimeQa).not.toContain("Runtime.callFunctionOn");
    expect(sessionRuntimeQa).toContain("rheomiq:mfa-required");
    expect(sessionRuntimeQa).toContain("rheomiq:auth-expired");
  });
  it('keeps ledger and obligation probes atomic and limits context-loss handling to document readiness',()=>{
    for(const path of ['scripts/ledger-foundations-qa.mjs','scripts/obligation-lifecycle-qa.mjs']){
      const qa=readFileSync(path,'utf8');
      expect(qa).toContain("const expression=`(${fn})(...${JSON.stringify(args)})`");
      expect(qa).toContain("this.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})");
      expect(qa).not.toContain('Runtime.callFunctionOn');
      expect(qa).toContain('const waitForDocument=async');
      expect(qa).toContain("if(!['Cannot find context with specified id','Execution context was destroyed.','Execution context was destroyed'].includes(error?.message))throw error");
      expect(qa).toContain("document.readyState==='complete'");
      expect(qa).toContain('const waitFor=async(fn,label,args=[])=>{for(let i=0;');
    }
  });
  it('checks one confirmed split edit on the actual ledger after an independent render barrier',()=>{
    const qa=readFileSync('scripts/ledger-foundations-qa.mjs','utf8');
    const edit=qa.slice(qa.indexOf("const originalSplitId=split.id"),qa.indexOf("console.log('Ledger QA: delete and undo split atomically')"));
    expect(edit).toContain('zero split part never attempts or commits a finance write');
    expect(edit).toContain('await draftWrites()===splitAttemptsBefore+1&&await financeWrites()===splitWritesBefore+1');
    expect(edit).toContain('requestAnimationFrame(()=>requestAnimationFrame(');
    expect(edit).toContain("splitState('.transactions-approved-table tbody tr[data-transaction-kind=split]')");
    expect(edit).toContain('split.id===originalSplitId&&split.idCount===1&&split.count===originalSplitCount');
    expect(edit).toContain("split.amount.includes('90,00')&&split.amount.includes('−')&&!split.expanded&&split.parts===0");
    expect(edit).toContain("assert(settledSplit,'saved split amount follows edited parts and returns compact')");
    expect(edit).toContain('ledger-split-edit-failure.png');
    expect(edit.indexOf('requestAnimationFrame')).toBeLessThan(edit.indexOf('const settledSplit='));
    expect(edit).not.toContain('waitFor("function(){return document.querySelector');
  });
  it('keeps final desktop detail refinements on their existing component owners with actual geometry guards',()=>{
    const read=(path:string)=>readFileSync(path,'utf8');
    const profile=read('src/components/AccountSecuritySettings.css');
    expect(profile).toContain('repeat(auto-fit,minmax(min(100%,520px),1fr))');
    expect(profile).toContain('repeat(auto-fit,minmax(min(100%,260px),1fr))');
    const settings=read('scripts/settings-tabs-qa.mjs');
    expect(settings).toContain('independent profile panels reflow with contained controls');
    expect(settings).toContain('[[2560,1080],[3840,2160]]');
    const recurring=read('src/pages/RecurringCompletion.css');
    expect(read('src/styles/recurring-operations-workspace.css')).not.toContain('.inactive-recurring-list>article>div:first-child{display:grid');
    expect(recurring).toContain('.recurring-paid-history>article{grid-template-columns:minmax(0,1fr) auto;gap:6px 12px;overflow-wrap:anywhere}');
    expect(recurring).toContain('.recurring-paid-history>article>span{grid-column:1/-1}');
    expect(read('src/styles/row-action-controls.css')).toContain('.row-actions{display:flex;justify-content:flex-end;gap:5px}');
    expect(recurring).toContain('.recurring-cycle-overview .filter-label>span{color:var(--text-secondary)}');
    expect(profile).toContain('gap:10px 12px;align-items:start');
    expect(settings).toContain('layout.passwordAligned');
    expect(read('scripts/recurring-remediation-qa.mjs')).toContain('history month label retains 4.5:1 text contrast');
    expect(read('scripts/recurring-remediation-qa.mjs')).toContain('paid history logo, amount, cycle status and actions have non-overlapping lanes');
    expect(read('scripts/recurring-remediation-qa.mjs')).toContain('function inspectRecurringHistoryLayout(){');
    expect(read('scripts/recurring-remediation-qa.mjs')).toContain('c.call(inspectRecurringHistoryLayout.toString())');
    expect(read('src/components/FinancialProviderManagementSettings.tsx')).toContain('<BankBrandMark id={provider.id} name={provider.displayName} surfaceTone="light"/>');
    expect(read('scripts/recurring-remediation-qa.mjs')).toContain('.filter-label>span:first-child');
    expect(read('scripts/recurring-remediation-qa.mjs')).toContain("captionText==='Μήνας πληρωμής'");
    expect(read('scripts/provider-brand-management-qa.mjs')).toContain("new URL(mark.url).pathname==='/storage/v1/object/public/financial-provider-assets/providers/revolut/revolut-logo-light.svg'");
    const split=read('src/components/TransactionSplitDetails.tsx');
    expect(split).toContain('renderRow(disclosure,details)');
    expect(split).toContain('aria-controls={open?contentId:undefined}');
    expect(read('src/components/SharedPurchaseDetails.tsx')).toContain('aria-controls={open?id:undefined}');
    expect(read('scripts/transactions-scanability-qa.mjs')).toContain('disclosure reference matches mounted detail');
    expect(read('src/pages/TransactionsPage.tsx')).toContain('<tr className="transaction-split-expanded-row"><td colSpan={8}>{details}</td></tr>');
    const splitQa=read('scripts/transactions-scanability-qa.mjs');
    expect(splitQa).toContain("!expansion.hasAttribute('data-transaction-id')");
    expect(splitQa).toContain('expanded desktop split uses the full ledger row with readable labels and amounts');
    expect(splitQa).toContain("shotElement('transactions-large-split-desktop-details'");
    expect(splitQa).toContain("waitFor(expandedSplitPainted.toString(),'fully painted expanded split '");
    expect(splitQa).toContain("await shot('transactions-large-split-'+label+'-viewport')");
    expect(splitQa).toContain("capture-only settlement preserves exact split geometry and values");
    expect(splitQa).toContain("await c.call(releaseTransactionCapture.toString())");
    expect(splitQa).toContain("[[2560,1080],[3840,2160]]");
    expect(read('scripts/ledger-foundations-qa.mjs')).toContain("document.getElementById(toggle?.getAttribute('aria-controls')||'')");
  });
  it('parallelizes independent rendered suites while serializing shared fixed CDP ports',()=>{
    expect(coordinator).toContain("MYFINHUB_QA_PARALLELISM||3");
    expect(coordinator).toContain('const activePorts=new Set()');
    expect(coordinator).toContain('await acquirePort(port)');
    expect(coordinator).toContain('releasePort(port)');
    expect(coordinator).toContain('Promise.all(Array.from({length:Math.min(parallelism,parallelScripts.length)}');
    expect(coordinator).toContain('for(const item of isolatedScripts)await runAndCollect(item)');
    expect(coordinator).toContain('await runAndCollect(parallelScripts[index])');
    expect(coordinator).toContain('failures.push({path:item.path,detail})');
    expect(coordinator).toContain('if(failures.length)throw new Error');
    expect(coordinator).toContain("source.match(/\\bport\\s*=\\s*(\\d+)/)");
    const tooltipCss=readFileSync('src/styles/ui-hardening-foundations.css','utf8');
    const dialogQa=readFileSync('scripts/completion-dialog-geometry-qa.mjs','utf8');
    expect(tooltipCss).toContain('.app-tooltip-bubble:not([data-positioned]){left:auto!important;right:0;top:0!important}');
    expect(dialogQa).toContain('horizontalDetails');
    expect(dialogQa).toContain('More opens without horizontal scroll');
  });

  it('waits for the lazy-resource error boundary to receive focus before checking redacted copy',()=>{
    expect(recovered).toContain("'lazy resource error focus'");
    expect(recovered).toContain('document.activeElement===error');
    expect(recovered).toContain("'lazy resource failure is redacted'");
    expect(recovered).not.toContain("'lazy resource failure is redacted and focusable'");
  });
  it('keeps focused 404 accessibility verification in the rendered gate',()=>{
    expect(coordinator).toContain("scripts/not-found-accessibility-qa.mjs");
    expect(coordinator).toContain("/tmp/myfinhub-not-found-accessibility-qa-chrome");
    expect(notFoundAccessibility).toContain("import('/src/lib/theme.ts')");
    expect(notFoundAccessibility).toContain("mod.applyThemePreference(pref)");
    expect(notFoundAccessibility).toContain("darkTheme.canvas!==lightTheme.canvas");
    expect(notFoundAccessibility).not.toContain("document.documentElement.dataset.theme='dark'");
  });

  it('keeps real Desktop lock, update and startup-recovery surfaces in focused rendered evidence',()=>{
    expect(coordinator).toContain("scripts/desktop-host-visual-qa.mjs");
    expect(coordinator).toContain("surface:'desktop-host'");
    expect(qaHtml).toContain("params.get('screen')==='desktop-lock'");
    expect(qaHtml).toContain("params.get('desktop-update')");
    expect(qaWorkspace).toContain("screen==='desktop-lock'");
    expect(desktopHostVisual).toContain("/desktop/setup.html");
    expect(desktopHostVisual).toContain('desktop-app-lock-invalid-pin-1440x930');
    expect(desktopHostVisual).toContain("applyThemePreference('dark')");
    expect(desktopHostVisual).toContain('darkTheme.tokenMatchesCard');
    expect(desktopHostVisual).toContain('darkTheme.contrast>=4.5');
    expect(desktopHostVisual).not.toContain("document.documentElement.dataset.theme='dark'");
    expect(desktopHostVisual).toContain('desktop-update-downloading-1100x760');
    expect(desktopHostVisual).toContain('desktop-startup-recovery-min-620x650');
    expect(desktopHostVisual).toContain('BACKEND_STARTUP_TIMEOUT');
    expect(desktopHostVisual).toContain('desktop-update-up-to-date-1440x930');
    expect(hardening).toContain('desktop-persistence-saving');
    expect(hardening).toContain('desktop-refresh-hover-tooltip');
    expect(hardening).toContain("matches(':active')");
    expect(hardening).toContain('desktop-date-popover-open');
    expect(hardening).toContain('desktop-dialog-${page}');
    expect(hardening).toContain('desktop-validation-bank');
    expect(qaWorkspace).toContain("params.get('state')==='minimal'");
    expect(qaWorkspace).toContain('retainedCardIds.has(event.cardId)');
    expect(qaWorkspace).toContain('retainedStatementIds.has(event.statementId)');
    expect(qaWorkspace).toContain('onePerKind.slice(0,8)');
    expect(hardening).toContain("state:'minimal',shot:true");
    expect(hardening).toContain("state:'empty',shot:true");
    expect(hardening).toContain("state:'extreme',shot:true");
    expect(mobileAppShell).toContain('.mobile-brand .brand-mark-copy{display:none}');
    expect(hardening).toContain("document.querySelector('.mobile-brand .brand-mark')");
    expect(hardening).toContain('mobile header brand/action collision');
    expect(hardening).toContain('desktop-dialog-${page}-opening');
    expect(hardening).toContain('desktop-dialog-${page}-settled');
    expect(completionFunctional).toContain('confirm-transaction-delete');
    expect(completionFunctional).toContain('confirm-savings-goal-delete');
    expect(completionFunctional).toContain('confirm-self-loan-forgiveness');
    expect(completionFunctional).toContain('confirm-card-permanent-delete');
    expect(completionFunctional).toContain('confirm-account-delete');
    expect(planningQa).toContain('confirm-planning-skip');
    expect(planningQa).toContain('confirm-planning-cancel');
    expect(primitivesQa).toContain('confirm-quick-entry-discard');
    expect(primitivesQa).toContain('dialog-money-edit-validation-mobile');
    expect(primitivesQa).toContain('confirm-credit-event-delete-mobile');
    expect(frontendQa).toContain('confirm-credit-card-total-delete');
    expect(receiptQa).toContain('confirm-receipt-delete');
    expect(settingsTabsQa).toContain('settings-device-revoke-confirm-desktop');
    expect(settingsTabsQa).toContain('settings-device-revoke-busy-desktop');
    expect(settingsTabsQa).toContain('settings-device-revoke-failure-desktop');
    expect(qaHtml).toContain("QA_DEVICE_REVOKE_UNAVAILABLE");
    expect(settingsTabsQa).toContain('settings-json-import-confirm-desktop');
    expect(frontendQa).toContain('confirm-persistence-recovery-mobile');
    expect(qaWorkspace).toContain('title="Φόρτωση τελευταίας αποθηκευμένης έκδοσης;"');
    expect(qaWorkspace).toContain('onRecover={()=>setRecoverOpen(true)}');
    expect(confirmDialogCss).toContain('.quick-modal.app-confirm-dialog{width:min(520px,100%);background:var(--surface)!important');
    expect(moneyEditDialogCss).toContain('.quick-modal.app-money-edit-dialog{background:var(--surface)!important');
    expect(receiptInboxCss).toContain('.receipt-inbox-backdrop + .modal-backdrop{z-index:140}');
    expect(receiptQa).toContain('receipt delete confirmation renders above Receipt Inbox');
    expect(primitivesQa).toContain('dialog surface is not opaque');
    expect(settingsTabsQa).toContain("scrollIntoView({block:'center',inline:'nearest'})");
    expect(settingsTabsQa).toContain("screenshotCurrentViewport('settings-device-revoke-failure-desktop')");
  });

  it('keeps mutating validation failures in the rendered merge gate',()=>{
    expect(coordinator).toContain("scripts/mutation-validation-qa.mjs");
    expect(coordinator).toContain("key:'mutation-validation'");
    expect(coordinator).toContain("surface:'validation-errors'");
    expect(coordinator).toContain("/tmp/myfinhub-mutation-validation-qa-chrome");
  });

  it('runs every rendered module through an explicit completion wrapper with bounded child cleanup',()=>{
    expect(coordinator).toContain("['scripts/qa-script-runner.mjs',path]");
    const guard=readFileSync('scripts/qa-child-process-guard.mjs','utf8');
    expect(guard).toContain('ChildProcess.prototype.kill');
    expect(guard).toContain("originalKill.call(child,'SIGKILL')");
    expect(guard).toContain('child.unref()');
    expect(guard).toContain('drainGuardedChildren');
    expect(qaRunner).toContain('await import(pathToFileURL(resolve(target)).href)');
    expect(qaRunner).toContain('await drainGuardedChildren()');
    expect(qaRunner).toContain('process.exit(code)');
  });

  it('keeps server-vault save/reveal/update/reload/delete in rendered QA',()=>{
    expect(coordinator).toContain("scripts/card-vault-runtime-qa.mjs");
    expect(cardVaultRuntime).toContain('Card Vault runtime QA: incomplete expiry stays local');
    expect(cardVaultRuntime).toContain('incomplete expiry must not reach PUT');
    expect(cardVaultRuntime).toContain('.app-card-details-inline');
    expect(cardVaultRuntime).toContain("url.searchParams.set('card-vault','ready')");
    expect(qaWorkspace).toContain("params.get('card-vault')==='ready'");
    expect(qaWorkspace).toContain("vaultRef:'qa-debit-card'");
    expect(cardVaultRuntime).toContain("const giveUpTimer=setTimeout(finish,3500)");
    expect(cardVaultRuntime).toContain('Card Vault runtime QA profile cleanup deferred');
    expect(cardVaultRuntime).toContain('Page.addScriptToEvaluateOnNewDocument');
    expect(cardVaultRuntime).toContain('hard reload re-reveals server secret');
    expect(cardVaultRuntime).toContain("deleteCardSecret('qa-debit-card')");
    expect(cardVaultRuntime).toContain("calls.some(call=>call.method==='DELETE')");
    expect(cardVaultRuntime).toContain('start uncertain save with real editor keyboard focus');
    expect(cardVaultRuntime).toContain('retained unverified editor restores reachable keyboard focus');
    expect(cardVaultRuntime).toContain('close unverified vault editor before stale scope proof and restore original pencil');
    expect(cardVaultRuntime).toContain('Escape after uncertain receipt must not replay vault PUT');
  });

  it('forces final isolated Chromium suites to finish teardown instead of hanging CI after assertions pass',()=>{
    expect(largeData).toContain('async function stopBrowser(process)');
    expect(largeData).toContain('await stopBrowser(child)');
    expect(notFoundAccessibility).toContain('async function stopBrowser(process)');
    expect(notFoundAccessibility).toContain('await stopBrowser(child)');
    expect(largeData).toContain("process.kill('SIGKILL')");
    expect(notFoundAccessibility).toContain("process.kill('SIGKILL')");
  });

  it('keeps the complete Cards create/archive/restore/delete lifecycle in rendered functional QA',()=>{
    expect(completionFunctional).toContain('Completion functional QA: Cards create, archive, restore and permanent delete');
    expect(completionFunctional).toContain('__myfinhubCardLifecycleOriginalFetch');
    expect(completionFunctional).toContain("url.pathname==='/api/card-secrets'&&method==='PUT'");
    expect(completionFunctional).toContain('QA Audit Lifecycle Card');
    expect(completionFunctional).toContain('archiveLifecycleCard');
    expect(completionFunctional).toContain('Επαναφορά');
    expect(completionFunctional).toContain('Οριστική διαγραφή');
    // Keep actual UI success semantics in sync with the Cards lifecycle QA:
    // metadata disappearance alone does not prove completed secure-vault cleanup.
    const cardsPage=readFileSync('src/pages/CardsPage.tsx','utf8');
    expect(cardsPage).toContain('διαγράφηκε και ο καθαρισμός του ασφαλούς vault ολοκληρώθηκε');
    expect(completionFunctional).toContain("status.includes('διαγράφηκε και ο καθαρισμός του ασφαλούς vault ολοκληρώθηκε')");
    expect(completionFunctional).toContain("status.includes('QA Audit Lifecycle Card')");
    expect(completionFunctional).toContain("!document.querySelector('[role=alertdialog]')");
    expect(completionFunctional).not.toContain("document.body.textContent.includes('διαγράφηκε οριστικά')");
  });

});
