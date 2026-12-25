# AGENTS.md — Trame

Règles communes à tous les agents (Claude, Codex) et aux humains. `CLAUDE.md` contient uniquement `@AGENTS.md`.
Chaque app peut avoir son propre `AGENTS.md`, qui précise ce fichier sans jamais le contredire.

## Le projet en bref

Trame planifie automatiquement les équipes d'un entrepôt logistique : besoins de couverture → planning optimisé (OR-Tools CP-SAT), conforme au Code du travail, expliqué, et modifiable avec évaluation instantanée par la PE (Procédure d'Évaluation).

À lire avant toute tâche :

- `docs/cadrage.md` : vision, règles métier, architecture ;
- `docs/adr/` : les décisions et leurs raisons. Ne jamais aller à l'encontre d'une ADR acceptée sans en proposer une nouvelle ;
- l'issue GitHub de la tâche : user story et critères d'acceptation.

## Structure du monorepo

```
apps/
  web/        Angular — manager, admin, PWA employé (v0.2)
  api/        NestJS — monolithe modulaire
  relay/      Node — relais outbox vers RabbitMQ et réception des rapports du moteur (image relay)
  engine/     Python — FastAPI + worker AMQP, OR-Tools CP-SAT, PE
              src/trame_engine/contracts/ : modèles Pydantic GÉNÉRÉS, ne pas éditer
  docs/       Astro Starlight
libs/
  shared/contracts/              schémas zod (source unique des contrats, ADR-0018)
  platform/<module>/             socle générique de l'API, sans métier (ADR-0026)
  api/shared/database/           Prisma 7 : schéma, client, PrismaService
  web/ui/                        design system : composants génériques, tokens de marque à part
  web/<context>/data-access/     clients HTTP, état (signals, httpResource)
  web/<context>/feature-*/       pages et composants intelligents
  api/<context>/domain/          entités, value objects, règles — aucune dépendance framework
  api/<context>/application/     use cases, ports (interfaces)
  api/<context>/infrastructure/  adaptateurs : Prisma, AMQP, HTTP
tools/
  architecture/       tests des frontières d'architecture (règles 1, 2, 4 et 11)
  dependency-graph/   soumission des dépendances au graphe de GitHub (ADR-0029)
  release-images/     publication des images scannées et signées, vérification d'une version (US-005 B1)
infra/
  compose/    dev.yml, shared.yml, staging.yml, production.yml (US-004, US-005)
  keycloak/   export du realm (versionné, US-020)
docs/
  adr/        une décision par fichier (format MADR)
  cadrage.md
  backlog-v0.1.md
```

Bounded contexts de l'API : `organization` (sites, postes, compétences, créneaux), `staff` (employés, contrats), `rules` (règles), `demand` (besoins), `scheduling` (planification) ; plus tard `swaps` (échanges), `forecasting` (prévision), `assistant`.

Le module `organization` est le **module de référence** : tout nouveau contexte reproduit sa structure, ses conventions et ses types de tests.

## Commandes

> Figées et vérifiées par US-002. Toujours lancer la vérification avant de déclarer une tâche terminée.

Prérequis : Node 26 (`.node-version`), pnpm 12, uv 0.13, Python 3.14 (installé par uv), Docker pour les tests d'intégration.

