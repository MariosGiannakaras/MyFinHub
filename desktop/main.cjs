const { app, BrowserWindow, Menu, dialog, safeStorage, session, shell, ipcMain, clipboard, nativeTheme, systemPreferences } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const {
  appendDiagnostic,
  formatDiagnostic,
  preflightSupabase,
  publicDiagnostic,
  startupError,
} = require('./startup-diagnostics.cjs');
const { createDesktopBackupStore } = require('./backup-store.cjs');
const { registerAppLockIpc } = require('./app-lock-main.cjs');

const PRODUCT_NAME = 'MyFinHub';
const APP_ID = 'app.myfinhub.desktop';
const LOOPBACK = '127.0.0.1';
// Compatibility contract with the existing local Express backend. Do not rename without a coordinated migration.
const READY_PREFIX = 'RHEOMIQ_DESKTOP_READY=';
const STARTUP_TIMEOUT_MS = 20_000;
const UPDATE_OWNER = 'MariosGiannakaras';
const UPDATE_REPOSITORIES = ['MyFinHub', 'RheomIQ'];
const UPDATE_TAG = /^myfinhub-v(\d+\.\d+\.\d+)$/i;
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MIN_INSTALLER_BYTES = 50 * 1024 * 1024;
const MAX_INSTALLER_BYTES = 350 * 1024 * 1024;
const WINDOW_STATE_PROBE_PATH = String(process.env.MYFINHUB_WINDOW_STATE_PROBE_PATH || '').trim();
const UPDATE_HOSTS = new Set(['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);

let mainWindow = null;
let mainOrigin = null;
let setupWindow = null;
let desktopBackupStore = null;
let backend = null;
let quitting = false;
let updateTimer = null;
let updatePromptActive = false;
let pendingRelease = null;
let downloadedInstaller = null;
let downloadedInstallerReceipt = null;
let startingConfiguredApp = false;
let lastSetupDiagnostic = null;
let setupRuntimeState = { progress: 6, step: 1, message: 'Αναμονή για τα στοιχεία σύνδεσης.', error: null };
let updateState = { sequence: 0, supported: process.platform === 'win32', currentVersion: app.getVersion(), status: 'idle', availableVersion: null, progress: 0, message: '' };

app.setName(PRODUCT_NAME);
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
else app.on('second-instance', () => {
  const target = mainWindow || setupWindow;
  if (!target) return;
  if (target.isMinimized()) target.restore();
  target.show();
  target.focus();
});

const userDataPath = name => path.join(app.getPath('userData'), name);
const legacyUserDataPath = name => path.join(app.getPath('appData'), 'RheomIQ', name);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function writePrivateJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

function secureDelete(file) {
  try {
    const size = fs.statSync(file).size;
    if (size > 0 && size <= 1024 * 1024) fs.writeFileSync(file, Buffer.alloc(size));
  } catch { /* best effort */ }
  try { fs.unlinkSync(file); } catch { /* already gone */ }
}

function sendSetupProgress(patch) {
  setupRuntimeState = { ...setupRuntimeState, ...patch };
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.webContents.send('myfinhub:setup-progress', setupRuntimeState);
  }
}

function recordSetupFailure(error, detail = '', secrets = []) {
  const diagnostic = publicDiagnostic(error, detail, secrets);
  lastSetupDiagnostic = diagnostic;
  sendSetupProgress({
    progress: 8,
    step: Math.max(1, Math.min(3, Number(setupRuntimeState.step || 1))),
    message: `${diagnostic.message} (${diagnostic.code})`,
    error: diagnostic,
  });
  return diagnostic;
}

function normalizePublicConfig(value) {
  const rawUrl = String(value?.supabaseUrl || value?.SUPABASE_URL || '').trim();
  const publishable = String(value?.supabasePublishableKey || value?.SUPABASE_PUBLISHABLE_KEY || '').trim();
  let parsed;
  try { parsed = new URL(rawUrl); } catch { throw new Error('Invalid Supabase URL.'); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) throw new Error('Supabase URL must be HTTPS.');
  if (!publishable || publishable.length > 4096 || /\s/.test(publishable)) throw new Error('Invalid Supabase publishable key.');
  return { supabaseUrl: parsed.toString().replace(/\/$/, ''), supabasePublishableKey: publishable };
}

function normalizeCardVaultKey(raw) {
  const key = String(raw || '').trim();
  if (!key) return '';
  if (/^[0-9a-f]{64}$/i.test(key)) return key;
  const decoded = Buffer.from(key, 'base64');
  if (decoded.length !== 32) throw new Error('Invalid card-vault key.');
  return key;
}

function normalizeKeyVersion(raw) {
  const value = raw === undefined || raw === null || raw === '' ? 1 : Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('Invalid card-vault key version.');
  return value;
}

function migrateLegacyDesktopConfig() {
  for (const name of ['runtime-config.json', 'runtime-secrets.json']) {
    const current = userDataPath(name);
    const legacy = legacyUserDataPath(name);
    if (fs.existsSync(current) || !fs.existsSync(legacy)) continue;
    try {
      fs.mkdirSync(path.dirname(current), { recursive: true });
      fs.copyFileSync(legacy, current, fs.constants.COPYFILE_EXCL);
    } catch { /* first-run UI can recover */ }
  }
}

function storeRuntimeSecrets(cardVaultKey, cardVaultKeyVersion) {
  if (!cardVaultKey) return;
  if (!safeStorage.isEncryptionAvailable()) throw startupError('SECURE_STORAGE_UNAVAILABLE', 'secure-storage', 'Η ασφαλής αποθήκευση των Windows δεν είναι διαθέσιμη.');
  try {
    writePrivateJson(userDataPath('runtime-secrets.json'), {
      cardVaultKey: safeStorage.encryptString(cardVaultKey).toString('base64'),
      cardVaultKeyVersion,
    });
  } catch (error) {
    if (error?.code === 'SECURE_STORAGE_UNAVAILABLE') throw error;
    throw startupError('SECURE_STORAGE_WRITE_FAILED', 'secure-storage', 'Το card-vault key δεν μπόρεσε να αποθηκευτεί με Windows DPAPI.', error instanceof Error ? error.message : String(error));
  }
}

function applyPendingProvision() {
  const pending = userDataPath('pending-provision.json');
  if (!fs.existsSync(pending)) return;
  let value;
  try {
    value = readJson(pending);
    writePrivateJson(userDataPath('runtime-config.json'), normalizePublicConfig(value));
    const key = normalizeCardVaultKey(value.cardVaultKey || value.CARD_VAULT_KEY);
    if (key) storeRuntimeSecrets(key, normalizeKeyVersion(value.cardVaultKeyVersion || value.CARD_VAULT_KEY_VERSION));
  } finally {
    secureDelete(pending);
    value = null;
  }
}

function runtimeConfigExists() {
  return Boolean((process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY) || fs.existsSync(userDataPath('runtime-config.json')));
}

function loadRuntimeConfig() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY) return normalizePublicConfig(process.env);
  const file = userDataPath('runtime-config.json');
  if (!fs.existsSync(file)) throw new Error('Desktop runtime is not configured.');
  let value;
  try { value = readJson(file); }
  catch (error) {
    throw startupError('DESKTOP_CONFIG_CORRUPT', 'configuration', 'Η αποθηκευμένη ρύθμιση του MyFinHub δεν μπορεί να διαβαστεί.', error instanceof Error ? error.message : String(error));
  }
  return normalizePublicConfig(value);
}

