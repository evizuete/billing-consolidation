import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService, OPERATIONS_MANAGER } from '../../core/auth.service';
import {
  Operator3PLRead, LastMileCarrierRead, YodeymaEntityRead, SupervisorRead,
  Country, CatalogAuditLogEntry,
} from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

type TabId = 'operadores' | 'transportistas' | 'empresas' | 'supervisoras' | 'audit';

/** Una entidad cualquiera en estado "siendo editada" con sus campos buffer. */
interface EditBuffer {
  type: TabId;
  id: number | string;
  fields: Record<string, string | null>;
}

@Component({
  selector: 'app-catalogos',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .tabs { display:flex; gap:6px; padding:4px; background:var(--color-neutral-100); border-radius:8px; width:fit-content; margin: 10px 0; flex-wrap:wrap; }
    .tabs button { background:transparent; border:none; padding:7px 14px; font-size:13px; font-weight:500; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--color-muted-foreground); display:inline-flex; align-items:center; gap:6px; }
    .tabs button.on { background:#fff; color:var(--color-foreground); box-shadow: 0 1px 2px rgba(0,0,0,0.06); }
    .tabs button .badge { background:var(--color-neutral-200); color:var(--color-muted-foreground); font-size:10px; padding:1px 6px; border-radius:8px; font-weight:600; }
    .tabs button.on .badge { background: var(--color-foreground); color: #fff; }

    td input.input-sm { padding:3px 6px; font-size:12px; height: 26px; }
    .row-actions { display:flex; gap:4px; justify-content:flex-end; }
    .usage-cell { font-size:11px; }
    .usage-cell .chain-link { color:var(--emerald-700); text-decoration:none; margin-right:6px; }
    .usage-cell .chain-link:hover { text-decoration:underline; }

    .audit-action-create { color:var(--emerald-700); }
    .audit-action-update { color:var(--info-500, #3b82f6); }
    .audit-action-delete { color:var(--rose-700); }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[{ label: 'Catálogos' }]"/>
      <app-page-head
        eyebrow="Datos de referencia"
        title="Catálogos del sistema"
        sub="Gestión de operadores 3PL, transportistas de última milla, empresas Yodeyma y supervisoras. Estos catálogos alimentan los wizards de cadena. Editar el code es libre pero arriesgado — rompería futuras integraciones con Axapta si el ERP usa esos códigos como referencia externa."/>

      <div class="tabs">
        <button [class.on]="tab() === 'operadores'" (click)="tab.set('operadores')">
          <span class="material-icons" style="font-size:16px">local_shipping</span>
          Operadores 3PL
          <span class="badge">{{ operators().length }}</span>
        </button>
        <button [class.on]="tab() === 'transportistas'" (click)="tab.set('transportistas')">
          <span class="material-icons" style="font-size:16px">moped</span>
          Transportistas
          <span class="badge">{{ carriers().length }}</span>
        </button>
        <button [class.on]="tab() === 'empresas'" (click)="tab.set('empresas')">
          <span class="material-icons" style="font-size:16px">business</span>
          Empresas Yodeyma
          <span class="badge">{{ entities().length }}</span>
        </button>
        <button [class.on]="tab() === 'supervisoras'" (click)="tab.set('supervisoras')">
          <span class="material-icons" style="font-size:16px">supervisor_account</span>
          Supervisoras
          <span class="badge">{{ supervisors().length }}</span>
        </button>
        <button [class.on]="tab() === 'audit'" (click)="tab.set('audit')">
          <span class="material-icons" style="font-size:16px">history</span>
          Historial
        </button>
      </div>

      @if (!auth.isOperationsManager()) {
        <div class="card" style="padding:14px; margin-bottom:12px; background:var(--neutral-50);">
          <span class="muted" style="font-size:12px;">
            Estás viendo los catálogos en modo lectura. Para editar, crear o borrar
            entradas tienes que estar conectada como <b>{{ OPS_MANAGER }}</b>.
          </span>
        </div>
      }

      @if (errorMsg(); as e) {
        <div class="card" style="padding:14px; margin-bottom:12px; border-color:var(--rose-300); background:var(--rose-50);">
          <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
          <button class="btn btn-ghost btn-sm" style="float:right;" (click)="errorMsg.set(null)">
            <span class="material-icons" style="font-size:14px">close</span>
          </button>
        </div>
      }

      <!-- Botón "+ Nuevo" según tab activo (excepto audit) -->
      @if (auth.isOperationsManager() && tab() !== 'audit') {
        <div class="row" style="margin-bottom:10px; justify-content:flex-end;">
          <button class="btn btn-primary btn-sm" type="button" (click)="startCreate()">
            <span class="material-icons" style="font-size:16px">add</span>
            {{ newButtonLabel() }}
          </button>
        </div>
      }

      <!-- ───────── Operadores 3PL ───────── -->
      @if (tab() === 'operadores') {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:120px;">Code</th>
                <th>Nombre</th>
                <th>Razón social</th>
                <th class="tbl-num">Uso</th>
                <th>Cadenas que lo usan</th>
                <th style="width:120px;"></th>
              </tr>
            </thead>
            <tbody>
              @for (op of operators(); track op.id) {
                @let editing = isEditing('operadores', op.id);
                <tr>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" [value]="getEditField('code')"
                             (input)="setEditField('code', $any($event.target).value)"/>
                    } @else {
                      <span class="mono">{{ op.code }}</span>
                    }
                  </td>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" [value]="getEditField('name')"
                             (input)="setEditField('name', $any($event.target).value)"/>
                    } @else { <b>{{ op.name }}</b> }
                  </td>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" [value]="getEditField('legal_name')"
                             (input)="setEditField('legal_name', $any($event.target).value)"/>
                    } @else { <span class="muted" style="font-size:12px;">{{ op.legal_name ?? '—' }}</span> }
                  </td>
                  <td class="tbl-num">
                    @if (op.usage_count > 0) {
                      <b>{{ op.usage_count }}</b>
                    } @else {
                      <span class="muted">0</span>
                    }
                  </td>
                  <td class="usage-cell">
                    @for (cid of op.chain_ids_using.slice(0, 4); track cid) {
                      <a class="chain-link mono" [routerLink]="['/cadenas', cid]">{{ cid }}</a>
                    }
                    @if (op.chain_ids_using.length > 4) {
                      <span class="muted">+{{ op.chain_ids_using.length - 4 }}</span>
                    }
                  </td>
                  <td>
                    <div class="row-actions">
                      @if (editing) {
                        <button class="btn btn-primary btn-sm" type="button"
                                [disabled]="savingId() === op.id"
                                (click)="saveOperator(op)">
                          <span class="material-icons" style="font-size:14px">check</span>
                        </button>
                        <button class="btn btn-ghost btn-sm" type="button" (click)="cancelEdit()">
                          <span class="material-icons" style="font-size:14px">close</span>
                        </button>
                      } @else if (auth.isOperationsManager()) {
                        <button class="btn btn-ghost btn-sm" type="button"
                                (click)="startEditOperator(op)">
                          <span class="material-icons" style="font-size:14px">edit</span>
                        </button>
                        <button class="btn btn-ghost btn-sm" type="button"
                                [disabled]="op.usage_count > 0"
                                [title]="op.usage_count > 0 ? 'Usado en ' + op.usage_count + ' cadena(s) — no se puede borrar' : 'Borrar'"
                                (click)="askDelete('operadores', op.id, op.name)">
                          <span class="material-icons" style="font-size:14px"
                                [style.color]="op.usage_count > 0 ? 'var(--color-neutral-300)' : 'var(--rose-500)'">delete</span>
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <!-- ───────── Transportistas ───────── -->
      @if (tab() === 'transportistas') {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:120px;">Code</th>
                <th>Nombre</th>
                <th class="tbl-num">Uso</th>
                <th>Cadenas que lo usan</th>
                <th style="width:120px;"></th>
              </tr>
            </thead>
            <tbody>
              @for (car of carriers(); track car.id) {
                @let editing = isEditing('transportistas', car.id);
                <tr>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" [value]="getEditField('code')"
                             (input)="setEditField('code', $any($event.target).value)"/>
                    } @else { <span class="mono">{{ car.code }}</span> }
                  </td>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" [value]="getEditField('name')"
                             (input)="setEditField('name', $any($event.target).value)"/>
                    } @else { <b>{{ car.name }}</b> }
                  </td>
                  <td class="tbl-num">
                    @if (car.usage_count > 0) { <b>{{ car.usage_count }}</b> }
                    @else { <span class="muted">0</span> }
                  </td>
                  <td class="usage-cell">
                    @for (cid of car.chain_ids_using.slice(0, 4); track cid) {
                      <a class="chain-link mono" [routerLink]="['/cadenas', cid]">{{ cid }}</a>
                    }
                    @if (car.chain_ids_using.length > 4) {
                      <span class="muted">+{{ car.chain_ids_using.length - 4 }}</span>
                    }
                  </td>
                  <td>
                    <div class="row-actions">
                      @if (editing) {
                        <button class="btn btn-primary btn-sm" type="button"
                                [disabled]="savingId() === car.id"
                                (click)="saveCarrier(car)">
                          <span class="material-icons" style="font-size:14px">check</span>
                        </button>
                        <button class="btn btn-ghost btn-sm" type="button" (click)="cancelEdit()">
                          <span class="material-icons" style="font-size:14px">close</span>
                        </button>
                      } @else if (auth.isOperationsManager()) {
                        <button class="btn btn-ghost btn-sm" (click)="startEditCarrier(car)">
                          <span class="material-icons" style="font-size:14px">edit</span>
                        </button>
                        <button class="btn btn-ghost btn-sm"
                                [disabled]="car.usage_count > 0"
                                [title]="car.usage_count > 0 ? 'Usado, no se puede borrar' : 'Borrar'"
                                (click)="askDelete('transportistas', car.id, car.name)">
                          <span class="material-icons" style="font-size:14px"
                                [style.color]="car.usage_count > 0 ? 'var(--color-neutral-300)' : 'var(--rose-500)'">delete</span>
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <!-- ───────── Empresas Yodeyma ───────── -->
      @if (tab() === 'empresas') {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:90px;">Code</th>
                <th>Razón social</th>
                <th style="width:100px;">País</th>
                <th>VAT</th>
                <th class="tbl-num">Uso</th>
                <th>Cadenas</th>
                <th style="width:120px;"></th>
              </tr>
            </thead>
            <tbody>
              @for (e of entities(); track e.code) {
                @let editing = isEditing('empresas', e.code);
                <tr>
                  <td class="mono">{{ e.code }}</td>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" [value]="getEditField('legal_name')"
                             (input)="setEditField('legal_name', $any($event.target).value)"/>
                    } @else { <b>{{ e.legal_name }}</b> }
                  </td>
                  <td>
                    @if (editing) {
                      <select class="input input-sm" [value]="getEditField('country_iso') ?? ''"
                              (change)="setEditField('country_iso', $any($event.target).value || null)">
                        <option value="">—</option>
                        @for (c of countries(); track c.iso) {
                          <option [value]="c.iso">{{ c.iso }}</option>
                        }
                      </select>
                    } @else { <span class="mono" style="font-size:11px;">{{ e.country_iso ?? '—' }}</span> }
                  </td>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" [value]="getEditField('vat_number') ?? ''"
                             (input)="setEditField('vat_number', $any($event.target).value || null)"/>
                    } @else { <span class="mono" style="font-size:11px;">{{ e.vat_number ?? '—' }}</span> }
                  </td>
                  <td class="tbl-num">
                    @if (e.usage_count > 0) { <b>{{ e.usage_count }}</b> }
                    @else { <span class="muted">0</span> }
                  </td>
                  <td class="usage-cell">
                    @for (cid of e.chain_ids_using.slice(0, 3); track cid) {
                      <a class="chain-link mono" [routerLink]="['/cadenas', cid]">{{ cid }}</a>
                    }
                    @if (e.chain_ids_using.length > 3) {
                      <span class="muted">+{{ e.chain_ids_using.length - 3 }}</span>
                    }
                  </td>
                  <td>
                    <div class="row-actions">
                      @if (editing) {
                        <button class="btn btn-primary btn-sm" type="button"
                                [disabled]="savingId() === e.code"
                                (click)="saveEntity(e)">
                          <span class="material-icons" style="font-size:14px">check</span>
                        </button>
                        <button class="btn btn-ghost btn-sm" (click)="cancelEdit()">
                          <span class="material-icons" style="font-size:14px">close</span>
                        </button>
                      } @else if (auth.isOperationsManager()) {
                        <button class="btn btn-ghost btn-sm" (click)="startEditEntity(e)">
                          <span class="material-icons" style="font-size:14px">edit</span>
                        </button>
                        <button class="btn btn-ghost btn-sm"
                                [disabled]="e.usage_count > 0"
                                [title]="e.usage_count > 0 ? 'Asignada a cadenas, no se puede borrar' : 'Borrar'"
                                (click)="askDelete('empresas', e.code, e.legal_name)">
                          <span class="material-icons" style="font-size:14px"
                                [style.color]="e.usage_count > 0 ? 'var(--color-neutral-300)' : 'var(--rose-500)'">delete</span>
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <!-- ───────── Supervisoras ───────── -->
      @if (tab() === 'supervisoras') {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Email</th>
                <th class="tbl-num">Uso</th>
                <th>Cadenas que supervisa</th>
                <th style="width:120px;"></th>
              </tr>
            </thead>
            <tbody>
              @for (sup of supervisors(); track sup.id) {
                @let editing = isEditing('supervisoras', sup.id);
                <tr>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" [value]="getEditField('name')"
                             (input)="setEditField('name', $any($event.target).value)"/>
                    } @else { <b>{{ sup.name }}</b> }
                  </td>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" type="email" [value]="getEditField('email') ?? ''"
                             (input)="setEditField('email', $any($event.target).value || null)"/>
                    } @else { <span style="font-size:12px;">{{ sup.email ?? '—' }}</span> }
                  </td>
                  <td class="tbl-num">
                    @if (sup.usage_count > 0) { <b>{{ sup.usage_count }}</b> }
                    @else { <span class="muted">0</span> }
                  </td>
                  <td class="usage-cell">
                    @for (cid of sup.chain_ids_using.slice(0, 4); track cid) {
                      <a class="chain-link mono" [routerLink]="['/cadenas', cid]">{{ cid }}</a>
                    }
                    @if (sup.chain_ids_using.length > 4) {
                      <span class="muted">+{{ sup.chain_ids_using.length - 4 }}</span>
                    }
                  </td>
                  <td>
                    <div class="row-actions">
                      @if (editing) {
                        <button class="btn btn-primary btn-sm" type="button"
                                [disabled]="savingId() === sup.id"
                                (click)="saveSupervisor(sup)">
                          <span class="material-icons" style="font-size:14px">check</span>
                        </button>
                        <button class="btn btn-ghost btn-sm" (click)="cancelEdit()">
                          <span class="material-icons" style="font-size:14px">close</span>
                        </button>
                      } @else if (auth.isOperationsManager()) {
                        <button class="btn btn-ghost btn-sm" (click)="startEditSupervisor(sup)">
                          <span class="material-icons" style="font-size:14px">edit</span>
                        </button>
                        <button class="btn btn-ghost btn-sm"
                                [disabled]="sup.usage_count > 0"
                                [title]="sup.usage_count > 0 ? 'Asignada a cadenas' : 'Borrar'"
                                (click)="askDelete('supervisoras', sup.id, sup.name)">
                          <span class="material-icons" style="font-size:14px"
                                [style.color]="sup.usage_count > 0 ? 'var(--color-neutral-300)' : 'var(--rose-500)'">delete</span>
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <!-- ───────── Audit log ───────── -->
      @if (tab() === 'audit') {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:160px;">Fecha</th>
                <th style="width:120px;">Acción</th>
                <th style="width:140px;">Entidad</th>
                <th style="width:60px;">ID</th>
                <th>Cambio</th>
                <th>Actor</th>
              </tr>
            </thead>
            <tbody>
              @for (e of audit(); track e.id) {
                <tr>
                  <td style="font-size:11px;" class="mono">{{ formatDate(e.at) }}</td>
                  <td>
                    <span [class]="'audit-action-' + e.action" style="font-weight:600; text-transform:uppercase; font-size:11px;">
                      {{ e.action }}
                    </span>
                  </td>
                  <td><span class="mono" style="font-size:11px;">{{ e.entity_type }}</span></td>
                  <td class="mono" style="font-size:11px;">{{ e.entity_id }}</td>
                  <td style="font-size:12px;">
                    @if (e.field) {
                      <b>{{ e.field }}</b>: <i>{{ e.old_value ?? '∅' }}</i> → <b>{{ e.new_value ?? '∅' }}</b>
                    } @else if (e.action === 'create') {
                      Creada: <b>{{ e.new_value }}</b>
                    } @else if (e.action === 'delete') {
                      Borrada: <i>{{ e.old_value }}</i>
                    }
                  </td>
                  <td style="font-size:12px;">{{ e.actor ?? '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
          @if (audit().length === 0) {
            <div style="padding:24px; text-align:center;">
              <span class="muted">No hay cambios registrados en catálogos aún.</span>
            </div>
          }
        </div>
      }

      <!-- Modal de creación -->
      @if (creating(); as cr) {
        <div style="position:fixed; inset:0; background:rgba(0,0,0,0.4); z-index:50; display:flex; align-items:center; justify-content:center;"
             (click)="cancelCreate()">
          <div class="card" style="max-width:520px; width:90%; padding:20px;"
               (click)="$event.stopPropagation()">
            <h3 style="margin:0 0 14px;">{{ newButtonLabel() }}</h3>

            <!-- Operador 3PL -->
            @if (cr === 'operadores') {
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">Code *</label>
              <input class="input" placeholder="Ej: BARTOLINI"
                     [value]="newFields()['code'] ?? ''"
                     (input)="setNewField('code', $any($event.target).value.toUpperCase())"/>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; margin-top:8px; display:block;">Nombre *</label>
              <input class="input"
                     [value]="newFields()['name'] ?? ''"
                     (input)="setNewField('name', $any($event.target).value)"/>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; margin-top:8px; display:block;">Razón social (opcional)</label>
              <input class="input"
                     [value]="newFields()['legal_name'] ?? ''"
                     (input)="setNewField('legal_name', $any($event.target).value || null)"/>
            }

            <!-- Transportista -->
            @if (cr === 'transportistas') {
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">Code *</label>
              <input class="input" placeholder="Ej: BRT-IT"
                     [value]="newFields()['code'] ?? ''"
                     (input)="setNewField('code', $any($event.target).value.toUpperCase())"/>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; margin-top:8px; display:block;">Nombre *</label>
              <input class="input"
                     [value]="newFields()['name'] ?? ''"
                     (input)="setNewField('name', $any($event.target).value)"/>
            }

            <!-- Empresa Yodeyma -->
            @if (cr === 'empresas') {
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">Code *</label>
              <input class="input" placeholder="Ej: YIT"
                     [value]="newFields()['code'] ?? ''"
                     (input)="setNewField('code', $any($event.target).value.toUpperCase())"/>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; margin-top:8px; display:block;">Razón social *</label>
              <input class="input"
                     [value]="newFields()['legal_name'] ?? ''"
                     (input)="setNewField('legal_name', $any($event.target).value)"/>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; margin-top:8px; display:block;">País</label>
              <select class="input" [value]="newFields()['country_iso'] ?? ''"
                      (change)="setNewField('country_iso', $any($event.target).value || null)">
                <option value="">— ninguno —</option>
                @for (c of countries(); track c.iso) {
                  <option [value]="c.iso">{{ c.iso }} · {{ c.name_es }}</option>
                }
              </select>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; margin-top:8px; display:block;">VAT (opcional)</label>
              <input class="input"
                     [value]="newFields()['vat_number'] ?? ''"
                     (input)="setNewField('vat_number', $any($event.target).value || null)"/>
            }

            <!-- Supervisora -->
            @if (cr === 'supervisoras') {
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">Nombre *</label>
              <input class="input"
                     [value]="newFields()['name'] ?? ''"
                     (input)="setNewField('name', $any($event.target).value)"/>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; margin-top:8px; display:block;">Email (opcional)</label>
              <input class="input" type="email"
                     [value]="newFields()['email'] ?? ''"
                     (input)="setNewField('email', $any($event.target).value || null)"/>
            }

            @if (newError(); as e) {
              <div style="margin-top:10px; padding:8px 10px; background:var(--rose-50); border:1px solid var(--rose-300); border-radius:6px; font-size:12px;">
                <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
              </div>
            }

            <div class="row" style="margin-top:14px; justify-content:flex-end; gap:8px;">
              <button class="btn btn-ghost btn-sm" (click)="cancelCreate()">Cancelar</button>
              <button class="btn btn-primary btn-sm" type="button"
                      [disabled]="!canSubmitCreate() || creatingInFlight()"
                      (click)="doCreate()">
                @if (creatingInFlight()) { Creando… }
                @else { Crear }
              </button>
            </div>
          </div>
        </div>
      }

      <!-- Confirmación de borrado -->
      @if (deleting(); as del) {
        <div style="position:fixed; inset:0; background:rgba(0,0,0,0.4); z-index:50; display:flex; align-items:center; justify-content:center;"
             (click)="deleting.set(null)">
          <div class="card" style="max-width:420px; width:90%; padding:18px;"
               (click)="$event.stopPropagation()">
            <h3 style="margin:0 0 6px;">¿Borrar "{{ del.label }}"?</h3>
            <p class="muted" style="font-size:13px;">
              Esta acción no se puede deshacer. La entidad se borra permanentemente
              del catálogo.
            </p>
            <div class="row" style="margin-top:14px; justify-content:flex-end; gap:8px;">
              <button class="btn btn-ghost btn-sm" (click)="deleting.set(null)">Cancelar</button>
              <button class="btn btn-primary btn-sm"
                      style="background:var(--rose-600); border-color:var(--rose-700);"
                      [disabled]="deletingInFlight()"
                      (click)="doDelete()">
                @if (deletingInFlight()) { Borrando… }
                @else {
                  <span class="material-icons" style="font-size:14px">delete</span>
                  Borrar definitivamente
                }
              </button>
            </div>
          </div>
        </div>
      }
    </section>
  `
})
export class CatalogosComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly OPS_MANAGER = OPERATIONS_MANAGER;

  // ── Data ─────────────────────────────────────────────────────────
  readonly operators = signal<Operator3PLRead[]>([]);
  readonly carriers = signal<LastMileCarrierRead[]>([]);
  readonly entities = signal<YodeymaEntityRead[]>([]);
  readonly supervisors = signal<SupervisorRead[]>([]);
  readonly countries = signal<Country[]>([]);
  readonly audit = signal<CatalogAuditLogEntry[]>([]);

  // ── UI state ─────────────────────────────────────────────────────
  readonly tab = signal<TabId>('operadores');
  readonly errorMsg = signal<string | null>(null);

  // ── Edición inline ───────────────────────────────────────────────
  readonly editing = signal<EditBuffer | null>(null);
  readonly savingId = signal<number | string | null>(null);

  isEditing(type: TabId, id: number | string): boolean {
    const e = this.editing();
    return !!e && e.type === type && e.id === id;
  }
  getEditField(field: string): string | null {
    const e = this.editing();
    return e ? (e.fields[field] ?? null) : null;
  }
  setEditField(field: string, value: string | null): void {
    const e = this.editing();
    if (!e) return;
    this.editing.set({ ...e, fields: { ...e.fields, [field]: value } });
  }
  cancelEdit(): void { this.editing.set(null); }

  // ── Borrado ──────────────────────────────────────────────────────
  readonly deleting = signal<{ type: TabId; id: number | string; label: string } | null>(null);
  readonly deletingInFlight = signal(false);

  askDelete(type: TabId, id: number | string, label: string): void {
    this.deleting.set({ type, id, label });
  }

  // ── Creación (Fase Auth + Catálogos D2) ──────────────────────────
  readonly creating = signal<TabId | null>(null);
  readonly newFields = signal<Record<string, string | null>>({});
  readonly creatingInFlight = signal(false);
  readonly newError = signal<string | null>(null);

  readonly newButtonLabel = computed<string>(() => {
    switch (this.tab()) {
      case 'operadores':     return 'Nuevo operador 3PL';
      case 'transportistas': return 'Nuevo transportista';
      case 'empresas':       return 'Nueva empresa Yodeyma';
      case 'supervisoras':   return 'Nueva supervisora';
      default: return '';
    }
  });

  startCreate(): void {
    const t = this.tab();
    if (t === 'audit') return;
    this.creating.set(t);
    this.newFields.set({});
    this.newError.set(null);
  }

  setNewField(field: string, value: string | null): void {
    this.newFields.update(f => ({ ...f, [field]: value }));
  }

  cancelCreate(): void {
    this.creating.set(null);
    this.newFields.set({});
    this.newError.set(null);
  }

  canSubmitCreate(): boolean {
    const f = this.newFields();
    switch (this.creating()) {
      case 'operadores':     return !!f['code'] && !!f['name'];
      case 'transportistas': return !!f['code'] && !!f['name'];
      case 'empresas':       return !!f['code'] && !!f['legal_name'];
      case 'supervisoras':   return !!f['name'];
      default: return false;
    }
  }

  doCreate(): void {
    const t = this.creating();
    if (!t) return;
    const f = this.newFields();
    const actor = this.auth.currentUser();
    this.creatingInFlight.set(true);
    this.newError.set(null);

    let req: import('rxjs').Observable<unknown>;
    switch (t) {
      case 'operadores':
        req = this.api.createOperator({
          actor, code: f['code']!, name: f['name']!,
          legal_name: f['legal_name'] ?? null,
        });
        break;
      case 'transportistas':
        req = this.api.createCarrier({
          actor, code: f['code']!, name: f['name']!,
        });
        break;
      case 'empresas':
        req = this.api.createEntity({
          actor, code: f['code']!, legal_name: f['legal_name']!,
          country_iso: f['country_iso'] ?? null,
          vat_number: f['vat_number'] ?? null,
        });
        break;
      case 'supervisoras':
        req = this.api.createSupervisor({
          actor, name: f['name']!, email: f['email'] ?? null,
        });
        break;
      default:
        this.creatingInFlight.set(false);
        return;
    }

    req.subscribe({
      next: () => {
        this.creatingInFlight.set(false);
        this.cancelCreate();
        this.reload();
      },
      error: (err: unknown) => {
        this.creatingInFlight.set(false);
        this.newError.set(this.describe(err));
      },
    });
  }

  constructor() { this.reload(); }

  reload(): void {
    this.api.listOperatorsWithUsage().subscribe(v => this.operators.set(v));
    this.api.listCarriersWithUsage().subscribe(v => this.carriers.set(v));
    this.api.listEntitiesWithUsage().subscribe(v => this.entities.set(v));
    this.api.listSupervisorsWithUsage().subscribe(v => this.supervisors.set(v));
    this.api.listCountries().subscribe(v => this.countries.set(v));
    this.api.getCatalogAuditLog({ limit: 100 }).subscribe(v => this.audit.set(v));
  }

  // ── Operador ─────────────────────────────────────────────────────
  startEditOperator(op: Operator3PLRead): void {
    this.editing.set({ type: 'operadores', id: op.id, fields: {
      code: op.code, name: op.name, legal_name: op.legal_name,
    }});
  }
  saveOperator(op: Operator3PLRead): void {
    const e = this.editing();
    if (!e) return;
    this.savingId.set(op.id);
    this.api.patchOperator(op.id, {
      actor: this.auth.currentUser(),
      code: e.fields['code'] !== op.code ? e.fields['code']! : undefined,
      name: e.fields['name'] !== op.name ? e.fields['name']! : undefined,
      legal_name: e.fields['legal_name'] !== op.legal_name ? e.fields['legal_name'] : undefined,
    }).subscribe({
      next: () => { this.savingId.set(null); this.editing.set(null); this.reload(); },
      error: err => { this.savingId.set(null); this.errorMsg.set(this.describe(err)); },
    });
  }

  // ── Carrier ──────────────────────────────────────────────────────
  startEditCarrier(car: LastMileCarrierRead): void {
    this.editing.set({ type: 'transportistas', id: car.id, fields: {
      code: car.code, name: car.name,
    }});
  }
  saveCarrier(car: LastMileCarrierRead): void {
    const e = this.editing();
    if (!e) return;
    this.savingId.set(car.id);
    this.api.patchCarrier(car.id, {
      actor: this.auth.currentUser(),
      code: e.fields['code'] !== car.code ? e.fields['code']! : undefined,
      name: e.fields['name'] !== car.name ? e.fields['name']! : undefined,
    }).subscribe({
      next: () => { this.savingId.set(null); this.editing.set(null); this.reload(); },
      error: err => { this.savingId.set(null); this.errorMsg.set(this.describe(err)); },
    });
  }

  // ── Entity ───────────────────────────────────────────────────────
  startEditEntity(ye: YodeymaEntityRead): void {
    this.editing.set({ type: 'empresas', id: ye.code, fields: {
      legal_name: ye.legal_name, country_iso: ye.country_iso, vat_number: ye.vat_number,
    }});
  }
  saveEntity(ye: YodeymaEntityRead): void {
    const e = this.editing();
    if (!e) return;
    this.savingId.set(ye.code);
    this.api.patchEntity(ye.code, {
      actor: this.auth.currentUser(),
      legal_name: e.fields['legal_name'] !== ye.legal_name ? e.fields['legal_name']! : undefined,
      country_iso: e.fields['country_iso'] !== ye.country_iso ? e.fields['country_iso'] : undefined,
      vat_number: e.fields['vat_number'] !== ye.vat_number ? e.fields['vat_number'] : undefined,
    }).subscribe({
      next: () => { this.savingId.set(null); this.editing.set(null); this.reload(); },
      error: err => { this.savingId.set(null); this.errorMsg.set(this.describe(err)); },
    });
  }

  // ── Supervisor ───────────────────────────────────────────────────
  startEditSupervisor(sup: SupervisorRead): void {
    this.editing.set({ type: 'supervisoras', id: sup.id, fields: {
      name: sup.name, email: sup.email,
    }});
  }
  saveSupervisor(sup: SupervisorRead): void {
    const e = this.editing();
    if (!e) return;
    this.savingId.set(sup.id);
    this.api.patchSupervisor(sup.id, {
      actor: this.auth.currentUser(),
      name: e.fields['name'] !== sup.name ? e.fields['name']! : undefined,
      email: e.fields['email'] !== sup.email ? e.fields['email'] : undefined,
    }).subscribe({
      next: () => { this.savingId.set(null); this.editing.set(null); this.reload(); },
      error: err => { this.savingId.set(null); this.errorMsg.set(this.describe(err)); },
    });
  }

  // ── Delete ───────────────────────────────────────────────────────
  doDelete(): void {
    const del = this.deleting();
    if (!del) return;
    this.deletingInFlight.set(true);
    const actor = this.auth.currentUser();
    let req;
    switch (del.type) {
      case 'operadores':     req = this.api.deleteOperator(del.id as number, actor); break;
      case 'transportistas': req = this.api.deleteCarrier(del.id as number, actor); break;
      case 'empresas':       req = this.api.deleteEntity(del.id as string, actor); break;
      case 'supervisoras':   req = this.api.deleteSupervisor(del.id as number, actor); break;
      default: this.deletingInFlight.set(false); return;
    }
    req.subscribe({
      next: () => {
        this.deletingInFlight.set(false);
        this.deleting.set(null);
        this.reload();
      },
      error: err => {
        this.deletingInFlight.set(false);
        this.deleting.set(null);
        this.errorMsg.set(this.describe(err));
      },
    });
  }

  formatDate(iso: string): string {
    const d = new Date(iso);
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) +
      ' ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