```bash
pnpm install                                       # installe aussi les hooks Git (lefthook)
pnpm nx run engine:install                         # environnement Python du moteur (uv sync)
pnpm nx run infra:up                               # PostgreSQL, RabbitMQ et Keycloak sur 127.0.0.1, puis migrations (Docker requis)
pnpm nx run infra:down                             # arrête la stack, garde les données (infra:reset supprime les volumes)
pnpm nx serve api                                  # http://127.0.0.1:3000/api/v1 (DATABASE_URL requis)
pnpm nx serve web                                  # http://localhost:4200
pnpm nx serve engine                               # http://127.0.0.1:8000/health
pnpm nx serve docs

pnpm nx affected -t lint typecheck test --base=origin/main   # vérification avant PR (moteur compris)
pnpm nx run-many -t lint typecheck test            # tout le dépôt
pnpm nx run-many -t integration                    # vrais Postgres et RabbitMQ : Testcontainers et stack de dev (Docker requis)
pnpm nx run api-database:migrations-check          # migrations appliquées par Prisma, sans écart (DATABASE_URL requis)
pnpm nx run contracts:generate                     # régénère les modèles Pydantic depuis zod
pnpm nx run contracts:check                        # échoue si les modèles générés ne sont pas à jour
pnpm nx run api-database:prisma-generate           # client Prisma (lancé aussi avant typecheck, test et build)
pnpm nx run api-database:prisma-migrate --name <nom>   # nouvelle migration (base locale requise)
pnpm nx format:check                               # Prettier (TypeScript, JSON, Markdown, YAML)
pnpm knip                                          # code mort et dépendances inutilisées
pnpm pr:merge <n>                                  # fusion en squash d'une PR, une fois ses checks requis réussis (tools/merge-pr)
pnpm release-images verify <sha>                   # vérifie la version publiée d'un commit : manifeste signé et six images
```

La CI (`.github/workflows/ci.yml`) lance ces contrôles sur chaque PR, ainsi que l'audit des workflows par zizmor. CodeQL tourne à part (`codeql.yml`), tout comme la soumission des dépendances au graphe de GitHub (`dependency-graph.yml`, ADR-0029). Pour fusionner sur `main`, la protection exige :

- « CI OK », qui agrège tous les jobs de la CI ;
- les trois analyses « Analyse (…) » de CodeQL ;
- le résultat « CodeQL » du code scanning, qui échoue sur toute nouvelle alerte de sécurité haute ou critique.

L'infrastructure locale (`infra/compose/dev.yml`, US-004 et US-020 A) comprend PostgreSQL, RabbitMQ et Keycloak. Les tests d'intégration Keycloak demandent Chromium (`pnpm exec playwright install chromium`) ; ses données de dev sont réinitialisées à la recréation du conteneur.

## Règles d'architecture (bloquantes)

1. `domain` n'importe rien de NestJS, Prisma, HTTP ni AMQP. Du TypeScript pur.
2. `application` dépend uniquement de `domain` et de ses propres ports.
3. Les contrôleurs, les gateways et l'agent IA sont des adaptateurs primaires : ils appellent des use cases, jamais un repository directement.
4. Une lib d'un bounded context n'importe jamais une lib d'un autre contexte, quelle que soit sa couche. Les contextes communiquent par événement, ou par un use case public appelé à travers un port : l'adaptateur est assemblé dans l'application (`apps/api`), hors des contextes. Chaque lib d'un contexte porte le tag `context:<contexte>`.
5. **Aucune logique de contrainte de planning hors du moteur.** Chaque règle est une classe unique avec `add_to_model()` et `evaluate()`, livrée avec son test de cohérence (ADR-0020).
6. Le moteur est sans état : il ne lit ni n'écrit jamais la base.
7. Tout contrat (DTO, message, événement) est un schéma zod de `libs/shared/contracts`. Un changement incompatible crée une nouvelle version, jamais une modification sur place. Les modèles Pydantic du moteur sont générés, jamais écrits à la main (ADR-0018).
8. Un événement métier est publié via l'outbox, jamais directement sur RabbitMQ depuis un use case. Tout message reçu passe par l'inbox (ADR-0021).
9. Chaque agrégat porte un `organizationId`, et chaque requête filtre dessus. Chaque accès à un objet vérifie aussi sa propriété (un employé ne voit que ses données). Un schéma Postgres par contexte, sans jointure ni clé étrangère entre contextes (ADR-0022).
10. Le LLM ne produit jamais un planning. Toute écriture initiée par l'agent passe par un use case, par la PE et par une confirmation humaine (ADR-0014).
11. `libs/platform/*` n'importe que d'autres libs `platform`, et ne contient aucun terme de planification. Un code n'y entre que s'il sert déjà Trame (ADR-0026).

