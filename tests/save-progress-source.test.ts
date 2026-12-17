import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {describe,expect,it} from 'vitest';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
describe('top-edge save feedback ownership',()=>{
  it('uses durable finance queue receipts and guards against queued-race false saved states',()=>{
    const finance=read('src/hooks/useFinance.ts');
    expect(finance).toContain("setCurrentSaveState('saving')");
    const settled=finance.slice(finance.indexOf('void idle.then(()=>{'),finance.indexOf('return receipt;'));
    expect(settled).toContain('if(scope!==authScopeEpoch()||coordinator.hasWork())return;');
    expect(settled.indexOf('if(scope!==authScopeEpoch()||coordinator.hasWork())return;')).toBeLessThan(settled.indexOf('setSavePending(false)'));
    expect(finance).toContain('setSavePending(false)');
    expect(finance).toContain('setSaveReceiptCount(count=>count+1)');
    expect(finance).toContain('historyMatchesRevision(res.history,res.revision)');
    expect(finance).toContain("setCurrentSaveState('conflict')");
    expect(finance).toContain("setCurrentSaveState('error')");
  });
  it('has one top-edge indicator and no redundant normal success/saving toast or sidebar copy',()=>{
    const shell=read('src/components/AppShell.tsx');
    const notice=read('src/components/PersistenceNotice.tsx');
    const bar=read('src/components/SaveProgressBar.tsx');
    const css=read('src/styles/save-progress-bar.css');
    expect(shell).toContain('<SaveProgressBar saveState={saveState} savePending={savePending} saveReceiptCount={saveReceiptCount} reducedMotion={reduce}/>');
    expect(shell).not.toContain("?'Αποθηκεύτηκε'");
    const app=read('src/App.tsx');
    expect(app).toContain("const PersistenceNotice = namedLazy(() => import('./components/PersistenceNotice')");
    expect(app).toContain("finance.saveState==='error'||finance.saveState==='conflict'||pendingCleanup.length>0");
    expect(notice).not.toContain('persistence-toast saving');
    expect(notice).not.toContain('Αποθηκεύτηκε');
    const frontend=read('scripts/frontend-qa.mjs');
    expect(frontend).toContain('conflict recovery without duplicate Saved toast');
    expect(frontend).not.toContain('persistence-notice.saved');
    expect(notice).toContain('Φόρτωση τελευταίας έκδοσης');
    expect(bar).toContain('role="progressbar"');
    expect(bar).toContain('confirmedReceipts=saveReceiptCount+requests.completion');
    expect(bar).toContain('transitionSaveProgress(previous,status,newlyConfirmed)');
    expect(bar).toContain('aria-valuenow={phase===\'success\'?100:undefined}');
    expect(css).toContain('position:fixed;inset:0 0 auto');
    expect(css).toContain('prefers-reduced-motion:reduce');
    const hierarchy=read('scripts/shell-dashboard-hierarchy-qa.mjs');
    expect(hierarchy).toContain('save error remains explicit, red and recoverable');
    expect(hierarchy).toContain('save conflict remains explicit, red and recoverable');
    expect(hierarchy).toContain("document.querySelector('[data-save-progress=error]')");
    expect(hierarchy).not.toContain('.file-panel[data-save-state="error"]');
    expect(hierarchy).not.toContain('.file-panel[data-save-state="conflict"]');

  });
  it('includes real sequential-finance browser probes for pending, success, error, conflict and rapid save sequences',()=>{
    const qa=read('scripts/save-progress-qa.mjs');
    const browserLaunch=read('scripts/qa-browser-cdp-startup.mjs');
    const savings=read('scripts/savings-remediation-qa.mjs');
    expect(browserLaunch).toContain('attempt<=2');
    expect(browserLaunch).toContain('firstPort+attempt-1');
    expect(browserLaunch).toContain('await stopChild(child)');
    expect(browserLaunch).toContain('cleanupProfile(profile)');
    expect(browserLaunch).toContain("'--disable-dev-shm-usage'");
    expect(qa).toContain('launchQaBrowser({binary:chrome,firstPort:9287');
    expect(savings).toContain('launchQaBrowser({binary:chrome,firstPort:9294');
    expect(qa).not.toContain("const child=spawn(chrome");
    expect(savings).not.toContain("const child=spawn(chrome");
    for(const [path,port] of [['scripts/ui-ux-hardening-qa.mjs',9229],['scripts/theme-system-qa.mjs',9249]] as const){
      const script=read(path);
      expect(script).toContain('launchQaBrowser({binary:chrome,firstPort:'+port);
      expect(script).toContain('await browserSession?.stop()');
      expect(script).not.toContain('const child=spawn(chrome');
      expect(()=>execFileSync(process.execPath,['--check',path],{stdio:'pipe'})).not.toThrow();
    }
    const fixtures=read('src/qa.tsx');
    const runner=read('scripts/run-rendered-qa.mjs');
    expect(()=>execFileSync(process.execPath,['--check','scripts/save-progress-qa.mjs'],{stdio:'pipe'})).not.toThrow();
    expect(qa).toContain("if(name.endsWith('-dark'))");
    expect(qa).toContain("mod.applyThemePreference('dark')");
    expect(qa).toContain("theme.colorScheme==='dark'&&theme.canvas===theme.expected");
    expect(qa).toContain("theme.background.startsWith('linear-gradient(')");
    const noticeCss=read('src/styles/frontend-audit-remediation.css');
    expect(noticeCss).toContain('.persistence-notice small{color:inherit;font-size:var(--ux-small-size)}');
    expect(noticeCss).not.toContain('.persistence-notice small{color:var(--muted)');
    expect(noticeCss).toContain('align-items:flex-start;flex-direction:column');
    expect(noticeCss).toContain('.persistence-notice>div{width:100%;min-width:0}');
    expect(noticeCss).toContain('.persistence-notice .secondary{padding:8px 9px;margin-left:auto}');
    const noticeProbe=qa.match(/const noticeContrast=await c\.call\("([^"]+)"\)/)?.[1];
    expect(noticeProbe).toBeDefined();
    expect(()=>new Function('return ('+noticeProbe+')')()).not.toThrow();
    expect(qa).toContain('noticeContrast.ratio>=4.5&&noticeContrast.fontSize>=11.5');
    expect(qa).toContain("name.includes('-375-')");
    expect(qa).toContain('noticeContrast.textWidth>=260&&noticeContrast.stacked');
    expect(qa).toContain("await shot('history-rejected-import-'+preCommitFailure+'-375-dark')");
    expect(qa).toContain('save-progress-pending-375-light');
    expect(qa).toContain('save-progress-success-375-light');
    expect(qa).toContain('save-progress-error-1440-dark');
    expect(qa).toContain('save-progress-conflict-1440-dark');
    expect(qa).toContain('Emulation.setEmulatedMedia');
    const legacy=read('scripts/ui-ux-hardening-qa.mjs');
    expect(legacy).toContain('receipt-backed top progress pending');
    expect(legacy).not.toContain('Boolean(document.querySelector(\'.persistence-toast.saving\'))');
    expect(qa).toContain('double queued save');
    expect(fixtures).toContain('__myfinhubQaReleaseSave');
    expect(runner).toContain("scripts/save-progress-qa.mjs");
  });
  it('tracks auxiliary independent saves without treating secret reveal or refresh as persistence',()=>{
    const vault=read('src/lib/cardVaultClient.ts');
    expect(vault).toContain("trackDatabaseWrite(()=>requireVaultWriteReceipt('save'");
    expect(vault).toContain("()=>request<{saved:true");
    expect(vault).toContain("trackDatabaseWrite(()=>requireVaultWriteReceipt('delete'");
    expect(vault).toContain("()=>request<{deleted:true");
    expect(vault).toContain("payload=await request<typeof payload>('POST'");
    expect(read('src/lib/accountMetadataClient.ts')).toContain('return trackDatabaseWrite(async()=>{');
    expect(read('src/lib/financialProviderClient.ts')).toContain('return trackDatabaseWrite(async()=>{');
    const recurring=read('src/lib/recurringServiceAssetClient.ts');
    // Both operations still await tracked server receipts within their
    // per-target browser + in-memory locks. Guard the actual operation
    // boundaries, not the old directly-awaited call spelling.
    const upload=recurring.slice(recurring.indexOf('export async function uploadRecurringServiceAsset'),recurring.indexOf('export async function deleteRecurringServiceAsset'));
    const release=recurring.slice(recurring.indexOf('export async function deleteRecurringServiceAsset'),recurring.indexOf('export function recurringServiceAssetByKey'));
    for(const [source,lock,requestMethod,guard] of [
      [upload,"return await withArtworkMutationLock('recurring-upload:", "method:'PUT'",'inFlightUploads.delete(input.recurringId)'],
      [release,"return await withArtworkMutationLock('recurring-release:", "method:'DELETE'",'inFlightReleases.delete(assetKey)'],
    ]){
      expect(source).toContain(lock);
      expect(source.split('()=>trackDatabaseWrite(async()=>{').length-1).toBe(1);
      expect(source.indexOf(lock)).toBeLessThan(source.indexOf('()=>trackDatabaseWrite(async()=>{'));
      expect(source.indexOf('()=>trackDatabaseWrite(async()=>{')).toBeLessThan(source.indexOf(requestMethod));
      expect(source).toContain('if(epoch===authEpoch())'+guard);
      expect(source.indexOf('}finally{')).toBeGreaterThan(source.indexOf(requestMethod));
    }
  });
});
