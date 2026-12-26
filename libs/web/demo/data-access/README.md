# Lecture du modèle Excel de la démonstration

Lit dans le navigateur le modèle rempli par un visiteur (US-096, ADR-0042). Rien n'est envoyé ici.

`ScenarioFileReader` vérifie l'extension et la taille, puis confie le fichier à un Web Worker arrêté après 5 secondes. Il rend l'une de ces trois réponses :

- `read` : les données du contrat `demoScenarioImportV1`, prêtes pour l'API, et le numéro des lignes du fichier ;
- `invalid` : tous les points à corriger, avec la feuille, la ligne et la colonne ;
- `refused` : le fichier entier n'est pas accepté, et pourquoi.

`locateInFile` ramène à la même place une erreur ou une alerte trouvée ensuite par l'API.

## Changer le modèle

`assets/modele-trame-v1.xlsx` est servi à l'adresse `/modele-trame-v1.xlsx`. Il se modifie dans Excel. Ses feuilles et ses colonnes sont décrites dans `scenario-template.ts` : un titre changé d'un seul côté fait échouer le test « accepte le modèle fourni, sans modification ».

Une donnée ajoutée, retirée ou renommée demande une nouvelle version du modèle et du contrat, pour qu'un ancien fichier reçoive « il faut télécharger le modèle actuel ».

`fixtures/saisie-dans-excel.xlsx` est le même modèle avec des heures au format d'Excel, un nombre enregistré en texte, une ligne vide et une formule déjà calculée.
