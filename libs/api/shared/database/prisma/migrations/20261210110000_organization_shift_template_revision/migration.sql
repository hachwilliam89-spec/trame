-- US-094 : révision et date de la dernière définition d'un créneau type. Ajout seul (expand) :
-- un créneau existant commence à la révision 1, daté de sa création. Les valeurs par défaut
-- servent la version précédente de l'API, qui insère sans renseigner ces colonnes.
-- AlterTable
ALTER TABLE "organization"."shift_templates" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3);

UPDATE "organization"."shift_templates" SET "updated_at" = "created_at";

ALTER TABLE "organization"."shift_templates" ALTER COLUMN "updated_at" SET NOT NULL,
ALTER COLUMN "updated_at" SET DEFAULT CURRENT_TIMESTAMP;
