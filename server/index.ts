import express from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessTokenAal, assertMutationSessionOrigin, beginTotpEnrollment, challengeTotp, clearSessionCookies, clearSessionCookiesIfCookie, getTotpFactors, requireSession, revokeSession, setSessionCookies, signInWithPassword, verifyTotp } from './auth.js';
import { handleAccountMetadataRequest } from './accountMetadataHandler.js';
import { handleAccountSecurityRequest } from './accountSecurityHandler.js';
import { handleCardVaultRequest } from './cardVaultHandler.js';
import { endCurrentDeviceSession } from './deviceSessionRegistry.js';
import { handleDeviceSessionsRequest } from './deviceSessionsHandler.js';
import { handleAndroidLocalLockRequest } from './androidLocalLockHandler.js';
import { handleAndroidBiometricRequest } from './androidBiometricHandler.js';
import { handleAppLockRequest } from './appLockHandler.js';
import { ApiError, assertSameOrigin, handleApi, methodNotAllowed, requestHeader, sendJson } from './http.js';
import { backupStore, DATA_SOURCE, isOwner, moveHistory, readHistory, readStore, writeMutableState, writeStore } from './storage.js';
import { parseMutableWrite } from './stateValidation.js';
import { isAuthRejection } from './upstream.js';
import { validateCompleteFinanceData } from './financeDataValidation.js';
import { MAX_FINANCE_DOCUMENT_BYTES } from '../src/lib/limits.js';
import { isValidDateStamp } from '../src/lib/dateOnly.js';

const app = express();
app.disable('x-powered-by');

if (process.env.RHEOMIQ_DESKTOP === '1') {
  const csp = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://ahsukppxwaiagampsuzb.supabase.co; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self' blob:";
  app.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });
}

app.use(express.json({ limit: MAX_FINANCE_DOCUMENT_BYTES, strict: true }));
app.use((error: any, _req: any, res: any, next: any) => {
  if (error?.type === 'entity.too.large') {
    void handleApi(res, async () => { throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request is too large.'); });
    return;
  }
  if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
    void handleApi(res, async () => { throw new ApiError(400, 'INVALID_JSON', 'Invalid JSON payload.'); });
    return;
  }
  next(error);
});

async function requireFinanceSession(req: any, res: any) {
  const session = await requireSession(req, res, { allowBearer: true });
  if (!(await isOwner(session.accessToken))) {
    clearSessionCookiesIfCookie(req, res, session);
    throw new ApiError(401, 'AUTH_REQUIRED', 'Authentication required.');
  }
  if (accessTokenAal(session.accessToken) !== 'aal2') {
    throw new ApiError(403, 'MFA_REQUIRED', 'Verification required.');
  }
  return session;
}

app.get('/api/health', (_req, res) => void handleApi(res, async () => sendJson(res, 200, { ok: true, app: 'RheomIQ' })));

app.post('/api/auth/login', (req, res) => void handleApi(res, async () => {
  assertSameOrigin(req);
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || email.length > 254 || !email.includes('@') || password.length < 8 || password.length > 512) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }
  let tokens;
  try {
    tokens = await signInWithPassword(email, password);
  } catch (error) {
    if (isAuthRejection(error)) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    throw error;
  }
  if (!tokens.access_token || !tokens.refresh_token || !(await isOwner(tokens.access_token))) {
    await revokeSession(tokens.access_token);
    clearSessionCookies(req, res);
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }
  setSessionCookies(req, res, tokens);
  const factors = await getTotpFactors(tokens.access_token);
  const hasVerifiedTotp = factors.some(factor => factor.status === 'verified');
  const aal2 = accessTokenAal(tokens.access_token) === 'aal2';
  sendJson(res, 200, {
    authenticated: aal2,
    email: tokens.user?.email || email,
    mfaRequired: !aal2 && hasVerifiedTotp,
    mfaEnrollmentRequired: !aal2 && !hasVerifiedTotp,
  });
}));

app.get('/api/auth/session', (req, res) => void handleApi(res, async () => {
  const session = await requireSession(req, res);
  if (!(await isOwner(session.accessToken))) {
    clearSessionCookies(req, res);
    throw new ApiError(401, 'AUTH_REQUIRED', 'Authentication required.');
  }
  const factors = await getTotpFactors(session.accessToken);
  const hasVerifiedTotp = factors.some(factor => factor.status === 'verified');
  const aal2 = accessTokenAal(session.accessToken) === 'aal2';
  sendJson(res, 200, {
    authenticated: aal2,
    email: session.user.email || null,
    mfaRequired: !aal2 && hasVerifiedTotp,
    mfaEnrollmentRequired: !aal2 && !hasVerifiedTotp,
  });
}));

