# Runbook de la production (US-005 C)

Installation de la production sur le VPS, à côté du staging (ADR-0041). Les règles du [runbook du staging](../staging/RUNBOOK.md) s'appliquent : Kim lance chaque commande, un bloc à la fois, et une sortie différente de l'attendu arrête le déroulé. Sauf mention « sur le poste », les commandes se lancent sur le VPS, en root (`sudo -i`), dans une même session `tmux`.

**Fait** par Kim le 25 décembre 2026, étapes 1 à 7, sur la version `e75c8be` : 8792 Mio disponibles après le lancement, aucun conteneur tué ni relancé, autres sites inchangés. Le même jour : livraison par GitHub (étape 8), démonstration ouverte et contrôles 1 à 4 de l'étape 9, puis alertes activées. Reste le contrôle 5 de l'étape 9, l'effacement, possible à partir du 26 décembre au soir. Les scripts de provisionnement et `deploy.sh` sont ceux du staging, testés pour les deux environnements.

## 1. Préalables

1. Dans l'espace client OVH, prendre un snapshot du VPS. Tous les sites du serveur sont inaccessibles pendant sa prise, et un VPS n'en garde qu'un à la fois ([guide OVH](https://docs.ovhcloud.com/fr/guides/bare-metal-cloud/virtual-private-servers/using-snapshots-on-a-vps)). Le restaurer ramène **tout** le serveur en arrière, KCD Formes compris : c'est un dernier recours.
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

## 8. Livraison par GitHub (une fois)

Une seconde clé SSH, réservée à la production (ADR-0041). L'ordre compte : les scripts installés avant cette étape ignorent l'environnement demandé, et la nouvelle clé agirait sur le staging.

**D'abord, sur le VPS**, en root, les deux scripts à jour :

```bash
install -o root -g root -m 755 /opt/trame/source/infra/staging/remote/trame-deploy-ssh /usr/local/sbin/trame-deploy-ssh
install -o root -g root -m 755 /opt/trame/source/infra/staging/remote/trame-deploy /usr/local/sbin/trame-deploy
grep -c 'environment production' /usr/local/sbin/trame-deploy-ssh /usr/local/sbin/trame-deploy
```

Attendu : au moins `1` pour chaque fichier. Sinon, s'arrêter.

**Sur le poste**, la clé, sans phrase de passe puisque GitHub l'utilise seul :

```bash
ssh-keygen -t ed25519 -N '' -C trame-deploy-production-github -f ~/.ssh/trame-deploy-production-github
scp ~/.ssh/trame-deploy-production-github.pub ubuntu@staging.trame.wkhach.dev:/tmp/trame-deploy-production-github.pub
```

**Sur le VPS**, en root, la clé ajoutée à la suite de celle du staging :

```bash
printf 'restrict,command="/usr/local/sbin/trame-deploy-ssh production" %s\n' "$(cat /tmp/trame-deploy-production-github.pub)" >> /home/trame-deploy/.ssh/authorized_keys
rm /tmp/trame-deploy-production-github.pub
grep -c '^restrict,command=' /home/trame-deploy/.ssh/authorized_keys
```

Attendu : `2`.

**Sur le poste**, la clé refusée hors de sa commande, puis l'empreinte du VPS :

```bash
ssh -i ~/.ssh/trame-deploy-production-github -o IdentitiesOnly=yes trame-deploy@staging.trame.wkhach.dev bash
ssh-keyscan -t ed25519 staging.trame.wkhach.dev 2>/dev/null > /tmp/trame-known-hosts
ssh-keygen -lf /tmp/trame-known-hosts
```

Attendu : `Commande refusée`, puis l'empreinte que donne `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` sur le VPS. Une empreinte différente arrête tout.

L'environnement GitHub, approuvé par Kim seul et réservé à `main`, puis ses secrets :

```bash
gh api -X PUT repos/hachwilliam89-spec/trame/environments/production -F "reviewers[][type]=User" -F "reviewers[][id]=$(gh api user --jq .id)" -F "deployment_branch_policy[protected_branches]=true" -F "deployment_branch_policy[custom_branch_policies]=false"
gh secret set PRODUCTION_DEPLOY_KEY --env production < ~/.ssh/trame-deploy-production-github
gh secret set PRODUCTION_KNOWN_HOSTS --env production < /tmp/trame-known-hosts
rm /tmp/trame-known-hosts
```

