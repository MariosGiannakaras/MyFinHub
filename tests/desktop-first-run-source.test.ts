import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (relative:string) => fs.readFileSync(path.join(root, relative), 'utf8');
const bootstrap = read('desktop/bootstrap.cjs');
const defaults = read('desktop/runtime-defaults.cjs');
const main = read('desktop/main.cjs');
const preload = read('desktop/preload.cjs');
const recovery = read('desktop/setup.html');
const renderer = read('desktop/setup-renderer.js');
const prepareBuild = read('desktop/prepare-build.mjs');
const diagnostics = read('desktop/startup-diagnostics.cjs');
const cleanLaunchWorkflow = read('.github/workflows/desktop-clean-launch.yml');

describe('Windows no-setup startup/recovery contract', () => {
  it('boots from application-owned public config instead of user provisioning', () => {
    expect(bootstrap).toContain("require('./runtime-defaults.cjs')");
    expect(bootstrap).toContain('process.env.SUPABASE_URL');
    expect(bootstrap).toContain('process.env.SUPABASE_PUBLISHABLE_KEY');
    expect(bootstrap).toContain('never a secret/service-role key');
    expect(defaults).toContain('https://ahsukppxwaiagampsuzb.supabase.co');
    expect(defaults).toContain('sb_publishable_');
    expect(defaults).not.toContain('__MYFINHUB_SUPABASE_URL__');
    expect(defaults).not.toContain('__MYFINHUB_SUPABASE_PUBLISHABLE_KEY__');
    expect(recovery).not.toContain('SUPABASE_URL');
    expect(recovery).not.toContain('SUPABASE_PUBLISHABLE_KEY');
    expect(recovery).not.toContain('CARD_VAULT_KEY');
  });

  it('preserves the v1.2.1 CommonJS bridge in the packaged Node ESM backend bundle', () => {
    expect(prepareBuild).toContain("format:'esm'");
    expect(prepareBuild).toContain('createRequire as __myfinhubCreateRequire');
    expect(prepareBuild).toContain('const require = __myfinhubCreateRequire(import.meta.url)');
    expect(prepareBuild).toContain("platform:'node'");
  });

  it('captures bounded startup diagnostics but omits runtime backend output from copyable failures', () => {
    expect(main).toContain("child.stderr.on('data', chunk =>");
    expect(main).toContain('appendDiagnostic(stderrDiagnostic');
    expect(main).not.toContain("child.stderr.on('data', () => {})");
    expect(main).toContain("startupError('BACKEND_EXITED_DURING_START'");
    expect(main).toContain("startupError('BACKEND_START_TIMEOUT'");
    expect(main).toContain("startupError('BACKEND_SPAWN_FAILED'");
    expect(diagnostics).toContain("classified.stage === 'backend-runtime'");
    expect(diagnostics).toContain('Runtime output is intentionally omitted after backend readiness.');
  });

  it('shows recovery and retry without exposing infrastructure values to the renderer', () => {
    expect(main).toContain('function sendSetupProgress');
    expect(main).toContain("setupWindow.webContents.send('myfinhub:setup-progress'");
    expect(main).toContain('return { ok: false, error: diagnostic }');
    expect(renderer).toContain('renderDiagnostic');
    expect(renderer).toContain("document.getElementById('retry')");
    expect(renderer).toContain('bridge.retryStartup()');
    expect(renderer).not.toContain('supabaseUrl');
    expect(renderer).not.toContain('supabasePublishableKey');
    expect(preload).toContain('getRecoveryState: async () =>');
    expect(preload).toContain('retryStartup: async () =>');
    expect(recovery).toContain('Νέα προσπάθεια');
    expect(recovery).toContain('Δεν χρειάζεται να συμπληρώσεις τεχνικές ρυθμίσεις');
  });

  it('retries using host-owned public configuration without renderer payload or local persistence', () => {
    expect(preload).toContain("retryStartup: async () => ipcRenderer.invoke('myfinhub:save-setup')");
    expect(preload).not.toMatch(/cardVaultKey|supabasePublishableKey|supabaseUrl/);
    expect(main).toContain("ipcMain.handle('myfinhub:save-setup', async event =>");
    expect(main).toContain('await startConfiguredApplication(true)');
    expect(main).toContain("startupError('BACKEND_START_IN_PROGRESS'");
    expect(main).toContain('const config = loadRuntimeConfig();');
    expect(main).toContain('await preflightSupabase(config,');
    expect(main).toContain('await startBackend(config)');
    expect(main).toContain('return { ...setupRuntimeState, error: lastSetupDiagnostic };');
  });

  it('supports safe diagnostic copy without exposing Electron primitives to the renderer', () => {
    expect(main).toContain("ipcMain.handle('myfinhub:copy-setup-diagnostics'");
    expect(main).toContain('formatDiagnostic(lastSetupDiagnostic');
    expect(preload).toContain('copyStartupDiagnostics: () => ipcRenderer.invoke');
    expect(renderer).toContain('bridge.copyStartupDiagnostics()');
    expect(recovery).toContain('Αντιγραφή διαγνωστικών');
    expect(renderer).not.toContain("require('electron')");
  });

  it('provides one live recovery status, visible action states and safe keyboard focus restoration',()=>{
    const qa=read('scripts/keyboard-semantic-accessibility-qa.mjs');
    expect(recovery.match(/role="status"/g)).toHaveLength(1);
    expect(recovery).not.toContain('aria-live=');
    expect(recovery).toContain('tabindex="0" role="region"');
    expect(recovery).toContain('button:disabled,button.secondary:disabled');
    expect(renderer).toContain("button.setAttribute('aria-busy', 'true')");
    expect(renderer).toContain("document.activeElement === document.body || document.activeElement === button");
    expect(qa).toContain('native failed retry restores focus and diagnostics');
    expect(qa).toContain('native copy receipt preserves deliberate focus move');
    expect(qa).toContain('native unavailable bridge fails closed with disabled actions');
  });

  it('binds isolated clean-launch packaging to a local-only committed fixture', () => {
    const start = cleanLaunchWorkflow.indexOf('- name: Isolate CI from production Supabase config');
    const build = cleanLaunchWorkflow.indexOf('run: npm run desktop:dist');
    expect(start).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(start);
    const isolate = cleanLaunchWorkflow.slice(start, build);
    expect(cleanLaunchWorkflow).toContain('persist-credentials: false');
    expect(cleanLaunchWorkflow).not.toContain('contents: write');
    expect(cleanLaunchWorkflow).not.toMatch(/^\s*git\s+push\b/m);
    expect(isolate).toContain('$base -ne $env:GITHUB_SHA');
    expect(isolate).toContain("$path = 'desktop/runtime-defaults.cjs'");
    expect(isolate).toContain('$before.Count -ne 0');
    expect(isolate).toContain('$changed.Count -ne 1');
    expect(isolate).toContain("commit --only -m 'test: isolate clean-launch runtime defaults' -- $path");
    expect(isolate).toContain("$parent = git rev-parse --verify 'HEAD^'");
    expect(isolate).toContain('$parent -ne $base');
    expect(isolate).toContain('$committed[0] -cne $path');
    expect(isolate).toContain('$after.Count -ne 0');
    expect(isolate).toContain("https://desktop-smoke.invalid");
    expect(isolate).toContain('Production Supabase URL leaked into clean-launch CI build.');
    expect(isolate.indexOf('CI Supabase URL isolation failed.')).toBeLessThan(isolate.indexOf('commit --only'));
    expect(isolate.indexOf('commit --only')).toBeLessThan(isolate.indexOf('$after.Count -ne 0'));
  });

  it('requires a clean installed-user launch gate before this fix can merge', () => {
    expect(cleanLaunchWorkflow).toContain('Clean installed-user launch without runtime provisioning');
    expect(cleanLaunchWorkflow).toContain('runtime-defaults.cjs');
    expect(cleanLaunchWorkflow).toContain('Remove-Item Env:SUPABASE_URL');
    expect(cleanLaunchWorkflow).toContain('Clean launch unexpectedly created runtime-config.json.');
    expect(cleanLaunchWorkflow).toContain('Clean launch unexpectedly created runtime-secrets.json.');
  });
});