function loadRuntimeSecrets() {
  const envKey = normalizeCardVaultKey(process.env.CARD_VAULT_KEY);
  if (envKey) return { cardVaultKey: envKey, cardVaultKeyVersion: normalizeKeyVersion(process.env.CARD_VAULT_KEY_VERSION) };
  const file = userDataPath('runtime-secrets.json');
  if (!fs.existsSync(file)) return { cardVaultKey: '', cardVaultKeyVersion: 1 };
  if (!safeStorage.isEncryptionAvailable()) throw startupError('SECURE_STORAGE_UNAVAILABLE', 'secure-storage', 'Η ασφαλής αποθήκευση των Windows δεν είναι διαθέσιμη.');
  let value;
  try { value = readJson(file); }
  catch (error) {
    throw startupError('SECURE_STORAGE_CORRUPT', 'secure-storage', 'Η αποθηκευμένη ασφαλής ρύθμιση καρτών δεν μπορεί να διαβαστεί.', error instanceof Error ? error.message : String(error));
  }
  try {
    const encrypted = Buffer.from(String(value.cardVaultKey || ''), 'base64');
    return {
      cardVaultKey: normalizeCardVaultKey(safeStorage.decryptString(encrypted)),
      cardVaultKeyVersion: normalizeKeyVersion(value.cardVaultKeyVersion),
    };
  } catch (error) {
    throw startupError('SECURE_STORAGE_DECRYPT_FAILED', 'secure-storage', 'Το αποθηκευμένο card-vault key δεν μπόρεσε να αποκρυπτογραφηθεί από τα Windows.', error instanceof Error ? error.message : String(error));
  }
}

function savedSetupState() {
  let config = { supabaseUrl: '', supabasePublishableKey: '' };
  try {
    if (process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY) config = normalizePublicConfig(process.env);
    else if (fs.existsSync(userDataPath('runtime-config.json'))) config = normalizePublicConfig(readJson(userDataPath('runtime-config.json')));
  } catch { /* recovery UI can accept corrected values */ }
  let cardVaultKeyVersion = 1;
  try {
    if (process.env.CARD_VAULT_KEY_VERSION) cardVaultKeyVersion = normalizeKeyVersion(process.env.CARD_VAULT_KEY_VERSION);
    else if (fs.existsSync(userDataPath('runtime-secrets.json'))) cardVaultKeyVersion = normalizeKeyVersion(readJson(userDataPath('runtime-secrets.json')).cardVaultKeyVersion);
  } catch { /* keep safe default */ }
  return {
    ...config,
    cardVaultKeyVersion,
    cardVaultConfigured: Boolean(process.env.CARD_VAULT_KEY || fs.existsSync(userDataPath('runtime-secrets.json'))),
    ...setupRuntimeState,
    error: lastSetupDiagnostic,
  };
}

function runtimePaths() {
  if (app.isPackaged) {
    const root = path.join(process.resourcesPath, 'app');
    return {
      node: path.join(root, 'runtime', 'node.exe'),
      server: path.join(root, 'server', 'server.mjs'),
      dist: path.join(root, 'dist'),
      icon: path.join(root, 'icon.png'),
    };
  }
  const root = path.resolve(__dirname, '..');
  return {
    node: process.env.RHEOMIQ_DESKTOP_NODE || '',
    server: process.env.RHEOMIQ_DESKTOP_SERVER || path.join(__dirname, '.build', 'server', 'server.mjs'),
    dist: path.join(root, 'dist'),
    icon: path.join(root, 'public', 'brand', 'icon-512.png'),
  };
}

function childEnvironment(config, secrets, dist) {
  const env = { ...process.env };
  delete env.SUPABASE_SECRET_KEY;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  delete env.VERCEL;
  env.NODE_ENV = 'production';
  // Legacy env names are the compatibility boundary with server/index.ts.
  env.RHEOMIQ_HOST = LOOPBACK;
  env.RHEOMIQ_PORT = '0';
  env.RHEOMIQ_DIST_DIR = dist;
  env.RHEOMIQ_DESKTOP = '1';
  env.SUPABASE_URL = config.supabaseUrl;
  env.SUPABASE_PUBLISHABLE_KEY = config.supabasePublishableKey;
  if (secrets.cardVaultKey) {
    env.CARD_VAULT_KEY = secrets.cardVaultKey;
    env.CARD_VAULT_KEY_VERSION = String(secrets.cardVaultKeyVersion);
  } else {
    delete env.CARD_VAULT_KEY;
    delete env.CARD_VAULT_KEY_VERSION;
  }
  return env;
}