app.post('/api/auth/mfa/enroll', (req, res) => void handleApi(res, async () => {
  assertSameOrigin(req);
  const session = await requireSession(req, res);
  if (!(await isOwner(session.accessToken))) {
    clearSessionCookies(req, res);
    throw new ApiError(401, 'AUTH_REQUIRED', 'Authentication required.');
  }
  const enrollment = await beginTotpEnrollment(session.accessToken);
  sendJson(res, 200, { factorId: enrollment.id, qrCode: enrollment.totp!.qr_code!, secret: enrollment.totp!.secret! });
}));

app.post('/api/auth/mfa/verify', (req, res) => void handleApi(res, async () => {
  assertSameOrigin(req);
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const requestedFactorId = typeof req.body?.factorId === 'string' ? req.body.factorId.trim() : '';
  if (!/^\d{6}$/.test(code)) throw new ApiError(401, 'INVALID_MFA_CODE', 'Invalid verification code.');
  const session = await requireSession(req, res);
  if (!(await isOwner(session.accessToken))) {
    clearSessionCookies(req, res);
    throw new ApiError(401, 'AUTH_REQUIRED', 'Authentication required.');
  }
  const factors = requestedFactorId ? [] : await getTotpFactors(session.accessToken);
  const factorId = requestedFactorId || factors.find(item => item.status === 'verified')?.id;
  if (!factorId) throw new ApiError(401, 'MFA_NOT_CONFIGURED', 'Verification is unavailable.');
  try {
    const challenge = await challengeTotp(session.accessToken, factorId);
    const tokens = await verifyTotp(session.accessToken, factorId, challenge.id, code);
    if (!tokens.access_token || !tokens.refresh_token || accessTokenAal(tokens.access_token) !== 'aal2' || !(await isOwner(tokens.access_token))) {
      throw new Error('MFA verification did not produce an owner AAL2 session.');
    }
    setSessionCookies(req, res, tokens);
    sendJson(res, 200, { authenticated: true, email: tokens.user?.email || session.user.email || null });
  } catch (error) {
    if (isAuthRejection(error)) throw new ApiError(401, 'INVALID_MFA_CODE', 'Invalid verification code.');
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, 'INVALID_MFA_CODE', 'Invalid verification code.');
  }
}));

app.post('/api/auth/logout', (req, res) => void handleApi(res, async () => {
  assertSameOrigin(req);
  try {
    const session = await requireSession(req, res);
    await endCurrentDeviceSession(session.accessToken, session.user.id);
    await revokeSession(session.accessToken);
  } catch { /* idempotent */ }
  clearSessionCookies(req, res);
  sendJson(res, 200, { authenticated: false });
}));

// Keep the local/Desktop route surface aligned with Vercel's compatibility rewrites; the web deployment reuses existing entrypoints to stay inside the 12-function production budget.
app.all('/api/auth/account', (req, res) => void handleAccountSecurityRequest(req, res));
app.all('/api/auth/devices', (req, res) => void handleDeviceSessionsRequest(req, res));
app.all('/api/auth/app-lock', (req, res) => void handleAppLockRequest(req, res));
app.all('/api/auth/app-lock-native', (req, res) => void handleAndroidLocalLockRequest(req, res));
app.all('/api/auth/app-lock-biometric', (req, res) => void handleAndroidBiometricRequest(req, res));

app.get('/api/data', (req, res) => void handleApi(res, async () => {
  const session = await requireFinanceSession(req, res);
  sendJson(res, 200, await readStore(session.accessToken));
}));

app.put('/api/data', (req, res) => void handleApi(res, async () => {
  const session = await requireFinanceSession(req, res);
  assertMutationSessionOrigin(req, session);
  const body = parseMutableWrite(req.body);
  sendJson(res, 200, await writeMutableState(body.state, body.updatedAt, requestHeader(req, 'if-match'), requestHeader(req, 'x-rheomiq-history-generation'), body.historyLabel ?? 'Οικονομική αλλαγή', session.accessToken));
}));

app.get('/api/history', (req, res) => void handleApi(res, async () => {
  const session = await requireFinanceSession(req, res);
  sendJson(res, 200, await readHistory(session.accessToken));
}));

app.post('/api/history', (req, res) => void handleApi(res, async () => {
  const session = await requireFinanceSession(req, res);
  assertMutationSessionOrigin(req, session);
  const action = req.body?.action;
  const updatedAt = req.body?.updatedAt;
  if ((action !== 'undo' && action !== 'redo') || !isValidDateStamp(updatedAt) || Object.keys(req.body || {}).some(key => key !== 'action' && key !== 'updatedAt')) {
    throw new ApiError(400, 'INVALID_HISTORY', 'The change-history request is invalid.');
  }
  sendJson(res, 200, await moveHistory(action, updatedAt, requestHeader(req, 'if-match'), requestHeader(req, 'x-rheomiq-history-generation'), session.accessToken));
}));

