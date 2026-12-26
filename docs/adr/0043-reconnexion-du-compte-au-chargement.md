# ADR-0043 — Reconnexion du compte au chargement de la page

- **Statut** : Proposé (2026-12-26). Complète l'ADR-0033 et l'ADR-0039, sans les remplacer. Parcours et scénarios validés par Kim (issue #179).
- **Contexte** : les jetons restent en mémoire (ADR-0033). Recharger la page les perd : une personne connectée retombait sur la démonstration de son navigateur, ou sur l'accueil, alors que sa session Keycloak était encore ouverte.
- **Décision proposée** :
  - Le navigateur garde, dans `localStorage`, le dernier espace ouvert : `compte`, `demo` ou `accueil` (après une déconnexion). Aucun jeton, aucune identité. Une valeur inconnue est ignorée.
  - Avec `compte`, le chargement redirige la page vers Keycloak avec `prompt=none`. Keycloak répond aussitôt, sans formulaire : un code si la session est ouverte, `login_required` sinon.
  - Une seule tentative par chargement : une page qui revient de Keycloak ne lui redemande rien. Avant de partir, Trame vérifie que Keycloak répond, avec un délai de 5 secondes ; sinon l'accueil dit que la connexion est indisponible.
  - La redirection remplace l'entrée courante de l'historique : « Précédent » ne la relance pas.
  - L'adresse demandée est retenue par le mécanisme existant, qui la revalide avant de la rouvrir.
  - Une personne qui a utilisé un compte ne voit jamais la démonstration s'ouvrir d'elle-même : l'accueil lui propose « Reprendre ma démo ». Un visiteur sans compte garde le comportement de l'ADR-0039.
- **Conséquences** :
  - (+) La session finit quand Keycloak le décide : sa durée, le mot de passe et le code du téléphone ne changent pas.
  - (+) Ni iframe, ni cookie tiers, ni changement de CSP ; le comportement ne dépend pas du blocage des cookies tiers.
  - (−) Chaque rechargement avec un compte ajoute un aller-retour de page vers Keycloak.
  - (−) Sur un ordinateur partagé, une personne qui part sans se déconnecter laisse son espace accessible jusqu'à la fin de sa session. C'était déjà le cas, à un clic près.
  - (−) Si `localStorage` est bloqué, le chargement se comporte comme pour un visiteur.
- **Alternatives** : garder les jetons dans `sessionStorage` les exposerait à une faille XSS ; l'iframe `silent-check-sso` dépend des cookies tiers et demanderait d'ouvrir la CSP ; un cookie de session posé par l'API (BFF) serait plus robuste, mais demande une refonte de l'authentification.
- **Sources** : [OpenID Connect Core, `prompt`](https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest) ; [SDK Keycloak](https://www.keycloak.org/securing-apps/javascript-adapter).