Premier essai sans surprise : promouvoir la version déjà en production. Elle est redéployée, et `previous` ne change pas.

Retour arrière : retirer la ligne `trame-deploy-ssh production` de `authorized_keys`, puis supprimer les deux secrets et la clé du poste.

## Activer les alertes, à l'ouverture (US-007)

Une fois la démonstration ouverte, essayer d'abord le parcours visiteur, puis l'activer. GitHub le lance alors quatre fois par jour, et envoie un e-mail en cas d'échec si les notifications d'Actions du compte sont actives.

```bash
gh workflow run visitor-check.yml -f environment=production
```

Attendu : un run vert, avec « démonstration ouverte, planning reçu ».

```bash
gh variable set VISITOR_CHECK_ENABLED --body true
```

Retour arrière : `gh variable delete VISITOR_CHECK_ENABLED`.

## 9. Ouvrir la démonstration

La version qui porte `DEMO_ORIGIN` et `WEB_DEMO_OPEN` dans `production.yml` est promue comme les autres (section suivante). Contrôles, dans cet ordre, avant de publier l'adresse : le dernier bloque les entrées depuis l'adresse utilisée.

1. **Parcours**, dans une fenêtre privée et sur un téléphone : `https://trame.wkhach.dev`, « Essayer la démo », modifier un besoin, optimiser, revenir au scénario initial.
2. **Journaux**, sur le VPS en root : aucun cookie de session, aucune adresse IP. Attendu : `0`.

```bash
docker logs trame-production-api-1 2>&1 | grep -cE '__Host-trame-demo|"(remoteAddress|x-forwarded-for|x-real-ip)"'
```

3. **Limite d'entrées par adresse**, sur le poste. Attendu, si aucune entrée n'a été faite depuis une heure : cinq `403`, puis des `429`.

```bash
for attempt in 1 2 3 4 5 6 7; do curl -s -o /dev/null -w '%{http_code}\n' -X POST https://trame.wkhach.dev/api/v1/demo/session; done
```

Aussitôt après, « Essayer la démo » depuis un téléphone en 4G doit encore fonctionner. Sinon, ne pas publier l'adresse.

4. **Lien public** : remplacer `https://staging.trame.wkhach.dev` par `https://trame.wkhach.dev` sur le portfolio.
5. **Effacement**, plus de 24 heures et dix minutes après l'entrée. Attendu : `0` et `0`.

```bash
docker exec trame-shared-postgres-1 psql --no-psqlrc -U postgres -d trame_production -c "SELECT (SELECT count(*) FROM demo.sessions WHERE expires_at < now() - interval '15 minutes') AS sessions_expirees, (SELECT count(*) FROM demo.retired_organizations WHERE purge_after < now() - interval '15 minutes') AS purges_en_retard"
```

Fermer la démonstration : retirer ensemble `DEMO_ORIGIN` et `WEB_DEMO_OPEN` de `production.yml`, puis promouvoir cette version. En urgence, revenir à la version précédente, tant qu'elle date d'avant l'ouverture.

## Promouvoir une version

La version doit d'abord être en service sur le staging, et y avoir été vérifiée :

```bash
gh workflow run deploy-production.yml -f version=<commit en service sur le staging>
```

Puis approuver l'environnement `production` sur la page du run. À la main, si GitHub est indisponible : la commande de l'étape 6.

## Revenir à la version précédente

```bash
gh workflow run rollback-production.yml
```

Avec la même approbation. À la main, sur le VPS :

```bash
/opt/trame/source/infra/staging/deploy.sh --environment production --rollback
```

## Retirer la production

```bash
docker compose -p trame-production down
```

Puis supprimer l'enregistrement DNS. Le staging, la stack partagée et les autres sites ne sont pas touchés. La base `trame_production`, ses sauvegardes et ses secrets restent en place : les effacer est une décision à part.
