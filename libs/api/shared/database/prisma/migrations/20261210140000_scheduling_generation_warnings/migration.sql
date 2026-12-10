-- US-094 : avertissements relevés à la composition, gardés avec chaque génération. Ajout seul
-- (expand) : une génération plus ancienne se relit avec une liste vide, et l'API précédente
-- ignore la colonne.
-- AlterTable
ALTER TABLE "scheduling"."schedule_generations" ADD COLUMN     "warnings" JSONB NOT NULL DEFAULT '[]';
