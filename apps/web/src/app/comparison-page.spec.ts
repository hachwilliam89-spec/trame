import { TestBed } from '@angular/core/testing';
import { signal, type Type } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  ComparisonState,
  type ComparedGenerations,
  type PlanningCatalog,
} from '@trame/web/scheduling/data-access';

const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
const MORNING = '0190f0a0-0000-7000-8000-000000000011';
const RECEIVING = '0190f0a0-0000-7000-8000-000000000023';
const NADIA = '0190f0a0-0000-7000-8000-000000000043';
const BEFORE_ID = '019b0a10-0000-7000-8000-0000000000a1';
const AFTER_ID = '019b0a10-0000-7000-8000-0000000000b2';

interface GenerationOptions {
  id: string;
  result: 'OPTIMAL' | 'INFEASIBLE';
  /** Heure de fin, en UTC. */
  finishedAt: string;
  restMinutes?: number;
  weekStartsOn?: string;
  referenceGenerationId?: string;
  longShift?: boolean;
}

/** Une génération réduite à un créneau tenu par Nadia : la page lit son seul instantané. */
function generation(options: GenerationOptions): ScheduleGenerationV1 {
  const weekStartsOn = options.weekStartsOn ?? '2026-11-23';
  const shift = {
    id: `${weekStartsOn}/${MORNING}/${RECEIVING}`,
    date: weekStartsOn,
    shiftTemplateId: MORNING,
    positionId: RECEIVING,
    startsAt: `${weekStartsOn}T06:00:00+01:00`,
    endsAt: `${weekStartsOn}T13:20:00+01:00`,
    effectiveMinutes: 420,
    requiredSkillIds: [],
    requiredCount: 1,
  };
  const schedule = { assignments: [{ shiftId: shift.id, employeeId: NADIA }], shortfalls: [] };
  const longShift = {
    code: 'SHIFT_LONGER_THAN_DAILY_MAXIMUM',
    shiftId: shift.id,
    effectiveMinutes: 480,
    maximumMinutes: 420,
  };
  return {
    id: options.id,
    siteId: SITE,
    weekStartsOn,
    status: 'SUCCEEDED',
    problem: {
      weekStartsOn,
      timeZone: 'Europe/Paris',
      shifts: [shift],
      employees: [
        {
          id: NADIA,
          qualifications: [],
          contract: { weeklyMinutesMin: 0, weeklyMinutesMax: 1260, absenceMinutes: 0 },
          unavailabilities: [],
        },
      ],
      rules: [{ id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: options.restMinutes ?? 660 }],
      objective: { mode: 'STANDARD' },
    },
    parameters: { timeLimitSeconds: 30, workers: 1, randomSeed: 1 },
    excludedEmployees: [],
    absenceValuations: [],
    ...(options.referenceGenerationId === undefined
      ? {}
      : { referenceGenerationId: options.referenceGenerationId }),
    ...(options.longShift === true ? { warnings: [longShift] } : {}),
    createdAt: options.finishedAt,
    finishedAt: options.finishedAt,
    outcome: {
      result:
        options.result === 'OPTIMAL'
          ? { status: 'OPTIMAL', schedule }
          : { status: 'INFEASIBLE', schedule: null },
      checkedRules: ['REPOS_QUOTIDIEN_MIN'],
      solveSeconds: 0.9,
    },
  } as unknown as ScheduleGenerationV1;
}

const before = generation({
  id: BEFORE_ID,
  result: 'OPTIMAL',
  finishedAt: '2026-11-24T13:02:00.000Z',
});

/** Le repos quotidien passe de 11 h à 12 h ; le calcul part du planning d'avant (US-065). */
function after(options: Partial<GenerationOptions> = {}): ScheduleGenerationV1 {
  return generation({
    id: AFTER_ID,
    result: 'OPTIMAL',
    finishedAt: '2026-11-24T13:09:00.000Z',
    restMinutes: 720,
    referenceGenerationId: BEFORE_ID,
    ...options,
  });
}

const catalog = {
  site: { id: SITE, code: 'DEMO', name: 'Entrepôt de démonstration', timeZone: 'Europe/Paris' },
  positions: [{ id: RECEIVING, name: 'Réceptionnaire' }],
  skills: [],
  shiftTemplates: [{ id: MORNING, label: 'Matin' }],
  employees: [{ id: NADIA, firstName: 'Nadia', lastName: 'Guérin' }],
} as unknown as PlanningCatalog;