async function startBackend(config, secrets) {
  const runtime = runtimePaths();
  if (!runtime.node || !fs.existsSync(runtime.node)) throw startupError('DESKTOP_RUNTIME_MISSING', 'runtime', 'Λείπει το bundled Node.js runtime της εγκατάστασης.', runtime.node || 'No runtime path resolved.');
  if (!fs.existsSync(runtime.server) || !fs.existsSync(runtime.dist)) throw startupError('DESKTOP_BUNDLE_INCOMPLETE', 'runtime', 'Η εγκατάσταση του MyFinHub είναι ελλιπής.', `server=${fs.existsSync(runtime.server)} dist=${fs.existsSync(runtime.dist)}`);
  return new Promise((resolve, reject) => {
    let settled = false;
    let ready = false;
    let stdoutDiagnostic = '';
    let stderrDiagnostic = '';
    const sensitive = [config.supabasePublishableKey, secrets.cardVaultKey];
    const child = spawn(runtime.node, [runtime.server, '--serve-dist'], {
      env: childEnvironment(config, secrets, runtime.dist), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    backend = child;
    const diagnosticDetail = () => [
      stdoutDiagnostic ? `stdout:\n${stdoutDiagnostic}` : '',
      stderrDiagnostic ? `stderr:\n${stderrDiagnostic}` : '',
    ].filter(Boolean).join('\n');
    const fail = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (backend === child) backend = null;
      reject(error);
    };
    const timeout = setTimeout(() => {
      if (settled) return;
      const detail = diagnosticDetail();
      fail(startupError('BACKEND_START_TIMEOUT', 'backend-start', 'Η τοπική υπηρεσία δεν ολοκλήρωσε την εκκίνηση εγκαίρως.', detail || `No ready signal after ${STARTUP_TIMEOUT_MS}ms.`));
      try { child.kill(); } catch { /* no-op */ }
    }, STARTUP_TIMEOUT_MS);
    const lines = readline.createInterface({ input: child.stdout });
    lines.on('line', line => {
      if (!line.startsWith(READY_PREFIX)) stdoutDiagnostic = appendDiagnostic(stdoutDiagnostic, line, sensitive);
      if (settled || !line.startsWith(READY_PREFIX)) return;
      const origin = line.slice(READY_PREFIX.length).trim();
      let parsed;
      try { parsed = new URL(origin); } catch { return; }
      if (parsed.protocol !== 'http:' || parsed.hostname !== LOOPBACK || !parsed.port) return;
      ready = true;
      settled = true;
      clearTimeout(timeout);
      resolve({ origin, runtime });
    });
    child.stderr.on('data', chunk => {
      stderrDiagnostic = appendDiagnostic(stderrDiagnostic, Buffer.from(chunk).toString('utf8'), sensitive);
    });
    child.on('error', error => {
      fail(startupError('BACKEND_SPAWN_FAILED', 'backend-start', 'Τα Windows δεν μπόρεσαν να ξεκινήσουν την τοπική υπηρεσία του MyFinHub.', [error instanceof Error ? error.message : String(error), diagnosticDetail()].filter(Boolean).join('\n')));
    });
    child.on('exit', code => {
      if (backend === child) backend = null;
      if (!settled) {
        fail(startupError('BACKEND_EXITED_DURING_START', 'backend-start', 'Η τοπική υπηρεσία τερμάτισε πριν ολοκληρώσει την εκκίνηση.', [`Exit code: ${code ?? 'unknown'}`, diagnosticDetail()].filter(Boolean).join('\n')));
      } else if (ready && !quitting) {
        const diagnostic = recordSetupFailure(
          startupError('BACKEND_STOPPED', 'backend-runtime', 'Η τοπική υπηρεσία του MyFinHub σταμάτησε απροσδόκητα.', `Exit code: ${code ?? 'unknown'}`),
          diagnosticDetail(),
          sensitive,
        );
        createSetupWindow();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy();
        void dialog.showMessageBox(setupWindow, {
          type: 'error',
          title: `${PRODUCT_NAME} — ${diagnostic.code}`,
          message: diagnostic.message,
          detail: 'Το παράθυρο ρύθμισης άνοιξε ξανά με ασφαλή διαγνωστικά και δυνατότητα επανάληψης.',
          buttons: ['OK'],
        });
      }
    });
  });
}

function configureSessionPermissions() {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'clipboard-sanitized-write'));
}

function hardenWindow(window, allowedOrigin = null) {
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url);
      if (target.protocol === 'https:' && (!allowedOrigin || target.origin !== allowedOrigin)) void shell.openExternal(target.toString());
    } catch { /* invalid URL */ }
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', event => {
    if (allowedOrigin) {
      try { if (new URL(event.url).origin === allowedOrigin) return; } catch { /* block */ }
    }
    event.preventDefault();
  });
  window.webContents.on('will-attach-webview', event => event.preventDefault());
}

// Keep zoom local to the focused desktop window; do not register global shortcuts.
function handleWindowZoom(contents, event, input) {
  if (input.type !== 'keyDown' || !input.control || input.alt || input.meta || input.isComposing) return;
  const key = input.key;
  if (!['+', '=', '-', '0'].includes(key)) return;
  event.preventDefault();
  const current = contents.getZoomFactor();
  const next = key === '0' ? 1 : Math.round((current + (key === '-' ? -0.1 : 0.1)) * 10) / 10;
  contents.setZoomFactor(Math.max(0.8, Math.min(2, next)));
}

function captionPalette(theme, highContrast, getSystemColor) {
  if (highContrast) return { color: getSystemColor('window'), symbolColor: getSystemColor('window-text') };
  return theme === 'dark'
    ? { color: '#131d2f', symbolColor: '#e7eefb' }
    : { color: '#f4f7fb', symbolColor: '#10234d' };
}

