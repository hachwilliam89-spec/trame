# Trame web — accueil Tissage et parcours guidé

Depuis la racine, avec la stack locale et les environnements Node/Python installés :

```bash
pnpm nx run infra:up
pnpm nx serve api
pnpm nx run relay:serve
pnpm nx run engine:worker
pnpm nx serve web
```

Lancer les quatre processus dans des terminaux séparés. Ouvrir **http://127.0.0.1:4200** (origine et callback exacts du realm), puis « Se connecter ». La page Keycloak propose les comptes locaux `dev-admin`, `dev-manager`, `dev-employee`, mot de passe de développement `trame-local-only`. Le rôle employé n'autorise pas le diagnostic.

Si le realm existait avant cette version, recréer uniquement le conteneur Keycloak pour charger son origine de dev : `docker compose --env-file .env -f infra/compose/dev.yml up -d --force-recreate keycloak`. Ses données locales sont réinitialisées comme documenté dans US-020 ; PostgreSQL et RabbitMQ ne sont pas remis à zéro.

`public/config.json` est public et ne porte aucun secret. Pour changer les ports, aligner ce fichier, `proxy.conf.json`, `KEYCLOAK_DEV_REDIRECT_URI` et `KEYCLOAK_DEV_WEB_ORIGIN`. Le serveur Angular relaie `/api` vers NestJS ; le déploiement utilisera le même domaine, derrière Traefik.

Le planning et l'import Excel sont deux contextes : `planning-route.ts` les assemble. Le bouton « Importer un fichier Excel » est projeté dans l'en-tête de la semaine (`data-heading-action`), pour un visiteur seulement.

Depuis la démonstration, « Se connecter » est dans le bandeau du visiteur. L'adresse de la démonstration n'est jamais rouverte pour le compte, qui n'y a pas accès.

Au chargement, `openLastSpace` rouvre le dernier espace choisi dans ce navigateur (ADR-0043). Avec un compte, la page part vérifier la session auprès de Keycloak (`prompt=none`), une seule fois et sans formulaire, puis revient à l'adresse demandée. Si la session est finie, l'accueil le dit et propose la démonstration sans l'ouvrir. `localStorage` garde un seul mot, décrit dans `last-space.ts`.

Sans page demandée, un manager arrive sur `/planning` et un employé sur `/diagnostic`. Une organisation sans site y lit que son espace est vide ; `planning-route.html` y projette les actions (`data-empty-space`).

Une personne qui a un compte dispose du menu « Mon espace » / « La démo » (`space/space-menu.ts`). `SpaceSwitch` ouvre l'autre espace dans une page rechargée : une requête part avec le jeton du compte ou avec le cookie de la démonstration, jamais avec les deux.

La connexion utilise Code + PKCE et garde les jetons en mémoire. La déconnexion envoie le formulaire OIDC en POST vers Keycloak, sans indication de jeton dans l’URL. Le navigateur garde aussi le marque-page du diagnostic par utilisateur/organisation, jamais les résultats ni les jetons.

Le suivi est authentifié, ordonné et reprenable. Une panne de suivi ne relance pas le calcul ; un résultat sans solution n'affiche pas d'affectations. Ce test fictif ne génère pas de planning réel.

Vérifications : `pnpm nx test web`, tests des libs `web-auth-data-access` et `web-scheduling-data-access`, puis `pnpm nx run infra:integration`. Installer les navigateurs avec `pnpm exec playwright install chromium firefox webkit` ; le test réel construit Angular et l'API et utilise une stack Docker isolée.

La CSP n'autorise pas eval. L'import `browser-validation` doit précéder la construction des schémas zod ; les styles critiques inline sont désactivés. Voir ADR-0033.

## Accueil Tissage

La direction visuelle validée le 15 novembre reprend les deux couleurs du logo dans un hero compact. Quand la démonstration est ouverte, « Essayer la démo » donne au visiteur un entrepôt fictif et un planning calculé par le moteur, sans compte ; « Se connecter » mène à la connexion OIDC. La « semaine type » de l'accueil est une maquette, présentée comme telle. Les styles de l’accueil sont dans `src/landing.css` ; le logo illustré conserve la géométrie du logo original. Aucun service de police externe n’est chargé.