Les règles 1, 2, 4 et 11 sont vérifiées par `@nx/enforce-module-boundaries` côté TypeScript, et par import-linter côté Python ; la règle 3 relève de la revue, car la lint ne distingue pas un contrôleur d'un repository dans une même couche. Les tests de `tools/architecture` prouvent que chaque import interdit est refusé : un nouveau contexte se déclare dans `BOUNDED_CONTEXTS` (`eslint.config.mjs`), sinon ces tests échouent.

## Design patterns : usage pertinent

Décision de Kim du 2026-11-05 : utiliser les design patterns lorsqu'ils répondent à un besoin concret du projet et rendent la construction de l'application plus claire, testable ou efficace.

- Choisir le pattern à partir du problème à résoudre et expliquer brièvement son utilité dans le code ou la PR quand le choix n'est pas évident.
- Préserver les règles de lisibilité et les frontières d'architecture ; les noms restent orientés métier.
- Pour une optimisation, mesurer le coût initial et le gain obtenu. Le poids mouche (_Flyweight_) convient au partage de données immuables répétées lorsque ce partage est utile ; ne pas mutualiser de données métier mutables entre utilisateurs ou organisations.
- Garder une solution simple quand une abstraction supplémentaire ne rend pas de service concret.

## Architecture du front Angular

Décision de Kim du 2026-11-15 : exploiter les signals et les capacités d’Angular avec pertinence, dans une architecture front maintenable et évolutive.

Pour toute tâche dans `apps/web` ou `libs/web`, lire [architecture-front.md](docs/architecture-front.md). Séparer pages, état et adaptateurs réseau ; garder les composants UI indépendants du métier. Privilégier les signals et `computed`, réserver `effect` aux effets de bord, et exposer l’état des nouvelles façades en lecture seule. Le CDK sert les interactions accessibles sans imposer une esthétique. Mesurer avant d’optimiser, vérifier les API dans la version épinglée et ne pas ajouter de couches sans besoin concret.

## Mesure dans l'infrastructure

Décision de Kim du 2026-11-06, après la relecture de structure de Codex : la valeur de Trame est dans son cœur métier (planification, règles, PE, explication). L'infrastructure le sert ; elle ne doit pas prendre sa place.

- Une nouvelle abstraction, lib, brique d'infrastructure ou outil répond à un besoin déjà rencontré, nommé dans l'issue ou la PR. On ne l'ajoute pas pour un besoin seulement prévu.
- Hors des stories du backlog validé, une amélioration d'infrastructure ou d'outillage est notée dans le backlog (« Améliorations notées »), pas réalisée. Exceptions : une faille de sécurité, ou une panne qui bloque le travail.
- Une story d'infrastructure annonce son périmètre minimal ; ce qui le dépasse est proposé à part.

## Lisibilité (priorité)

Le code est écrit pour être relu et repris par un humain qui découvre le module, pas pour être court. Un code correct mais difficile à lire est une raison suffisante de demander une reprise en revue.