let captionTheme = null;
function refreshCaptionTheme() {
  if (process.platform !== 'win32' || !mainWindow || mainWindow.isDestroyed()) return;
  const theme = captionTheme || (nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
  mainWindow.setTitleBarOverlay(captionPalette(theme, nativeTheme.shouldUseHighContrastColors, name => systemPreferences.getColor(name)));
}

function stopBackend() {
  const child = backend;
  backend = null;
  if (!child || child.killed) return;
  try { child.kill(); } catch { /* already stopped */ }
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runWindowStateProbe(window) {
  if (!WINDOW_STATE_PROBE_PATH || process.platform !== 'win32' || window.isDestroyed()) return;
  const result = { maximized: false, restored: false, minimized: false, restoredFromMinimize: false, size: null, zoom: null, passed: false, error: null };
  try {
    window.maximize();
    await delay(500);
    result.maximized = window.isMaximized();

    window.unmaximize();
    await delay(500);
    result.restored = !window.isMaximized();

    window.setSize(1100, 760);
    await delay(500);
    result.size = window.getSize();

    window.minimize();
    await delay(400);
    result.minimized = window.isMinimized();
    window.restore();
    await delay(400);
    result.restoredFromMinimize = !window.isMinimized();

    // Exercise the same registered keyboard handler on the real packaged
    // WebContents. Synthetic input events are not a physical-keyboard test.
    const contents = window.webContents;
    const key = (value, control = true) => {
      let prevented = false;
      contents.emit('before-input-event', { preventDefault: () => { prevented = true; } }, { type: 'keyDown', key: value, control });
      return prevented;
    };
    contents.setZoomFactor(1);
    const ignored = !key('a') && !key('+', false);
    const zoomIn = key('+') && Math.abs(contents.getZoomFactor() - 1.1) < 0.01;
    for (let i = 0; i < 15; i++) key('+');
    const upperBound = Math.abs(contents.getZoomFactor() - 2) < 0.01;
    for (let i = 0; i < 20; i++) key('-');
    const lowerBound = Math.abs(contents.getZoomFactor() - 0.8) < 0.01;
    const reset = key('0') && Math.abs(contents.getZoomFactor() - 1) < 0.01;
    result.zoom = { ignored, zoomIn, upperBound, lowerBound, reset };
    result.passed = Boolean(result.maximized && result.restored && result.minimized && result.restoredFromMinimize && result.size?.[0] === 1100 && result.size?.[1] === 760 && Object.values(result.zoom).every(Boolean));
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
  }

  try {
    fs.mkdirSync(path.dirname(WINDOW_STATE_PROBE_PATH), { recursive: true });
    fs.writeFileSync(WINDOW_STATE_PROBE_PATH, JSON.stringify(result, null, 2), { mode: 0o600 });
  } catch (error) {
    console.error('Window-state probe write failed:', error instanceof Error ? error.message : String(error));
  }

  setTimeout(() => { if (!window.isDestroyed()) window.close(); }, 120);
}

function createWindow(origin, runtime) {
  Menu.setApplicationMenu(null);
  mainOrigin = new URL(origin).origin;
  mainWindow = new BrowserWindow({
    title: PRODUCT_NAME, width: 1440, height: 930, minWidth: 960, minHeight: 650, show: false,
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: true } : {}),
    backgroundColor: '#0f1720', icon: runtime.icon, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, devTools: !app.isPackaged,
    },
  });
  hardenWindow(mainWindow, origin);
  mainWindow.webContents.on('before-input-event', (event, input) => handleWindowZoom(mainWindow.webContents, event, input));
  captionTheme = null;
  refreshCaptionTheme();
  nativeTheme.on('updated', refreshCaptionTheme);
  mainWindow.once('ready-to-show', () => {
    const window = mainWindow;
    if (!window || window.isDestroyed()) return;
    window.show();
    if (WINDOW_STATE_PROBE_PATH) void runWindowStateProbe(window);
  });
  mainWindow.webContents.once('did-finish-load', scheduleAutomaticUpdateChecks);
  mainWindow.on('closed', () => { nativeTheme.removeListener('updated', refreshCaptionTheme); mainWindow = null; mainOrigin = null; captionTheme = null; });
  void mainWindow.loadURL(origin);
}

function createSetupWindow() {
  if (setupWindow) { setupWindow.show(); setupWindow.focus(); return; }
  Menu.setApplicationMenu(null);
  const runtime = runtimePaths();
  setupWindow = new BrowserWindow({
    title: `${PRODUCT_NAME} — Αρχική ρύθμιση`, width: 760, height: 840, minWidth: 620, minHeight: 650,
    show: false, backgroundColor: '#0f1720', icon: runtime.icon, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, devTools: !app.isPackaged,
    },
  });
  hardenWindow(setupWindow);
  setupWindow.once('ready-to-show', () => setupWindow?.show());
  setupWindow.webContents.once('did-finish-load', () => sendSetupProgress(setupRuntimeState));
  setupWindow.on('closed', () => { setupWindow = null; });
  void setupWindow.loadFile(path.join(__dirname, 'setup.html'));
}

function sanitizedUpdateState() {
  return { ...updateState, supported: Boolean(updateState.supported && app.isPackaged) };
}

function setUpdateState(patch) {
  updateState = { ...updateState, ...patch, sequence: updateState.sequence + 1 };
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('myfinhub:update-state', sanitizedUpdateState());
}

function compareVersions(a, b) {
  const parse = value => /^\d+\.\d+\.\d+$/.test(String(value)) ? String(value).split('.').map(Number) : null;
  const left = parse(a); const right = parse(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i += 1) if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  return 0;
}

function validateUpdateUrl(raw, repository) {
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:' || !UPDATE_HOSTS.has(parsed.hostname)) throw new Error('Untrusted update URL.');
  if (parsed.hostname === 'github.com' && !parsed.pathname.startsWith(`/${UPDATE_OWNER}/${repository}/releases/download/`)) throw new Error('Unexpected GitHub update path.');
  return parsed.toString();
}

