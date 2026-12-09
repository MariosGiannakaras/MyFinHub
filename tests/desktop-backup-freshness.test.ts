import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {desktopBackupIsRecent} from '../src/lib/desktopBackupFreshness.js';

const now=Date.parse('2026-11-08T12:00:00.000Z');
describe('#649 I18.03/I18.06 local Windows backups',()=>{
  it('recognizes only verified timestamps from the preceding 24 hours',()=>{
    expect(desktopBackupIsRecent(new Date(now-23*3600_000).toISOString(),now)).toBe(true);
    expect(desktopBackupIsRecent(new Date(now-24*3600_000).toISOString(),now)).toBe(false);
    expect(desktopBackupIsRecent(new Date(now-25*3600_000).toISOString(),now)).toBe(false);
    expect(desktopBackupIsRecent(null,now)).toBe(false);
    expect(desktopBackupIsRecent('invalid-date',now)).toBe(false);
  });
  it('never suppresses a new backup due to clock rollback or future local timestamp',()=>{
    expect(desktopBackupIsRecent(new Date(now+60_000).toISOString(),now)).toBe(false);
    expect(desktopBackupIsRecent(new Date(now+48*3600_000).toISOString(),now)).toBe(false);
    expect(desktopBackupIsRecent(new Date(now).toISOString(),now)).toBe(true);
  });
  it('announces corrupt-only existing backups distinctly from a first install',()=>{
    const hook=readFileSync('src/hooks/useDesktopAutoBackup.ts','utf8');
    expect(hook).toContain("import { desktopBackupIsRecent } from '../lib/desktopBackupFreshness'");
    const source=readFileSync('src/components/DesktopBackupPanel.tsx','utf8');
    expect(source).toContain('status.backups.every(item => !item.valid)');
    expect(source).toContain("invalidOnly ? 'Δεν υπάρχει έγκυρο τοπικό αντίγραφο'");
    expect(source).toContain('Boolean(error) || failed || overdue || invalidOnly');
    expect(source).toContain("role={invalidOnly ? 'alert' : 'status'}");
    expect(source).toContain("'Αναμονή πρώτου αντιγράφου'");
    expect(source).toContain('κανένα δεν πέρασε τον έλεγχο ακεραιότητας SHA-256');
  });
  it('compares owner-authorized server revision against latest SHA-valid local backup (#649 I18.03)',()=>{
    const ipc=readFileSync('desktop/main.cjs','utf8');
    const store=readFileSync('desktop/backup-store.cjs','utf8');
    const ui=readFileSync('src/components/DesktopBackupPanel.tsx','utf8');
    const hook=readFileSync('src/hooks/useDesktopAutoBackup.ts','utf8');
    expect(ipc).toContain('const snapshot = await requireBackupAccess(event, unlockToken)');
    expect(ipc).toContain('currentRevision: snapshot.revision');
    expect(store).toContain('const latestValid = backups.find(item => item.valid)');
    expect(store).toContain('lastValidBackupRevision: latestValid?.revision ?? null');
    expect(ui).toContain('status.currentRevision !== backedRevision');
    expect(ui).toContain('Έγκυρο αντίγραφο παλαιότερης έκδοσης');
    expect(ui).toContain('Δεν περιλαμβάνει ακόμη τις νεότερες οικονομικές αλλαγές.');
    expect(hook).toContain('desktopBackupIsRecent(status.lastValidBackupAt)');
    expect(hook).not.toContain('currentRevision');
  });

  it('captures native backup themes only after finite theme transitions settle',()=>{
    const source=readFileSync('scripts/desktop-backup-rendered-qa.mjs','utf8');
    expect(source).toContain('const waitForSettledTheme=async theme=>await wait');
    expect(source).toContain('!Number.isFinite(timing.endTime)||(!animation.pending&&animation.playState!==\'running\')');
    const darkWait=source.indexOf("await waitForSettledTheme('dark')");
    const darkCapture=source.indexOf('const darkShot=await c.send');
    expect(darkWait).toBeGreaterThan(0);
    expect(darkCapture).toBeGreaterThan(darkWait);
    expect(source.match(/await waitForSettledTheme\('light'\)/g)).toHaveLength(2);
  });

  it('renders corrupt-only, retry and healthy states on actual desktop/tablet/mobile',()=>{
    const source=readFileSync('scripts/desktop-backup-rendered-qa.mjs','utf8');
    expect(source).toContain("['empty','populated','failure','invalid-only','retry','stale-revision']");
    expect(source).toContain("transientStatusFailure=mode==='retry'");
    expect(source).toContain('window.__myfinhubQaEnableBackupStatusRetry=()=>{transientStatusFailure=false}');
    expect(source).toContain("if(transientStatusFailure)throw new Error('synthetic transient status failure')");
    expect(source).toContain('enable();button.click()');
    expect(source).toContain('desktop-backup-retry-initial-error-');
    expect(source).toContain("DBUS_SESSION_BUS_ADDRESS:''");
    expect(source).toContain('Desktop backup Chromium CDP bootstrap failed');
    expect(source).toContain("MYFINHUB_BACKUP_BROWSER_ATTEMPT==='2'?2:1");
    expect(source).toContain('const port=9271+browserAttempt');
    expect(source).toContain('detached:true');
    expect(source).toContain("process.kill(-child.pid,'SIGTERM')");
    const workflow=readFileSync('.github/workflows/desktop-backup-focused-qa.yml','utf8');
    expect(workflow).toContain("grep -q 'Desktop backup Chromium CDP bootstrap failed'");
    expect(workflow).toContain('for attempt in 1 2; do');
    expect(workflow).toContain('MYFINHUB_BACKUP_BROWSER_ATTEMPT="$attempt" node');
    expect(source).toContain('native status refresh clears transient error');
    expect(source).toContain('invalidOnlyAlert');
    expect(source).toContain("viewport.name==='mobile'");
    expect(source).toContain('destructive restore confirmation with validated JSON preview');
    expect(source).toContain('seed:{accounts:[],months:[],transactions:[]');
    expect(source).toContain('desktop-backup-restore-diagnostic-desktop.png');
    expect(workflow).toContain('ready_for_review');
    expect(workflow).toContain("github.event.pull_request.draft == false");
    expect(workflow).toContain('<!-- run-desktop-backup-focused-qa -->');
  });
});
