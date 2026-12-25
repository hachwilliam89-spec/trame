# Runbook de la production (US-005 C)

Installation de la production sur le VPS, à côté du staging (ADR-0041). Les règles du [runbook du staging](../staging/RUNBOOK.md) s'appliquent : Kim lance chaque commande, un bloc à la fois, et une sortie différente de l'attendu arrête le déroulé. Sauf mention « sur le poste », les commandes se lancent sur le VPS, en root (`sudo -i`), dans une même session `tmux`.

**Non répété** : cette installation n'a jamais été jouée. Les scripts de provisionnement et `deploy.sh` sont ceux du staging, testés pour les deux environnements.

## 1. Préalables

1. Dans l'espace client OVH, prendre un snapshot du VPS. Le restaurer ramène **tout** le serveur en arrière, KCD Formes compris : c'est un dernier recours.
2. Le staging est en service sur une version qui contient `infra/compose/production.yml`, et sa démonstration fonctionne.
3. La mémoire et les autres sites :

```bash
free -m
/opt/edge/scripts/check.sh
```

Attendu : au moins 4,2 Gio dans `available` (le seuil de 2,5 Gio, plus 1,7 Gio, la somme des plafonds de la production). Garder la sortie de `check.sh` pour l'étape 7.

4. Le clone est sur la version du staging :

```bash
cat /opt/trame/staging/releases/current
git -C /opt/trame/source rev-parse HEAD
ls /opt/trame/source/infra/compose/production.yml
```

Attendu : deux fois le même commit, puis le chemin du fichier.

## 2. DNS

Chez Porkbun, zone `wkhach.dev` : un enregistrement `A` pour l'hôte `trame`, vers l'adresse IPv4 du VPS. Pas d'`AAAA`.

```bash
dig +short trame.wkhach.dev staging.trame.wkhach.dev @salvador.ns.porkbun.com
```

Attendu : la même adresse, deux fois. L'attendre avant l'étape 6 : Let's Encrypt limite les essais en échec.

Retour arrière : supprimer l'enregistrement.

## 3. Secrets

```bash
umask 077
install -d -m 0700 /opt/trame/production/secrets
secret() { openssl rand -hex 32; }
export TRAME_MIGRATOR_PASSWORD="$(secret)" TRAME_API_PASSWORD="$(secret)"
export TRAME_RELAY_PASSWORD="$(secret)" TRAME_WORKER_PASSWORD="$(secret)"
```

```bash
cd /opt/trame/production/secrets
database='postgres:5432/trame_production'
printf 'DATABASE_URL=postgresql://trame_production_migrator:%s@%s\n' "$TRAME_MIGRATOR_PASSWORD" "$database" > migrator.env
printf 'DATABASE_URL=postgresql://trame_production_api:%s@%s\n' "$TRAME_API_PASSWORD" "$database" > api.env
printf 'DATABASE_URL=postgresql://trame_production_api:%s@%s\nAMQP_URL=amqp://trame_production_relay:%s@rabbitmq:5672/trame-production\n' \
  "$TRAME_API_PASSWORD" "$database" "$TRAME_RELAY_PASSWORD" > relay.env
printf 'AMQP_URL=amqp://trame_production_worker:%s@rabbitmq:5672/trame-production\n' "$TRAME_WORKER_PASSWORD" > worker.env
umask 022
ls -l /opt/trame/production/secrets
grep -c -E '[0-9a-f]{64}' /opt/trame/production/secrets/*.env
```

Attendu : quatre fichiers en `-rw-------`, propriétaire root, puis `2` pour `relay.env` et `1` pour les trois autres. Aucune valeur ne s'affiche.

Retour arrière, avant l'étape 4 : `rm -r /opt/trame/production/secrets`.

## 4. Base et files

Dans la même session que l'étape 3. Les données du staging ne sont pas touchées.

```bash
(
  set -euo pipefail
  cd /opt/trame/source
  export TRAME_SECRETS_DIR=/opt/trame/shared/secrets KEYCLOAK_ADMIN_URL=http://127.0.0.1:18080
  : "${TRAME_MIGRATOR_PASSWORD:?absente}" "${TRAME_API_PASSWORD:?absente}"
  docker compose -f infra/compose/shared.yml exec -T \
    -e TRAME_ENVIRONMENT=production -e TRAME_MIGRATOR_PASSWORD -e TRAME_API_PASSWORD postgres \
    psql --no-psqlrc -U postgres -d postgres < infra/provisioning/postgres-environment.sql
  echo "PostgreSQL provisionné"
)
```

