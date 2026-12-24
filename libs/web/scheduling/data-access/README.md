# Diagnostic — accès aux données web

`DiagnosticApi` est l'adaptateur HTTP, `DiagnosticState` la façade d'état de la page. Leur séparation permet de tester les transitions sans DOM et le transport sans composant. Aucun pattern de cache supplémentaire n'est nécessaire pour ce diagnostic fixe.

- POST avec clé d'idempotence conservée avant l'envoi ; deux clics simultanés sont ignorés pendant l'enregistrement. Une réponse perdue est réessayée avec la même clé.
- GET retrouve le résultat, y compris après rechargement et nouvelle connexion. Le marque-page sessionStorage est isolé par organisation et sujet et ne contient que clé, job, curseur et séquence, jamais des jetons ou résultats.
- Fetch SSE ajoute Authorization et Last-Event-ID ; `eventsource-parser` gère les fragments réseau. Le contrat, le job, l'identifiant et l'ordre sont validés ; les commentaires n'inventent aucun pourcentage.
- Une déconnexion laisse le job côté serveur. La reprise retrouve ce job, sans POST supplémentaire si son identifiant est connu.
- Expiration, refus et changement d'identité effacent l'affichage ; une ancienne réponse ne peut pas le rétablir.
- Un historique 410 se rabat sur le résultat enregistré. OPTIMAL/FEASIBLE/INFEASIBLE/UNKNOWN/CANCELLED restent distincts des statuts techniques.

Les données métier sont conservées par l'API ; les signaux et le marque-page du navigateur ne font pas autorité.

# Scénario — besoins et règles modifiables (US-094)

`ScenarioState` lit les besoins de la semaine et les règles du site, puis expose une table `SavedValues` pour chacun.

- `values` est ce que l'écran affiche tout de suite, `saved` ce que l'API a confirmé. Seul `saved` compte dans les modifications.
- Une seule écriture à la fois par table : les clics faits pendant un enregistrement partent ensemble dans la suivante.
- Un conflit (409) relit les valeurs enregistrées et n'écrase rien ; `retry()` renvoie la valeur refusée si l'utilisateur le demande.
- `scenarioModifications` compare les valeurs enregistrées à l'instantané du planning affiché, sans endpoint dédié.
