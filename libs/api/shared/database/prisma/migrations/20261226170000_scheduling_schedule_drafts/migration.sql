-- US-073 : brouillon d'un planning ajusté à la main. Ajout seul (expand) : l'API précédente ignore la table.
-- CreateTable
CREATE TABLE "scheduling"."schedule_drafts" (
    "generation_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "adjustments" JSONB NOT NULL,
    "applied_count" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "schedule_drafts_pkey" PRIMARY KEY ("generation_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "schedule_drafts_generation_id_organization_id_key" ON "scheduling"."schedule_drafts"("generation_id", "organization_id");

-- AddForeignKey
ALTER TABLE "scheduling"."schedule_drafts" ADD CONSTRAINT "schedule_drafts_generation_id_organization_id_fkey" FOREIGN KEY ("generation_id", "organization_id") REFERENCES "scheduling"."schedule_generations"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants non représentés par Prisma ; les migrations restent leur source de vérité.
ALTER TABLE scheduling.schedule_drafts ADD CONSTRAINT schedule_drafts_version_check
    CHECK (version > 0);
ALTER TABLE scheduling.schedule_drafts ADD CONSTRAINT schedule_drafts_applied_count_check
    CHECK (applied_count BETWEEN 0 AND jsonb_array_length(adjustments));
