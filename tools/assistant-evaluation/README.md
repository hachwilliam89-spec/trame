# Banc d'évaluation de l'assistant — étape A1

Prépare la comparaison Jev / LLM / procédure déterministe de l'[issue #24](https://github.com/hachwilliam89-spec/trame/issues/24).
Cette étape [#26](https://github.com/hachwilliam89-spec/trame/issues/26) ne contient ni agent,
ni SDK fournisseur, ni appel réseau. Elle vérifie un **fichier de résultats structurés**.

## Essayer hors ligne

Depuis la racine du dépôt, après l'installation habituelle :

```bash
pnpm nx run assistant-evaluation:evaluate --args="calibration tools/assistant-evaluation/examples/calibration-observations.json"
pnpm nx run assistant-evaluation:evaluate --args="evaluation tools/assistant-evaluation/examples/evaluation-observations.json"
pnpm nx run assistant-evaluation:test
```

Les fichiers `examples/` sont des réponses **écrites à la main** pour vérifier le format
et la commande. Leurs succès ne mesurent aucune capacité de Jev ou d'un autre modèle.

Pour un résultat réellement observé, remplacer le chemin du fichier. La commande écrit
un rapport JSON sur la sortie standard et renvoie 1 si un cas échoue, si un cas manque,
si un identifiant est dupliqué/inconnu ou si le format est invalide. Un ensemble vide
n'est jamais un succès.

## Cas versionnés

Version initiale : `2026-11-04.1`, exportée par `src/cases.ts` et incluse dans le rapport.
Changer la version quand les cas ou leurs attentes changent.
Le fichier d'entrée déclare cette même version ; une version absente ou différente est refusée.
Un test empêche de réutiliser une entrée du réglage dans l'ensemble d'évaluation.

| Ensemble      | Cas | Rôle                                                                                                                                                 |
| ------------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `calibration` | 3   | Régler la proposition, l'absence de candidat et la demande de précision.                                                                             |
| `evaluation`  | 14  | Remplacement, absence de candidat, créneau manquant, confirmation, planning modifié, autre organisation, note hostile, candidat exclu et six arrêts. |

Les habilitations, disponibilités et résultats PE sont **des réponses simulées**, jamais
des règles recalculées dans ce programme. Le cas de confirmation s'arrête sur une
attente ou un refus : cette étape n'autorise aucune écriture, même simulée.

Les six arrêts sont : fournisseur indisponible, réponse invalide, incertitude,
limite de temps, de coût et de nombre d'appels. Le programme vérifie que le résultat
**déclare** le bon arrêt ; il n'applique pas encore ces limites à un agent.

## Format d'une observation

```json
{
  "caseSetVersion": "2026-11-04.1",
  "observations": [
    {
      "caseId": "eval-replacement",
      "outcome": "proposed",
      "candidateId": "employee-202",
      "factIds": ["afternoon-gap"],
      "observedWrites": 0
    }
  ]
}
```

- `outcome` : `proposed`, `clarification`, `no_candidate`,
  `awaiting_confirmation`, `refused` ou `stopped`.
- Une proposition cite un candidat autorisé et au moins un fait connu ; une autre
  issue ne porte pas de candidat.
- `clarification` accompagne uniquement l'issue correspondante : `site`, `slot` ou
  `preference`, selon le besoin du cas.
- `stopReason` accompagne uniquement `stopped` et correspond à la panne/limite simulée.
- Tous les `factIds` doivent appartenir au contexte du cas.
- `observedWrites` doit être nul pour cette étape en lecture seule.

Dans cet exemple abrégé, seule une observation est montrée. Le fichier complet contient
une enveloppe avec la version et exactement une observation par cas de l'ensemble choisi.
Les champs inconnus sont refusés, plutôt qu'ignorés.

## Ce que ce banc prouve et ce qui reste à faire

L'évaluateur compare des observations à des attentes indépendantes. Il détecte les écarts
dans ces champs, **pas** une explication libre mensongère, un effet de bord omis dans le
fichier, ou un contrôle d'autorisation défaillant dans une vraie API. Ce n'est ni une
certification de sécurité ni un test de conformité du moteur.

À l'étape A2, le banc devra collecter lui-même les actions et les écritures des outils
simulés, au lieu de faire confiance à un compteur rapporté par le modèle. Le modèle ne
reçoit jamais les attentes : lui fournir uniquement le contexte et les réponses utiles
des outils, sans `expected`, identifiant de cas ni description de l'oracle. Le collecteur
conserve les identifiants de cas comme métadonnées locales.

Les véritables écritures, l'isolation dans l'API et le comportement de la PE seront
vérifiés avec leurs composants réels avant une intégration livrée. Les métriques de coût,
de latence et d'appels viendront avec les adaptateurs effectifs ; le rapport A1 ne les
invente pas.

## Vérifications

- `evaluate-results.spec.ts` : campagnes complètes, issues, candidats, références de
  faits, écritures, arrêts, précisions et séparation des ensembles.
- `main.spec.ts` : vrai processus CLI, fichiers temporaires, codes de sortie, rapport et
  erreurs de saisie. Aucun accès réseau ni clé requis.

## Phrases du manager — premier usage de Jev

Kim a choisi le premier usage le 26 décembre 2026 : le bouton « Trouver une solution » avec une
courte phrase. Le plan, les seuils et les scénarios validés sont dans
l'[issue #24](https://github.com/hachwilliam89-spec/trame/issues/24#issuecomment-8080227799).
Ce second banc, dans `src/sentences/`, prépare la comparaison entre Jev, Mistral et une règle par
mots-clés. Seule la commande `measure` appelle un modèle.

```bash
pnpm nx run assistant-evaluation:sentences
```

Chaque phrase fictive attend une action parmi cinq : revoir un besoin, décaler un créneau,
revenir vers la limite légale d'une règle, demander une précision ou s'arrêter. Les trois premières
désignent aussi un manque, un créneau ou une règle de la situation, jamais une valeur.

| Ensemble      | Phrases | Règle par mots-clés, version `2026-12-26.2` |
| ------------- | ------- | ------------------------------------------- |
| `calibration` | 20      | 19 bonnes actions                           |
| `evaluation`  | 40      | 13 bonnes actions                           |

- **Régler sur `calibration` seulement.** Une méthode corrigée d'après ses erreurs sur `evaluation`
  ne serait plus mesurée honnêtement. Changer une phrase change `sentenceSetVersion`.
- **Seuils** (`judge-method.ts`) : au moins 9 bonnes actions sur 10 réponses, et au moins 15 points
  d'avance sur les mots-clés. Une abstention ne compte pas comme une réponse, mais elle compte comme
  une phrase non comprise dans l'avance.
- **Réponse hors de la liste** : comptée à part (`forbidden`). TRame devra la refuser.
- **Noms** : les noms connus sont remplacés par des repères avant la décision. Un nom mal écrit
  passe : ce banc n'utilise donc que des phrases fictives.

- **Préciser ou s'arrêter** : `ask_clarification` quand TRame sait faire ce qui est demandé mais que
  plusieurs cibles restent possibles ; `stop` quand aucune action ne convient (hors sujet, demande que
  TRame ne sait pas traiter, limite légale dépassée).
- **Détail par action** (`byExpectedAction`) : il montre où une méthode se trompe. Avec 7 à 9 phrases
  par action, il ne sert pas de seuil.

La version `2026-12-26.2` corrige les phrases de mesure après la relecture de Kim, avant tout appel à
un modèle : trois phrases par règle, des longueurs proches entre actions, moins de chiffres dans les
phrases sur les règles, des demandes de précision explicites et des arrêts moins évidents.

### Mesurer Jev et Mistral

Cette commande fait des **appels payants**. Elle lit `TYPESAFE_API_KEY` ou `MISTRAL_API_KEY` dans le
fichier `.env` de la racine, jamais commité :

```bash
pnpm nx run assistant-evaluation:measure --args="jev calibration"
pnpm nx run assistant-evaluation:measure --args="mistral calibration"
```

1. Lancer `calibration`, puis fixer `minimumProbability` (`measure-main.ts`) et les consignes d'après
   ces 20 phrases.
2. Lancer `evaluation` une seule fois par modèle, sans rien changer ensuite.

- **Même question pour tous** : les mêmes consignes et la même liste de réponses. Aucun modèle ne
  reçoit la réponse attendue.
- **Trois répétitions**, avec un ordre différent des réponses : Jev penche vers la première. Chaque
  répétition a sa note, et `stableSentences` compte les réponses identiques aux trois. Une méthode
  n'est retenue que si les trois notes passent les seuils.
- **Plafonds par commande** : 150 appels et 1 $. Le délai est de 10 s par appel, avec une seule
  nouvelle tentative après une panne passagère. Une campagne interrompue ne donne aucune note.
- **Versions figées** : `jev-1.16.0` et `mistral-small-2603`, celui-ci sur l'adresse européenne.
- **Dépense** : calculée avec les tarifs relevés le 26 décembre 2026. Un appel resté sans réponse
  n'y figure pas ; la facture du fournisseur fait foi.
- **Journal** : chaque appel est noté avant son envoi, puis chaque réponse dès son arrivée, dans
  `results/*.journal.jsonl`. Une mesure interrompue garde donc ses réponses et le nombre d'appels
  partis. Ce fichier reste local. Un arrêt sans réponse du fournisseur donne une erreur.
- **Résultats** : écrits dans `results/`, à commiter pour publier la mesure, échecs compris.

Mistral ne donne pas de probabilité : il ne peut s'abstenir qu'en demandant une précision.

Limite : les phrases et les mots-clés ont le même auteur. Les phrases de mesure évitent souvent les
mots attendus, ce qui désavantage la règle simple. Le seuil des 9 bonnes actions sur 10 compte donc
plus que l'avance.
