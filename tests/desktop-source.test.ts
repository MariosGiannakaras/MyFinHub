import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (relative:string) => fs.readFileSync(path.join(root, relative), 'utf8');
const bytes = (relative:string) => fs.readFileSync(path.join(root, relative));
const exists = (relative:string) => fs.existsSync(path.join(root, relative));

const desktopPackage = JSON.parse(read('desktop/package.json'));
const bootstrap = read('desktop/bootstrap.cjs');
const defaults = read('desktop/runtime-defaults.cjs');
const main = read('desktop/main.cjs');
const rendererMain = read('src/main.tsx');
const qaRenderer = read('src/qa.tsx');
const desktopTitlebar = read('src/styles/desktop-titlebar.css');
const desktopTitlebarQa = read('scripts/desktop-titlebar-qa.mjs');
const renderedRunner = read('scripts/run-rendered-qa.mjs');
const preload = read('desktop/preload.cjs');
const recovery = read('desktop/setup.html');
const recoveryRenderer = read('desktop/setup-renderer.js');
const settings = read('src/pages/SettingsPage.tsx');
const updatePanel = read('src/components/DesktopUpdatePanel.tsx');
const workflow = read('.github/workflows/desktop-windows.yml');
const releaseWorkflow = read('.github/workflows/desktop-publish-release.yml');
const unifiedCi = read('.github/workflows/ci.yml');
const firstRunWorkflow = read('.github/workflows/desktop-first-run.yml');
const cleanLaunchWorkflow = read('.github/workflows/desktop-clean-launch.yml');
const prepareBuild = read('desktop/prepare-build.mjs');
const fallbackInstaller = read('desktop/install-windows.ps1');
const rootPackage = JSON.parse(read('package.json'));
const vaultHandler = read('server/cardVaultHandler.ts');
const vaultProxy = read('server/desktopCardVaultProxy.ts');

function mainBlock(start:string,end:string){const from=main.indexOf(start);const to=main.indexOf(end,from+start.length);expect(from).toBeGreaterThanOrEqual(0);expect(to).toBeGreaterThan(from);return main.slice(from,to);}

describe('MyFinHub repository-local Windows launcher contract', () => {
  it('defaults to local development and documents explicit installer recovery modes', () => {
    const launcher = read('INSTALL_MYFINHUB_WINDOWS.bat');
    const docs = read('docs/WINDOWS_DESKTOP.md');
    expect(launcher).toContain('cd /d "%~dp0"');
    expect(launcher).toContain('if /I "%~1"=="--install" goto :install');
    expect(launcher).toContain('if /I "%~1"=="--latest" goto :install_latest');
    expect(launcher).toContain('if /I "%~1"=="--clean-install" (');
    expect(launcher).toContain('if exist "node_modules\\.package-lock.json" goto :run_dev');
    expect(launcher).toContain('if not "%NODE_MAJOR%"=="24" (');
    expect(launcher).toContain('call npm.cmd ci');
    expect(launcher).toContain('call npm.cmd run dev');
    expect(launcher).toContain('-File "%SCRIPT%" -Latest');
    expect(docs).toContain('**local development**');
    expect(docs).toContain('INSTALL_MYFINHUB_WINDOWS.bat --clean-install');
    expect(docs).toContain('INSTALL_MYFINHUB_WINDOWS.bat --install');
    expect(docs).toContain('INSTALL_MYFINHUB_WINDOWS.bat --latest');
    expect(docs).toContain('the no-argument developer helper does **not** download or bootstrap Node automatically');
  });
});

