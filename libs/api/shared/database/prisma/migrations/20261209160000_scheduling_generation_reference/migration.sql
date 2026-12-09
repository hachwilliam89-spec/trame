-- US-065 : génération de référence d'un calcul stable. Ajout seul (expand) : une génération plus
-- ancienne se relit sans référence (mode standard), et l'API précédente ignore la colonne.
-- AlterTable
ALTER TABLE "scheduling"."schedule_generations" ADD COLUMN     "reference_generation_id" UUID;
