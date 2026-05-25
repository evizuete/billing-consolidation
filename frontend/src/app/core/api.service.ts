import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  ChainRead, ChainATConfigRow, ATConfigUpdate, ATConcept, ATSubconcept,
  Country, YodeymaEntity, Operator3PL, LastMileCarrier, Supervisor,
  ChainIntegrationStatus, SystemRecord,
  WidgetSummary, WidgetDetail, WidgetVersionRead, WidgetTest,
  PriceResult, TestsRunSummary, WidgetAuditEntry,
  Shipment, ShipmentImportResult, InvoiceRead, InvoiceLine,
  ReconciliationSummary, ReconciliationDetail, Dispute,
  OperatorInvoiceTemplate,
  ChainAuditLogEntry, ChainGeneralEdit, ChainATConfigEdit,
  ChangeOperatorImpact, ChangeOperatorBody, ChangeOperatorResult, OperatorHistoryRow,
  DisputeRead, DisputeDetail,
  WidgetHealthOverview, ConfirmReconciliationBody,
  Operator3PLRead, LastMileCarrierRead, YodeymaEntityRead, SupervisorRead,
  CatalogAuditLogEntry,
  OperationsOverview, WidgetTimeline,
  SystemSettingsView, SystemSettingsPatch,
  OperatorPeriodConfig, OperatorPeriodPatch,
  NotificationSummary,
  AgreementRead, AgreementDetail, AgreementPatch, AgreementDocumentRead,
  QuoteRequest, QuoteResponse,
} from './api-models';

