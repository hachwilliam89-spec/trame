# Diagnostic — accès aux données web

`DiagnosticApi` est l'adaptateur HTTP, `DiagnosticState` la façade d'état de la page. Leur séparation permet de tester les transitions sans DOM et le transport sans composant. Aucun pattern de cache supplémentaire n'est nécessaire pour ce diagnostic fixe.

- POST avec clé d'idempotence conservée avant l'envoi ; deux clics simultanés sont ignorés pendant l'enregistrement. Une réponse perdue est réessayée avec la même clé.
- GET retrouve le résultat, y compris après rechargement et nouvelle connexion. Le marque-page sessionStorage est isolé par organisation et sujet et ne contient que clé, job, curseur et séquence, jamais des jetons ou résultats.
- Fetch SSE ajoute Authorization et Last-Event-ID ; `eventsource-parser` gère les fragments réseau. Le contrat, le job, l'identifiant et l'ordre sont validés ; les commentaires n'inventent aucun pourcentage.
- Une déconnexion laisse le job côté serveur. La reprise retrouve ce job, sans POST supplémentaire si son identifiant est connu.
- Expiration, refus et changement d'identité effacent l'affichage ; une ancienne réponse ne peut pas le rétablir.
- Un historique 410 se rabat sur le résultat enregistré. OPTIMAL/FEASIBLE/INFEASIBLE/UNKNOWN/CANCELLED restent distincts des statuts techniques.

Les données métier sont conservées par l'API ; les signaux et le marque-page du navigateur ne font pas autorité.

# Scénario — données modifiables (US-094)

`ScenarioState` lit les besoins et les absences de la semaine, les règles et les créneaux du site. Les besoins et les règles s'enregistrent à chaque clic (`SavedValues`) ; les absences et les horaires, avec un bouton (`SavedList`).

- `values` est ce que l'écran affiche tout de suite, `saved` ce que l'API a confirmé. Seul `saved` compte dans les modifications.
- Une seule écriture à la fois par table. Dans `SavedValues`, les clics faits pendant un enregistrement partent ensemble dans la suivante ; `SavedList` ignore un second envoi.
- Après un échec, `SavedList` relit la liste avant de proposer un nouvel essai : déclarer une absence n'est pas idempotent, et une réponse perdue peut cacher un enregistrement réussi.
- Un conflit (409) relit les valeurs enregistrées et n'écrase rien ; `retry()` renvoie la valeur refusée si l'utilisateur le demande.
- `scenarioModifications`, `absenceModifications` et `slotModifications` comparent les données enregistrées à l'instantané du planning affiché, sans endpoint dédié. Une absence qui ne touche aucun créneau du calcul ne compte que si sa valorisation figée change le minimum contractuel du salarié : `GET /absence-valuations` est relu après chaque écriture.
- `restore()` enregistre de nouveau la valeur du planning. L'instantané ne garde pas le motif d'une absence : une absence supprimée avant le rechargement de la page revient avec le motif « Autre », et la liste le dit avant. Une utilisation professionnelle devra garder le motif d'origine.
- `site-time.ts` convertit les heures du site en instants UTC, nuits de changement d'heure comprises, avec la même règle que l'API.

# Ajustement à la main (US-072)

`AdjustmentApi` parle aux routes `…/draft` et `…/adjustment-checks`, `AdjustmentState` porte le brouillon du planning affiché.

- `open()` lit le brouillon du planning donné ; une réponse arrivée après un changement de planning est ignorée.
- `check()` fait juger des ajustements sans rien enregistrer. `adjust()` et `revise()` envoient la version du brouillon affiché : une version dépassée est refusée, et l'écran propose de le relire.
- `AdjustmentFailure` distingue une règle qui refuse d'un moteur qui ne répond pas : dans ce second cas, aucune règle n'est citée.
- `PlanningState.generate()` n'abandonne des ajustements que si le manager l'a confirmé (`unconfirmed`).

# Propositions d'un assistant (#168)

`ProposalState` relit les propositions du planning affiché : toutes les 5 secondes, ou toutes les 15 quand il y en a une, car le moteur la vérifie alors à chaque lecture. `pause()` garde ce qui est affiché, `leave()` l'oublie. `AdjustmentState.applyProposal()` les applique, avec la version du brouillon affiché ; `ProposalState.dismiss()` les écarte.
