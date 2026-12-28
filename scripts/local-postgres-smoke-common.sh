#!/usr/bin/env bash
# Shared boundary for the three disposable Ubuntu CI PostgreSQL smoke drivers.
# This helper is sourced before service startup or any SQL/DB operation.
# Never use it against an existing application database.

assert_local_postgres_smoke_environment() {
  local name
  # Enumerate exported variable names, not values. Avoid env|grep -q under
  # pipefail (the producer can receive SIGPIPE and mask a positive match).
  while IFS= read -r name; do
    case "$name" in
      PG*|DATABASE_URL|SUPABASE_URL)
        printf '%s\n' 'Refusing configured PostgreSQL/Supabase connection environment.' >&2
        return 1
        ;;
    esac
  done < <(compgen -e)
}

local_postgres_smoke() {
  local tool="$1"
  shift
  case "$tool" in
    psql|createdb|dropdb) ;;
    *) printf '%s\n' 'Unsupported local PostgreSQL smoke tool.' >&2; return 1 ;;
  esac
  # Fixed Unix socket, runner-local port, role, and clean libpq environment.
  # No inherited service files, passwords, options, host or port selection.
  sudo -u postgres -- env -i PATH=/usr/bin:/bin "$tool" \
    --host=/var/run/postgresql --port=5432 --username=postgres "$@"
}
