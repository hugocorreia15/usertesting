#!/usr/bin/env bash
# Migration 072: an answer and a change of wording in the same instant. Whoever
# comes second waits for the first, and is then refused, so no answer ends up
# under wording its participant did not see.
#
#   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres \
#     bash scripts/verify/custom-questionnaires-race.sh
#
# Needs psql and bash 5, and a local or disposable database with one account in it. It
# writes, on two connections, so it runs only against this computer
# (localhost, 127.0.0.1 or [::1]). The scratch template, participant and session
# it makes are deleted at the end, whatever happens.
set -euo pipefail

: "${DATABASE_URL:?set DATABASE_URL to a local or disposable database}"
# The whole URL has to match. Parameters after a "?" are refused because one of
# them, host, replaces the host in front; the variables could do the same.
LOCAL='^postgres(ql)?://([^@/?#]*@)?(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/[^?#]*)?$'
if ! [[ "$DATABASE_URL" =~ $LOCAL ]]; then
  echo "This runs only against a database on this computer: postgresql://...@127.0.0.1:port/name" >&2
  exit 2
fi
unset PGHOST PGHOSTADDR PGSERVICE

export PGOPTIONS="-c client_min_messages=warning"
# Always with -c. This script may itself arrive on stdin (bash -s), and a psql
# that read stdin would swallow the rest of it.
sql() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -qtA "$@" </dev/null; }

TPL="" PERSON=""
FIRST_OUT=$(mktemp)
clean() {
  rm -f "$FIRST_OUT"
  # The session goes with its participant, and the answers with the session.
  [ -z "$PERSON" ] || sql -c "DELETE FROM participants WHERE id = '$PERSON'"
  [ -z "$TPL" ] || sql -c "DELETE FROM templates WHERE id = '$TPL'"
}
trap clean EXIT

TPL=$(sql -c "INSERT INTO templates (name, user_id)
  SELECT 'ZZ questionnaire race', id FROM auth.users ORDER BY created_at LIMIT 1 RETURNING id")
[ -n "$TPL" ] || { echo "The database has no account to own the scratch template." >&2; exit 2; }
PERSON=$(sql -c "INSERT INTO participants (name) VALUES ('ZZ questionnaire race') RETURNING id")
SESSION=$(sql -c "INSERT INTO test_sessions (template_id, participant_id, evaluator_name)
  VALUES ('$TPL', '$PERSON', 'ZZ evaluator') RETURNING id")

questionnaire() {
  sql -c "INSERT INTO custom_instruments
      (template_id, name, language, scale_min, scale_max, low_anchor, high_anchor, scoring, items)
    SELECT '$TPL', 'ZZ race', 'en', 1, 5, 'Low', 'High', 'mean',
           jsonb_agg(jsonb_build_object('number', i, 'text', 'ZZ item ' || i, 'reversed', false,
             'subscale', NULL, 'low_anchor', NULL, 'high_anchor', NULL) ORDER BY i)
      FROM generate_series(1, 4) AS i RETURNING id"
}
# Where a questionnaire's revision starts is chance.
revision() { sql -c "SELECT revision FROM custom_instruments WHERE id = '$1'"; }
answers() {
  echo "INSERT INTO instrument_answers
      (session_id, instrument, item_number, score, custom_instrument_id, custom_revision)
    SELECT '$SESSION', 'custom:$1', i, 3, '$1', $START FROM generate_series(1, 4) AS i"
}
rewording() { echo "UPDATE custom_instruments SET name = 'ZZ race, reworded' WHERE id = '$1'"; }

# Milliseconds. Not date +%3N, which the database container does not know.
now_ms() { local t=${EPOCHREALTIME/[.,]/}; echo $((t / 1000)); }

# race <first statement> <second statement>: the first keeps its transaction
# open for two seconds. The second starts once the first is seen sleeping, and
# not after a guess at how long that takes. Sets SAID and WAITED (milliseconds).
race() {
  local holder t0 sleeping=0
  sql -c "BEGIN; $1; SELECT pg_sleep(2); COMMIT;" >"$FIRST_OUT" 2>&1 &
  holder=$!
  for _ in $(seq 1 100); do
    sleeping=$(sql -c "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
      AND wait_event = 'PgSleep' AND query LIKE '%$Q%'")
    [ "$sleeping" = 1 ] && break
    sleep 0.02
  done
  t0=$(now_ms)
  SAID=$(sql -c "$2" 2>&1 || true)
  WAITED=$(( $(now_ms) - t0 ))
  if ! wait "$holder" || [ "$sleeping" != 1 ]; then
    echo "The first connection did not do its part:" >&2
    cat "$FIRST_OUT" >&2
    exit 2
  fi
}

failed=0
# verdict <name> <message wanted> <state> <state wanted>
verdict() {
  local outcome=PASS
  if [ "$WAITED" -lt 1000 ] || [[ "$SAID" != *"$2"* ]] || [ "$3" != "$4" ]; then
    outcome=FAIL
    failed=1
  fi
  echo "$outcome  $1"
  echo "      waited ${WAITED} ms; answers|edits $3, wanted $4; said: ${SAID%%$'\n'*}"
}
state() {
  sql -c "SELECT (SELECT count(*) FROM instrument_answers WHERE custom_instrument_id = c.id), c.revision - $START
            FROM custom_instruments c WHERE c.id = '$1'"
}

Q=$(questionnaire)
START=$(revision "$Q")
race "$(answers "$Q")" "$(rewording "$Q")"
verdict "a change waits for the answers under way, and is refused" \
  'Somebody has just answered "ZZ race"' "$(state "$Q")" "4|0"

Q=$(questionnaire)
START=$(revision "$Q")
race "$(rewording "$Q")" "$(answers "$Q")"
verdict "answers wait for the change under way, and are refused" \
  'questionnaire changed' "$(state "$Q")" "0|1"

exit "$failed"
