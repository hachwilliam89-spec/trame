# Guide à bulles de la démonstration

La mission en cinq étapes que le visiteur accomplit dans Trame (US-097), d'après la maquette et les scénarios validés par Kim le 26 décembre 2026 : un cariste est absent mardi, il faut trouver une solution.

- `GuideProgress` dit où en est le visiteur. Après « Suivant », l'étape se déduit de la page : panneau ouvert, absence enregistrée, nouveau planning. Le guide n'enregistre donc jamais rien à la place du visiteur.
- `GuideSituation` lit les façades de la planification et l'adresse. Elle décide si la mission peut partir du scénario initial.
- `mission.ts` choisit le cariste dans le planning affiché, puis lit le résultat du calcul.
- `guide-messages.ts` contient tous les textes.
- `GuideBubble` et `BubblePositioner` placent la bulle ; sur téléphone, elle occupe un bord de l'écran.

## Montrer un élément d'une page

La page porte l'attribut `data-guide="<nom>"`, sans connaître le guide. Le nom s'ajoute à `GuideTarget`.

## Ce que le navigateur garde

`trame.guide.ferme` (`localStorage`) : le guide ne s'ouvre plus seul. `trame.guide.mission` (`sessionStorage`) : la mission en cours, pour reprendre après un rechargement. Les mentions légales le disent.
