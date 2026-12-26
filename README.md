# Trame

[![CI](https://github.com/hachwilliam89-spec/trame/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hachwilliam89-spec/trame/actions/workflows/ci.yml)
[![CodeQL](https://github.com/hachwilliam89-spec/trame/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/hachwilliam89-spec/trame/actions/workflows/codeql.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

**Trame génère le planning hebdomadaire d'un entrepôt et montre où il manque du monde.** Le calcul respecte les habilitations, les contrats, les absences et les temps de repos.

Le projet part d'un besoin vécu : pendant quatre ans et demi en logistique, j'ai construit ces plannings à la main.

**[Essayer la démonstration](https://trame.wkhach.dev)** · [Présentation en images](https://www.wkhach.dev/projets/trame)

La démonstration s'ouvre sans compte : chaque visiteur reçoit un entrepôt fictif et son planning de la semaine, effacés après 24 heures. Déclarez par exemple un cariste absent, puis relancez le calcul pour voir ce qui change.

![Planning de la semaine dans Trame : 12 salariés fictifs rangés par poste, leurs créneaux, la couverture de chaque jour et leurs heures face au contrat](docs/images/planning-semaine.webp)

_Semaine de démonstration, données fictives : 50 places pourvues sur 51. La place manquante est signalée, un cariste le samedi matin._

## Où en est le projet

Trame est en développement. La [v0.1](docs/backlog-v0.1.md) n'est pas terminée.

**Disponible dans l'application**

- Choisir un site et une semaine, lancer la génération et suivre sa progression.
- Lire le planning par semaine, par jour ou par poste, avec la couverture de chaque créneau et les règles vérifiées.
- Modifier le scénario : déclarer une absence, changer les besoins, les horaires d'un créneau ou les paramètres d'une règle.
- Relancer le calcul sans tout refaire : il pourvoit le plus de places possible, puis déplace le moins de monde possible.
- Importer sa propre équipe dans la démonstration, depuis un modèle Excel à remplir : 40 salariés au plus, désignés par des repères au lieu de leurs noms. Le fichier est lu dans le navigateur, qui n'envoie que ses données à l'API ; les erreurs sont signalées avec leur feuille, leur ligne et leur colonne.
- Comparer les deux plannings : ce qui a été modifié, les salariés concernés et ce que devient la couverture.

**Disponible dans l'API ; écrans à venir**

- Créer un site, ses postes, ses créneaux types et les compétences requises.

**Prévu pour la v0.1**

- Modifier un planning à la main, avec une évaluation immédiate de chaque changement.
- Publier le planning.

## Les règles du calcul

Le moteur cherche d'abord à pourvoir le plus de places possible. Il ne propose jamais un planning qui enfreint l'une de ces règles :

- habilitation requise pour le poste ;
- un seul créneau à la fois ;
- repos quotidien minimal ;
- durée maximale par jour et par semaine ;
- volume prévu au contrat ;
- indisponibilité pendant une absence.

Chaque règle est écrite une seule fois. Elle sert à contraindre le calcul et à contrôler un planning, et un test vérifie que les deux usages donnent le même verdict. Les valeurs et leurs références sont dans le [cadrage](docs/cadrage.md#6-règles-métier).

## Architecture

```mermaid
flowchart LR
  web["Web<br/>Angular"] -->|"HTTP · SSE"| api["API<br/>NestJS"]
  web -->|"connexion OIDC"| keycloak["Keycloak"]
  api --> postgres[("PostgreSQL")]
  relay["Relais<br/>Node"] <-->|"demandes · résultats"| postgres
  relay <--> rabbitmq[["RabbitMQ"]]
  rabbitmq <--> engine["Moteur Python<br/>OR-Tools CP-SAT"]
```

L'API enregistre la demande et le message à envoyer dans la même transaction. Le relais transmet ce message au moteur, puis enregistre le résultat. Le moteur reçoit tout le problème dans le message et n'accède jamais à la base.

| Dossier                 | Rôle                                                                        |
| ----------------------- | --------------------------------------------------------------------------- |
| `apps/web`              | Interface Angular 22, sans zone.js, avec Tailwind 4                         |
| `apps/api`              | API NestJS 12 : monolithe modulaire hexagonal, avec Prisma 7                |
| `apps/relay`            | Relais entre PostgreSQL et RabbitMQ                                         |
| `apps/engine`           | Moteur Python 3.14 et OR-Tools CP-SAT                                       |
| `apps/docs`             | Site de documentation Astro Starlight                                       |
| `libs/api/<contexte>`   | Contextes métier : `organization`, `staff`, `rules`, `demand`, `scheduling` |
| `libs/shared/contracts` | Contrats zod, d'où sont générés les modèles Pydantic du moteur              |
| `libs/platform`         | Socle technique de l'API, sans terme de planification                       |

Pour aller plus loin : le [cadrage](docs/cadrage.md), les [décisions d'architecture](docs/adr/README.md), la [génération d'un planning](libs/api/scheduling/README.md), le [moteur](apps/engine/README.md) et le [déploiement](docs/deploiement.md).

## Une construction avec des agents IA

Je cadre le besoin, l'architecture et les scénarios. Claude et Codex produisent du code à partir de ces choix. Je relis les changements et les vérifie avant chaque fusion.

Les règles communes sont versionnées dans [`AGENTS.md`](AGENTS.md) : frontières d'architecture, lisibilité, scénarios BDD et cycle TDD. L'IA ne produit jamais un planning : c'est le rôle du moteur d'optimisation.

## Qualité et sécurité

- Chaque PR passe la CI : lint (frontières d'architecture et lisibilité), typecheck, tests, build, intégration sur un vrai PostgreSQL, migrations Prisma sans écart, contrats générés à jour, Knip, audit des workflows par zizmor.
- CodeQL bloque toute nouvelle alerte haute ou critique, et gitleaks tout secret commité. L'audit des dépendances bloque les vulnérabilités hautes et critiques côté Node (`pnpm audit --audit-level high`), et toute vulnérabilité connue côté moteur (`pip-audit`) ; les alertes moyennes et faibles sont suivies dans Dependabot. Renovate tient les dépendances à jour, et le graphe de dépendances de GitHub voit tous les paquets, pnpm comme uv.
- Les règles de développement (architecture, lisibilité, tests, Definition of Done) sont dans [`AGENTS.md`](AGENTS.md).

## Démarrer

Prérequis : Docker avec Compose v2, Node 26 et pnpm 12. Le moteur demande aussi uv 0.13.

La version de Node est fixée dans `.nvmrc` et `.node-version` ; pnpm refuse d'installer avec une autre version. Avec nvm, pnpm s'installe séparément pour chaque version de Node : l'installer après avoir activé Node 26. Avec fnm ou mise, `.node-version` donne la même version.

```bash
nvm install            # lit .nvmrc : Node 26.13
nvm alias default 26   # les nouveaux terminaux s'ouvrent en Node 26
npm install -g pnpm@12 # le dépôt passe ensuite de lui-même à la version de packageManager
```

```bash
cp .env.example .env
pnpm install
pnpm nx run infra:up     # PostgreSQL, RabbitMQ et Keycloak sur 127.0.0.1, puis migrations
pnpm nx serve api        # http://127.0.0.1:3000/api/v1/health/ready
```

- La stack et l'API n'écoutent que sur `127.0.0.1` : rien n'est joignable depuis le réseau.
- Interface de management de RabbitMQ : http://127.0.0.1:15672, avec le compte de `.env`.
- `pnpm nx run infra:down` arrête la stack et garde les données. `pnpm nx run infra:reset` supprime aussi les volumes : relancer ensuite `infra:up`, qui réapplique les migrations.
- Keycloak et comptes locaux : [`infra/keycloak/README.md`](infra/keycloak/README.md). Ses données et sessions sont réinitialisées à la recréation du conteneur.
- Détails dans [`infra/README.md`](infra/README.md).

Vérifications :

```bash
pnpm nx run engine:install
pnpm exec playwright install chromium
pnpm nx run-many -t lint typecheck test
pnpm nx run-many -t integration   # PostgreSQL, RabbitMQ, Keycloak et Chromium ; Docker requis
```

Pour lancer l'interface, le relais et le moteur en local, suivre [le démarrage du front](apps/web/README.md).

## Licence

[MIT](LICENSE)
