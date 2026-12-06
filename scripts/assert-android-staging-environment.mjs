// Isolated physical-device staging build only. A mistaken production target fails closed.
import { X509Certificate } from 'node:crypto';
const expected = 'https://ikbhuofrkdhbojeecxmf.supabase.co';
const env = process.env;
const hex64 = /^[0-9a-f]{64}$/;
const productionSigner = '4fbb940a1b51ab62b73d3b7a5b47f45c140f35c56c4a524734145999871ccb53';
const check = (condition, name) => { if (!condition) throw new Error('Invalid isolated staging configuration: ' + name); };
const usb = env.MYFINHUB_ANDROID_USB_TEST === '1';
const usbTarget = usb && env.SUPABASE_URL === 'http://127.0.0.1:54321' &&
  env.RHEOMIQ_HOST === '127.0.0.1' && env.RHEOMIQ_PORT === '4317' &&
  !env.VERCEL && !env.VERCEL_ENV && !env.RHEOMIQ_DESKTOP;
check(usbTarget || (!env.MYFINHUB_ANDROID_USB_TEST && env.SUPABASE_URL === expected), 'isolated SUPABASE_URL and USB host');
check(/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? ''), 'SUPABASE_PUBLISHABLE_KEY');
check(!env.SUPABASE_SECRET_KEY && !env.SUPABASE_SERVICE_ROLE_KEY, 'no service-role credentials');
check(hex64.test(env.CARD_VAULT_KEY ?? '') && env.CARD_VAULT_KEY_VERSION === '1', 'staging-only card vault key');
check(hex64.test(env.MYFINHUB_ANDROID_BIOMETRIC_BRIDGE_KEY_HEX ?? ''), 'staging-only native proof bridge');
check(hex64.test(env.MYFINHUB_ANDROID_APK_SIGNER_SHA256 ?? '') && env.MYFINHUB_ANDROID_APK_SIGNER_SHA256 !== productionSigner, 'distinct staging APK signer fingerprint');
// Match configuredBiometricTrust: canonical unpadded base64url DER certificates,
// not PEM strings. Staging operational provisioning uses the official Google roots.
function validRoots(raw) {
  try {
    if (!raw || raw.length > 50000) return false;
    const roots = JSON.parse(raw);
    if (!Array.isArray(roots) || roots.length < 1 || roots.length > 4) return false;
    return roots.every(value => {
      if (typeof value !== 'string' || value.length > Math.ceil(8192 * 4 / 3) || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
      const der = Buffer.from(value, 'base64url');
      if (der.length < 128 || der.length > 8192 || der.toString('base64url') !== value) return false;
      const cert = new X509Certificate(der);
      return cert.raw.equals(der) && cert.ca && cert.checkIssued(cert) && cert.verify(cert.publicKey);
    });
  } catch { return false; }
}
check(validRoots(env.MYFINHUB_ANDROID_ATTESTATION_ROOTS_JSON), 'canonical DER attestation roots');
console.log('PASS: isolated staging configuration (no secret values emitted)');
