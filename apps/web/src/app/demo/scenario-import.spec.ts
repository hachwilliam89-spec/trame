import { Component, output, viewChild } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { DemoScenarioImportV1, DemoSessionV1 } from '@trame/shared/contracts/demo';
import {
  ImportedDataError,
  type ScenarioFileReading,
  ScenarioImport,
  type ScenarioImportGateway,
} from '@trame/web/demo/data-access';
import { ScenarioImportDialog } from '@trame/web/demo/feature-import';

const SESSION: DemoSessionV1 = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d2',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-27T10:00:00Z',
};
const READ: ScenarioFileReading = {
  kind: 'read',
  scenario: {
    absences: [{ employeeCode: 'S05', weekday: 'wednesday' }],
  } as unknown as DemoScenarioImportV1,
  rowNumbers: {
    positions: [2],
    shiftTemplates: [2],
    employees: [2],
    qualifications: [2, 3, 4],
    needs: [2, 3, 4],
    absences: [2],
  },
};
const SUMMARY = {
  employeeCount: 10,
  positionCount: 4,
  shiftTemplateCount: 2,
  requiredPlaceCount: 45,
};

@Component({
  imports: [ScenarioImportDialog],
  template: `<tr-scenario-import endLabel="demain à 14:20" (imported)="imported.emit($event)" />`,
})
class Host {
  readonly dialog = viewChild.required(ScenarioImportDialog);
  readonly imported = output<DemoSessionV1>();
}