describe('MyFinHub Windows desktop boundary', () => {
  it('uses a native MyFinHub application identity and interactive per-user NSIS installer', () => {
    expect(desktopPackage.build.productName).toBe('MyFinHub');
    expect(desktopPackage.build.appId).toBe('app.myfinhub.desktop');
    expect(desktopPackage.build.win.executableName).toBe('MyFinHub');
    expect(desktopPackage.build.win.artifactName).toBe('MyFinHub-Setup-${version}-${arch}.${ext}');
    expect(desktopPackage.build.nsis.oneClick).toBe(false);
    expect(desktopPackage.build.nsis.perMachine).toBe(false);
    expect(desktopPackage.build.nsis.allowToChangeInstallationDirectory).toBe(true);
    expect(desktopPackage.build.nsis.createDesktopShortcut).toBe('always');
    expect(desktopPackage.build.nsis.createStartMenuShortcut).toBe(true);
    expect(desktopPackage.main).toBe('bootstrap.cjs');
    expect(main).toContain("const PRODUCT_NAME = 'MyFinHub'");
    expect(main).toContain('title: PRODUCT_NAME');
  });

  it('integrates the app topbar with native Windows caption controls without a frameless reimplementation', () => {
    const mainWindowBlock=mainBlock('function createWindow(origin, runtime)', 'function createSetupWindow()');
    const setupWindowBlock=mainBlock('function createSetupWindow()', 'function sanitizedUpdateState()');
    expect(mainWindowBlock).toContain("process.platform === 'win32'");
    expect(mainWindowBlock).toContain("titleBarStyle: 'hidden'");
    expect(mainWindowBlock).toContain('titleBarOverlay: true');
    expect(mainWindowBlock).not.toContain('frame: false');
    expect(setupWindowBlock).not.toContain("titleBarStyle: 'hidden'");
    expect(setupWindowBlock).not.toContain('titleBarOverlay');

    expect(rendererMain).toContain("document.documentElement.dataset.myfinhubDesktop='true'");
    expect(rendererMain).toContain("import('./styles/desktop-titlebar.css')");
    expect(read('src/styles.css')).not.toContain('desktop-titlebar.css');

    expect(desktopTitlebar).toContain('html[data-myfinhub-desktop="true"] .topbar');
    expect(desktopTitlebar).toContain('app-region:drag');
    expect(desktopTitlebar).toContain('-webkit-app-region:drag');
    expect(desktopTitlebar).toContain('app-region:no-drag');
    expect(desktopTitlebar).toContain('-webkit-app-region:no-drag');
    expect(desktopTitlebar).toContain('--desktop-shell-top-gutter:14px');
    expect(desktopTitlebar).toContain('--desktop-shell-right-gutter:14px');
    expect(desktopTitlebar).toContain('--desktop-window-controls-reserve:152px');
    expect(desktopTitlebar).toContain('top:0');
    expect(desktopTitlebar).toContain('height:calc(62px + var(--desktop-shell-top-gutter))');
    expect(desktopTitlebar).toContain('margin-top:calc(-1 * var(--desktop-shell-top-gutter))');
    expect(desktopTitlebar).toContain('margin-right:calc(-1 * var(--desktop-shell-right-gutter))');
    expect(desktopTitlebar).toContain('padding-top:var(--desktop-shell-top-gutter)');
    expect(desktopTitlebar).toContain('padding-right:calc(15px + max(var(--desktop-window-controls-reserve),100vw - env(titlebar-area-width,100vw) - env(titlebar-area-x,0px)))');
    expect(desktopTitlebar).toContain('padding-top:env(titlebar-area-height,32px)');
    expect(desktopTitlebar).toContain('border-radius:0 0 16px 16px');
    expect(desktopTitlebar).toContain('.topbar button');
    expect(desktopTitlebar).toContain('.topbar input');
    expect(desktopTitlebar).toContain('.topbar [role="button"]');
  });

  it('keeps native caption theme and zoom narrowly scoped with accessible bounded values',()=>{
    const source=mainBlock('function handleWindowZoom(', 'let captionTheme = null;');
    const api=runInNewContext(source+'\n({handleWindowZoom,captionPalette})') as {
      handleWindowZoom:(contents:{getZoomFactor:()=>number;setZoomFactor:(value:number)=>void},event:{preventDefault:()=>void},input:Record<string,unknown>)=>void;
      captionPalette:(theme:string,highContrast:boolean,getSystemColor:(name:string)=>string)=>{color:string;symbolColor:string};
    };
    let zoom=1,prevented=0;
    const contents={getZoomFactor:()=>zoom,setZoomFactor:(value:number)=>{zoom=value}};
    const press=(key:string,input:Record<string,unknown>={})=>api.handleWindowZoom(contents,{preventDefault:()=>{prevented++}},{type:'keyDown',key,control:true,...input});
    press('z');press('+',{alt:true});press('+',{control:false});press('+',{isComposing:true});press('+',{type:'keyUp'});
    expect(prevented).toBe(0);expect(zoom).toBe(1);
    for(let i=0;i<20;i++)press('+');
    expect(zoom).toBe(2);
    for(let i=0;i<20;i++)press('-');
    expect(zoom).toBe(0.8);press('0');expect(zoom).toBe(1);
    const system=(name:string)=>name==='window'?'#000000':'#ffffff';
    expect(api.captionPalette('light',false,system)).toEqual({color:'#f4f7fb',symbolColor:'#10234d'});
    expect(api.captionPalette('dark',false,system)).toEqual({color:'#131d2f',symbolColor:'#e7eefb'});
    expect(api.captionPalette('light',true,system)).toEqual({color:'#000000',symbolColor:'#ffffff'});
    expect(main).toContain("if (!isLegacyLockSender(event) || !['light', 'dark'].includes(theme)) return;");
    expect(preload).toContain("attributeFilter: ['data-theme']");
    expect(preload).toContain("ipcRenderer.send('myfinhub:caption-theme', theme)");
  });

  it('renders desktop-only titlebar geometry and theme evidence in the isolated QA surface', () => {
    expect(qaRenderer).toContain("params.get('desktop-titlebar')==='1'");
    expect(qaRenderer).toContain("document.documentElement.dataset.myfinhubDesktop='true'");
    expect(qaRenderer).toContain("import('./styles/desktop-titlebar.css')");
    expect(desktopTitlebarQa).toContain("url.searchParams.set('desktop-titlebar','1')");
    expect(desktopTitlebarQa).toContain("applyTheme('light')");
    expect(desktopTitlebarQa).toContain("applyTheme('dark')");
    expect(desktopTitlebarQa).toContain('document.documentElement.clientWidth');
    expect(desktopTitlebarQa).toContain('scrollbarGutter');
    expect(desktopTitlebarQa).toContain('actionReserve');
    expect(desktopTitlebarQa).toContain('desktop-titlebar-light-1440');
    expect(desktopTitlebarQa).toContain('desktop-titlebar-dark-1440');
    expect(desktopTitlebarQa).toContain('desktop-titlebar-dark-960');
    expect(desktopTitlebarQa).toContain('desktop-titlebar-dark-480-zoom-equivalent');
    expect(desktopTitlebarQa).toContain('compact.top>=32&&compact.right<=1&&compact.overflow<=1');
    expect(renderedRunner).toContain("path:'scripts/desktop-titlebar-qa.mjs'");
    expect(renderedRunner).toContain("key:'desktop-titlebar'");
  });

  it('keeps the renderer sandboxed and exposes only narrow recovery/update IPC', () => {
    expect(main).toContain('contextIsolation: true');
    expect(main).toContain('nodeIntegration: false');
    expect(main).toContain('sandbox: true');
    expect(main).toContain("preload: path.join(__dirname, 'preload.cjs')");
    expect(preload).toContain("contextBridge.exposeInMainWorld('myFinHubDesktop'");
    expect(preload).toContain('getRecoveryState: async () =>');
    expect(preload).toContain('retryStartup: async () =>');
    expect(preload).toContain('copyStartupDiagnostics: () =>');
    expect(preload).not.toContain('getSetupState:');
    expect(preload).not.toContain('saveSetup:');
    expect(preload).not.toContain("require('fs')");
    expect(preload).not.toContain('child_process');
    expect(main).toContain('isMainSender(event)');
    expect(main).toContain('isSetupSender(event)');
  });

  it('does not ask normal users for infrastructure configuration', () => {
    expect(desktopPackage.build.files).toContain('bootstrap.cjs');
    expect(desktopPackage.build.files).toContain('runtime-defaults.cjs');
    expect(bootstrap).toContain("require('./runtime-defaults.cjs')");
    expect(bootstrap).toContain('process.env.SUPABASE_URL');
    expect(bootstrap).toContain('process.env.SUPABASE_PUBLISHABLE_KEY');
    expect(bootstrap).toContain('delete process.env.CARD_VAULT_KEY');
    expect(defaults).toContain("productionOrigin: 'https://mgfinhub.vercel.app'");
    expect(defaults).not.toMatch(/CARD_VAULT_KEY\s*:/);
    expect(recovery).not.toContain('SUPABASE_URL');
    expect(recovery).not.toContain('SUPABASE_PUBLISHABLE_KEY');
    expect(recovery).not.toContain('CARD_VAULT_KEY');
    expect(recoveryRenderer).not.toContain('supabaseUrl');
    expect(recoveryRenderer).not.toContain('supabasePublishableKey');
    expect(recovery).toContain('Νέα προσπάθεια');
    expect(recovery).toContain('Αντιγραφή διαγνωστικών');
  });

  it('keeps the fallback installer on the application-owned configuration and verified package path', () => {
    expect(fallbackInstaller).not.toMatch(/Read-Host|Read-DotEnv|Write-ProvisionPayload|pending-provision\.json|Get-Node22/);
    expect(fallbackInstaller).toContain("$NodeVersion = '24.24.0'");
    expect(fallbackInstaller).toContain("function Get-Node24");
    expect(fallbackInstaller).toContain("ci --prefix (Join-Path $Root 'api')");
    expect(fallbackInstaller).toContain('run check:source --prefix $Root');
    expect(fallbackInstaller).toContain('run desktop:dist --prefix $Root');
    expect(rootPackage.scripts.check).toBe('npm run check:source && npm run build');
    expect(rootPackage.scripts['check:source']).toBe('npm run security:guard && npm run maintenance:check && npm run test');
    expect(workflow).toContain('Validate Windows PowerShell fallback without provisioning');
    expect(workflow).toContain('Fallback validation unexpectedly wrote user configuration.');
    expect(fallbackInstaller).toContain('function Copy-ReleaseBody');
    expect(fallbackInstaller).toContain('$handler.AllowAutoRedirect = $false');
    expect(fallbackInstaller).toContain('ResponseHeadersRead');
    expect(fallbackInstaller).toContain('Assert-ReleaseUri $Uri');
    expect(fallbackInstaller).toContain('Get-ReleaseAssetPair');
    expect(fallbackInstaller).toContain('Read-InstallerChecksum');
    expect(fallbackInstaller.indexOf('Assert-InstallerReceipt $receipt\n  $process = Start-Process')).toBeGreaterThan(-1);
  });

  it('keeps the local backend loopback-only while preserving the legacy protocol contract', () => {
    expect(main).toContain("const LOOPBACK = '127.0.0.1'");
    expect(main).toContain("const READY_PREFIX = 'RHEOMIQ_DESKTOP_READY='");
    expect(main).toContain("env.RHEOMIQ_HOST = LOOPBACK");
    expect(main).toContain("env.RHEOMIQ_PORT = '0'");
    expect(main).toContain("env.RHEOMIQ_DESKTOP = '1'");
    expect(main).toContain('windowsHide: true');
  });

  it('captures safe startup diagnostics instead of discarding backend stderr', () => {
    expect(main).toContain("child.stderr.on('data', chunk =>");
    expect(main).toContain('appendDiagnostic(stderrDiagnostic');
    expect(main).not.toContain("child.stderr.on('data', () => {})");
    expect(main).toContain("startupError('BACKEND_START_TIMEOUT'");
    expect(main).toContain("startupError('BACKEND_SPAWN_FAILED'");
    expect(recoveryRenderer).toContain('renderDiagnostic');
    expect(recoveryRenderer).toContain('bridge.copyStartupDiagnostics()');
  });

  it('keeps CARD_VAULT_KEY server-side for Windows PAN/expiry operations', () => {
    expect(bootstrap).toContain('delete process.env.CARD_VAULT_KEY');
    expect(vaultHandler).toContain("if(process.env.RHEOMIQ_DESKTOP==='1')");
    expect(vaultHandler).toContain('proxyDesktopCardVault');
    expect(vaultProxy).toContain("authorization:`Bearer ${accessToken}`");
    expect(vaultProxy).toContain('/api/card-secrets');
    expect(vaultProxy).toContain('mgfinhub.vercel.app');
  });

  it('never restores local provisioning or forwards server secrets from the desktop host', () => {
    expect(main).not.toMatch(/safeStorage|runtime-secrets\.json|pending-provision\.json|runtime-config\.json|cardVaultKey|loadRuntimeSecrets|applyPendingProvision|migrateLegacyDesktopConfig/);
    const configSource=mainBlock('function normalizePublicConfig(value)', 'function runtimePaths()');
    const childSource=mainBlock('function childEnvironment(config, dist)', 'async function startBackend(config)');
    const environment={SUPABASE_URL:'https://desktop-smoke.invalid',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
      CARD_VAULT_KEY:'synthetic-server-only',CARD_VAULT_KEY_VERSION:'7',SUPABASE_SECRET_KEY:'synthetic-secret',SUPABASE_SERVICE_ROLE_KEY:'synthetic-role'};
    const result=runInNewContext(configSource+'\n'+childSource+'\n({config:loadRuntimeConfig(),state:savedSetupState(),child:childEnvironment(loadRuntimeConfig(),"/fixture/dist")})',{
      URL,process:{env:environment},LOOPBACK:'127.0.0.1',setupRuntimeState:{progress:6,step:1,message:'fixture'},lastSetupDiagnostic:null,
    });
    expect(result.config).toEqual({supabaseUrl:environment.SUPABASE_URL,supabasePublishableKey:environment.SUPABASE_PUBLISHABLE_KEY});
    expect(result.state).toEqual({progress:6,step:1,message:'fixture',error:null});
    expect(result.child).toMatchObject({RHEOMIQ_DESKTOP:'1',RHEOMIQ_HOST:'127.0.0.1',SUPABASE_URL:environment.SUPABASE_URL});
    for(const key of ['CARD_VAULT_KEY','CARD_VAULT_KEY_VERSION','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY'])expect(result.child).not.toHaveProperty(key);
    expect(environment.CARD_VAULT_KEY).toBe('synthetic-server-only');
    const dev=read('desktop/dev.mjs');
    for(const key of ['CARD_VAULT_KEY','CARD_VAULT_KEY_VERSION','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY']){
      const strip=dev.indexOf('delete env.'+key+';');
      expect(strip).toBeGreaterThan(-1);
      expect(strip).toBeLessThan(dev.indexOf('await run(electronExe'));
    }
    expect(()=>runInNewContext(configSource+'\nloadRuntimeConfig()',{
      URL,process:{env:{}},fs:{existsSync:()=>true,readFileSync:()=>{throw new Error('Legacy file must never be read');}},
    })).toThrow(/Invalid Supabase URL/);
    expect(read('.env.example')).toContain('SERVER-ONLY PAN/expiry/CVV encryption');
    expect(read('.env.example')).not.toContain('installer imports this once');
  });

  it('never overwrites another file when cleaning obsolete provisioning aliases', () => {
    const start=bootstrap.indexOf('function secureDelete(file)');
    const end=bootstrap.indexOf('// Developer/CI environments',start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const cleanup=runInNewContext(bootstrap.slice(start,end)+'\nsecureDelete',{fs,Buffer});
    const folder=fs.mkdtempSync(path.join(tmpdir(),'myfinhub-legacy-cleanup-'));
    try {
      const target=path.join(folder,'unrelated-fixture.txt');
      const legacy=path.join(folder,'pending-provision.json');
      const content='synthetic unrelated file must remain intact';
      fs.writeFileSync(target,content);
      fs.linkSync(target,legacy);
      cleanup(legacy);
      expect(fs.existsSync(legacy)).toBe(false);
      expect(fs.readFileSync(target,'utf8')).toBe(content);
      if(process.platform!=='win32'){
        fs.symlinkSync(target,legacy);
        cleanup(legacy);
        expect(fs.existsSync(legacy)).toBe(false);
        expect(fs.readFileSync(target,'utf8')).toBe(content);
      }
      fs.writeFileSync(legacy,'synthetic obsolete configuration');
      cleanup(legacy);
      expect(fs.existsSync(legacy)).toBe(false);

      // Simulate a path changing between lstat and open without depending
      // on a concurrent filesystem race. The opened object must not be written.
      fs.writeFileSync(legacy,'x'.repeat(content.length));
      const switched=runInNewContext(bootstrap.slice(start,end)+'\nsecureDelete',{
        fs:{...fs,openSync:()=>fs.openSync(target,'r+')},Buffer,
      });
      switched(legacy);
      expect(fs.existsSync(legacy)).toBe(false);
      expect(fs.readFileSync(target,'utf8')).toBe(content);
    } finally { fs.rmSync(folder,{recursive:true,force:true}); }
  });

  it('surfaces explicit in-app update controls only through the Electron bridge', () => {
    expect(settings).toMatch(/<DesktopUpdatePanel\s*\/>/);
    expect(updatePanel).toContain('window.myFinHubDesktop');
    expect(updatePanel).toContain('Έλεγχος τώρα');
    expect(updatePanel).toContain('Λήψη ενημέρωσης');
    expect(updatePanel).toContain('Εγκατάσταση & επανεκκίνηση');
    expect(updatePanel).toContain('progressbar');
  });

  it('checks controlled MyFinHub releases and verifies exact SHA-256 metadata before installation', () => {
    expect(main).toContain("const UPDATE_TAG = /^myfinhub-v");
    expect(main).toContain('MyFinHub-Setup-${version}-x64.exe');
    expect(main).toContain("crypto.createHash('sha256')");
    expect(main).toContain('UPDATE_HOSTS');
    expect(main).toContain("match[2] !== pendingRelease.installerName");
    expect(main).toContain('MIN_INSTALLER_BYTES');
    expect(main).toContain('MAX_INSTALLER_BYTES');
    const install=mainBlock('function installDownloadedUpdate()', 'async function promptForAvailableUpdate()');
    expect(install).toContain('receipt.release !== pendingRelease');
    expect(install.indexOf('verifyInstallerFile(receipt.filename')).toBeLessThan(install.indexOf("spawn('powershell.exe'"));
    expect(install.indexOf('Get-FileHash -LiteralPath')).toBeLessThan(install.indexOf('$setup = Start-Process'));
    expect(main).not.toContain('autoUpdater');
    const automatic = mainBlock('function scheduleAutomaticUpdateChecks()', 'function isMainSender');
    expect(automatic).toContain('checkForUpdates(false)');
    expect(automatic).not.toContain('downloadUpdate()');
    expect(automatic).not.toContain('installDownloadedUpdate()');
    expect(main).toContain("buttons: ['Λήψη ενημέρωσης', 'Αργότερα']");
    expect(main).toContain("buttons: ['Εγκατάσταση & επανεκκίνηση', 'Αργότερα']");
  });

  it('preserves ready installers and binds native prompts to the exact release and installer',async()=>{
    const checks=mainBlock('async function checkForUpdates(', 'async function downloadText');
    const prompt=mainBlock('async function promptForAvailableUpdate()', 'function scheduleAutomaticUpdateChecks');
    const release={version:'1.7.0'};
    let answer:(value:{response:number})=>void=()=>{};
    let downloads=0,installs=0,dialogs=0;
    const context={
      PRODUCT_NAME:'MyFinHub',app:{isPackaged:true},process:{platform:'win32'},updateState:{status:'ready'},
      updatePromptActive:false,pendingRelease:release,downloadedInstaller:'verified.exe',
      mainWindow:{isDestroyed:()=>false},sanitizedUpdateState:()=>context.updateState,
      dialog:{showMessageBox:()=>{dialogs++;return new Promise<{response:number}>(resolve=>{answer=resolve})}},
      downloadUpdate:async()=>{downloads++;context.updateState.status='ready'},
      installDownloadedUpdate:()=>{installs++},
      setUpdateState:()=>{throw new Error('Unexpected state mutation')},
    };
    const api=runInNewContext(checks+'\n'+prompt+'\n({checkForUpdates,promptForAvailableUpdate})',context) as {checkForUpdates:()=>Promise<unknown>;promptForAvailableUpdate:()=>Promise<void>};
    await api.checkForUpdates();
    expect(context.updateState.status).toBe('ready');
    context.updateState.status='available';
    const stale=api.promptForAvailableUpdate();
    await api.checkForUpdates();
    expect(context.updateState.status).toBe('available');
    context.pendingRelease={version:'1.8.0'};
    answer({response:0});await stale;
    expect(downloads).toBe(0);
    context.pendingRelease=release;
    const changedInstaller=api.promptForAvailableUpdate();
    answer({response:0});await new Promise(resolve=>setTimeout(resolve,0));
    expect(dialogs).toBe(3);
    context.downloadedInstaller='different.exe';
    answer({response:0});await changedInstaller;
    expect(downloads).toBe(1);
    expect(installs).toBe(0);
    expect(context.updatePromptActive).toBe(false);
  });

  it('uses version-bound IPC and monotonically ordered renderer update receipts',()=>{
    expect(main).toContain('sequence: updateState.sequence + 1');
    for(const channel of ['download-update','install-update']){
      const start=main.indexOf("ipcMain.handle('myfinhub:"+channel+"'");
      expect(start).toBeGreaterThan(-1);
      expect(main.slice(start,start+500)).toContain("typeof version !== 'string' || version !== pendingRelease?.version");
      expect(preload).toContain("ipcRenderer.invoke('myfinhub:"+channel+"', version)");
    }
    expect(updatePanel).toContain('next.sequence < currentState.current.sequence');
    expect(updatePanel).toContain('eventVersion.current === initialEvent && !actionPending.current');
    expect(updatePanel).toContain('actionPending.current || busyStatuses.has(currentState.current.status)');
    expect(updatePanel).toContain('bridge.downloadUpdate(state.availableVersion)');
    expect(updatePanel).toContain('bridge.installUpdate(state.availableVersion)');
    expect(updatePanel).not.toContain('Δεν άλλαξε η εγκατεστημένη έκδοση.');
  });

  it('reruns every Windows gate when the bundled Node runtime contract changes', () => {
    for (const source of [workflow, firstRunWorkflow, cleanLaunchWorkflow]) {
      expect(source).toContain('node-version-file: .nvmrc');
      expect(source).toContain('workflow_call:');
    }
    // The unified Ready gate always executes the existing Windows jobs,
    // including when the tracked Node runtime/build contract changes.
    expect(unifiedCi).toContain('uses: ./.github/workflows/desktop-windows.yml');
    expect(unifiedCi).toContain('uses: ./.github/workflows/desktop-first-run.yml');
    expect(unifiedCi).toContain('uses: ./.github/workflows/desktop-clean-launch.yml');
    expect(unifiedCi).toContain("if: github.event_name != 'pull_request' || github.event.pull_request.draft == false");
    expect(prepareBuild).toContain('fs.copyFileSync(process.execPath,runtimeExe)');
  });

  it('publishes unsigned personal releases only on tag, with optional signing and main ancestry', () => {
    expect(releaseWorkflow).toContain("tags: ['myfinhub-v*']");
    expect(releaseWorkflow).toContain('uses: ./.github/workflows/desktop-windows.yml');
    expect(releaseWorkflow).toContain("startsWith(github.ref, 'refs/tags/myfinhub-v')");
    expect(releaseWorkflow).toContain('git merge-base --is-ancestor $env:GITHUB_SHA origin/main');
    expect(releaseWorkflow).toContain('MyFinHub-Setup-*-x64.exe');
    expect(releaseWorkflow).toContain('MYFINHUB_SIGNING_ENABLED=false');
    expect(releaseWorkflow).toContain('Configure both Windows signing secrets or neither.');
    expect(releaseWorkflow).toContain('Unknown publisher / SmartScreen');
    expect(releaseWorkflow).toContain('Get-FileHash -Algorithm SHA256');
    expect(releaseWorkflow).not.toContain('Signed desktop releases require');
    expect(workflow).not.toContain('contents: write');
  });

  it('validates native title-bar maximize, restore and resize states from the packaged Electron BrowserWindow', () => {
    expect(main).toContain("const WINDOW_STATE_PROBE_PATH = String(process.env.MYFINHUB_WINDOW_STATE_PROBE_PATH || '').trim()");
    expect(main).toContain('async function runWindowStateProbe(window)');
    expect(main).toContain('window.maximize()');
    expect(main).toContain('window.isMaximized()');
    expect(main).toContain('window.unmaximize()');
    expect(main).toContain('window.setSize(1100, 760)');
    expect(main).toContain('window.minimize()');
    expect(main).toContain('window.restore()');
    expect(main).toContain("contents.emit('before-input-event'");
    expect(main).toContain('Object.values(result.zoom).every(Boolean)');
    expect(workflow).toContain('$probe.restoredFromMinimize');
    expect(workflow).toContain('$probe.zoom.upperBound');
    // Normal close can finish at any point after the probe writes its result.
    // Wait on the same Process instance; retain timeout, exit-code and backend checks.
    expect(workflow).toContain('$probeProcess = Start-Process -FilePath $exe -PassThru');
    expect(workflow).toContain('if (-not $probeProcess.WaitForExit(10000)) {');
    expect(workflow).not.toContain('Wait-Process -Id $probeProcess.Id');
    expect(workflow).toContain('Packaged app did not exit after normal window close.');
    expect(workflow).toContain('if ($probeProcess.ExitCode -ne 0)');
    expect(workflow).toContain("if ($remainingBackend) { throw 'Packaged normal window close left the local backend running.' }");
    expect(main).toContain('if (!window.isDestroyed()) window.close()');
    expect(main).toContain('result.size = window.getSize()');
    expect(main).toContain("fs.writeFileSync(WINDOW_STATE_PROBE_PATH, JSON.stringify(result, null, 2)");
    expect(workflow).toContain('$env:MYFINHUB_WINDOW_STATE_PROBE_PATH = $probePath');
    expect(workflow).toContain('titlebar-window-state.json');
    expect(workflow).toContain('Electron BrowserWindow title-bar states validated');
    expect(workflow).not.toContain('MyFinHubWindowProbe');
    expect(workflow).not.toContain('ShowWindowAsync');
  });

  it('installs, launches, verifies identity and uninstalls the real NSIS package in Windows CI', () => {
    expect(workflow).toContain('Install, launch and uninstall NSIS package');
    expect(workflow).toContain("-ArgumentList '/S'");
    expect(workflow).toContain("'MyFinHub.lnk'");
    expect(workflow).toContain('CreateShortcut($desktopShortcut)');
    expect(workflow).toContain("HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*");
    expect(workflow).toContain("DisplayName -like 'MyFinHub*'");
    expect(workflow).toContain('UninstallString');
    expect(workflow).toContain('Installed MyFinHub process is not running from the installed executable path.');
    expect(workflow).toContain("Where-Object { $_.Path -eq $exe }");
    expect(workflow).toContain('ExtractAssociatedIcon($exe)');
    expect(workflow).toContain("-Filter 'Uninstall*.exe'");
    expect(workflow).toContain('MyFinHub executable remains after silent uninstall.');
  });

  it('keeps the pure-vector-backed MyFinHub artwork and packages Windows from the 512 export', () => {
    for (const asset of [
      'public/favicon.png',
      'public/brand/icon-light-32.png',
      'public/brand/icon-dark-32.png',
      'public/brand/icon-light-192.png',
      'public/brand/icon-dark-192.png',
      'public/brand/icon-512.svg',
      'public/brand/icon-512.png',
      'public/brand/icon-dark-512.svg',
      'public/brand/icon-light-512.png',
      'public/brand/icon-dark-512.png',
      'desktop/setup-brand.png',
      'assets/branding/myfinhub/icon-light-32.png',
      'assets/branding/myfinhub/icon-dark-32.png',
      'assets/branding/myfinhub/icon-light-192.png',
      'assets/branding/myfinhub/icon-dark-192.png',
      'assets/branding/myfinhub/icon-512.svg',
      'assets/branding/myfinhub/icon-dark-512.svg',
      'assets/branding/myfinhub/icon-light-512.png',
      'assets/branding/myfinhub/icon-dark-512.png',
      'assets/branding/myfinhub/symbol.svg',
      'assets/branding/myfinhub/logo-horizontal.svg',
      'assets/branding/myfinhub/README.md',
    ]) expect(exists(asset)).toBe(true);
    const favicon=bytes('public/favicon.png');
    expect([...favicon.subarray(0,8)]).toEqual([137,80,78,71,13,10,26,10]);
    expect(favicon.readUInt32BE(16)).toBe(32);
    expect(favicon.readUInt32BE(20)).toBe(32);
    expect(bytes('desktop/setup-brand.png').equals(bytes('public/brand/icon-dark-192.png'))).toBe(true);
    expect(prepareBuild).toContain("const sourceIcon=path.join(root,'public','brand','icon-512.png')");
    expect(prepareBuild).not.toContain('resize-icon.ps1');
    expect(desktopPackage.build.win.icon).toBe('../public/brand/icon-512.svg');
    expect(desktopPackage.build.extraResources).toContainEqual(expect.objectContaining({from:'../public/brand/icon-512.png',to:'app/icon.png'}));
    // Normal Ready CI always rebuilds and packages branded assets through
    // the unchanged desktop job, instead of using an independent path filter.
    expect(unifiedCi).toContain('uses: ./.github/workflows/desktop-windows.yml');
  });

  it('keeps CVV out of the server-side desktop boundary', () => {
    expect(main).not.toMatch(/CVV|CVC|securityCode/i);
    expect(recoveryRenderer).not.toMatch(/CVV|CVC|securityCode/i);
  });
});