async function fetchLatestRelease() {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': `${PRODUCT_NAME}/${app.getVersion()}` };
  for (const repository of UPDATE_REPOSITORIES) {
    const response = await fetch(`https://api.github.com/repos/${UPDATE_OWNER}/${repository}/releases/latest`, { headers, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
    if (response.status === 404) {
      await response.body?.cancel();
      continue;
    }
    assertUpdateResponse(response);
    return { release: JSON.parse(await readBoundedUpdateText(response, 2 * 1024 * 1024)), repository };
  }
  return null;
}

async function checkForUpdates(manual = false) {
  if (!app.isPackaged || process.platform !== 'win32') {
    setUpdateState({ status: 'unsupported', message: 'Οι ενημερώσεις είναι διαθέσιμες μόνο στην εγκατεστημένη έκδοση Windows.' });
    return sanitizedUpdateState();
  }
  if (updatePromptActive || ['checking', 'downloading', 'ready', 'installing'].includes(updateState.status)) return sanitizedUpdateState();
  setUpdateState({ status: 'checking', progress: 0, message: manual ? 'Έλεγχος για νέα έκδοση…' : '' });
  try {
    const found = await fetchLatestRelease();
    if (!found) {
      pendingRelease = null;
      setUpdateState({ status: 'up-to-date', availableVersion: null, message: 'Δεν υπάρχει δημοσιευμένη desktop έκδοση ακόμη.' });
      if (manual && mainWindow) void dialog.showMessageBox(mainWindow, { type: 'info', title: `${PRODUCT_NAME} — Ενημερώσεις`, message: 'Δεν υπάρχει δημοσιευμένη νεότερη έκδοση.' });
      return sanitizedUpdateState();
    }
    const { release, repository } = found;
    if (release.draft || release.prerelease) throw new Error('Unstable release.');
    const tag = UPDATE_TAG.exec(String(release.tag_name || ''));
    if (!tag) throw new Error('Unexpected desktop release tag.');
    const version = tag[1];
    if (compareVersions(version, app.getVersion()) <= 0) {
      pendingRelease = null;
      downloadedInstaller = null;
      downloadedInstallerReceipt = null;
      setUpdateState({ status: 'up-to-date', availableVersion: null, progress: 0, message: `Έχεις ήδη την τελευταία έκδοση (${app.getVersion()}).` });
      if (manual && mainWindow) void dialog.showMessageBox(mainWindow, { type: 'info', title: `${PRODUCT_NAME} — Ενημερώσεις`, message: `Έχεις ήδη την τελευταία έκδοση (${app.getVersion()}).` });
      return sanitizedUpdateState();
    }
    const installerName = `MyFinHub-Setup-${version}-x64.exe`;
    const checksumName = `${installerName}.sha256`;
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const installer = assets.find(asset => asset?.name === installerName);
    const checksum = assets.find(asset => asset?.name === checksumName);
    if (!installer || !checksum) throw new Error('Missing installer/checksum assets.');
    const installerSize = installer.size;
    if (!Number.isSafeInteger(installerSize) || installerSize < MIN_INSTALLER_BYTES || installerSize > MAX_INSTALLER_BYTES) throw new Error('Unexpected installer size.');
    pendingRelease = {
      version, repository, installerName, installerSize,
      installerUrl: validateUpdateUrl(installer.browser_download_url, repository),
      checksumUrl: validateUpdateUrl(checksum.browser_download_url, repository),
    };
    downloadedInstaller = null;
    downloadedInstallerReceipt = null;
    setUpdateState({ status: 'available', availableVersion: version, progress: 0, message: `Η έκδοση ${version} είναι διαθέσιμη.` });
    setImmediate(() => void promptForAvailableUpdate());
  } catch {
    pendingRelease = null;
    setUpdateState({ status: 'error', progress: 0, message: 'Δεν ήταν δυνατός ο ασφαλής έλεγχος ενημερώσεων.' });
  }
  return sanitizedUpdateState();
}

function assertUpdateResponse(response) {
  const finalUrl = new URL(response.url);
  if (!response.ok || !response.body || finalUrl.protocol !== 'https:' || !UPDATE_HOSTS.has(finalUrl.hostname)) {
    // Cancel a rejected response without masking the original rejection.
    void response.body?.cancel().catch(() => {});
    throw new Error('Untrusted or unsuccessful update response.');
  }
}

async function readBoundedUpdateText(response, maxBytes) {
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  try {
    const declared = Number(response.headers.get('content-length') || 0);
    if (!Number.isSafeInteger(declared) || declared < 0 || declared > maxBytes) throw new Error('Metadata too large.');
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) throw new Error('Metadata too large.');
      chunks.push(Buffer.from(value));
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, received));
  } finally {
    try { await reader.cancel(); } catch { /* preserve original response failure */ }
    reader.releaseLock();
  }
}

async function downloadText(url, maxBytes = 16 * 1024) {
  const response = await fetch(url, { headers: { 'User-Agent': `${PRODUCT_NAME}/${app.getVersion()}` }, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  assertUpdateResponse(response);
  return readBoundedUpdateText(response, maxBytes);
}

// Verify actual disk bytes, not just the incoming network stream. Keep memory
// bounded and reject a missing, replaced, non-regular or incorrectly sized file.
function verifyInstallerFile(filename, expectedHash, expectedSize) {
  if (!/^[a-f0-9]{64}$/i.test(expectedHash) || !Number.isSafeInteger(expectedSize) || expectedSize < MIN_INSTALLER_BYTES || expectedSize > MAX_INSTALLER_BYTES) throw new Error('Invalid installer receipt.');
  if (!fs.lstatSync(filename).isFile()) throw new Error('Invalid installer file.');
  const fd = fs.openSync(filename, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size !== expectedSize) throw new Error('Unexpected installer size.');
    const hash = crypto.createHash('sha256');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let received = 0;
    while (received < expectedSize) {
      const count = fs.readSync(fd, buffer, 0, Math.min(buffer.length, expectedSize - received), null);
      if (count === 0) throw new Error('Incomplete installer file.');
      received += count;
      hash.update(buffer.subarray(0, count));
    }
    const after = fs.fstatSync(fd);
    if (after.size !== expectedSize || after.mtimeMs !== stat.mtimeMs || hash.digest('hex') !== expectedHash.toLowerCase()) throw new Error('Checksum verification failed.');
  } finally { fs.closeSync(fd); }
}

async function removeUpdateFile(filename) {
  try { await fs.promises.unlink(filename); }
  catch (error) { if (error?.code !== 'ENOENT') throw error; }
}

async function downloadBinary(url, destination, expectedHash, expectedSize) {
  if (!/^[a-f0-9]{64}$/i.test(expectedHash) || !Number.isSafeInteger(expectedSize) || expectedSize < MIN_INSTALLER_BYTES || expectedSize > MAX_INSTALLER_BYTES) throw new Error('Invalid installer receipt.');
  const response = await fetch(url, { headers: { 'User-Agent': `${PRODUCT_NAME}/${app.getVersion()}` }, redirect: 'follow', signal: AbortSignal.timeout(30 * 60_000) });
  assertUpdateResponse(response);
  const reader = response.body.getReader();
  const temporary = `${destination}.part`;
  let handle;
  let ownsTemporary = false;
  let received = 0;
  try {
    const declared = Number(response.headers.get('content-length') || 0);
    if (!Number.isSafeInteger(declared) || declared < 0 || (declared !== 0 && declared !== expectedSize)) throw new Error('Unexpected installer size.');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    await removeUpdateFile(temporary);
    handle = await fs.promises.open(temporary, 'wx', 0o600);
    ownsTemporary = true;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      received += chunk.length;
      if (received > expectedSize) throw new Error('Installer exceeds expected size.');
      // FileHandle.write can legally write fewer bytes than requested.
      for (let offset = 0; offset < chunk.length;) {
        const { bytesWritten } = await handle.write(chunk, offset, chunk.length - offset);
        if (!Number.isSafeInteger(bytesWritten) || bytesWritten <= 0 || bytesWritten > chunk.length - offset) throw new Error('Incomplete installer write.');
        offset += bytesWritten;
      }
      const progress = Math.max(1, Math.min(99, Math.round(received / expectedSize * 100)));
      setUpdateState({ progress });
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(progress / 100);
    }
    await handle.close();
    handle = undefined;
    if (received !== expectedSize) throw new Error('Incomplete installer download.');
    verifyInstallerFile(temporary, expectedHash, expectedSize);
    await removeUpdateFile(destination);
    await fs.promises.rename(temporary, destination);
    ownsTemporary = false;
    return destination;
  } finally {
    try {
      // On Windows a file must be closed before unlinking it.
      if (handle) await handle.close();
    } finally {
      try {
        if (ownsTemporary) await removeUpdateFile(temporary);
      } finally {
        try { await reader.cancel(); } catch { /* preserve original download failure */ }
        reader.releaseLock();
      }
    }
  }
}

