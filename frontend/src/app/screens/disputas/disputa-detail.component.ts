import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/api.service';
import { AuthService, OPERATIONS_MANAGER } from '../../core/auth.service';
import { DisputeDetail, DisputeEvent, DisputeStatus } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent, PillKind } from '../../shared/pill.component';

const STATUS_META: Record<string, { kind: PillKind; label: string }> = {
  draft:    { kind: 'neutral', label: 'borrador' },
  sent:     { kind: 'info',    label: 'enviada' },
  partial:  { kind: 'warn',    label: 'parcial' },
  accepted: { kind: 'ok',      label: 'aceptada' },
  rejected: { kind: 'err',     label: 'rechazada' },
  closed:   { kind: 'neutral', label: 'cerrada' },
};

const TERMINAL_STATES = ['accepted', 'rejected', 'partial', 'closed'];

const EVENT_META: Record<string, { icon: string; color: string; label: string }> = {
  created:         { icon: 'flag',              color: 'var(--emerald-600)', label: 'Disputa abierta' },
  state_changed:   { icon: 'swap_horiz',        color: 'var(--info-500, #3b82f6)', label: 'Cambio de estado' },
  comment:         { icon: 'chat_bubble_outline', color: 'var(--color-muted-foreground)', label: 'Comentario' },
  internal_note:   { icon: 'sticky_note_2',     color: 'var(--amber-600)',   label: 'Nota interna' },
  amount_proposed: { icon: 'price_change',      color: 'var(--violet-700, #6d28d9)', label: 'Propuesta de importe' },
  assigned:        { icon: 'person_add',        color: 'var(--color-muted-foreground)', label: 'Reasignación' },
};

