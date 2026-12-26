# Page Planning

Intégration Angular de la maquette validée (`trame-planning-lecture.html`, PR 8 du jalon #69). L'adresse `/planning?site=<uuid>&semaine=<lundi>` ouvre la semaine ; la coque rouvre cette adresse au retour de la connexion.

- **Deux sources** : `latestAttempt` porte le message sur le calcul en cours ou son issue, `latestSchedule` porte la couverture et la grille. Un nouvel essai qui échoue laisse donc le planning précédent affiché.
- **Vues** : Semaine, Jour (par défaut sous 560 px) et Employé (la semaine d'un salarié, ouverte depuis son nom). La couverture est séparée des affectations ; les horaires des créneaux sont regroupés dans la légende.
- **Données** : horaires, minutes effectives et contrats viennent de l'instantané calculé ; le site, les créneaux, les postes et les salariés n'apportent que leurs libellés. Le poste du jour n'apparaît dans la case que pour un salarié qui alterne entre plusieurs postes dans la semaine.
- **Modèle d'affichage** : `planning-view.ts` et ses voisins sont des fonctions pures, testées par Vitest. Les gabarits ne calculent rien. Les dates sont calculées avec `Intl`, sans Temporal, que tous les navigateurs pris en charge n'ont pas encore.
- **Styles** : `planning-page.css`, importée par la feuille de l'application (CSP `style-src 'self'`), avec des sélecteurs préfixés par la page.

## Modifier le scénario (US-094)

Le panneau `scenario/` enregistre des absences, des besoins, des horaires de créneaux et des règles, puis relance le calcul. Il ne juge aucune règle de planning : l'effet d'une modification vient toujours du moteur.

- **Modifications** : la page compare les données enregistrées à l'instantané du planning affiché. La liste survit donc au rechargement, et une valeur remise à la main n'y figure plus. « Rétablir » enregistre de nouveau la valeur du planning.
- **Calcul** : « Optimiser » part du planning affiché et ouvre la comparaison quand un nouveau planning existe. Sans planning possible, l'issue est dite telle quelle ; le planning et les modifications restent. Les réglages sont en lecture seule pendant le calcul. Le bouton de la page suit les mêmes conditions que celui du panneau (`scenarioRun`).
- **Avant / Après** : ouvrir le panneau revient au dernier planning et masque la bascule, car les modifications se comparent à lui.
- **Onglets** : `absence-tab` et `slot-tab` portent les formulaires ; leurs champs ne sont réécrits qu'après un enregistrement, jamais pendant la saisie d'une heure. Les contrôles de saisie (fin après début, pause dans le créneau) reprennent ceux de l'API, qui reste seule juge.
- **Modèle d'affichage** : `scenario-view.ts` (besoins, règles, refus), `absence-view.ts`, `slot-view.ts`, `modification-lines.ts` (liste) et `scenario-run.ts` (bouton de calcul) sont des fonctions pures.
- **Écran étroit** : sous 1 100 px, le panneau remplace la page. La même largeur est écrite dans `scenario-panel.css` et `scenario-panel.ts`.

## Ajuster à la main (US-072)

Le panneau `adjustment/` donne, échange, déplace, retire ou affecte un créneau. Il propose des combinaisons ; le moteur seul les accepte ou les refuse, et chaque ajustement accepté est enregistré aussitôt dans le brouillon.

- **Session** : `AdjustmentSession`, fournie par la page, sait quelle case est choisie, ce que le manager veut en faire et le dernier résultat. Changer de planning la remet à zéro.
- **Affichage** : `planningFacts` applique le brouillon au planning calculé ; la grille, les totaux et les marques « Ajouté » / « Retiré » en découlent. Un planning ajusté se compare à son calcul : la bascule Avant / Après disparaît.
- **Scénario modifié depuis le calcul** : le panneau demande de recalculer d'abord. Recalculer abandonne les ajustements, après confirmation.
- **Glisser-déposer** : `AdjustmentDrag` fait juger, dès le départ du geste, le don du créneau à chaque autre salarié ; les cases du jour montrent la réponse. Le dépôt est jugé de nouveau à l'enregistrement. Déposer sur une place à pourvoir déplace, ailleurs sur cette ligne retire. Réservé à un pointeur précis : au toucher et au clavier, le panneau propose les mêmes gestes.
- **Clavier** : choisir une case mène au panneau, Échap ou « Retour » y revient, « Terminer » rend le focus au bouton d'ouverture.
- **Écran étroit** : sous 1 100 px, le panneau est une barre en bas, puis une feuille quand une case est choisie. La page dessous est alors `inert`. La même largeur est écrite dans `adjustment-panel.css` et `planning-page.ts`.
- **Guide** : il s'efface pendant un ajustement (`demo-guide.css`), car les boutons qu'il montre sont masqués.

## Claude propose un changement (#168)

Le panneau `proposal/` montre un changement proposé par l'assistant du visiteur, avec le verdict du moteur. L'assistant ne peut pas l'appliquer : seule la personne le fait, depuis cet écran.

- **Session** : `ProposalSession`, fournie par la page, sait quelle proposition est lue et ce que la personne a décidé. Elle ne suit les propositions que pour le visiteur d'une démo, et tant que la page est visible.
- **Une chose à la fois** : le panneau attend la fin d'un ajustement à la main, d'une modification du scénario ou d'un calcul. Il arrive sans prendre le focus et s'annonce aux lecteurs d'écran.
- **Affichage** : `proposal-view.ts` (qui laisse et prend quoi, heures, cases de la grille) est fait de fonctions pures. Les cases touchées portent « À céder » et « Proposé », sans changer les totaux.
- **Après « Appliquer »** : le changement est un ajustement comme les autres. « Annuler ce changement » n'est proposé que si rien d'autre n'a été ajusté depuis.
- **Écran étroit** : même barre et même feuille que « Ajuster à la main ».
