import { BreakOutsideShiftError, type ShiftTemplate } from '@trame/api/organization/domain';
import { FixedClock } from '@trame/platform/clock';
import { SequentialIdGenerator } from '@trame/platform/ids';
import { InMemoryShiftTemplateRepository } from '../../testing/in-memory-shift-template.repository';
import { InMemorySiteRepository } from '../../testing/in-memory-site.repository';
import { ShiftTemplateNotFoundError, SiteNotFoundError } from '../not-found.errors';
import { CreateSite } from '../sites/create-site';
import { CreateShiftTemplate } from './create-shift-template';
import { GetShiftTemplate } from './get-shift-template';
import {
  RedefineShiftTemplate,
  type RedefineShiftTemplateCommand,
} from './redefine-shift-template';
import { ShiftTemplateChangedError } from './shift-template-changed.error';

const time = (text: string): Temporal.PlainTime => Temporal.PlainTime.from(text);
const CREATED_AT = Temporal.Instant.from('2026-11-02T08:00:00Z');
const REDEFINED_AT = Temporal.Instant.from('2026-12-10T09:00:00Z');

/** Dépôt où le créneau disparaît juste avant l'écriture : une suppression concurrente. */
class VanishingShiftTemplateRepository extends InMemoryShiftTemplateRepository {
  override async replace(_shiftTemplate: ShiftTemplate): Promise<boolean> {
    this.removeAll();
    return false;
  }
}

async function setUp(shiftTemplates = new InMemoryShiftTemplateRepository()) {
  const sites = new InMemorySiteRepository();
  const ids = new SequentialIdGenerator();
  const createdAt = new FixedClock(CREATED_AT);
  const createSite = new CreateSite(sites, createdAt, ids);
  const site = await createSite.execute({
    organizationId: 'org-a',
    code: 'COL',
    name: 'Colmar',
    timeZone: 'Europe/Paris',
  });
  const otherSite = await createSite.execute({
    organizationId: 'org-a',
    code: 'MUL',
    name: 'Mulhouse',
    timeZone: 'Europe/Paris',
  });
  const createShiftTemplate = new CreateShiftTemplate(sites, shiftTemplates, createdAt, ids);
  const morning = await createShiftTemplate.execute({
    organizationId: 'org-a',
    siteId: site.id,
    label: 'Matin',
    start: time('06:00'),
    end: time('13:20'),
    break: { start: time('10:00'), durationMinutes: 20 },
  });
  const longerMorning: RedefineShiftTemplateCommand = {
    organizationId: 'org-a',
    siteId: site.id,
    shiftTemplateId: morning.id,
    label: 'Matin',
    start: time('06:00'),
    end: time('14:20'),
    break: { start: time('10:00'), durationMinutes: 20 },
    expectedRevision: 1,
  };
  return {
    site,
    otherSite,
    morning,
    longerMorning,
    createShiftTemplate,
    redefine: new RedefineShiftTemplate(sites, shiftTemplates, new FixedClock(REDEFINED_AT)),
    read: () =>
      new GetShiftTemplate(sites, shiftTemplates).execute({
        organizationId: 'org-a',
        siteId: site.id,
        shiftTemplateId: morning.id,
      }),
  };
}

describe('RedefineShiftTemplate (US-094)', () => {
  it('pose la révision 1 à la création, datée de la création', async () => {
    const { morning } = await setUp();

    expect(morning.revision).toBe(1);
    expect(morning.updatedAt.equals(CREATED_AT)).toBe(true);
  });

  it('BDD : allonge le créneau du matin à 06:00–14:20, sur la révision lue', async () => {
    const { redefine, longerMorning, read } = await setUp();

    const redefined = await redefine.execute(longerMorning);

    expect(redefined.revision).toBe(2);
    expect(redefined.updatedAt.equals(REDEFINED_AT)).toBe(true);
    const reread = await read();
    expect(reread.end.equals(time('14:20'))).toBe(true);
    expect(reread.revision).toBe(2);
  });

  it('fait avancer la révision même quand rien ne change', async () => {
    const { redefine, longerMorning } = await setUp();

    const same = await redefine.execute({ ...longerMorning, end: time('13:20') });

    expect(same.revision).toBe(2);
  });

  it('accepte un libellé déjà porté par un autre créneau du site, comme la création', async () => {
    const { redefine, longerMorning, createShiftTemplate, site } = await setUp();
    await createShiftTemplate.execute({
      organizationId: 'org-a',
      siteId: site.id,
      label: 'Après-midi',
      start: time('13:30'),
      end: time('20:50'),
      break: { start: time('17:00'), durationMinutes: 20 },
    });

    const renamed = await redefine.execute({ ...longerMorning, label: 'Après-midi' });

    expect(renamed.label).toBe('Après-midi');
  });

  it('BDD : refuse une révision dépassée, sans écraser la modification la plus récente', async () => {
    const { redefine, longerMorning, read } = await setUp();
    await redefine.execute(longerMorning);

    await expect(
      redefine.execute({ ...longerMorning, end: time('12:00'), expectedRevision: 1 }),
    ).rejects.toThrow(ShiftTemplateChangedError);
    expect((await read()).end.equals(time('14:20'))).toBe(true);
  });

  it('BDD : refuse des horaires incohérents, sans rien modifier', async () => {
    const { redefine, longerMorning, read } = await setUp();

    await expect(
      redefine.execute({ ...longerMorning, break: { start: time('15:00'), durationMinutes: 20 } }),
    ).rejects.toThrow(BreakOutsideShiftError);
    expect((await read()).revision).toBe(1);
  });

  it('BDD isolation : le créneau sous un autre site, ou dans une autre organisation, est introuvable', async () => {
    const { redefine, longerMorning, otherSite, read } = await setUp();

    await expect(redefine.execute({ ...longerMorning, siteId: otherSite.id })).rejects.toThrow(
      ShiftTemplateNotFoundError,
    );
    await expect(redefine.execute({ ...longerMorning, organizationId: 'org-b' })).rejects.toThrow(
      SiteNotFoundError,
    );
    expect((await read()).revision).toBe(1);
  });

  it('distingue un créneau disparu entre la lecture et l’écriture (introuvable)', async () => {
    const { redefine, longerMorning } = await setUp(new VanishingShiftTemplateRepository());

    await expect(redefine.execute(longerMorning)).rejects.toThrow(ShiftTemplateNotFoundError);
  });
});
