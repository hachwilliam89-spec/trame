# ADR-0044 — Ajustement à la main : jugé en lot par le moteur, sur l'instantané du calcul

- **Statut** : Proposé (2026-12-26). Précise l'ADR-0005 et l'ADR-0020. Maquette et scénarios validés par Kim (issue #125).
- **Contexte** : le manager donne, échange, déplace, retire ou affecte un créneau, et la PE juge le résultat. L'écran montre tous les remplaçants d'un créneau avec leur motif de refus. Le proxy limite les écritures à 30 par minute et par adresse. Retirer un créneau fait souvent passer une personne sous le minimum de son contrat : sur trois plannings de démonstration, 22 à 24 retraits sur 50.
- **Décision proposée** :
  - Un ajustement est un ensemble d'affectations retirées et ajoutées d'un seul coup. Tous les gestes ont cette forme ; un échange est donc jugé en une fois pour les deux personnes.
  - Une demande porte jusqu'à 100 ajustements, jugés séparément sur le même planning : un seul appel suffit pour tous les remplaçants d'un créneau.
  - Le moteur reçoit l'instantané du calcul affiché, jamais les données actuelles : le verdict porte sur ce que le manager voit.
  - Le moteur rend deux réponses distinctes. `verdict` est celui de la PE, inchangé : sous le minimum du contrat, le planning est `INFEASIBLE`. `accepted` dit si l'ajustement est possible : chaque règle marque ses écarts comme bloquants ou non, et seules les heures sous le minimum ne le sont pas (« à compléter »). Ni l'API ni l'écran ne décident à la place d'une règle.
  - Chaque écart porte ses faits (repos ou durée constatés et limite, compétence et date d'expiration), pas de phrase : l'écran rédige le message avec les noms, que le moteur ne connaît pas.
  - La PE ne juge que les personnes concernées. Toutes les règles actuelles jugent un salarié à la fois ; un test de propriétés compare le résultat à celui de la semaine entière.
  - Sans réponse valide du moteur en 3 secondes, l'API répond 503 avec un type de problème dédié. Aucun verdict n'est supposé.
- **Conséquences** :
  - (+) Mesuré sur un poste, moteur et client HTTP compris, sans le réseau de production : p95 de 6 ms pour 12 salariés, 24 ms pour 40 et 103 ms pour 100, tous les remplaçants d'un créneau à la fois (cible : 200 ms).
  - (−) L'API dépend du moteur en HTTP : `ENGINE_URL` devient obligatoire. Un moteur arrêté n'empêche ni l'API de démarrer, ni de consulter ou de calculer un planning.
  - (−) Une vérification compte comme une écriture dans le quota d'un visiteur (200 par heure), bien qu'elle n'enregistre rien : elle occupe le moteur.
  - (−) Une future règle qui porterait sur plusieurs salariés à la fois devra élargir les personnes jugées ; le test de propriétés échouera sinon.
- **Alternatives écartées** : un appel par remplaçant (limite du proxy atteinte en deux créneaux) ; changer le verdict de la PE sous le minimum du contrat (le solveur et la PE divergeraient, ADR-0020) ; laisser l'API trier les règles bloquantes (logique de contrainte hors du moteur).
