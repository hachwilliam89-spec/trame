-- US-094 : révision de la semaine, vérifiée à chaque définition. Ajout seul (expand) : une
-- semaine déjà définie commence à la révision 1, et l'API précédente ignore la colonne.
-- AlterTable
ALTER TABLE "demand"."weekly_coverages" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1;
