#!/usr/bin/env bash
set -euo pipefail

# Automated Postgres 16 migration + SQL integration test runner.
# Supports either:
#   1) A running local Postgres instance (via PGHOST/PGPORT/PGUSER/PGPASSWORD or defaults), or
#   2) An ephemeral Docker postgres:16 container when USE_DOCKER=1 (or when psql is absent and docker is available).

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_NAME="baby_bloom_test_$$"
CONTAINER_NAME=""

cleanup() {
  if [[ -n "$CONTAINER_NAME" ]]; then
    docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
  elif command -v dropdb >/dev/null 2>&1; then
    dropdb --if-exists "$DB_NAME" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

run_psql_file() {
  local file="$1"
  if [[ -n "$CONTAINER_NAME" ]]; then
    docker exec -i "$CONTAINER_NAME" psql -v ON_ERROR_STOP=1 -U postgres -d "$DB_NAME" < "$file"
  else
    psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -f "$file"
  fi
}

if [[ "${USE_DOCKER:-0}" == "1" ]] || { ! command -v psql >/dev/null 2>&1 && command -v docker >/dev/null 2>&1; }; then
  CONTAINER_NAME="baby-bloom-pg-test-$$"
  docker run -d --rm \
    --name "$CONTAINER_NAME" \
    -e POSTGRES_HOST_AUTH_METHOD=trust \
    -e POSTGRES_DB="$DB_NAME" \
    postgres:16 >/dev/null

  echo "Waiting for Docker postgres:16 container ($CONTAINER_NAME)..."
  for _ in $(seq 1 30); do
    if docker exec "$CONTAINER_NAME" pg_isready -U postgres -d "$DB_NAME" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  docker exec "$CONTAINER_NAME" pg_isready -U postgres -d "$DB_NAME" >/dev/null
else
  if ! command -v psql >/dev/null 2>&1; then
    echo "ERROR: Neither psql nor docker is available in PATH." >&2
    exit 1
  fi
  createdb "$DB_NAME"
fi

echo "==> Applying Supabase stub..."
run_psql_file "$ROOT_DIR/supabase/tests/00_stub_supabase.sql"

echo "==> Applying migrations 1..55 in numeric order..."
while IFS= read -r mig; do
  echo "  -> $(basename "$mig")"
  run_psql_file "$mig" >/dev/null
done < <(
  find "$ROOT_DIR/supabase" -maxdepth 1 -type f -name '[0-9]*_*.sql' \
    | awk -F/ '{ n=$NF; sub(/_.*/, "", n); printf "%06d %s\n", n, $0 }' \
    | sort -n \
    | awk '{ print $2 }'
)

echo "==> Re-applying migrations 55+ to verify idempotency..."
while IFS= read -r mig; do
  num="$(basename "$mig" | sed 's/_.*//')"
  if (( num >= 55 )); then
    echo "  -> re-apply $(basename "$mig")"
    run_psql_file "$mig" >/dev/null
  fi
done < <(
  find "$ROOT_DIR/supabase" -maxdepth 1 -type f -name '[0-9]*_*.sql' \
    | awk -F/ '{ n=$NF; sub(/_.*/, "", n); printf "%06d %s\n", n, $0 }' \
    | sort -n \
    | awk '{ print $2 }'
)

echo "==> Running SQL test suites..."
while IFS= read -r test_file; do
  echo "  -> $(basename "$test_file")"
  run_psql_file "$test_file"
done < <(
  find "$ROOT_DIR/supabase/tests" -maxdepth 1 -type f -name '[0-9]*_test_*.sql' \
    | awk -F/ '{ n=$NF; sub(/_.*/, "", n); printf "%06d %s\n", n, $0 }' \
    | sort -n \
    | awk '{ print $2 }'
)

echo "test:db PASSED: All migrations (1..55), idempotency check, and SQL test suites succeeded."
