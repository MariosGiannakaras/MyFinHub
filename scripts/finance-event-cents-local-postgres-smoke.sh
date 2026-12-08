#!/usr/bin/env bash
# Executes only in a disposable local database; never accepts hosted DB params.
set -euo pipefail
if env | grep -Eq '^(SUPABASE_URL|DATABASE_URL|PGHOST|PGSERVICE|PGSERVICEFILE)='; then
  echo "Refusing configured external PostgreSQL/Supabase connections" >&2
  exit 1
fi
command -v psql >/dev/null || { echo 'Local psql is required' >&2; exit 1; }
sudo service postgresql start >/dev/null
QA_DB="myfinhub_event_cents_$$"
cleanup() { sudo -u postgres dropdb --if-exists "$QA_DB" >/dev/null 2>&1 || true; }
trap cleanup EXIT
sudo -u postgres createdb "$QA_DB"
sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
CREATE SCHEMA private;
CREATE SCHEMA qa;
GRANT USAGE ON SCHEMA private,qa TO authenticated;
SQL
sed -n '/^-- BEGIN I22.02 ISOLATED LOCAL POSTGRES HELPERS/,/^-- END I22.02 ISOLATED LOCAL POSTGRES HELPERS/p' \
  supabase/migrations/20261119081500_guard_changed_event_cent_precision.sql | \
  sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" >/dev/null
sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" \
  -f scripts/recovery-fixtures/finance-event-cents-local.sql
sed -n '/^-- BEGIN M1 ISOLATED LOCAL POSTGRES HELPERS/,/^-- END M1 ISOLATED LOCAL POSTGRES HELPERS/p' \
  supabase/migrations/20261207094500_guard_shared_purchase_groups.sql | \
  sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" >/dev/null
sed -n '/^-- BEGIN GROUPED PERSONAL ALLOCATIONS ISOLATED LOCAL POSTGRES HELPERS/,/^-- END GROUPED PERSONAL ALLOCATIONS ISOLATED LOCAL POSTGRES HELPERS/p' \
  supabase/migrations/20261208200000_guard_grouped_personal_allocations.sql | \
  sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" >/dev/null
sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" \
  -f scripts/recovery-fixtures/shared-purchase-groups-local.sql
sed -n '/^-- BEGIN M5 ISOLATED LOCAL POSTGRES HELPERS/,/^-- END M5 ISOLATED LOCAL POSTGRES HELPERS/p' \
  supabase/migrations/20261207100000_guard_confirmed_legacy_allocations.sql | \
  sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" >/dev/null
sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" \
  -f scripts/recovery-fixtures/confirmed-legacy-allocations-local.sql
sed -n '/^-- BEGIN M4B ISOLATED LOCAL POSTGRES HELPERS/,/^-- END M4B ISOLATED LOCAL POSTGRES HELPERS/p' \
  supabase/migrations/20261207110000_guard_noncard_loan_payments.sql | \
  sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" >/dev/null
sudo -u postgres psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d "$QA_DB" \
  -f scripts/recovery-fixtures/noncard-loan-payments-local.sql
echo "I22.02, M1, M5 and M4b disposable PostgreSQL finance proofs passed."
