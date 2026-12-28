#!/usr/bin/env bash
# Only a disposable local PostgreSQL database on the CI runner. Never remote.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/local-postgres-smoke-common.sh"
assert_local_postgres_smoke_environment || exit 1
command -v psql >/dev/null || { echo 'Local psql is required' >&2; exit 1; }
sudo service postgresql start >/dev/null
QA_DB="myfinhub_repay_chronology_$$"
cleanup() { local_postgres_smoke dropdb --if-exists "$QA_DB" >/dev/null 2>&1 || true; }
trap cleanup EXIT
local_postgres_smoke createdb "$QA_DB"
local_postgres_smoke psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" <<'SQL'
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
CREATE SCHEMA private;
CREATE SCHEMA qa;
GRANT USAGE ON SCHEMA private, qa TO authenticated;
SQL
MIGRATION="supabase/migrations/20261112220000_guard_mutable_receivable_chronology.sql"
sed -n '/^-- BEGIN I22.05 ISOLATED LOCAL POSTGRES HELPERS/,/^-- END I22.05 ISOLATED LOCAL POSTGRES HELPERS/p' "$MIGRATION" |
  local_postgres_smoke psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" >/dev/null
local_postgres_smoke psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB"   -f scripts/recovery-fixtures/repayment-chronology-local.sql
echo "I22.05 disposable local PostgreSQL chronology helper proofs passed."