async function downloadUpdate() {
  if (!pendingRelease || updateState.status !== 'available') return sanitizedUpdateState();
  setUpdateState({ status: 'downloading', progress: 1, message: `Λήψη έκδοσης ${pendingRelease.version}…` });
  try {
    const line = (await downloadText(pendingRelease.checksumUrl)).trim().split(/\r?\n/).find(Boolean) || '';
    const match = /^([a-f0-9]{64})\s+\*?(.+?)\s*$/i.exec(line);
    if (!match || match[2] !== pendingRelease.installerName) throw new Error('Invalid checksum metadata.');
    downloadedInstaller = await downloadBinary(pendingRelease.installerUrl, path.join(userDataPath('updates'), pendingRelease.installerName), match[1], pendingRelease.installerSize);
    downloadedInstallerReceipt = { release: pendingRelease, filename: downloadedInstaller, hash: match[1].toLowerCase(), size: pendingRelease.installerSize };
    setUpdateState({ status: 'ready', progress: 100, message: `Η έκδοση ${pendingRelease.version} είναι έτοιμη.` });
  } catch {
    downloadedInstaller = null;
    downloadedInstallerReceipt = null;
    setUpdateState({ status: 'error', progress: 0, message: 'Η λήψη ή επαλήθευση απέτυχε. Δεν εγκαταστάθηκε τίποτα.' });
  } finally {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(-1);
  }
  return sanitizedUpdateState();
}

function powershellLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function installDownloadedUpdate() {
  if (!downloadedInstaller || !pendingRelease || updateState.status !== 'ready') throw new Error('No verified update is ready.');
  const receipt = downloadedInstallerReceipt;
  try {
    if (!receipt || receipt.release !== pendingRelease || receipt.filename !== downloadedInstaller || receipt.size !== pendingRelease.installerSize) throw new Error('Update receipt changed.');
    verifyInstallerFile(receipt.filename, receipt.hash, receipt.size);
  } catch {
    downloadedInstaller = null;
    downloadedInstallerReceipt = null;
    setUpdateState({ status: 'error', progress: 0, message: 'Το επαληθευμένο αρχείο δεν είναι έγκυρο. Έλεγξε ξανά για ενημέρωση.' });
    return sanitizedUpdateState();
  }
  const currentExe = process.execPath;
  const command = [
    "$ErrorActionPreference = 'Stop'",
    'Start-Sleep -Milliseconds 1500',
    // Repeat the hash immediately before the helper launches the installer,
    // including the delay after this process shuts down. Do not execute a
    // missing or changed file. This is not a same-user tamper-proof sandbox.
    `try { if ((Get-FileHash -LiteralPath ${powershellLiteral(receipt.filename)} -Algorithm SHA256).Hash -ne ${powershellLiteral(receipt.hash)}) { throw 'Checksum verification failed.' } } catch { Start-Process -FilePath ${powershellLiteral(currentExe)}; exit 1 }`,
    `$setup = Start-Process -FilePath ${powershellLiteral(receipt.filename)} -ArgumentList '/S' -PassThru -Wait`,
    `if ($setup.ExitCode -eq 0) { Start-Process -FilePath ${powershellLiteral(currentExe)} }`,
  ].join('; ');
  const helper = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', command], { detached: true, stdio: 'ignore', windowsHide: true });
  helper.unref();
  setUpdateState({ status: 'installing', message: 'Εγκατάσταση ενημέρωσης και επανεκκίνηση…' });
  quitting = true;
  stopBackend();
  setTimeout(() => app.quit(), 100);
  return sanitizedUpdateState();
}

