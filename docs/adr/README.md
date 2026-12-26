# Décisions d'architecture (ADR)

Format MADR abrégé, une décision par fichier. Une ADR acceptée ne se modifie pas : une nouvelle ADR la remplace et la marque « Remplacée par ADR-XXXX ». Une ADR rédigée pendant une tâche entre au statut « Proposé » et passe « Accepté » à la validation de Kim.

Les ADR 0018, 0020, 0021 et 0022 ont été amendées le 2026-11-01 après la revue croisée de Codex, avant toute implémentation. Une ADR dont la décision est générique est rédigée sans vocabulaire métier (ADR-0026).

| #                                                              | Décision                                                                             | Statut                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------- |
| [0001](0001-sujet-planification-entrepot.md)                   | Sujet : planification d'équipes en entrepôt logistique                               | Accepté                                   |
| [0002](0002-monorepo-nx-pnpm.md)                               | Monorepo Nx + pnpm                                                                   | Accepté                                   |
| [0003](0003-monolithe-modulaire-hexagonal.md)                  | API en monolithe modulaire hexagonal + DDD                                           | Accepté                                   |
| [0004](0004-moteur-python-cp-sat-sans-etat.md)                 | Moteur d'optimisation séparé : Python + OR-Tools CP-SAT, sans état                   | Accepté                                   |
| [0005](0005-pe-dans-le-moteur.md)                              | PE implémentée une seule fois, dans le moteur                                        | Accepté, précisée par 0020                |
| [0006](0006-postgresql.md)                                     | PostgreSQL, pas de base NoSQL                                                        | Accepté                                   |
| [0007](0007-rabbitmq-et-outbox.md)                             | RabbitMQ + pattern outbox pour les résolutions                                       | Accepté                                   |
| [0008](0008-prisma.md)                                         | Prisma comme ORM                                                                     | Accepté                                   |
| [0009](0009-angular-cdk-tailwind.md)                           | Angular + CDK + Tailwind, design system maison ; mobile Ionic/Capacitor              | Accepté, partie mobile remplacée par 0023 |
| [0010](0010-keycloak.md)                                       | Keycloak pour l'authentification                                                     | Accepté                                   |
| [0011](0011-docker-compose-et-traefik.md)                      | Docker Compose + Traefik sur le VPS, pas de Kubernetes en v1                         | Accepté                                   |
| [0012](0012-github-actions.md)                                 | GitHub Actions sur runners hébergés                                                  | Accepté, miroir remplacé par 0017         |
| [0013](0013-opentelemetry-et-grafana.md)                       | OpenTelemetry + Grafana ; Langfuse écarté                                            | Accepté                                   |
| [0014](0014-le-llm-ne-genere-pas-le-planning.md)               | Le LLM ne génère jamais le planning                                                  | Accepté                                   |
| [0015](0015-llm-via-api-embeddings-locaux.md)                  | LLM via API derrière un port, embeddings locaux                                      | Accepté                                   |
| [0016](0016-proxy-mutualise-vps-edge.md)                       | Proxy HTTP(S) mutualisé du VPS (dépôt vps-edge)                                      | Accepté                                   |
| [0017](0017-depot-github-uniquement.md)                        | Dépôt GitHub uniquement                                                              | Accepté                                   |
| [0018](0018-contrats-zod-json-schema-pydantic.md)              | Contrats partagés : zod → JSON Schema → Pydantic                                     | Accepté                                   |
| [0019](0019-temps-utc-et-fuseau-du-site.md)                    | Temps : UTC en base, fuseau du site pour les calculs                                 | Accepté                                   |
| [0020](0020-regles-un-objet-deux-formes.md)                    | Règles de planification : un objet, deux formes ; reproductibilité                   | Accepté                                   |
| [0021](0021-conventions-api-et-messagerie.md)                  | Conventions d'API et de messagerie                                                   | Accepté                                   |
| [0022](0022-organization-id-et-schemas-postgres.md)            | Données : `organizationId` dès la v0.1, un schéma Postgres par contexte              | Accepté                                   |
| [0023](0023-mobile-pwa-puis-capacitor.md)                      | Mobile : PWA d'abord, Capacitor pour Android ensuite                                 | Accepté                                   |
| [0024](0024-en-tetes-de-securite-sans-helmet.md)               | En-têtes de sécurité : Traefik et CSP du front, pas de helmet                        | Accepté                                   |
| [0025](0025-demo-organisation-par-visiteur.md)                 | Démo publique : une organisation éphémère par visiteur                               | Accepté                                   |
| [0026](0026-socle-reutilisable-libs-platform.md)               | Socle technique réutilisable (`libs/platform`)                                       | Accepté                                   |
| [0027](0027-dates-avec-temporal.md)                            | Dates : Temporal                                                                     | Accepté                                   |
| [0028](0028-types-de-probleme-uri-tag.md)                      | Types de problème : URI `tag:`                                                       | Accepté                                   |
| [0029](0029-graphe-de-dependances-par-soumission.md)           | Graphe de dépendances : instantanés soumis par l'API                                 | Accepté                                   |
| [0030](0030-jetons-oidc-avec-jose.md)                          | Jetons OIDC : vérification par `jose`, identité lue dans les revendications          | Accepté                                   |
| [0031](0031-experimenter-jev-pour-les-decisions-de-l-agent.md) | Expérimenter Jev comme pilote de décisions de l'agent                                | Proposé                                   |
| [0032](0032-transport-diagnostic-et-reprises.md)               | Transport du diagnostic et séparation des reprises                                   | Accepté                                   |
| [0033](0033-front-guide-authentification-et-suivi.md)          | Premier front : authentification et suivi du diagnostic                              | Accepté                                   |
| [0034](0034-realm-master-a-l-adresse-du-tunnel.md)             | Realm `master` de Keycloak à l'adresse du tunnel d'administration                    | Accepté                                   |
| [0035](0035-livraison-continue-du-staging.md)                  | Livraison continue du staging : à la demande, répétée, approuvée                     | Accepté                                   |
| [0036](0036-worker-un-calcul-a-la-fois.md)                     | Worker : un calcul à la fois, et un arrêt qui ne compte pas d'échec                  | Accepté                                   |
| [0037](0037-generation-de-demonstration-a-un-worker.md)        | Génération de démonstration : un worker CP-SAT et une graine fixe                    | Accepté                                   |
| [0038](0038-unite-de-travail-entre-contextes.md)               | Unité de travail entre contextes : une transaction, assemblée explicitement          | Accepté                                   |
| [0039](0039-session-de-demonstration-par-cookie-opaque.md)     | Session de démonstration : un cookie opaque et des routes fermées par défaut         | Accepté                                   |
| [0040](0040-quotas-et-purge-de-la-demonstration.md)            | Démonstration : quotas par session et purge par organisation                         | Accepté                                   |
| [0041](0041-production-sur-le-vps-partage.md)                  | Production sur le VPS partagé : promue du staging, fermée par sa configuration       | Accepté                                   |
| [0042](0042-fichier-excel-lu-dans-le-navigateur.md)            | Import Excel : fichier lu dans le navigateur, l'API ne reçoit que les données        | Accepté                                   |
| [0043](0043-reconnexion-du-compte-au-chargement.md)            | Reconnexion du compte au chargement : redirection sans formulaire, un seul mot gardé | Proposé                                   |
| [0044](0044-ajustement-juge-en-lot-par-le-moteur.md)           | Ajustement à la main : jugé en lot par le moteur, sur l'instantané du calcul         | Proposé                                   |
| [0045](0045-brouillon-ajustements-sur-un-calcul-fige.md)       | Brouillon : des ajustements versionnés sur un calcul figé                            | Proposé                                   |
| [0046](0046-serveur-mcp-et-page-d-autorisation.md)             | Serveur MCP de la démonstration : lire et proposer, après une page d'autorisation    | Proposé                                   |
