# Windows startup diagnostics and recovery

MyFinHub for Windows keeps the desktop host, local Express backend and packaged frontend on the local machine. The controlled release uses application-owned public Supabase configuration; users do not provision infrastructure values.

## First-run and retry sequence

The bootstrap validates the application-owned public URL/key, strips privileged environment values, and makes a best-effort cleanup of obsolete local provisioning files. The host never reads, migrates or writes those files, even if cleanup fails. It starts the bundled Node.js local backend on `127.0.0.1`, waits for the readiness marker, and opens the packaged frontend. The backend keeps owner authentication and mandatory AAL2 protections.

A recovery retry uses the same validated public configuration from the host, performs an HTTPS preflight against Supabase Auth, starts the backend and opens the application. The recovery window reports real main-process progress and closes after success. No renderer-supplied configuration is accepted, and no new provisioning or local vault-key persistence occurs. Windows card-secret operations use the protected production API; encryption keys remain server-side.

## Recovery behavior

A startup failure keeps or reopens the recovery window with a stable error code, failing stage, user-facing explanation, bounded redacted technical detail, safe diagnostic copy, and a normal retry path. Concurrent retries do not start a second backend. Do not edit Supabase configuration or supply encryption keys to the installed application.

## Startup codes

Current startup classifications include:

- `DESKTOP_CONFIG_INVALID` / `DESKTOP_CONFIG_MISSING` — invalid or missing controlled public configuration;
- `SUPABASE_PREFLIGHT_REJECTED` / `SUPABASE_PREFLIGHT_TIMEOUT` / `SUPABASE_PREFLIGHT_FAILED` / `SUPABASE_PREFLIGHT_UNAVAILABLE` — rejected project/key or network preflight failure;
- `BACKEND_START_IN_PROGRESS` — another startup attempt is already running;
- `DESKTOP_RUNTIME_MISSING` — bundled Node.js runtime missing;
- `DESKTOP_BUNDLE_INCOMPLETE` — packaged server/frontend resources incomplete;
- `BACKEND_SPAWN_FAILED` / `BACKEND_START_TIMEOUT` / `BACKEND_EXITED_DURING_START` — local backend failed before readiness;
- `BACKEND_STOPPED` — backend stopped after readiness;
- `WINDOW_LOAD_FAILED` — Electron could not load the ready loopback frontend.

## Diagnostic privacy

Copied diagnostics are intentionally local and minimal. The diagnostic formatter redacts:

- the exact application-owned publishable key;
- `sb_publishable_*` and `sb_secret_*` key-shaped values;
- bearer tokens and JWT-shaped values;
- 64-character hexadecimal key material, including the supported hex form of `CARD_VAULT_KEY`.

The startup diagnostic path does not persist backend stderr, finance data, PAN/expiry/CVV, authentication cookies/tokens or card-vault plaintext. Captured backend output is bounded in memory and used only to explain the current failure.

## Reinstallation

Use a verified GitHub Release installer if a diagnostic reports a missing runtime or incomplete bundle. Reinstallation is not the default advice for configuration or network errors: check the reported network/configuration failure and retry from the recovery window first; use a verified installer if controlled release resources are invalid.