- **Noms explicites et complets**, en anglais : `employee`, `slot`, `isAssigned`, jamais `e`, `s`, `x`, `tmp`, `data2`. Seules les abréviations universelles sont admises (`id`, `url`, `http`).
- **Une fonction fait une chose**, et son nom le dit. Si elle a besoin d'un commentaire pour expliquer _ce qu'elle fait_, on la découpe ou on la renomme.
- **Pas d'astuce** : pas de ternaire imbriqué, pas de chaîne de méthodes qui fait trois choses, pas de one-liner dense. Une boucle claire et des variables intermédiaires bien nommées valent mieux qu'un `reduce` ou un `flatMap` astucieux.
- **Retours anticipés** plutôt qu'une imbrication de `if`.
- **Types simples** : pas de gymnastique de types génériques quand un type explicite suffit.
- **Commentaires** : ils expliquent le _pourquoi_ (règle métier, article de loi, contrainte technique, piège évité), jamais le _quoi_. Pas de code commenté.
- **Limites vérifiées par la lint** :
  - complexité cyclomatique ≤ 10 ;
  - imbrication ≤ 3 niveaux ;
  - 5 paramètres au maximum ;
  - 60 lignes par fonction et 300 lignes par fichier, les tests étant exemptés de ces deux limites ;
  - pas de ternaire imbriqué, de conversion implicite ni de condition négative avec `else`.

  Côté Python, Ruff applique l'équivalent (`C90`, `PLR`, `ERA`). Une limite dépassée se règle en découpant le code, jamais en désactivant la règle.

## Conventions

