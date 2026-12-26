import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import {
  type ChoosingStep,
  type ConfirmingStep,
  type FileProblem,
  ScenarioImport,
} from '@trame/web/demo/data-access';
import {
  checkFailureNotice,
  importFailureNotice,
  type ImportNotice,
  refusalNotice,
} from './import-messages';

/** Au-delà, un fichier très faux donnerait une page interminable. */
const MAX_SHOWN_PROBLEMS = 50;

/** Fenêtre d'import d'une équipe (US-096) : choisir, contrôler, corriger ou confirmer. */
@Component({
  selector: 'tr-scenario-import',
  templateUrl: './scenario-import-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScenarioImportDialog {
  /** Fin de la démonstration, que l'import ne change pas. */
  readonly endLabel = input.required<string>();
  /** L'entrepôt importé a remplacé l'ancien. */
  readonly imported = output<DemoSessionV1>();

  private readonly scenarioImport = inject(ScenarioImport);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected readonly step = this.scenarioImport.step;
  protected readonly isImporting = computed(() => {
    const step = this.step();
    return step.kind === 'confirming' && step.isImporting;
  });

  constructor() {
    // Chaque étape a son titre : la lecture y reprend, car le bouton pressé a disparu.
    afterRenderEffect(() => {
      const heading = this.heading();
      if (this.dialog().nativeElement.open) heading?.nativeElement.focus();
    });
  }

  open(): void {
    this.scenarioImport.restart();
    this.dialog().nativeElement.showModal();
    this.heading()?.nativeElement.focus();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
    this.scenarioImport.restart();
  }

  /** Échap : pendant l'import, la fenêtre reste ouverte, car la demande est déjà partie. */
  protected cancel(event: Event): void {
    event.preventDefault();
    if (!this.isImporting()) this.close();
  }

  protected async choose(field: HTMLInputElement): Promise<void> {
    const file = field.files?.[0];
    if (file === undefined) return;
    const reading = this.scenarioImport.choose(file);
    // Sans cela, choisir à nouveau le même fichier, une fois corrigé, ne déclencherait rien.
    field.value = '';
    await reading;
  }

  protected async confirm(): Promise<void> {
    const session = await this.scenarioImport.confirm();
    if (session === undefined) return;
    this.dialog().nativeElement.close();
    this.imported.emit(session);
  }

  protected choiceNotice({ refusal, fileName, failure }: ChoosingStep): ImportNotice | undefined {
    if (refusal !== undefined) return refusalNotice(refusal, fileName ?? '');
    return failure === undefined ? undefined : checkFailureNotice(failure);
  }

  protected confirmationNotice({ failure }: ConfirmingStep): ImportNotice | undefined {
    return failure === undefined ? undefined : importFailureNotice(failure);
  }

  protected shown(problems: readonly FileProblem[]): readonly FileProblem[] {
    return problems.slice(0, MAX_SHOWN_PROBLEMS);
  }

  protected hiddenCount(problems: readonly FileProblem[]): number {
    return Math.max(0, problems.length - MAX_SHOWN_PROBLEMS);
  }
}