app.all('/api/account-metadata', (req, res) => void handleAccountMetadataRequest(req, res));
app.all('/api/card-secrets', (req, res) => void handleCardVaultRequest(req, res));

app.post('/api/import', (req, res) => void handleApi(res, async () => {
  const session = await requireFinanceSession(req, res);
  assertMutationSessionOrigin(req, session);
  if (requestHeader(req, 'x-rheomiq-confirm-import') !== 'replace') throw new ApiError(400, 'IMPORT_CONFIRMATION_REQUIRED', 'Import confirmation is required.');
  validateCompleteFinanceData(req.body);
  // Keep the Express/Windows API identical to the serverless import boundary:
  // browser If-Match opts into the atomic checked RPC, while header-less
  // approved native clients retain their backwards-compatible import path.
  const revision=requestHeader(req,'if-match');
  sendJson(res, 200, await writeStore(req.body, revision||undefined, true, session.accessToken));
}));

app.post('/api/backup', (req, res) => void handleApi(res, async () => {
  const session = await requireFinanceSession(req, res);
  assertMutationSessionOrigin(req, session);
  sendJson(res, 200, { path: await backupStore(session.accessToken) });
}));

// Known API paths must stay distinguishable from unknown routes. Vercel handlers
// already return 405 for unsupported methods; keep the local/Windows host aligned.
const knownMethodFallback = (route: string, allowed: string[]) => {
  app.all(route, (_req, res) => void handleApi(res, async () => methodNotAllowed(res, allowed)));
};
knownMethodFallback('/api/health', ['GET']);
knownMethodFallback('/api/auth/login', ['POST']);
knownMethodFallback('/api/auth/session', ['GET']);
knownMethodFallback('/api/auth/mfa/enroll', ['POST']);
knownMethodFallback('/api/auth/mfa/verify', ['POST']);
knownMethodFallback('/api/auth/logout', ['POST']);
knownMethodFallback('/api/data', ['GET', 'PUT']);
knownMethodFallback('/api/history', ['GET', 'POST']);
knownMethodFallback('/api/import', ['POST']);
knownMethodFallback('/api/backup', ['POST']);

app.all('/api/{*splat}', (_req, res) => void handleApi(res, async () => { throw new ApiError(404, 'API_NOT_FOUND', 'API route not found.'); }));

const serveDist = process.argv.includes('--serve-dist') || process.env.NODE_ENV === 'production';
if (serveDist) {
  const configuredDist = process.env.RHEOMIQ_DIST_DIR?.trim();
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dist = configuredDist ? path.resolve(configuredDist) : path.resolve(here, '..', 'dist');
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  const indexFile = path.join(dist, 'index.html');
  const notFoundFile = path.join(dist, '404.html');
  // Load the two HTML documents once at startup so repeated document requests do
  // not perform filesystem work inside request handlers.
  const indexDocument = readFileSync(indexFile, 'utf8');
  const notFoundDocument = readFileSync(notFoundFile, 'utf8');
  app.get(['/', '/index.html'], (_req, res) => res.type('html').send(indexDocument));
  app.get('/{*splat}', (_req, res) => res.status(404).type('html').send(notFoundDocument));
}

const port = Number(process.env.RHEOMIQ_PORT || process.env.PORT || 4317);
const host = process.env.RHEOMIQ_HOST || '127.0.0.1';
// Isolated staging branch only: USB mode must never listen on a public interface,
// run in Vercel, or point at a remote database. The production branch has no USB mode.
if (process.env.MYFINHUB_ANDROID_USB_TEST && (
  process.env.MYFINHUB_ANDROID_USB_TEST !== '1' || process.env.SUPABASE_URL !== 'http://127.0.0.1:54321' ||
  process.env.RHEOMIQ_HOST !== '127.0.0.1' || process.env.RHEOMIQ_PORT !== '4317' ||
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.RHEOMIQ_DESKTOP
)) throw new Error('Rejected non-loopback isolated Android USB server configuration');
if (!process.env.VERCEL) {
  const listener = app.listen(port, host, () => {
    const address = listener.address();
    const actualPort = typeof address === 'object' && address ? address.port : port;
    const origin = `http://${host}:${actualPort}`;
    if (process.env.RHEOMIQ_DESKTOP === '1') console.log(`RHEOMIQ_DESKTOP_READY=${origin}`);
    console.log(`RheomIQ server: ${origin} (${DATA_SOURCE})`);
  });
}

export default app;
