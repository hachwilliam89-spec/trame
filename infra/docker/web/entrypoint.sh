#!/bin/sh
set -eu

invalid() {
  printf '%s\n' 'trame_web_configuration_invalid' >&2
  exit 1
}

# Liste fermée : les valeurs vont dans le JSON public, et l'origine aussi dans l'en-tête CSP de
# nginx. Aucun caractère admis ne permet d'en sortir (ni guillemet, ni point-virgule, ni espace).
# Pas de credentials, chemin, query string ou caractères à échapper dans une origine OIDC.
origin=${WEB_AUTH_SERVER_URL:-}
printf '%s' "$origin" | LC_ALL=C grep -Eq '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$|^http://(127\.0\.0\.1|localhost)(:[0-9]{1,5})?$' || invalid
for identifier in "${WEB_AUTH_REALM:-}" "${WEB_AUTH_CLIENT_ID:-}"; do
  case "$identifier" in
    ''|*[!A-Za-z0-9._-]*) invalid ;;
  esac
done
# grep travaille par ligne : refuser explicitement les retours à la ligne avant interpolation.
case "$origin" in
  *'
'*) invalid ;;
esac

# Doit suivre DEMO_ORIGIN de l'API : l'accueil ne propose la démonstration que si elle est ouverte.
is_demo_open=${WEB_DEMO_OPEN:-false}
case "$is_demo_open" in
  true|false) ;;
  *) invalid ;;
esac

runtime_directory=${WEB_RUNTIME_DIR:-/tmp/trame}
mkdir -p "$runtime_directory"
umask 077
printf '{"apiBasePath":"/api/v1","authServerUrl":"%s","realm":"%s","clientId":"%s","isDemoOpen":%s}\n' \
  "$origin" "$WEB_AUTH_REALM" "$WEB_AUTH_CLIENT_ID" "$is_demo_open" > "$runtime_directory/config.json"

# La CSP part avec la page : le navigateur l'applique avant d'exécuter le moindre script (US-092).
policy=$(sed "s|AUTH_ORIGIN|$origin|g" "$(dirname "$0")/content-security-policy.txt" | tr '\n' ' ')
printf 'add_header Content-Security-Policy "%s";\n' "${policy% }" > "$runtime_directory/security-headers.conf"
exec "$@"
