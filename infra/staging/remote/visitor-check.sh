#!/usr/bin/env bash
# Suit le parcours d'un visiteur (US-007) : ouvrir une démonstration, puis attendre son planning.
# Le site peut répondre alors que le calcul est en panne : seul ce parcours traverse l'API, le
# relais, RabbitMQ et le moteur. La démonstration ouverte s'efface après 24 heures.
#
#   infra/staging/remote/visitor-check.sh [staging|production]
set -euo pipefail

case "${1:-staging}" in
  staging) readonly PUBLIC_URL='https://staging.trame.wkhach.dev' ;;
  production) readonly PUBLIC_URL='https://trame.wkhach.dev' ;;
  *)
    echo 'Usage : visitor-check.sh [staging|production]' >&2
    exit 64
    ;;
esac
# Un planning de démonstration arrive en quelques secondes : une minute couvre un serveur chargé.
readonly MAXIMUM_READS=30
readonly PAUSE_SECONDS=2

fail() {
  echo "$PUBLIC_URL : $1" >&2
  exit 1
}

# Le cookie du visiteur ouvre sa démonstration : il reste dans un dossier privé, effacé à la fin.
umask 077
workspace="$(mktemp -d)"
trap 'rm -rf "$workspace"' EXIT
readonly cookies="$workspace/cookies"

# Les reprises couvrent la coupure de quelques secondes d'un déploiement.
request() {
  curl --silent --show-error --fail --max-time 15 --retry 3 --retry-delay 5 --retry-all-errors \
    --cookie "$cookies" --cookie-jar "$cookies" "$@"
}

# La même clé à chaque reprise : une seule démonstration est ouverte.
if ! session="$(request --request POST --header "Origin: $PUBLIC_URL" \
  --header "Idempotency-Key: $(uuidgen)" "$PUBLIC_URL/api/v1/demo/session")"; then
  fail 'La démonstration ne s’ouvre pas.'
fi
week="$(jq --raw-output '"siteId=\(.siteId)&weekStartsOn=\(.weekStartsOn)"' <<<"$session")"

for ((read_count = 1; read_count <= MAXIMUM_READS; read_count++)); do
  if ! generations="$(request "$PUBLIC_URL/api/v1/schedule-generations?$week")"; then
    fail 'La démonstration s’ouvre, mais son planning ne se lit pas.'
  fi
  if jq --exit-status '.latestSchedule != null' <<<"$generations" >/dev/null; then
    echo "$PUBLIC_URL : démonstration ouverte, planning reçu."
    exit 0
  fi
  if jq --exit-status '.latestAttempt.status == "FAILED"' <<<"$generations" >/dev/null; then
    fail 'Le calcul du planning a échoué.'
  fi
  sleep "$PAUSE_SECONDS"
done
fail "Aucun planning après $((MAXIMUM_READS * PAUSE_SECONDS)) secondes."
