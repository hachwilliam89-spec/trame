import type { DemoSession } from '../access/demo-sessions';
import { comparableName } from '../import/comparable-name';
import type { AssistantCatalog } from './assistant-catalog';

const DAYS_FROM_MONDAY_TO_SUNDAY = 6;

/** Demande que l'assistant peut corriger : le message dit ce qui est accepté. */
export class InvalidAssistantRequestError extends Error {}

export interface AssistantFilters {
  day?: string | undefined;
  position?: string | undefined;
  employee?: string | undefined;
}

/** Les mêmes filtres, vérifiés et traduits en identifiants. Absent : pas de filtre. */
export interface ResolvedFilters {
  readonly day: string | undefined;
  readonly positionId: string | undefined;
  readonly employeeId: string | undefined;
}

export function resolveFilters(
  filters: AssistantFilters,
  session: Pick<DemoSession, 'weekStartsOn'>,
  catalog: AssistantCatalog,
): ResolvedFilters {
  return {
    day: dayOf(filters.day, session.weekStartsOn),
    positionId: positionIdOf(filters.position, catalog),
    employeeId: employeeIdOf(filters.employee, catalog),
  };
}

function dayOf(day: string | undefined, weekStartsOn: Temporal.PlainDate): string | undefined {
  if (day === undefined) {
    return undefined;
  }
  const weekEndsOn = weekStartsOn.add({ days: DAYS_FROM_MONDAY_TO_SUNDAY });
  const isBeforeTheWeek = Temporal.PlainDate.compare(day, weekStartsOn) < 0;
  if (isBeforeTheWeek || Temporal.PlainDate.compare(day, weekEndsOn) > 0) {
    throw new InvalidAssistantRequestError(
      `Ce jour est hors de la semaine préparée. Jours acceptés : du ${weekStartsOn.toString()} au ${weekEndsOn.toString()}.`,
    );
  }
  return day;
}

function positionIdOf(
  position: string | undefined,
  { positionNames }: AssistantCatalog,
): string | undefined {
  if (position === undefined) {
    return undefined;
  }
  const id = idOf(position, positionNames);
  if (id === undefined) {
    const accepted = Array.from(positionNames.values(), (name) => `« ${name} »`).join(', ');
    throw new InvalidAssistantRequestError(`Poste inconnu. Postes acceptés : ${accepted}.`);
  }
  return id;
}

function employeeIdOf(
  employee: string | undefined,
  { employeeReferences }: AssistantCatalog,
): string | undefined {
  if (employee === undefined) {
    return undefined;
  }
  const id = idOf(employee, employeeReferences);
  if (id === undefined) {
    const references = [...employeeReferences.values()];
    const accepted = `${references.at(0) ?? 'aucun'} à ${references.at(-1) ?? 'aucun'}`;
    throw new InvalidAssistantRequestError(`Salarié inconnu. Repères acceptés : ${accepted}.`);
  }
  return id;
}

function idOf(searched: string, designations: ReadonlyMap<string, string>): string | undefined {
  for (const [id, designation] of designations) {
    if (comparableName(designation) === comparableName(searched)) {
      return id;
    }
  }
  return undefined;
}
