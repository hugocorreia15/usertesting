#!/usr/bin/env bash
# Migration 071: forty people press Join in the same instant on a link that
# wants three of their kind. Exactly three may get in.
#
#   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres \
#     bash scripts/verify/screening-race.sh
#
# Needs psql, and a local or disposable database with one account in it. It
# writes, on forty connections, so it runs only against this computer
# (localhost, 127.0.0.1 or [::1]). The scratch template it makes is deleted at
# the end, whatever happens.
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

export PEOPLE=40 LIMIT=3
export PGOPTIONS="-c client_min_messages=warning"
sql() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -qtA "$@"; }

TPL=$(sql -c "INSERT INTO templates (name, user_id)
  SELECT 'ZZ screening race', id FROM auth.users ORDER BY created_at LIMIT 1 RETURNING id")
[ -n "$TPL" ] || { echo "The database has no account to own the scratch template." >&2; exit 2; }
trap 'sql -c "DELETE FROM templates WHERE id = '\''$TPL'\''"' EXIT

export BUS CODE
BUS=$(sql -c "INSERT INTO template_participant_fields (template_id, label, field_type, options)
  VALUES ('$TPL', 'ZZ bus', 'select', '[\"Every day\", \"Every week\", \"Never\"]') RETURNING id")
CODE="zzrace${TPL:0:8}"
INV=$(sql -c "INSERT INTO session_invitations
    (template_id, user_id, code, evaluator_name, selected_task_ids, screening_field_ids)
  SELECT id, user_id, '$CODE', 'ZZ evaluator', '{}', ARRAY['$BUS'::uuid]
    FROM templates WHERE id = '$TPL' RETURNING id")
sql -c "INSERT INTO invitation_accepted_answers (invitation_id, field_id, answer, cap)
  VALUES ('$INV', '$BUS', 'Every day', NULL), ('$INV', '$BUS', 'Never', $LIMIT)"

# A call that fails prints its error here, and is then missing from both counts.
OUT=$(seq 1 "$PEOPLE" | xargs -P "$PEOPLE" -I{} psql "$DATABASE_URL" -qtAc \
  "SET ROLE anon; SELECT screen_invitation('$CODE', '{\"$BUS\": \"Never\"}', gen_random_uuid(), true)" 2>&1 || true)

admitted=$(grep -cx admitted <<<"$OUT" || true)
full=$(grep -cx group_full <<<"$OUT" || true)
counted=$(sql -c "SELECT full_count FROM invitation_accepted_answers WHERE invitation_id = '$INV' AND answer = 'Never'")
claims=$(sql -c "SELECT count(*) FROM invitation_claims WHERE invitation_id = '$INV'")
joined=$(sql -c "SELECT response_count FROM session_invitations WHERE id = '$INV'")

echo "admitted=$admitted group_full=$full full_count=$counted claims=$claims response_count=$joined"
if [ "$admitted" = "$LIMIT" ] && [ "$full" = "$((PEOPLE - LIMIT))" ] \
   && [ "$counted" = "$full" ] && [ "$claims" = "$LIMIT" ] && [ "$joined" = "$LIMIT" ]; then
  echo PASS
else
  echo FAIL
  grep -vx -e admitted -e group_full <<<"$OUT" | sort | uniq -c || true
  exit 1
fi