```bash
(
  set -euo pipefail
  cd /opt/trame/source
  export TRAME_SECRETS_DIR=/opt/trame/shared/secrets KEYCLOAK_ADMIN_URL=http://127.0.0.1:18080
  : "${TRAME_RELAY_PASSWORD:?absente}" "${TRAME_WORKER_PASSWORD:?absente}"
  docker compose -f infra/compose/shared.yml exec -T \
    -e TRAME_ENVIRONMENT=production -e TRAME_RELAY_PASSWORD -e TRAME_WORKER_PASSWORD rabbitmq \
    sh -s < infra/provisioning/rabbitmq-environment.sh
  echo "RabbitMQ provisionné"
)
```

Attendu : `PostgreSQL provisionné`, puis `RabbitMQ provisionné`. Les scripts sont rejouables. Ensuite :

```bash
unset TRAME_MIGRATOR_PASSWORD TRAME_API_PASSWORD TRAME_RELAY_PASSWORD TRAME_WORKER_PASSWORD
```

## 5. Realm et route de Keycloak

Keycloak est recréé avec sa nouvelle route, et importe à son démarrage le realm `trame-production`, encore absent. La connexion par compte au staging est coupée pendant ce temps. Les démonstrations en cours n'utilisent pas Keycloak.

```bash
(
  set -euo pipefail
  cd /opt/trame/source
  export TRAME_SECRETS_DIR=/opt/trame/shared/secrets KEYCLOAK_ADMIN_URL=http://127.0.0.1:18080
  docker compose -f infra/compose/shared.yml up -d --no-deps --wait --wait-timeout 300 keycloak
)
```

```bash
for realm in trame-production trame-staging master; do
  curl -s -o /dev/null -w "%{http_code} $realm\n" "https://auth.trame.wkhach.dev/realms/$realm/.well-known/openid-configuration"
done
```

Attendu : `200 trame-production`, `200 trame-staging`, `404 master`. Aucun compte n'est créé dans `trame-production`.

Retour arrière : replacer le clone sur la version précédente du staging et relancer le premier bloc. Le realm importé reste dans la base, sans route publique.

## 6. Premier déploiement, démonstration fermée

```bash
/opt/trame/source/infra/staging/deploy.sh --environment production "$(cat /opt/trame/staging/releases/current)"
echo "code de sortie : $?"
```

Attendu : `Version <commit> en service en production.`, puis `code de sortie : 0`. Codes de sortie et échecs : [README du staging](../staging/README.md#codes-de-sortie). Un premier essai peut échouer si le certificat n'est pas encore émis : vérifier le DNS, puis relancer la même commande.

## 7. Contrôles

1. `free -m` : au moins 2,5 Gio dans `available`. Sinon, retirer la production.
2. `/opt/edge/scripts/check.sh` : même sortie qu'à l'étape 1.
3. Aucun conteneur tué ni relancé, et aucun port publié :

```bash
docker ps -aq --filter label=com.docker.compose.project=trame-production \
  | xargs docker inspect -f '{{.Name}} tué={{.State.OOMKilled}} relances={{.RestartCount}}'
docker ps --format '{{.Names}}\t{{.Ports}}' | grep -F -e '->'
```

Attendu : `tué=false relances=0` sur cinq lignes `trame-production`, puis Traefik seul.

4. Sur `https://trame.wkhach.dev`, l'accueil ne propose pas la démonstration, et une entrée forcée est refusée :

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Origin: https://trame.wkhach.dev' https://trame.wkhach.dev/api/v1/demo/session
```

Attendu : `404`, jamais `200`.

## Revenir à la version précédente

```bash
/opt/trame/source/infra/staging/deploy.sh --environment production --rollback
```

## Retirer la production

```bash
docker compose -p trame-production down
```

Puis supprimer l'enregistrement DNS. Le staging, la stack partagée et les autres sites ne sont pas touchés. La base `trame_production`, ses sauvegardes et ses secrets restent en place : les effacer est une décision à part.