describe('Page de comparaison (US-095)', () => {
  let comparison: {
    phase: ReturnType<typeof signal<string>>;
    generations: ReturnType<typeof signal<ComparedGenerations | undefined>>;
    catalog: ReturnType<typeof signal<PlanningCatalog | undefined>>;
    open: ReturnType<typeof vi.fn>;
  };
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let ComparisonPage: Type<unknown>;

  beforeEach(async () => {
    // La page est chargée à la demande, comme par la route `planning/comparaison`.
    ({ ComparisonPage } = await import('@trame/web/scheduling/feature-planning'));
    comparison = {
      phase: signal('ready'),
      generations: signal<ComparedGenerations | undefined>({ before, after: after() }),
      catalog: signal<PlanningCatalog | undefined>(catalog),
      open: vi.fn(async () => undefined),
    };
    query = new BehaviorSubject(convertToParamMap({ avant: BEFORE_ID, apres: AFTER_ID }));
    await TestBed.configureTestingModule({
      imports: [ComparisonPage],
      providers: [
        provideRouter([]),
        { provide: ComparisonState, useValue: comparison },
        { provide: ActivatedRoute, useValue: { queryParamMap: query } },
      ],
    }).compileComponents();
  });

  async function render() {
    const fixture = TestBed.createComponent(ComparisonPage);
    await fixture.whenStable();
    return { fixture, page: fixture.nativeElement as HTMLElement };
  }

  function text(element: Element | null | undefined): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function linkNamed(page: HTMLElement, name: string): HTMLAnchorElement {
    const link = Array.from(page.querySelectorAll('a')).find((candidate) =>
      text(candidate).endsWith(name),
    );
    assert.isDefined(link, `Lien « ${name} » introuvable`);
    return link;
  }

  it('ouvre les deux générations de l’adresse et dit ce que désignent « avant » et « après »', async () => {
    const { page } = await render();

    expect(comparison.open).toHaveBeenCalledWith({ beforeId: BEFORE_ID, afterId: AFTER_ID });
    expect(text(page.querySelector('h1'))).toBe('Ce qui a changé');
    expect(text(page.querySelector('.comparison-eyebrow'))).toBe(
      'Semaine 48 · 23–29 novembre 2026 · Entrepôt de démonstration',
    );
    expect(text(page.querySelector('.comparison-versions'))).toBe(
      'Avant : planning calculé à 14 h 02 · Après : nouveau calcul à 14 h 09, lancé au plus près du planning d’avant',
    );
    expect(linkNamed(page, 'Planning de la semaine 48').getAttribute('href')).toBe(
      `/planning?site=${SITE}&semaine=2026-11-23`,
    );
  });

  it('montre la modification, et fait lire « devient » au lieu de la flèche', async () => {
    const { page } = await render();

    const modification = page.querySelector('[aria-labelledby="comparison-modification"]');
    expect(text(modification?.querySelector('h2'))).toBe('La modification');
    expect(text(modification?.querySelector('.comparison-summary'))).toBe('1 donnée diffère');
    const item = modification?.querySelector('li');
    expect(text(item?.querySelector('.comparison-tag'))).toBe('Règle modifiée');
    expect(text(item?.querySelector('.comparison-subject'))).toBe('Repos quotidien');
    expect(item?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('→');
    expect(text(item?.querySelector('.visually-hidden'))).toBe('devient');
    expect(text(item)).toContain('11 h');
    expect(text(item)).toContain('12 h');
    expect(page.querySelector('.comparison-verdict')).toBeNull();
  });

  it('affiche le bilan, la couverture de la semaine et la preuve de chaque calcul', async () => {
    const { page } = await render();

    expect(text(page.querySelector('.comparison-headline'))).toBe(
      'Le repos quotidien minimal passe à 12 h. Aucune affectation ne change.',
    );
    expect(text(page.querySelector('.comparison-totals'))).toContain('places pourvues après');
    expect(page.querySelectorAll('.comparison-day')).toHaveLength(7);
    expect(page.querySelectorAll('.comparison-proof')).toHaveLength(2);
    expect(text(page.querySelector('.comparison-proof-columns'))).toContain('Valeur modifiée');
  });

  it('BDD : aucun planning après : le verdict d’abord, en encre, et le planning d’avant reste affiché', async () => {
    comparison.generations.set({
      before,
      after: after({
        result: 'INFEASIBLE',
        finishedAt: '2026-11-24T13:25:00.000Z',
        longShift: true,
      }),
    });

    const { page } = await render();

    const verdict = page.querySelector('.comparison-verdict');
    const modification = page.querySelector('[aria-labelledby="comparison-modification"]');
    expect(verdict?.querySelector('.comparison-verdict-mark')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(text(verdict?.querySelector('.comparison-verdict-text'))).toBe(
      'Calcul de 14 h 25 : aucun planning ne respecte les règles vérifiées avec ces données. Terminé en 0,9 s.',
    );
    expect(verdict?.compareDocumentPosition(modification as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(text(page.querySelector('.comparison-kept'))).toBe(
      'Le planning d’avant, calculé à 14 h 02, reste affiché.',
    );
    expect(text(page.querySelector('.comparison-warnings li'))).toBe(
      'Matin : 8 h effectives pour 7 h au plus par jour, personne ne peut tenir ce créneau (1 jour)',
    );
    expect(text(page.querySelector('.comparison-blocking'))).toBe(
      'Trame n’indique pas encore quelle donnée bloque.',
    );
    expect(text(page)).not.toContain('places pourvues');
    expect(page.querySelector('.comparison-week')).toBeNull();
    expect(text(page.querySelector('.comparison-proof-columns'))).toContain('Après · INFEASIBLE');
  });

  it('BDD : deux semaines différentes : la comparaison est refusée, la semaine est proposée', async () => {
    comparison.phase.set('refused');
    comparison.generations.set({ before, after: after({ weekStartsOn: '2026-11-30' }) });
    comparison.catalog.set(undefined);

    const { page } = await render();

    expect(text(page.querySelector('h1'))).toBe(
      'Ces deux calculs ne portent pas sur la même semaine',
    );
    expect(text(page.querySelector('.comparison-notice p'))).toBe(
      'L’un porte sur la semaine 48, l’autre sur la semaine 49. Seuls deux calculs de la même semaine et du même site se comparent.',
    );
    expect(linkNamed(page, 'Ouvrir le planning de la semaine 49').getAttribute('href')).toBe(
      `/planning?site=${SITE}&semaine=2026-11-30`,
    );
  });

  it('BDD : une génération introuvable ou inaccessible : « Comparaison introuvable »', async () => {
    comparison.phase.set('missing');
    comparison.generations.set(undefined);
    comparison.catalog.set(undefined);

    const { page } = await render();

    expect(text(page.querySelector('h1'))).toBe('Comparaison introuvable');
    expect(text(page.querySelector('.comparison-notice p'))).toBe(
      'Ce calcul n’existe pas ou n’appartient pas à votre espace.',
    );
    expect(linkNamed(page, 'Revenir au planning').getAttribute('href')).toBe('/planning');
  });

  it('dit « Comparaison introuvable » pour une adresse incomplète, sans rien lire', async () => {
    query.next(convertToParamMap({ avant: BEFORE_ID }));

    const { page } = await render();

    expect(text(page.querySelector('h1'))).toBe('Comparaison introuvable');
    expect(comparison.open).not.toHaveBeenCalled();
  });

  it('dit la lecture en cours, puis l’API indisponible, et relit à la demande', async () => {
    comparison.phase.set('loading');
    const { fixture, page } = await render();

    expect(text(page.querySelector('[role="status"]'))).toBe('Lecture des deux plannings…');

    comparison.phase.set('unavailable');
    await fixture.whenStable();
    expect(text(page.querySelector('h1'))).toBe('Comparaison indisponible');
    page.querySelector<HTMLButtonElement>('.comparison-notice button')?.click();
    expect(comparison.open).toHaveBeenCalledTimes(2);
  });

  it('refuse un employé, et dit la session expirée', async () => {
    comparison.phase.set('forbidden');
    const { fixture, page } = await render();

    expect(text(page.querySelector('h1'))).toBe('Vous n’avez pas accès à la comparaison');

    comparison.phase.set('expired');
    await fixture.whenStable();
    expect(text(page.querySelector('h1'))).toBe('Session expirée');
  });
});
