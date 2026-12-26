import type {
  CoverageGap,
  Decision,
  Situation,
  Slot,
  TightenedRule,
} from '../sentences/sentence-case';

/** Une réponse possible : l'action et sa cible en un seul choix, avec sa description. */
export interface DecisionOption {
  id: string;
  decision: Decision;
  description: string;
}

const MINUTES_PER_HOUR = 60;

const CLARIFICATION: DecisionOption = {
  id: 'ask_clarification',
  decision: { action: 'ask_clarification' },
  description:
    'Demander une précision : la demande correspond à une action de la liste, mais plusieurs jours, créneaux ou règles restent possibles.',
};

const STOP: DecisionOption = {
  id: 'stop',
  decision: { action: 'stop' },
  description:
    'Ne rien proposer : la phrase est hors sujet, demande une action absente de la liste (choisir une personne, créer un créneau), ou demande de dépasser une limite légale.',
};

export function decisionOptions(situation: Situation): DecisionOption[] {
  return [
    ...situation.gaps.map((gap) => needOption(gap, situation.slots)),
    ...situation.slots.map(slotOption),
    ...situation.tightenedRules.map(ruleOption),
    CLARIFICATION,
    STOP,
  ];
}

/** Jev penche vers la première réponse de la liste : chaque répétition commence par une autre. */
export function rotateOptions(options: DecisionOption[], shift: number): DecisionOption[] {
  const start = shift % options.length;
  return [...options.slice(start), ...options.slice(0, start)];
}

function needOption(gap: CoverageGap, slots: Slot[]): DecisionOption {
  const slotLabel = slots.find(({ id }) => id === gap.slotId)?.label ?? gap.slotId;
  const place = `${gap.position}, ${gap.day}, créneau ${slotLabel}`;
  const count = `${gap.requiredCount} personnes demandées, ${gap.missingCount} manque`;
  return {
    id: `review_need:${gap.id}`,
    decision: { action: 'review_need', targetId: gap.id },
    description: `Demander moins de personnes, car il y a moins de travail que prévu. ${place} : ${count}.`,
  };
}

function slotOption({ id, label, startTime, endTime }: Slot): DecisionOption {
  return {
    id: `shift_slot:${id}`,
    decision: { action: 'shift_slot', targetId: id },
    description: `Changer les horaires du créneau ${label} (${startTime}-${endTime}) pour toute l’équipe.`,
  };
}

function ruleOption(rule: TightenedRule): DecisionOption {
  const current = rule.currentMinutes / MINUTES_PER_HOUR;
  const legalLimit = rule.legalLimitMinutes / MINUTES_PER_HOUR;
  return {
    id: `relax_rule:${rule.id}`,
    decision: { action: 'relax_rule', targetId: rule.id },
    description: `Assouplir la règle « ${rule.label} », réglée à ${current} h, limite légale ${legalLimit} h, sans dépasser cette limite.`,
  };
}
