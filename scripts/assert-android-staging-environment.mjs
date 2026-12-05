// Isolated physical-device staging build only. A mistaken production target fails closed.
const expected = 'https://ikbhuofrkdhbojeecxmf.supabase.co';
const env = process.env;
const hex64 = /^[0-9a-f]{64}$/;
const check = (condition, name) => { if (!condition) throw new Error('Invalid isolated staging configuration: ' + name); };
check(env.SUPABASE_URL === expected, 'SUPABASE_URL');
check(/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? ''), 'SUPABASE_PUBLISHABLE_KEY');
check(!env.SUPABASE_SECRET_KEY && !env.SUPABASE_SERVICE_ROLE_KEY, 'no service-role credentials');
check(hex64.test(env.CARD_VAULT_KEY ?? '') && env.CARD_VAULT_KEY_VERSION === '1', 'staging-only card vault key');
check(hex64.test(env.MYFINHUB_ANDROID_BIOMETRIC_BRIDGE_KEY_HEX ?? ''), 'staging-only native proof bridge');
check(hex64.test(env.MYFINHUB_ANDROID_APK_SIGNER_SHA256 ?? ''), 'staging APK signer fingerprint');
let roots;
try { roots = JSON.parse(env.MYFINHUB_ANDROID_ATTESTATION_ROOTS_JSON ?? 'null'); } catch { roots = null; }
check(Array.isArray(roots) && roots.length === 2 && roots.every(v => typeof v === 'string' && v.startsWith('-----BEGIN CERTIFICATE-----')), 'Google attestation roots');
console.log('PASS: isolated staging configuration (no secret values emitted)');
