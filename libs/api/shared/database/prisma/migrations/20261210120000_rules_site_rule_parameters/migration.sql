-- US-094 : contexte rules, valeurs des règles réglables de chaque site. Ajout seul (expand).
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "rules";

-- CreateTable
CREATE TABLE "rules"."site_rule_parameters" (
    "organization_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "minimum_daily_rest_minutes" SMALLINT NOT NULL,
    "maximum_daily_minutes" SMALLINT NOT NULL,
    "maximum_weekly_minutes" SMALLINT NOT NULL,
    "revision" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by" UUID NOT NULL,

    CONSTRAINT "site_rule_parameters_pkey" PRIMARY KEY ("organization_id","site_id")
);

-- Jamais plus permissif que la loi (cadrage §6) : 11 h de repos quotidien au moins (L3131-1),
-- 10 h de travail par jour (L3121-18) et 48 h par semaine (L3121-20) au plus.
ALTER TABLE "rules"."site_rule_parameters"
  ADD CONSTRAINT "site_rule_parameters_legal_minimum_daily_rest" CHECK ("minimum_daily_rest_minutes" >= 660),
  ADD CONSTRAINT "site_rule_parameters_legal_maximum_daily" CHECK ("maximum_daily_minutes" BETWEEN 1 AND 600),
  ADD CONSTRAINT "site_rule_parameters_legal_maximum_weekly" CHECK ("maximum_weekly_minutes" BETWEEN 1 AND 2880),
  ADD CONSTRAINT "site_rule_parameters_revision" CHECK ("revision" >= 1);