async function promptForAvailableUpdate() {
  if (updatePromptActive || !mainWindow || mainWindow.isDestroyed() || !pendingRelease || updateState.status !== 'available') return;
  updatePromptActive = true;
  const release = pendingRelease;
  try {
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'info', title: `${PRODUCT_NAME} — Ενημέρωση`, message: `Νέα έκδοση ${release.version}`,
      detail: 'Θα ληφθεί από το επίσημο GitHub Release και θα επαληθευτεί με SHA-256 πριν γίνει διαθέσιμη για εγκατάσταση.',
      buttons: ['Λήψη ενημέρωσης', 'Αργότερα'], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (choice.response !== 0 || release !== pendingRelease || updateState.status !== 'available') return;
    await downloadUpdate();
    if (release !== pendingRelease || updateState.status !== 'ready' || !downloadedInstaller || !mainWindow || mainWindow.isDestroyed()) return;
    const installer = downloadedInstaller;
    const install = await dialog.showMessageBox(mainWindow, {
      type: 'info', title: `${PRODUCT_NAME} — Έτοιμη ενημέρωση`, message: `Η έκδοση ${release.version} είναι έτοιμη`,
      detail: 'Το MyFinHub θα κλείσει, θα εγκαταστήσει την επαληθευμένη ενημέρωση και θα ανοίξει ξανά. Χωρίς πληρωμένο Windows certificate μπορεί να εμφανιστεί Unknown publisher / SmartScreen.',
      buttons: ['Εγκατάσταση & επανεκκίνηση', 'Αργότερα'], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (install.response === 0 && release === pendingRelease && installer === downloadedInstaller && updateState.status === 'ready') installDownloadedUpdate();
  } catch {
    if (release === pendingRelease && ['available', 'ready'].includes(updateState.status)) {
      setUpdateState({ message: 'Η επιβεβαίωση ενημέρωσης δεν ολοκληρώθηκε. Μπορείς να συνεχίσεις από τις ρυθμίσεις.' });
    }
  } finally {
    updatePromptActive = false;
  }
}

function scheduleAutomaticUpdateChecks() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  if (updateTimer) clearInterval(updateTimer);
  setTimeout(() => void checkForUpdates(false), 5_000);
  updateTimer = setInterval(() => void checkForUpdates(false), UPDATE_CHECK_INTERVAL_MS);
  updateTimer.unref?.();
}

function isMainSender(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

function isSetupSender(event) {
  if (!setupWindow || setupWindow.isDestroyed() || event.sender !== setupWindow.webContents) return false;
  try {
    const url = new URL(event.senderFrame.url);
    return url.protocol === 'file:' && url.pathname.toLowerCase().endsWith('/setup.html');
  } catch { return false; }
}

function isLegacyLockSender(event) {
  if (!isMainSender(event) || event.senderFrame !== mainWindow.webContents.mainFrame || !mainOrigin) return false;
  try { return new URL(event.senderFrame.url).origin === mainOrigin; } catch { return false; }
}

async function requireLegacyLockAccess(event) {
  if (!isLegacyLockSender(event)) throw new Error('Unauthorized IPC sender.');
  // Canonical endpoint proves current owner, AAL2 and active session.
  const response = await event.sender.session.fetch(new URL('/api/auth/app-lock', mainOrigin).href, {
    method: 'GET', credentials: 'include', cache: 'no-store',
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error('APP_LOCK_AUTH_REQUIRED');
  const state = await response.json();
  if (state?.ok !== true || state.enabled !== false || !isLegacyLockSender(event)) throw new Error('APP_LOCK_LEGACY_UNAVAILABLE');
}

function registerIpcHandlers() {
  registerAppLockIpc({ isTrustedSender: isLegacyLockSender, requireLegacyAccess: requireLegacyLockAccess });
  ipcMain.on('myfinhub:caption-theme', (event, theme) => {
    if (!isLegacyLockSender(event) || !['light', 'dark'].includes(theme)) return;
    captionTheme = theme;
    refreshCaptionTheme();
  });
  ipcMain.handle('myfinhub:get-info', event => {
    if (!isMainSender(event) && !isSetupSender(event)) throw new Error('Unauthorized IPC sender.');
    return { productName: PRODUCT_NAME, version: app.getVersion(), packaged: app.isPackaged };
  });
  ipcMain.handle('myfinhub:get-update-state', event => { if (!isMainSender(event)) throw new Error('Unauthorized IPC sender.'); return sanitizedUpdateState(); });
  ipcMain.handle('myfinhub:check-updates', event => { if (!isMainSender(event)) throw new Error('Unauthorized IPC sender.'); return checkForUpdates(true); });
  ipcMain.handle('myfinhub:download-update', (event, version) => {
    if (!isMainSender(event)) throw new Error('Unauthorized IPC sender.');
    if (typeof version !== 'string' || version !== pendingRelease?.version) throw new Error('Update selection changed.');
    return downloadUpdate();
  });
  ipcMain.handle('myfinhub:install-update', (event, version) => {
    if (!isMainSender(event)) throw new Error('Unauthorized IPC sender.');
    if (typeof version !== 'string' || version !== pendingRelease?.version) throw new Error('Update selection changed.');
    return installDownloadedUpdate();
  });
  // The renderer has no Node filesystem or privileged database credentials.
  // Backup snapshots are fetched by main from authenticated server GET /api/data.
  const assertBackupSender = event => {
    if (!isMainSender(event) || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('Unauthorized backup IPC sender.');
    if (!desktopBackupStore) throw new Error('Το τοπικό backup δεν είναι διαθέσιμο.');
  };
  // Never trust a renderer claim to be logged in. Check server-side owner+AAL2
  // authorization for every local-finance-file operation. Chromium sends the
  // existing HttpOnly session cookies; no token is transferred to JavaScript.
  const readAuthorizedFinanceBackup = async unlockToken => {
    // Backend verifies the ephemeral ticket against the owner session.
    // A renderer-provided value cannot bypass the PIN or finance RLS.
    if (typeof unlockToken !== 'string' || (unlockToken && !/^[a-zA-Z0-9_-]{43}$/.test(unlockToken))) {
      throw new Error('Μη έγκυρο αναγνωριστικό ξεκλειδώματος PIN.');
    }
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('Desktop session unavailable.');
    const origin = new URL(mainWindow.webContents.getURL());
    if (origin.protocol !== 'http:' || origin.hostname !== LOOPBACK) throw new Error('Untrusted desktop origin.');
    const response = await mainWindow.webContents.session.fetch(new URL('/api/data', origin).href, {
      method: 'GET', credentials: 'include', cache: 'no-store',
      headers: { accept: 'application/json', ...(unlockToken ? { 'x-myfinhub-app-unlock': unlockToken } : {}) },
    });
    if (!response.ok) throw new Error('Η πρόσβαση στο backup απαιτεί σύνδεση ιδιοκτήτη, TOTP και ξεκλείδωμα PIN όταν είναι ενεργό.');
    const snapshot = await response.json();
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.data ||
        typeof snapshot.revision !== 'string') throw new Error('Αποτυχία επαλήθευσης δεδομένων backup.');
    return snapshot;
  };
  const requireBackupAccess = async (event, unlockToken) => {
    assertBackupSender(event);
    return readAuthorizedFinanceBackup(unlockToken);
  };
  ipcMain.handle('myfinhub:backup-report-failure', async (event, unlockToken) => {
    await requireBackupAccess(event, unlockToken);
    desktopBackupStore.reportFailure();
    return true;
  });
  ipcMain.handle('myfinhub:backup-status', async (event, unlockToken) => {
    const snapshot = await requireBackupAccess(event, unlockToken);
    // Derive current revision from owner+AAL2+PIN /api/data, never renderer input.
    return { ...desktopBackupStore.status(), currentRevision: snapshot.revision };
  });
  ipcMain.handle('myfinhub:backup-save', async (event, unlockToken) => {
    const snapshot = await requireBackupAccess(event, unlockToken);
    // Authoritative fetch in main: reject forged/stale renderer-provided finance
    // payloads and use the same owner+AAL2 backend as all other finance reads.
    return desktopBackupStore.save({ data: snapshot.data, revision: snapshot.revision });
  });
  ipcMain.handle('myfinhub:backup-restore-candidate', async (event, name, unlockToken) => {
    await requireBackupAccess(event, unlockToken);
    return desktopBackupStore.restoreCandidate(name);
  });
  ipcMain.handle('myfinhub:backup-choose-folder', async (event, unlockToken) => {
    await requireBackupAccess(event, unlockToken);
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Επιλογή φακέλου αντιγράφων MyFinHub',
      defaultPath: desktopBackupStore.folder(),
      properties: ['openDirectory', 'createDirectory'],
    });
    // Recheck after the native dialog even on cancellation: returning the
    // backup catalog is itself a privileged read.
    await requireBackupAccess(event, unlockToken);
    if (picked.canceled || !picked.filePaths[0]) return desktopBackupStore.status();
    return desktopBackupStore.setFolder(picked.filePaths[0]);
  });
  ipcMain.handle('myfinhub:backup-open-folder', async (event, unlockToken) => {
    await requireBackupAccess(event, unlockToken);
    desktopBackupStore.initialize();
    const error = await shell.openPath(desktopBackupStore.folder());
    if (error) throw new Error('Ο φάκελος backup δεν άνοιξε.');
    return true;
  });
  ipcMain.handle('myfinhub:get-setup-state', event => {
    if (!isSetupSender(event)) throw new Error('Unauthorized IPC sender.');
    return savedSetupState();
  });
  ipcMain.handle('myfinhub:copy-setup-diagnostics', event => {
    if (!isSetupSender(event)) throw new Error('Unauthorized IPC sender.');
    if (!lastSetupDiagnostic) return { ok: false };
    clipboard.writeText(formatDiagnostic(lastSetupDiagnostic, app.getVersion()));
    return { ok: true };
  });
  ipcMain.handle('myfinhub:save-setup', async (event, value) => {
    if (!isSetupSender(event)) throw new Error('Unauthorized IPC sender.');
    let config = null;
    let cardVaultKey = '';
    let keyVersion = 1;
    lastSetupDiagnostic = null;
    sendSetupProgress({ progress: 15, step: 1, message: 'Έλεγχος μορφής των στοιχείων σύνδεσης…', error: null });
    try {
      config = normalizePublicConfig(value);
      cardVaultKey = normalizeCardVaultKey(value?.cardVaultKey);
      keyVersion = normalizeKeyVersion(value?.cardVaultKeyVersion);
      sendSetupProgress({ progress: 28, step: 1, message: 'Επαλήθευση Supabase URL και publishable key…' });
      await preflightSupabase(config, { userAgent: `${PRODUCT_NAME}/${app.getVersion()} WindowsDesktop` });
      sendSetupProgress({ progress: 46, step: 2, message: 'Η σύνδεση Supabase επαληθεύτηκε. Αποθήκευση public config…' });
      try { writePrivateJson(userDataPath('runtime-config.json'), config); }
      catch (error) {
        throw startupError('CONFIG_PERSIST_FAILED', 'secure-storage', 'Η ρύθμιση Supabase δεν μπόρεσε να αποθηκευτεί στον Windows λογαριασμό.', error instanceof Error ? error.message : String(error));
      }
      if (cardVaultKey) {
        sendSetupProgress({ progress: 58, step: 2, message: 'Κρυπτογράφηση card-vault key με Windows DPAPI…' });
        storeRuntimeSecrets(cardVaultKey, keyVersion);
      } else {
        sendSetupProgress({ progress: 58, step: 2, message: fs.existsSync(userDataPath('runtime-secrets.json')) ? 'Διατήρηση του ήδη αποθηκευμένου card-vault key.' : 'Δεν δόθηκε card-vault key — συνέχεια χωρίς τοπικό card vault.' });
      }
      sendSetupProgress({ progress: 70, step: 3, message: 'Επαλήθευση αποθηκευμένης ρύθμισης και εκκίνηση local backend…' });
      const storedConfig = loadRuntimeConfig();
      const storedSecrets = loadRuntimeSecrets();
      const { origin, runtime } = await startBackend(storedConfig, storedSecrets);
      sendSetupProgress({ progress: 92, step: 3, message: 'Η local υπηρεσία είναι έτοιμη. Άνοιγμα MyFinHub…' });
      createWindow(origin, runtime);
      sendSetupProgress({ progress: 100, step: 4, message: 'Ολοκληρώθηκε. Το MyFinHub ανοίγει τώρα.', error: null });
      const currentSetup = setupWindow;
      setTimeout(() => {
        if (currentSetup && !currentSetup.isDestroyed()) currentSetup.close();
      }, 250);
      return { ok: true };
    } catch (error) {
      stopBackend();
      const diagnostic = recordSetupFailure(error, '', [config?.supabasePublishableKey, cardVaultKey]);
      return { ok: false, error: diagnostic };
    }
  });
}

async function startConfiguredApplication() {
  if (startingConfiguredApp || mainWindow) return;
  startingConfiguredApp = true;
  try {
    const config = loadRuntimeConfig();
    const secrets = loadRuntimeSecrets();
    const { origin, runtime } = await startBackend(config, secrets);
    createWindow(origin, runtime);
  } finally { startingConfiguredApp = false; }
}

async function launch() {
  try {
    app.setAppUserModelId(APP_ID);
    configureSessionPermissions();
    registerIpcHandlers();
    desktopBackupStore = createDesktopBackupStore({
      userData: app.getPath('userData'),
      documents: app.getPath('documents'),
    });
    // Idempotent local backup catalog initialized during first installed launch.
    // No Supabase admin key or cloud DB provision is used by the installer.
    try { desktopBackupStore.initialize(); }
    catch (error) { console.error('Desktop backup initialization failed:', error instanceof Error ? error.message : String(error)); }
    migrateLegacyDesktopConfig();
    applyPendingProvision();
    if (!runtimeConfigExists()) { createSetupWindow(); return; }
    sendSetupProgress({ progress: 70, step: 3, message: 'Φόρτωση αποθηκευμένης ρύθμισης και εκκίνηση local backend…', error: null });
    await startConfiguredApplication();
  } catch (error) {
    recordSetupFailure(error);
    createSetupWindow();
  }
}

if (singleInstance) {
  app.whenReady().then(launch);
  app.on('before-quit', () => { quitting = true; if (updateTimer) clearInterval(updateTimer); stopBackend(); });
  app.on('window-all-closed', () => app.quit());
}