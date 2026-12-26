import { config } from 'zod';

// Un processus séparé n'exécute pas les `polyfills` de la page (`browser-validation.ts`) : la CSP
// sans `unsafe-eval` demande le même réglage ici, avant la construction des schémas.
config({ jitless: true });