@Component({
  selector: 'app-disputa-detail',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .layout { display:grid; grid-template-columns: 1fr 320px; gap:16px; }
    @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
    .timeline { position:relative; padding-left:24px; }
    .timeline::before { content:''; position:absolute; left:9px; top:6px; bottom:6px; width:2px; background:var(--color-border); }
    .tl-entry { position:relative; margin-bottom:14px; }
    .tl-icon {
      position:absolute; left:-24px; top:0;
      width:20px; height:20px; border-radius:50%; background:#fff;
      border:2px solid var(--color-border); display:flex; align-items:center; justify-content:center;
    }
    .tl-icon .material-icons { font-size:12px; }
    .tl-head { font-size:12px; color:var(--color-muted-foreground); margin-bottom:2px; }
    .tl-body { font-size:13px; background:var(--neutral-50); padding:8px 12px; border-radius:8px; }
    .tl-body.internal { background:#fffbeb; border:1px solid var(--amber-300); }
    .action-card { padding:14px; margin-bottom:10px; }
    .action-card h4 { margin:0 0 8px; font-size:13px; }
    .state-btn { padding:8px 10px; font-size:12px; border-radius:6px; border:1px solid var(--color-border); background:#fff; cursor:pointer; text-align:left; }
    .state-btn:hover:not(:disabled) { border-color:var(--color-foreground); }
    .state-btn:disabled { opacity:0.4; cursor:not-allowed; }
    .state-btn.current { border-color:var(--color-foreground); background:var(--color-neutral-100); font-weight:600; }
    .state-btn .material-icons { font-size:14px; vertical-align:middle; }
  `],
  template: `
    @let det = detail();
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Disputas', href: '/disputas' },
        { label: '#' + disputeId() }
      ]"/>

      @if (!det) {
        <div class="card" style="padding:24px; text-align:center;"><span class="muted">Cargando disputa…</span></div>
      } @else {
        @let d = det.dispute;
        <app-page-head
          [eyebrow]="'Disputa #' + d.id + ' · ' + (d.chain_operator_name ?? d.chain_id)"
          [title]="d.title"
          [sub]="d.description"/>

        <!-- Header summary -->
        <div class="card" style="padding:14px; margin-bottom:14px;">
          <div class="row" style="justify-content:space-between; flex-wrap:wrap; gap:12px;">
            <div class="row gap-3">
              @let pmeta = pill(d.status);
              <app-pill [kind]="pmeta.kind">{{ pmeta.label }}</app-pill>
              <span class="muted" style="font-size:12px;">
                Abierta hace {{ d.age_days }} día(s) por <b>{{ d.opened_by }}</b>
              </span>
              @if (d.assigned_to) {
                <span class="muted" style="font-size:12px;">
                  Asignada a <b>{{ d.assigned_to }}</b>
                </span>
              }
            </div>
            <div style="font-size:13px;">
              Disputado <b>{{ d.amount_disputed.toFixed(2) }} {{ d.currency }}</b>
              @if (d.amount_resolved !== null) {
                · Resuelto <b style="color:var(--emerald-700)">{{ d.amount_resolved.toFixed(2) }} {{ d.currency }}</b>
              }
            </div>
          </div>
          @if (d.reconciliation_id) {
            <div class="muted" style="font-size:12px; margin-top:8px;">
              Origen:
              <a [routerLink]="['/reconciliaciones', d.reconciliation_id]"
                 style="color:var(--emerald-700);">reconciliación #{{ d.reconciliation_id }}</a>
              @if (d.invoice_number) {
                · factura <b>{{ d.invoice_number }}</b> ({{ d.invoice_period }})
              }
            </div>
          }
        </div>

        <div class="layout">
          <!-- Left: timeline + composer -->
          <div>
            <div class="card" style="padding:16px;">
              <h3 style="margin:0 0 14px; font-size:14px;">Timeline</h3>
              <div class="timeline">
                @for (e of det.events; track e.id) {
                  @let meta = eventMeta(e.kind);
                  <div class="tl-entry">
                    <span class="tl-icon" [style.borderColor]="meta.color">
                      <span class="material-icons" [style.color]="meta.color">{{ meta.icon }}</span>
                    </span>
                    <div class="tl-head">
                      <b style="color:var(--color-foreground)">{{ e.actor ?? '—' }}</b>
                      · {{ meta.label }}
                      · {{ formatDate(e.at) }}
                      @if (e.kind === 'state_changed' && e.payload) {
                        : <code>{{ $any(e.payload).from }} → {{ $any(e.payload).to }}</code>
                      }
                      @if (e.kind === 'amount_proposed' && e.payload) {
                        : <b>{{ $any(e.payload).amount }} {{ d.currency }}</b>
                      }
                      @if (e.kind === 'assigned' && e.payload) {
                        : {{ $any(e.payload).from ?? '∅' }} → <b>{{ $any(e.payload).to ?? '∅' }}</b>
                      }
                    </div>
                    @if (e.body) {
                      <div class="tl-body" [class.internal]="e.kind === 'internal_note'">
                        @if (e.kind === 'internal_note') {
                          <b style="font-size:10px; color:var(--amber-700); text-transform:uppercase; letter-spacing:.05em;">Interno · no compartir con operador</b><br/>
                        }
                        {{ e.body }}
                      </div>
                    }
                  </div>
                }
              </div>

              <!-- Composer -->
              <div style="margin-top:18px; padding-top:14px; border-top:1px solid var(--color-border);">
                <textarea class="input" rows="3"
                          [value]="commentText()"
                          (input)="commentText.set($any($event.target).value)"
                          placeholder="Comentar, registrar nota interna, o documentar contacto con operador…"></textarea>
                <div class="row" style="margin-top:8px; justify-content:space-between;">
                  <label class="row gap-2" style="font-size:12px;">
                    <input type="checkbox" [checked]="isInternal()"
                           (change)="isInternal.set($any($event.target).checked)"/>
                    Nota interna (no se compartirá con operador)
                  </label>
                  <button class="btn btn-primary btn-sm" type="button"
                          [disabled]="!commentText().trim() || submittingComment()"
                          (click)="postComment()">
                    @if (submittingComment()) { Enviando… }
                    @else {
                      <span class="material-icons" style="font-size:14px">send</span>
                      {{ isInternal() ? 'Añadir nota' : 'Comentar' }}
                    }
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Right: actions -->
          <div>
            <!-- Cambiar estado -->
            <div class="card action-card">
              <h4>Cambiar estado</h4>
              <div style="display:flex; flex-direction:column; gap:4px;">
                @for (s of allStates; track s) {
                  @let isCurrent = d.status === s;
                  @let isTerminal = isTerminalState(s);
                  @let canTransition = !isTerminal || auth.isOperationsManager();
                  <button class="state-btn"
                          [class.current]="isCurrent"
                          [disabled]="isCurrent || !canTransition || submittingState()"
                          (click)="askStateChange(s)">
                    @let m = pill(s);
                    <app-pill [kind]="m.kind">{{ m.label }}</app-pill>
                    @if (isTerminal && !auth.isOperationsManager()) {
                      <span class="muted" style="font-size:10px; margin-left:6px;">requiere {{ OPS_MANAGER }}</span>
                    }
                  </button>
                }
              </div>
              @if (stateError(); as e) {
                <div style="font-size:11px; color:var(--rose-700); margin-top:8px;">{{ e }}</div>
              }
            </div>

            <!-- Propuesta de importe -->
            <div class="card action-card">
              <h4>Registrar propuesta de importe</h4>
              <div class="row gap-2">
                <input class="input input-sm" type="number" step="0.01"
                       [value]="proposalAmount() ?? ''"
                       (input)="proposalAmount.set($any($event.target).value === '' ? null : +$any($event.target).value)"
                       placeholder="0.00" style="flex:1;"/>
                <button class="btn btn-default btn-sm" type="button"
                        [disabled]="!proposalAmount() || submittingProposal()"
                        (click)="postProposal()">
                  @if (submittingProposal()) { … } @else { Registrar }
                </button>
              </div>
              <div class="muted" style="font-size:11px; margin-top:4px;">
                No cambia el estado, solo queda en el timeline. Sirve para registrar lo que pide el operador.
              </div>
            </div>

            <!-- Reasignar -->
            <div class="card action-card">
              <h4>Asignar a</h4>
              <select class="input input-sm" [value]="d.assigned_to ?? ''"
                      (change)="reassign($any($event.target).value || null)">
                <option value="">— sin asignar —</option>
                <option value="María Esteban">María Esteban</option>
                <option value="C. Romero">C. Romero</option>
              </select>
            </div>

            @if (d.resolution_note) {
              <div class="card action-card">
                <h4>Nota de resolución</h4>
                <div style="font-size:12px; white-space:pre-wrap;">{{ d.resolution_note }}</div>
                @if (d.closed_by) {
                  <div class="muted" style="font-size:11px; margin-top:6px;">
                    Por {{ d.closed_by }} el {{ formatDate(d.closed_at!) }}
                  </div>
                }
              </div>
            }
          </div>
        </div>

        <!-- Modal para cambio de estado con nota -->
        @if (pendingStateChange(); as ps) {
          <div style="position:fixed; inset:0; background:rgba(0,0,0,0.4); z-index:50; display:flex; align-items:center; justify-content:center;"
               (click)="cancelStateChange()">
            <div class="card" style="max-width:480px; width:90%; padding:20px;"
                 (click)="$event.stopPropagation()">
              <h3 style="margin:0 0 10px;">Cambiar estado a "{{ STATUS_LABEL[ps] }}"</h3>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; display:block; margin-bottom:4px;">Nota (opcional)</label>
              <textarea class="input" rows="3"
                        [value]="stateNote()"
                        (input)="stateNote.set($any($event.target).value)"
                        placeholder="Resumen breve del cambio, motivo, contexto…"></textarea>

              @if (isTerminalState(ps) && (ps === 'partial' || ps === 'accepted')) {
                <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; display:block; margin:10px 0 4px;">
                  Importe resuelto ({{ det.dispute.currency }})
                </label>
                <input class="input input-sm" type="number" step="0.01"
                       [value]="stateAmount() ?? (ps === 'accepted' ? det.dispute.amount_disputed : '')"
                       (input)="stateAmount.set($any($event.target).value === '' ? null : +$any($event.target).value)"/>
              }

              <div class="row" style="margin-top:16px; justify-content:flex-end; gap:8px;">
                <button class="btn btn-ghost btn-sm" (click)="cancelStateChange()">Cancelar</button>
                <button class="btn btn-primary btn-sm" type="button"
                        [disabled]="submittingState()"
                        (click)="confirmStateChange()">
                  @if (submittingState()) { Aplicando… }
                  @else { Confirmar }
                </button>
              </div>
            </div>
          </div>
        }
      }

      @if (errorMsg(); as e) {
        <div class="card" style="padding:14px; margin-top:12px; border-color:var(--rose-300); background:var(--rose-50);">
          <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
        </div>
      }
    </section>
  `
})
export class DisputaDetailComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  readonly OPS_MANAGER = OPERATIONS_MANAGER;
  readonly allStates = ['draft', 'sent', 'partial', 'accepted', 'rejected', 'closed'];
  readonly STATUS_LABEL: Record<string, string> = {
    draft: 'borrador', sent: 'enviada', partial: 'parcial',
    accepted: 'aceptada', rejected: 'rechazada', closed: 'cerrada',
  };

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly disputeId = computed(() => Number(this.params().get('id') ?? 0));

  readonly detail = signal<DisputeDetail | null>(null);
  readonly errorMsg = signal<string | null>(null);

  // Composer state
  readonly commentText = signal('');
  readonly isInternal = signal(false);
  readonly submittingComment = signal(false);

  // State change modal
  readonly pendingStateChange = signal<string | null>(null);
  readonly stateNote = signal('');
  readonly stateAmount = signal<number | null>(null);
  readonly submittingState = signal(false);
  readonly stateError = signal<string | null>(null);

  // Proposal
  readonly proposalAmount = signal<number | null>(null);
  readonly submittingProposal = signal(false);

  constructor() { this.reload(); }

  reload(): void {
    this.api.getDispute(this.disputeId()).subscribe({
      next: d => this.detail.set(d),
      error: e => this.errorMsg.set(this.describe(e)),
    });
  }

  pill(s: string) { return STATUS_META[s] ?? STATUS_META['draft']; }
  eventMeta(k: string) { return EVENT_META[k] ?? { icon: 'circle', color: '#999', label: k }; }
  isTerminalState(s: string): boolean { return TERMINAL_STATES.includes(s); }

  formatDate(iso: string): string {
    const d = new Date(iso);
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) +
      ', ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }

  postComment(): void {
    if (!this.commentText().trim()) return;
    this.submittingComment.set(true);
    this.api.commentDispute(this.disputeId(), {
      actor: this.auth.currentUser(),
      body: this.commentText().trim(),
      internal: this.isInternal(),
    }).subscribe({
      next: d => {
        this.submittingComment.set(false);
        this.detail.set(d);
        this.commentText.set('');
      },
      error: e => { this.submittingComment.set(false); this.errorMsg.set(this.describe(e)); },
    });
  }

  askStateChange(to: string): void {
    this.pendingStateChange.set(to);
    this.stateNote.set('');
    this.stateAmount.set(null);
    this.stateError.set(null);
  }

  cancelStateChange(): void {
    this.pendingStateChange.set(null);
  }

  confirmStateChange(): void {
    const to = this.pendingStateChange();
    if (!to) return;
    this.submittingState.set(true);
    this.api.changeDisputeState(this.disputeId(), {
      actor: this.auth.currentUser(),
      to,
      note: this.stateNote().trim() || null,
      amount_resolved: this.stateAmount(),
    }).subscribe({
      next: d => {
        this.submittingState.set(false);
        this.detail.set(d);
        this.pendingStateChange.set(null);
      },
      error: e => {
        this.submittingState.set(false);
        this.stateError.set(this.describe(e));
      },
    });
  }

  postProposal(): void {
    const amt = this.proposalAmount();
    if (amt === null) return;
    this.submittingProposal.set(true);
    this.api.proposeDisputeAmount(this.disputeId(), {
      actor: this.auth.currentUser(),
      amount: amt,
    }).subscribe({
      next: d => {
        this.submittingProposal.set(false);
        this.detail.set(d);
        this.proposalAmount.set(null);
      },
      error: e => { this.submittingProposal.set(false); this.errorMsg.set(this.describe(e)); },
    });
  }

  reassign(to: string | null): void {
    const current = this.detail()?.dispute.assigned_to ?? null;
    if (current === to) return;
    this.api.assignDispute(this.disputeId(), {
      actor: this.auth.currentUser(),
      to,
    }).subscribe({
      next: d => this.detail.set(d),
      error: e => this.errorMsg.set(this.describe(e)),
    });
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
