import type { AssistantConstraintsV1, SchedulingRuleV1 } from '@trame/shared/contracts';

type AssistantRule = AssistantConstraintsV1['rules'][number];

/** Une règle en mots, avec sa valeur et sa référence de `docs/cadrage.md` §6. */
export function describeRule(rule: SchedulingRuleV1): AssistantRule {
  switch (rule.id) {
    case 'HABILITATION_REQUISE':
      return withoutValue(
        rule.id,
        'Le salarié a les compétences exigées par le poste, valides le jour du créneau.',
      );
    case 'UN_SEUL_SHIFT':
      return withoutValue(rule.id, 'Un salarié ne tient jamais deux créneaux qui se chevauchent.');
    case 'REPOS_QUOTIDIEN_MIN':
      return {
        id: rule.id,
        description: 'Repos minimal entre la fin d’un créneau et le début du suivant.',
        valueMinutes: rule.minimumMinutes,
        reference: 'C. trav., art. L3131-1',
      };
    case 'DUREE_QUOTIDIENNE_MAX':
      return {
        id: rule.id,
        description: 'Travail effectif maximal par jour.',
        valueMinutes: rule.maximumMinutes,
        reference: 'C. trav., art. L3121-18',
      };
    case 'DUREE_HEBDOMADAIRE_MAX':
      return {
        id: rule.id,
        description: 'Travail effectif maximal par semaine.',
        valueMinutes: rule.maximumMinutes,
        reference: 'C. trav., art. L3121-20',
      };
    case 'VOLUME_CONTRACTUEL':
      return {
        id: rule.id,
        description:
          'Heures de la semaine entre le minimum du contrat, réduit par les absences, et son maximum. read_context donne ces bornes.',
        valueMinutes: null,
        reference: 'Contrat de travail',
      };
    case 'INDISPONIBILITE':
      return withoutValue(rule.id, 'Aucun créneau pendant une absence déclarée.');
  }
}

function withoutValue(id: SchedulingRuleV1['id'], description: string): AssistantRule {
  return { id, description, valueMinutes: null, reference: null };
}
