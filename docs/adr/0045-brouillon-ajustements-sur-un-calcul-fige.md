# ADR-0045 — Brouillon : des ajustements versionnés sur un calcul figé

- **Statut** : Proposé (2026-12-26). Complète l'ADR-0044. Scénarios validés par Kim (issues #106 et #125).
- **Contexte** : le manager ajuste un planning calculé, annule, rétablit, recharge la page, et peut travailler dans deux onglets. Rien ne doit être perdu ni écrasé en silence. Le moteur ne juge que les personnes touchées par un ajustement, mais l'écran doit garder les heures à compléter de toutes les autres.
- **Décision proposée** :
  - La génération n'est jamais modifiée. Le brouillon est une liste d'ajustements acceptés, rattachée à elle, et le nombre de ceux qui sont appliqués. Le planning affiché se recalcule à la lecture.
  - Annuler et rétablir déplacent ce nombre. Aucun inverse n'est enregistré, et le moteur n'est pas consulté : chaque état atteint a déjà été accepté, sur le même instantané.
  - Un brouillon intact n'a pas de ligne en base : il est à la version 0. Les plannings déjà calculés ont donc leur brouillon sans reprise de données.
  - Chaque écriture porte la version attendue. L'enregistrement se fait en une instruction conditionnée à cette version ; sinon, 409 avec la version à jour. La version ne revient jamais en arrière, même après un abandon.
  - Chaque ajustement garde les écarts non bloquants que le moteur a relevés. Pour une personne, seul compte le dernier ajustement appliqué qui l'a touchée, puisque chaque règle juge un salarié à la fois (ADR-0044).
  - Avant d'enregistrer, l'API recompose le problème de la semaine et le compare à l'instantané, sans tenir compte de l'ordre ni de l'objectif. S'il diffère, ou si un calcul plus récent existe ou est en cours, l'ajustement est refusé.
  - Relancer le calcul sur un planning ajusté demande une confirmation, vérifiée aussi par l'API. Les ajustements ne sont pas effacés : si le nouveau calcul échoue, l'ancien planning reste affiché avec eux.
- **Conséquences** :
  - (+) Une seule table, supprimée avec sa génération : la purge des démonstrations ne change pas.
  - (+) Annuler, rétablir et abandonner restent possibles quand le moteur est arrêté.
  - (−) Le brouillon est réécrit en entier à chaque écriture ; il est donc borné à 500 ajustements.
  - (−) Un ajustement enregistré au moment exact où un autre onglet relance le calcul n'est pas signalé comme abandonné. Il reste dans l'ancien brouillon.
  - (−) Un calcul bloqué en attente empêche d'ajuster la semaine jusqu'à ce qu'il se termine ou soit relancé.
- **Alternatives écartées** : copier et modifier les affectations (l'annulation et la comparaison avec le calcul demanderaient un second historique) ; une ligne par ajustement (plus de requêtes et un ordre à garantir, sans besoin de les lire séparément) ; faire rejuger tout le planning à chaque lecture (un moteur arrêté masquerait le planning).
