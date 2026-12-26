# Fenêtre d'import d'une équipe

`tr-scenario-import` affiche les étapes de `ScenarioImport` (`@trame/web/demo/data-access`) dans une fenêtre native, d'après la maquette validée par Kim le 26 décembre 2026 (US-096). Le bouton « Importer un fichier Excel » du planning l'ouvre (`planning-route.ts`, dans `apps/web`), puis mène au planning du nouvel entrepôt.

À chaque étape, le focus va au titre : le bouton pressé a disparu. Les textes d'un refus ou d'une panne sont dans `import-messages.ts`. Les styles sont importés par `apps/web/src/styles.css`, à cause de la CSP.