/** Base URL del backend. En dev usa el dev-server FastAPI; sobreescribir vía environment si hace falta. */
export const API_BASE = 'http://127.0.0.1:8000';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  // ─── Catálogos ─────────────────────────────────────────────────
  listCountries(): Observable<Country[]> {
    return this.http.get<Country[]>(`${API_BASE}/countries`);
  }
  listEntities(): Observable<YodeymaEntity[]> {
    return this.http.get<YodeymaEntity[]>(`${API_BASE}/yodeyma-entities`);
  }
  listOperators(): Observable<Operator3PL[]> {
    return this.http.get<Operator3PL[]>(`${API_BASE}/operators-3pl`);
  }
  listLastMileCarriers(): Observable<LastMileCarrier[]> {
    return this.http.get<LastMileCarrier[]>(`${API_BASE}/last-mile-carriers`);
  }
  listSupervisors(): Observable<Supervisor[]> {
    return this.http.get<Supervisor[]>(`${API_BASE}/supervisors`);
  }
  listSystems(): Observable<SystemRecord[]> {
    return this.http.get<SystemRecord[]>(`${API_BASE}/systems`);
  }

  // ─── Cadenas ───────────────────────────────────────────────────
  listChains(): Observable<ChainRead[]> {
    return this.http.get<ChainRead[]>(`${API_BASE}/chains`);
  }
  getChain(id: string): Observable<ChainRead> {
    return this.http.get<ChainRead>(`${API_BASE}/chains/${id}`);
  }
  getChainIntegration(id: string): Observable<ChainIntegrationStatus[]> {
    return this.http.get<ChainIntegrationStatus[]>(`${API_BASE}/chains/${id}/integration`);
  }

  // ─── Catálogo AT ───────────────────────────────────────────────
  listATConcepts(): Observable<ATConcept[]> {
    return this.http.get<ATConcept[]>(`${API_BASE}/at/concepts`);
  }
  listATSubconcepts(parent?: string): Observable<ATSubconcept[]> {
    const url = parent
      ? `${API_BASE}/at/subconcepts?parent=${parent}`
      : `${API_BASE}/at/subconcepts`;
    return this.http.get<ATSubconcept[]>(url);
  }
  getATSubconcept(code: string): Observable<ATSubconcept> {
    return this.http.get<ATSubconcept>(`${API_BASE}/at/subconcepts/${code}`);
  }
  getApplicabilityForCountry(iso: string): Observable<string[]> {
    return this.http.get<string[]>(`${API_BASE}/at/applicability/country/${iso}`);
  }

  // ─── Configuración AT por cadena ───────────────────────────────
  listChainATConfig(chainId: string): Observable<ChainATConfigRow[]> {
    return this.http.get<ChainATConfigRow[]>(`${API_BASE}/chains/${chainId}/at-config`);
  }

  // ─── Widgets ────────────────────────────────────────────────────
  listWidgets(chainId: string): Observable<WidgetSummary[]> {
    return this.http.get<WidgetSummary[]>(`${API_BASE}/chains/${chainId}/widgets`);
  }
  getWidgetVersion(versionId: number): Observable<WidgetDetail> {
    return this.http.get<WidgetDetail>(`${API_BASE}/widgets/versions/${versionId}`);
  }
  generateWidget(
    chainId: string, kind: string, contract: File | null, tariffs: File | null,
    extraHints: string, actor: string,
  ): Observable<WidgetVersionRead> {
    const fd = new FormData();
    fd.append('kind', kind);
    if (contract) fd.append('contract', contract);
    if (tariffs) fd.append('tariffs', tariffs);
    if (extraHints) fd.append('extra_hints', extraHints);
    fd.append('actor', actor);
    return this.http.post<WidgetVersionRead>(
      `${API_BASE}/chains/${chainId}/widgets/generate`, fd
    );
  }
  updateParams(versionId: number, params: Record<string, unknown>, actor: string)
    : Observable<WidgetVersionRead> {
    return this.http.put<WidgetVersionRead>(
      `${API_BASE}/widgets/versions/${versionId}/params`, { params, actor }
    );
  }
  pricePlayground(versionId: number, line: Record<string, unknown>): Observable<PriceResult> {
    return this.http.post<PriceResult>(
      `${API_BASE}/widgets/versions/${versionId}/price`, { line }
    );
  }
  listTests(widgetId: number): Observable<WidgetTest[]> {
    return this.http.get<WidgetTest[]>(`${API_BASE}/widgets/${widgetId}/tests`);
  }
  addTest(widgetId: number, body: Partial<WidgetTest>): Observable<WidgetTest> {
    return this.http.post<WidgetTest>(`${API_BASE}/widgets/${widgetId}/tests`, body);
  }
  deleteTest(testId: number): Observable<unknown> {
    return this.http.delete(`${API_BASE}/widgets/tests/${testId}`);
  }
  runTests(versionId: number): Observable<TestsRunSummary> {
    return this.http.post<TestsRunSummary>(
      `${API_BASE}/widgets/versions/${versionId}/run-tests`, {}
    );
  }
  publishShadow(versionId: number, actor: string): Observable<WidgetVersionRead> {
    return this.http.post<WidgetVersionRead>(
      `${API_BASE}/widgets/versions/${versionId}/publish-shadow`, { actor }
    );
  }
  promoteActive(versionId: number, actor: string): Observable<WidgetVersionRead> {
    return this.http.post<WidgetVersionRead>(
      `${API_BASE}/widgets/versions/${versionId}/promote-active`, { actor }
    );
  }
  auditLog(widgetId: number): Observable<WidgetAuditEntry[]> {
    return this.http.get<WidgetAuditEntry[]>(`${API_BASE}/widgets/${widgetId}/audit-log`);
  }

  // ─── Shipments (Fase 4) ──────────────────────────────────────────
  listShipments(chainId: string, start: string, end: string): Observable<Shipment[]> {
    return this.http.get<Shipment[]>(
      `${API_BASE}/chains/${chainId}/shipments?start=${start}&end=${end}`
    );
  }
  countShipments(chainId: string, start: string, end: string): Observable<unknown> {
    return this.http.get(`${API_BASE}/chains/${chainId}/shipments/count?start=${start}&end=${end}`);
  }
  importShipments(chainId: string, file: File, replaceExisting: boolean): Observable<ShipmentImportResult> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('replace_existing', String(replaceExisting));
    return this.http.post<ShipmentImportResult>(
      `${API_BASE}/chains/${chainId}/shipments/import`, fd
    );
  }

  // ─── Invoices ────────────────────────────────────────────────────
  listInvoices(chainId: string): Observable<InvoiceRead[]> {
    return this.http.get<InvoiceRead[]>(`${API_BASE}/chains/${chainId}/invoices`);
  }
  uploadInvoice(chainId: string, file: File, actor: string): Observable<InvoiceRead> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('actor', actor);
    return this.http.post<InvoiceRead>(
      `${API_BASE}/chains/${chainId}/invoices/upload`, fd
    );
  }
  getInvoice(id: number): Observable<InvoiceRead> {
    return this.http.get<InvoiceRead>(`${API_BASE}/invoices/${id}`);
  }
  getInvoiceLines(id: number): Observable<InvoiceLine[]> {
    return this.http.get<InvoiceLine[]>(`${API_BASE}/invoices/${id}/lines`);
  }
  listTemplatesForOperator(operatorId: number): Observable<OperatorInvoiceTemplate[]> {
    return this.http.get<OperatorInvoiceTemplate[]>(
      `${API_BASE}/operators/${operatorId}/invoice-templates`
    );
  }

  // ─── Reconciliations ─────────────────────────────────────────────
  reconcileInvoice(chainId: string, invoiceId: number, actor: string): Observable<ReconciliationSummary> {
    return this.http.post<ReconciliationSummary>(
      `${API_BASE}/chains/${chainId}/invoices/${invoiceId}/reconcile`, { actor }
    );
  }
  listReconciliations(chainId: string): Observable<ReconciliationSummary[]> {
    return this.http.get<ReconciliationSummary[]>(`${API_BASE}/chains/${chainId}/reconciliations`);
  }
  getReconciliation(id: number): Observable<ReconciliationDetail> {
    return this.http.get<ReconciliationDetail>(`${API_BASE}/reconciliations/${id}`);
  }
  openDispute(reconId: number, lineId: number, title: string, description: string, actor: string): Observable<Dispute> {
    return this.http.post<Dispute>(
      `${API_BASE}/reconciliations/${reconId}/lines/${lineId}/dispute`,
      { title, description, actor }
    );
  }

  // ─── Fase 4.5: edición de cadena ─────────────────────────────────
  patchChain(chainId: string, body: ChainGeneralEdit): Observable<ChainRead> {
    return this.http.patch<ChainRead>(`${API_BASE}/chains/${chainId}`, body);
  }
  upsertChainATConfig(chainId: string, body: ChainATConfigEdit): Observable<ChainATConfigRow> {
    return this.http.put<ChainATConfigRow>(`${API_BASE}/chains/${chainId}/at-config`, body);
  }
  getChainAuditLog(chainId: string, limit = 50): Observable<ChainAuditLogEntry[]> {
    return this.http.get<ChainAuditLogEntry[]>(
      `${API_BASE}/chains/${chainId}/audit-log?limit=${limit}`
    );
  }

  // ─── Fase 4.6: creación de cadena + inline ───────────────────────
  createChain(body: {
    actor: string;
    country_iso: string;
    operator_3pl_id: number;
    last_mile_carrier_ids: number[];
    yodeyma_entity_code?: string | null;
    supervisor_id?: number | null;
    invoiced_by?: string | null;
    notes?: string | null;
    requested_id?: string | null;
  }): Observable<{ chain: ChainRead; at_concepts_seeded: number; integration_layers_seeded: number }> {
    return this.http.post<{ chain: ChainRead; at_concepts_seeded: number; integration_layers_seeded: number }>(
      `${API_BASE}/chains`, body
    );
  }
  createOperator(body: { actor: string; code: string; name: string; legal_name?: string | null }): Observable<Operator3PL> {
    return this.http.post<Operator3PL>(`${API_BASE}/operators-3pl`, body);
  }
  createCarrier(body: { actor: string; code: string; name: string }): Observable<LastMileCarrier> {
    return this.http.post<LastMileCarrier>(`${API_BASE}/last-mile-carriers`, body);
  }
  createEntity(body: {
    actor: string; code: string; legal_name: string;
    country_iso?: string | null; vat_number?: string | null;
  }): Observable<YodeymaEntity> {
    return this.http.post<YodeymaEntity>(`${API_BASE}/yodeyma-entities`, body);
  }
  createSupervisor(body: { actor: string; name: string; email?: string | null }): Observable<Supervisor> {
    return this.http.post<Supervisor>(`${API_BASE}/supervisors`, body);
  }

  // ─── Fase 4.7: cambio de operador ────────────────────────────────
  getChangeOperatorImpact(chainId: string): Observable<ChangeOperatorImpact> {
    return this.http.get<ChangeOperatorImpact>(
      `${API_BASE}/chains/${chainId}/change-operator/impact`
    );
  }
  changeOperator(chainId: string, body: ChangeOperatorBody): Observable<ChangeOperatorResult> {
    return this.http.post<ChangeOperatorResult>(
      `${API_BASE}/chains/${chainId}/change-operator`, body
    );
  }
  getOperatorHistory(chainId: string): Observable<OperatorHistoryRow[]> {
    return this.http.get<OperatorHistoryRow[]>(
      `${API_BASE}/chains/${chainId}/operator-history`
    );
  }

  // ─── Fase 4.8: activar / desactivar cadena ───────────────────────
  deactivateChain(chainId: string, actor: string, reason: string): Observable<ChainRead> {
    return this.http.post<ChainRead>(`${API_BASE}/chains/${chainId}/deactivate`, { actor, reason });
  }
  activateChain(chainId: string, actor: string, note?: string | null): Observable<ChainRead> {
    return this.http.post<ChainRead>(`${API_BASE}/chains/${chainId}/activate`, { actor, note });
  }

  // ─── Fase B: gestión de disputas ─────────────────────────────────
  listDisputes(filters: { status?: string; chain_id?: string; assigned_to?: string } = {}): Observable<DisputeRead[]> {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.chain_id) params.set('chain_id', filters.chain_id);
    if (filters.assigned_to) params.set('assigned_to', filters.assigned_to);
    const qs = params.toString();
    return this.http.get<DisputeRead[]>(`${API_BASE}/disputes${qs ? '?' + qs : ''}`);
  }
  getDispute(id: number): Observable<DisputeDetail> {
    return this.http.get<DisputeDetail>(`${API_BASE}/disputes/${id}`);
  }
  changeDisputeState(id: number, body: { actor: string; to: string; note?: string | null; amount_resolved?: number | null }): Observable<DisputeDetail> {
    return this.http.post<DisputeDetail>(`${API_BASE}/disputes/${id}/state`, body);
  }
  commentDispute(id: number, body: { actor: string; body: string; internal: boolean }): Observable<DisputeDetail> {
    return this.http.post<DisputeDetail>(`${API_BASE}/disputes/${id}/comment`, body);
  }
  proposeDisputeAmount(id: number, body: { actor: string; amount: number; note?: string | null }): Observable<DisputeDetail> {
    return this.http.post<DisputeDetail>(`${API_BASE}/disputes/${id}/amount-proposed`, body);
  }
  assignDispute(id: number, body: { actor: string; to: string | null }): Observable<DisputeDetail> {
    return this.http.post<DisputeDetail>(`${API_BASE}/disputes/${id}/assign`, body);
  }

  // ─── Fase 5: salud de widgets + confirmación de reconciliación ─
  getWidgetHealthOverview(): Observable<WidgetHealthOverview> {
    return this.http.get<WidgetHealthOverview>(`${API_BASE}/widgets/health-overview`);
  }
  confirmReconciliation(reconId: number, body: ConfirmReconciliationBody): Observable<ReconciliationSummary> {
    return this.http.post<ReconciliationSummary>(`${API_BASE}/reconciliations/${reconId}/confirm`, body);
  }

  // ─── Fase D: catalogación ────────────────────────────────────────
  listOperatorsWithUsage(): Observable<Operator3PLRead[]> {
    return this.http.get<Operator3PLRead[]>(`${API_BASE}/operators-3pl/with-usage`);
  }
  patchOperator(id: number, body: { actor: string; code?: string; name?: string; legal_name?: string | null }): Observable<Operator3PL> {
    return this.http.patch<Operator3PL>(`${API_BASE}/operators-3pl/${id}`, body);
  }
  deleteOperator(id: number, actor: string): Observable<void> {
    return this.http.request<void>('DELETE', `${API_BASE}/operators-3pl/${id}`, { body: { actor } });
  }

  listCarriersWithUsage(): Observable<LastMileCarrierRead[]> {
    return this.http.get<LastMileCarrierRead[]>(`${API_BASE}/last-mile-carriers/with-usage`);
  }
  patchCarrier(id: number, body: { actor: string; code?: string; name?: string }): Observable<LastMileCarrier> {
    return this.http.patch<LastMileCarrier>(`${API_BASE}/last-mile-carriers/${id}`, body);
  }
  deleteCarrier(id: number, actor: string): Observable<void> {
    return this.http.request<void>('DELETE', `${API_BASE}/last-mile-carriers/${id}`, { body: { actor } });
  }

  listEntitiesWithUsage(): Observable<YodeymaEntityRead[]> {
    return this.http.get<YodeymaEntityRead[]>(`${API_BASE}/yodeyma-entities/with-usage`);
  }
  patchEntity(code: string, body: { actor: string; legal_name?: string; country_iso?: string | null; vat_number?: string | null }): Observable<YodeymaEntity> {
    return this.http.patch<YodeymaEntity>(`${API_BASE}/yodeyma-entities/${code}`, body);
  }
  deleteEntity(code: string, actor: string): Observable<void> {
    return this.http.request<void>('DELETE', `${API_BASE}/yodeyma-entities/${code}`, { body: { actor } });
  }

  listSupervisorsWithUsage(): Observable<SupervisorRead[]> {
    return this.http.get<SupervisorRead[]>(`${API_BASE}/supervisors/with-usage`);
  }
  patchSupervisor(id: number, body: { actor: string; name?: string; email?: string | null }): Observable<Supervisor> {
    return this.http.patch<Supervisor>(`${API_BASE}/supervisors/${id}`, body);
  }
  deleteSupervisor(id: number, actor: string): Observable<void> {
    return this.http.request<void>('DELETE', `${API_BASE}/supervisors/${id}`, { body: { actor } });
  }

  getCatalogAuditLog(filters: { entity_type?: string; entity_id?: string; limit?: number } = {}): Observable<CatalogAuditLogEntry[]> {
    const params = new URLSearchParams();
    if (filters.entity_type) params.set('entity_type', filters.entity_type);
    if (filters.entity_id) params.set('entity_id', filters.entity_id);
    if (filters.limit !== undefined) params.set('limit', String(filters.limit));
    const qs = params.toString();
    return this.http.get<CatalogAuditLogEntry[]>(`${API_BASE}/catalogs/audit-log${qs ? '?' + qs : ''}`);
  }

  // ─── Fase Visibility: dashboard + widget timeline ────────────────
  getOperationsOverview(): Observable<OperationsOverview> {
    return this.http.get<OperationsOverview>(`${API_BASE}/dashboard/operations-overview`);
  }
  getWidgetTimeline(widgetId: number): Observable<WidgetTimeline> {
    return this.http.get<WidgetTimeline>(`${API_BASE}/widgets/${widgetId}/timeline`);
  }

  // ─── Fase Config: settings + operator period ─────────────────────
  getSystemSettings(): Observable<SystemSettingsView> {
    return this.http.get<SystemSettingsView>(`${API_BASE}/settings`);
  }
  patchSystemSettings(body: SystemSettingsPatch): Observable<SystemSettingsView> {
    return this.http.patch<SystemSettingsView>(`${API_BASE}/settings`, body);
  }
  listOperatorPeriods(): Observable<OperatorPeriodConfig[]> {
    return this.http.get<OperatorPeriodConfig[]>(`${API_BASE}/settings/operators`);
  }
  patchOperatorPeriod(opId: number, body: OperatorPeriodPatch): Observable<OperatorPeriodConfig> {
    return this.http.patch<OperatorPeriodConfig>(`${API_BASE}/settings/operators/${opId}/period`, body);
  }

  // ─── Fase Notify ─────────────────────────────────────────────────
  getNotifications(recipient: string, limit: number = 20, unreadOnly: boolean = false): Observable<NotificationSummary> {
    const params = new URLSearchParams();
    params.set('recipient', recipient);
    params.set('limit', String(limit));
    if (unreadOnly) params.set('unread_only', 'true');
    return this.http.get<NotificationSummary>(`${API_BASE}/notifications?${params.toString()}`);
  }
  markNotificationsRead(recipient: string, ids?: number[]): Observable<NotificationSummary> {
    const body: { recipient: string; ids?: number[] } = { recipient };
    if (ids) body.ids = ids;
    return this.http.post<NotificationSummary>(`${API_BASE}/notifications/mark-read`, body);
  }

  // ─── Fase Auth-2: /me ────────────────────────────────────────────
  getMe(): Observable<unknown> {
    return this.http.get<unknown>(`${API_BASE}/me`);
  }

  // ─── Fase B.1: acuerdos contractuales ────────────────────────────
  listAgreements(chainId: string): Observable<AgreementRead[]> {
    return this.http.get<AgreementRead[]>(`${API_BASE}/chains/${chainId}/agreements`);
  }
  getAgreement(agreementId: number): Observable<AgreementDetail> {
    return this.http.get<AgreementDetail>(`${API_BASE}/agreements/${agreementId}`);
  }
  patchAgreement(agreementId: number, body: AgreementPatch): Observable<AgreementRead> {
    return this.http.patch<AgreementRead>(`${API_BASE}/agreements/${agreementId}`, body);
  }
  uploadAgreementDocument(agreementId: number, file: File, role: string, notes?: string, actor?: string): Observable<AgreementDocumentRead> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('role', role);
    if (notes) fd.append('notes', notes);
    if (actor) fd.append('actor', actor);
    return this.http.post<AgreementDocumentRead>(`${API_BASE}/agreements/${agreementId}/documents`, fd);
  }
  deleteAgreementDocument(agreementId: number, docId: number, actor: string): Observable<void> {
    const params = new URLSearchParams({ actor }).toString();
    return this.http.delete<void>(`${API_BASE}/agreements/${agreementId}/documents/${docId}?${params}`);
  }

  // ─── Fase B.2: cotización combinada ──────────────────────────────
  quoteShipment(chainId: string, body: QuoteRequest): Observable<QuoteResponse> {
    return this.http.post<QuoteResponse>(`${API_BASE}/chains/${chainId}/quote`, body);
  }
}