- **TypeScript** : `strict`, pas de `any`, pas de `!` non justifié. Validation des entrées aux frontières avec les schémas zod partagés (`ZodValidationPipe` côté API).
- **Python** : typage complet (`mypy --strict`), Ruff, Pydantic.
- **Temps** (ADR-0019, ADR-0027) : jamais de date naïve. Instants en UTC, calculs dans le fuseau du site, avec Temporal. L'heure courante passe par le port `Clock` (`@trame/platform/clock`). `new Date()`, `Date.now()` et `Temporal.Now` sont interdits par la lint hors de l'adaptateur d'horloge.
- **API** (ADR-0021) : préfixe `/api/v1`, erreurs RFC 9457 (`application/problem+json`), pagination par curseur, `Idempotency-Key` sur les POST qui déclenchent un traitement.
- **Messages** : nommés `<contexte>.<événement>.v<N>`.
- **Contrats** (ADR-0018) : uniquement des constructions zod exportables en JSON Schema. Pas de `transform` ni de validation personnalisée dans un schéma échangé, et des dates en chaînes ISO 8601, jamais `z.date()`.
- **Migrations** (ADR-0022) : expand/contract. Une migration ne casse jamais la version précédente de l'API. Supprimer ou renommer une colonne se fait en deux releases.
- **Résolutions** (ADR-0020) : tout code qui consomme un résultat du moteur traite les cinq issues (`OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `UNKNOWN`, `CANCELLED`), y compris l'absence de solution.
- **Logs** : JSON structurés (`nestjs-pino`, `structlog`), avec l'identifiant de trace. Jamais de donnée personnelle en clair.
- **Configuration** : validée au démarrage par un schéma (zod côté API, `pydantic-settings` côté moteur). Une variable manquante bloque le lancement.
- **Nommage** : le code est en anglais. Les termes métier gardent leur sens (`Shift`, `Coverage`, `Skill`, `Contract`, `EvaluationResult` avec `FEASIBLE` / `INFEASIBLE` / `UNCERTAIN`, affichés RÉALISABLE / IRRÉALISABLE / INCERTAIN). L'UI, la doc et les messages d'erreur utilisateur sont en français. Exception : les identifiants de règles sont des termes métier affichés, donc en français et en majuscules (`REPOS_QUOTIDIEN_MIN`).
- **Commits** : Conventional Commits avec un scope, description en français. Exemple : `feat(scheduling): lancer une résolution asynchrone`. Vérifiés par commitlint.
- **Branches** : `feat/US-061-modele-cpsat`, `fix/US-072-...`, `chore/...`.
- **PR** : une PR = une user story (ou une étape annoncée d'une story). Squash merge. Le template de PR est obligatoire.
- **Dépendances** : toute nouvelle dépendance est justifiée dans la description de la PR (pourquoi celle-ci, quelles alternatives).

## BDD et TDD

Décision de Kim du 2026-11-02 : cette méthode s'applique à la suite du projet, pour les humains comme pour les agents.

### BDD : préciser le comportement attendu

- Avant de développer un comportement, clarifier avec Kim les règles métier à partir d'exemples concrets, puis écrire les scénarios en Gherkin dans l'issue. Couvrir le cas nominal, les refus et les limites pertinents, notamment l'isolation entre organisations.
- Faire valider ces scénarios avec le plan. Une validation déjà donnée reste acquise ; une question métier bloquante est résolue avant de coder le comportement concerné.
- Décrire des résultats observables dans le vocabulaire métier. Les scénarios ne détaillent pas les classes, les appels internes ou les requêtes SQL.
- Automatiser chaque scénario au niveau adapté avec les outils du projet (Vitest, pytest, Testcontainers, Playwright). La PR indique quel test couvre chaque scénario. Les fichiers Gherkin exécutables et Cucumber ne sont pas requis.

### TDD : construire par petites étapes

Pour chaque nouveau comportement ou correction de bug :

1. **Rouge** : écrire d'abord un test ciblé et l'exécuter. Vérifier qu'il échoue parce que le comportement manque ou que le bug est reproduit ; une erreur d'environnement ne constitue pas cette preuve.
2. **Vert** : écrire le code nécessaire pour faire passer ce test.
3. **Refactorisation** : améliorer les noms, le découpage et la lisibilité du code et des tests, puis relancer les tests concernés. Cette étape fait partie du TDD.

- Tester les comportements et les invariants, avec des données explicites ; éviter les tests qui recopient l'implémentation ou imposent ses détails internes.
- Compléter les tests rapides par les tests HTTP, d'intégration ou E2E nécessaires au risque couvert. Une règle de persistance est aussi vérifiée sur une vraie base.
- Pour une modification de documentation ou de mise en forme, appliquer les vérifications adaptées. Une refactorisation à comportement constant s'appuie sur les tests existants, complétés si leur couverture est insuffisante. Le code généré est vérifié par son générateur et ses tests de contrat.
- Dans la PR, résumer les tests exécutés, l'échec observé avant le correctif et le résultat après. Signaler les cas où le cycle ne s'applique pas et leur vérification ; ne jamais prétendre avoir observé un échec sans l'avoir exécuté. Les commits publiés peuvent rester verts.

Références : [BDD, Cucumber](https://cucumber.io/docs/bdd/) ; [TDD, Martin Fowler](https://martinfowler.com/bliki/TestDrivenDevelopment.html).

## Tests

- Les scénarios BDD validés deviennent des tests d'acceptation ; les nouveaux comportements et corrections suivent le cycle TDD décrit ci-dessus.
- **Unitaires** : Vitest pour le domaine, les use cases (avec repository en mémoire) et les composants Angular. pytest pour le modèle et la PE.
- **Cohérence des règles** (Hypothesis) : test bidirectionnel solveur ↔ PE pour chaque règle (ADR-0020).
- **Temps** : chaque règle de durée a un test sur une nuit de changement d'heure.
- **Intégration** : Testcontainers avec un vrai Postgres et un vrai RabbitMQ. Ne pas mocker la base dans les tests d'intégration.
- **Outils de test** : une lib expose ses doublures (dépôts en mémoire, utilisateur de test, base migrée) par un point d'entrée `testing` (`@trame/<lib>/testing`). La lint interdit de l'importer hors des tests.
- **Contrats** : un test exporte tous les schémas en JSON Schema, et des messages valides et invalides sont testés des deux côtés de l'échange API ↔ moteur.
- **Autorisation** : chaque endpoint a un test d'accès croisé (autre organisation, autre employé), qui doit renvoyer 404.
- **E2E** : Playwright sur Chromium, Firefox et WebKit, avec vérification d'accessibilité (axe), sur les parcours critiques (générer, modifier, publier).
- **Couverture** : ≥ 90 % sur le domaine, ≥ 80 % au global, imposés par la quality gate SonarCloud. Tests de mutation (Stryker) sur le domaine. Ne jamais baisser un seuil pour faire passer une PR.

## Déroulé d'une tâche (agent)

1. Vérifier la **Definition of Ready** de l'issue. Si elle n'est pas remplie, le signaler au lieu de commencer.
2. Lire l'issue, `docs/cadrage.md`, les ADR et le code voisin. Imiter le module de référence.
3. **Proposer un plan** (fichiers touchés, approche, tests) et attendre la validation avant d'implémenter.
4. Implémenter les scénarios validés par petits cycles TDD (rouge → vert → refactorisation), puis petits commits. Appliquer les vérifications adaptées aux changements sans comportement exécutable.
5. Lancer `pnpm nx affected -t lint typecheck test --base=origin/main` (moteur compris), et `pnpm nx run-many -t integration` si la persistance est touchée. Si un contrat a changé, lancer `pnpm nx run contracts:generate` et commiter le résultat. Tout doit être vert.
6. Mettre à jour la doc concernée. Si une décision a été prise, rédiger une ADR au statut « Proposé ».
7. Ouvrir la PR avec le template rempli. Signaler explicitement tout doute ou écart par rapport au plan.

## Ne jamais

- Commiter un secret, un `.env` ou un token. Utiliser `.env.example`.
- Désactiver, sauter ou affaiblir un test, une règle de lint ou une règle de frontière pour faire passer la CI.
- Modifier une migration déjà mergée. On crée une nouvelle migration.
- Supprimer ou renommer une colonne encore lue par la version précédente de l'API dans la même release.
- Pousser sur `main`, ou faire un `git push --force` sur une branche partagée.
- Inventer une règle légale ou une valeur réglementaire. Les valeurs viennent de `docs/cadrage.md` §6 et restent paramétrables.
- Utiliser une date naïve, ou lire l'heure courante (`new Date()`, `Date.now()`, `Temporal.Now`) hors de l'adaptateur d'horloge.
- Éditer à la main un modèle Pydantic généré.
- Ajouter des en-têtes de sécurité dans l'API : ils sont posés par Traefik et par la CSP du front (ADR-0024).
- Envoyer des données nominatives à un LLM. On pseudonymise (des ID, jamais de noms).
- Élargir le périmètre d'une tâche sans le signaler.
- Sacrifier la lisibilité à la concision (voir « Lisibilité »).

## Definition of Ready

Une story ne démarre que si :

- [ ] la user story et sa valeur sont claires ;
- [ ] les scénarios BDD sont écrits en Gherkin et validés avec Kim (cas nominal, refus et limites pertinents) ;
- [ ] les questions métier bloquantes sont résolues ;
- [ ] la maquette est validée, si la story touche l'interface ;
- [ ] les contrats (schémas zod) concernés sont identifiés ;
- [ ] les dépendances sont terminées, ou simulables ;
- [ ] elle tient dans une PR lisible, sinon elle est découpée.

## Definition of Done

- [ ] Chaque scénario BDD est relié à un test d'acceptation qui passe
- [ ] Cycle TDD exécuté et résumé dans la PR, ou non-applicabilité expliquée avec la vérification adaptée
- [ ] Lint, typecheck et tests verts (CI)
- [ ] Aucune violation des frontières d'architecture
- [ ] Code lisible par un humain qui découvre le module (section « Lisibilité »)
- [ ] Modèles Pydantic régénérés si un contrat a changé
- [ ] Test d'accès croisé pour chaque nouvel endpoint
- [ ] Doc à jour (et ADR si une décision a été prise)
- [ ] Migrations compatibles avec la version précédente de l'API (expand/contract)
- [ ] Revue croisée faite (l'agent qui écrit n'est pas celui qui relit), puis revue humaine
- [ ] Déployé sur staging et vérifié