describe('Fenêtre d’import (US-096)', () => {
  let fixture: ComponentFixture<Host>;
  let page: HTMLElement;
  let reader: { read: ReturnType<typeof vi.fn<(file: File) => Promise<ScenarioFileReading>>> };
  let api: {
    [Method in keyof ScenarioImportGateway]: ReturnType<
      typeof vi.fn<ScenarioImportGateway[Method]>
    >;
  };
  let imported: DemoSessionV1[];

  beforeEach(async () => {
    // jsdom n'ouvre pas les fenêtres natives ; leur comportement réel est vérifié en navigateur.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    reader = { read: vi.fn(async () => READ) };
    api = {
      check: vi.fn(async () => ({ summary: SUMMARY, warnings: [] })),
      import: vi.fn(async () => SESSION),
    };
    const visit = { adopt: vi.fn(), end: vi.fn() };
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        {
          provide: ScenarioImport,
          useValue: new ScenarioImport(reader, api, visit, () => 'cle'),
        },
      ],
    });
    fixture = TestBed.createComponent(Host);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    imported = [];
    fixture.componentInstance.imported.subscribe((session) => imported.push(session));
    await fixture.whenStable();
    fixture.componentInstance.dialog().open();
    await fixture.whenStable();
  });

  afterEach(() => page.remove());

  function text(element: Element | null = page): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  /** Les textes d'un élément, dans l'ordre : l'espace entre eux vient de la mise en page. */
  function pieces(element: Element): string {
    const leaves = Array.from(element.querySelectorAll('*')).filter(
      (candidate) => candidate.childElementCount === 0,
    );
    return leaves.map((leaf) => text(leaf)).join(' | ');
  }

  function title(): string {
    return text(page.querySelector('h2'));
  }

  function dialog(): HTMLDialogElement {
    return page.querySelector('dialog') as HTMLDialogElement;
  }

  async function press(name: string): Promise<void> {
    const buttons = Array.from(page.querySelectorAll('button'));
    const button = buttons.find((candidate) => text(candidate) === name);
    assert.isDefined(button, `Bouton « ${name} » introuvable`);
    button.click();
    await fixture.whenStable();
  }

  async function chooseFile(name = 'equipe.xlsx'): Promise<void> {
    const field = page.querySelector('input[type=file]');
    assert.isNotNull(field, 'Champ de fichier introuvable');
    Object.defineProperty(field, 'files', { value: [new File([], name)], configurable: true });
    field.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(title()).not.toBe('Contrôle de votre fichier'));
    await fixture.whenStable();
  }

  it('demande des données fictives et propose le modèle avant tout choix', () => {
    expect(dialog().open).toBe(true);
    expect(title()).toBe('Importer votre équipe');
    expect(text()).toContain('jamais par son nom');
    const link = page.querySelector('a[download]');
    expect(link?.getAttribute('href')).toBe('/modele-trame-v1.xlsx');
  });

  it('Import réussi : montre les totaux, puis importe après confirmation', async () => {
    await chooseFile();

    expect(title()).toBe('Remplacer votre scénario ?');
    expect(document.activeElement).toBe(page.querySelector('h2'));
    const totals = Array.from(page.querySelectorAll('dl > div')).map(pieces);
    expect(totals).toEqual([
      'salariés | 10',
      'postes | 4',
      'créneaux | 2',
      'places à pourvoir | 45',
    ]);
    expect(text()).toContain('Absence prévue : 1 jour entier.');
    expect(text()).toContain('demain à 14:20');
    expect(api.import).not.toHaveBeenCalled();

    await press('Remplacer et calculer');
    expect(imported).toEqual([SESSION]);
    expect(dialog().open).toBe(false);
  });

  it('Toutes les erreurs ensemble : feuille, ligne, colonne, et aucune confirmation possible', async () => {
    api.check.mockRejectedValue(
      new ImportedDataError([
        { pointer: '#/employees/0/code', detail: 'Cette ligne existe déjà.' },
        { pointer: '#/needs/2/position', detail: '« Caristes » n’est pas dans votre liste.' },
      ]),
    );

    await chooseFile();

    expect(title()).toBe('2 points à corriger dans votre fichier');
    const problems = Array.from(page.querySelectorAll('.import-problems li')).map(pieces);
    expect(problems).toEqual([
      'Équipe | ligne 2 | colonne Repère | Cette ligne existe déjà.',
      'Besoins | ligne 4 | colonne Poste | « Caristes » n’est pas dans votre liste.',
    ]);
    expect(text()).not.toContain('Remplacer et calculer');
    expect(text()).toContain('Choisir le fichier corrigé');
  });

  it('garde une liste lisible quand le fichier a des centaines d’erreurs', async () => {
    const problems = Array.from({ length: 300 }, (_unused, index) => ({
      sheet: 'Équipe',
      row: index + 2,
      column: 'Repère',
      message: 'Aucun nom.',
    }));
    reader.read.mockResolvedValue({ kind: 'invalid', problems });

    await chooseFile();

    expect(title()).toBe('300 points à corriger dans votre fichier');
    expect(page.querySelectorAll('.import-problems li')).toHaveLength(50);
    expect(text()).toContain('250 autres points ne sont pas affichés.');
  });

  it('Fichier non accepté : dit pourquoi et laisse en choisir un autre', async () => {
    reader.read.mockResolvedValue({ kind: 'refused', reason: 'wrong-format' });

    await chooseFile('planning.xls');

    expect(text(page.querySelector('[role=alert]'))).toContain('« planning.xls »');
    expect(text()).toContain('Choisir un fichier Excel');
  });

  it('Compétence sans usage : l’alerte n’empêche pas de confirmer', async () => {
    api.check.mockResolvedValue({
      summary: SUMMARY,
      warnings: [
        {
          pointer: '#/qualifications/2/skill',
          detail: 'Aucun poste n’exige la compétence « CACES 33 ».',
          code: 'unused_skill',
        },
      ],
    });

    await chooseFile();

    const notice = text(page.querySelector('.notice.warning'));
    expect(notice).toContain('Une compétence ne sert à aucun poste');
    expect(notice).toContain('« CACES 33 »');
    expect(notice).toContain('Habilitations, ligne 4');
    await press('Remplacer et calculer');
    expect(imported).toEqual([SESSION]);
  });

  it('Import interrompu : le scénario est intact, et le visiteur peut réessayer', async () => {
    api.import.mockRejectedValueOnce(new TypeError('réseau'));
    await chooseFile();

    await press('Remplacer et calculer');

    expect(dialog().open).toBe(true);
    expect(text(page.querySelector('[role=alert]'))).toContain('Votre scénario actuel est intact');
    await press('Remplacer et calculer');
    expect(imported).toEqual([SESSION]);
  });

  it('Annuler pendant le contrôle ferme la fenêtre et oublie le fichier', async () => {
    api.check.mockReturnValue(new Promise(() => undefined));
    const field = page.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(field, 'files', { value: [new File([], 'equipe.xlsx')] });
    field.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(title()).toBe('Contrôle de votre fichier');
    expect(text()).toContain('equipe.xlsx');

    await press('Annuler');
    expect(dialog().open).toBe(false);
    fixture.componentInstance.dialog().open();
    await fixture.whenStable();
    expect(title()).toBe('Importer votre équipe');
  });

  it('ne se ferme pas avec Échap pendant l’import : la demande est déjà partie', async () => {
    api.import.mockReturnValue(new Promise(() => undefined));
    await chooseFile();
    await press('Remplacer et calculer');

    const escape = new Event('cancel', { cancelable: true });
    dialog().dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(dialog().open).toBe(true);
  });
});
