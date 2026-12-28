'use strict';

const fs = require('node:fs');
const path = require('node:path');
const defaults = require('./runtime-defaults.cjs');

function requirePublicValue(name, value, placeholder) {
  const normalized = String(value || '').trim();
  if (!normalized || normalized === placeholder) {
    throw new Error(`${name} is missing from the controlled desktop release configuration.`);
  }
  return normalized;
}

function validatePublicConfig(urlValue, keyValue) {
  let parsed;
  try { parsed = new URL(urlValue); } catch { throw new Error('Invalid Supabase URL.'); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error('Supabase URL must be HTTPS.');
  }
  const key = String(keyValue || '').trim();
  if (!key || key.length > 4096 || /\s/.test(key)) throw new Error('Invalid Supabase publishable key.');
  if (/^sb_secret_/i.test(key)) throw new Error('Use the Supabase publishable/anon key, never a secret/service-role key.');
  if (/^eyJ/.test(key)) {
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString('utf8'));
      if (payload?.role === 'service_role') throw new Error('Use the Supabase publishable/anon key, never a service-role key.');
    } catch (error) {
      if (error instanceof Error && /service-role/.test(error.message)) throw error;
    }
  }
  return { url: parsed.toString().replace(/\/$/, ''), key };
}

function secureDelete(file) {
  let fd;
  try {
    const before = fs.lstatSync(file);
    // Never overwrite another file through an obsolete provisioning alias.
    // Unlink only the known legacy path for symlinks/hardlinks. For a small
    // regular single-link file, verify the opened object before overwriting.
    if (before.isFile() && !before.isSymbolicLink() && before.nlink === 1 &&
        before.size > 0 && before.size <= 1024 * 1024) {
      fd = fs.openSync(file, 'r+');
      const opened = fs.fstatSync(fd);
      if (opened.isFile() && opened.nlink === 1 && opened.dev === before.dev &&
          opened.ino === before.ino && opened.size === before.size) {
        fs.writeFileSync(fd, Buffer.alloc(opened.size));
      }
    }
  } catch { /* best effort; never fall back to writing through a path */ }
  finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* cleanup must not prevent startup */ }
    }
  }
  try { fs.unlinkSync(file); } catch { /* already absent / best effort */ }
}

// Developer/CI environments may override the public client config explicitly. Packaged releases
// normally use the controlled values in runtime-defaults.cjs so end users never provision them.
const controlledConfig = validatePublicConfig(
  String(process.env.SUPABASE_URL || requirePublicValue('SUPABASE_URL', defaults.supabaseUrl, '__MYFINHUB_SUPABASE_URL__')).trim(),
  String(process.env.SUPABASE_PUBLISHABLE_KEY || requirePublicValue('SUPABASE_PUBLISHABLE_KEY', defaults.supabasePublishableKey, '__MYFINHUB_SUPABASE_PUBLISHABLE_KEY__')).trim(),
);
process.env.SUPABASE_URL = controlledConfig.url;
process.env.SUPABASE_PUBLISHABLE_KEY = controlledConfig.key;
process.env.MYFINHUB_PRODUCTION_ORIGIN = String(defaults.productionOrigin || '').trim();

// A desktop binary must never receive the server-side card-vault encryption key through release
// configuration. Card-secret operations are proxied to the canonical production API instead.
delete process.env.CARD_VAULT_KEY;
delete process.env.CARD_VAULT_KEY_VERSION;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

// v1.2.0 and older could create local provisioning files, including a DPAPI-wrapped vault key or a
// short-lived pending file. Once the controlled public config above is available they are obsolete.
// Remove them before the legacy host can try to load them, so an old DPAPI payload can never block
// startup and a stale pending plaintext value cannot survive an upgrade.
const appData = String(process.env.APPDATA || '').trim();
if (appData) {
  for (const directory of ['MyFinHub', 'RheomIQ', 'rheomiq-desktop']) {
    for (const name of ['runtime-config.json', 'runtime-secrets.json', 'pending-provision.json']) {
      secureDelete(path.join(appData, directory, name));
    }
  }
}

require('./main.cjs');
