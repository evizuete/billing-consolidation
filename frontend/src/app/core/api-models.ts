// DTOs espejo de los modelos Pydantic del backend.
// Mantener sincronizado con yodeyma-backend/app/models.py

export interface Country {
  iso: string;
  name_es: string;
  currency: string;
  yodeyma_entity_code: string | null;
}

export interface YodeymaEntity {
  code: string;
  legal_name: string;
  country_iso: string | null;
  vat_number: string | null;
}

export interface Supervisor {
  id: number;
  name: string;
  email: string | null;
}

export interface Operator3PL {
  id: number;
  code: string;
  name: string;
  legal_name: string | null;
}

export interface LastMileCarrier {
  id: number;
  code: string;
  name: string;
}

export interface ATConcept {
  code: string;
  description: string;
  notes: string | null;
  validated_by_luigi: boolean;
}

export interface ATParam {
  label: string;
  value: string;
}

export interface ATSubconcept {
  code: string;
  parent_code: string;
  parent_description: string;
  description: string;
  general_code: string | null;
  general_concept: string | null;
  direct_calculation: string | null;
  params: ATParam[] | null;
  countries_applicable: string[];
}

/** Vista compuesta de cadena que devuelve /chains */
export interface ChainRead {
  id: string;
  country_iso: string;
  country_name: string;
  currency: string;
  operator_3pl_name: string;
  operator_3pl_code: string;
  operator_3pl_legal_name: string | null;
  last_mile_carriers: string[];
  invoiced_by: string | null;
  yodeyma_entity_code: string | null;
  yodeyma_entity_name: string | null;
  supervisor_id: number | null;
  supervisor_name: string | null;
  notes: string | null;
  is_active: boolean;
  deactivated_at: string | null;
  deactivated_by: string | null;
  deactivation_reason: string | null;
}

export interface ChainATConfigRow {
  chain_id: string;
  subconcept_code: string;
  subconcept_description: string;
  active: boolean;
  is_default_for_country: boolean;
  note: string | null;
}

export interface ChainIntegrationStatus {
  id: number;
  chain_id: string;
  layer: string;
  status: string;
  channel: string | null;
  note: string | null;
}

export interface ATConfigUpdate {
  subconcept_code: string;
  active: boolean;
  note?: string | null;
}

export interface SystemRecord {
  id: number;
  name: string;
  modules: string | null;
  engine: string | null;
  deployment: string | null;
  scope: string | null;
  notes: string | null;
}

// ─── Widget DTOs ──────────────────────────────────────────────────
export type WidgetStatus = 'candidate' | 'shadow' | 'active' | 'archived';

export interface WidgetVersionRead {
  id: number;
  widget_id: number;
  version_label: string;
  status: WidgetStatus;
  effective_from: string | null;
  contract_filename: string | null;
  tariffs_filename: string | null;
  llm_model: string | null;
  detected_at_codes: string[] | null;
  created_at: string;
  created_by: string | null;
  published_by: string | null;
  published_at: string | null;
}

export interface WidgetSummary {
  id: number;
  chain_id: string;
  kind: string;
  active_version: WidgetVersionRead | null;
  shadow_version: WidgetVersionRead | null;
  candidate_versions: WidgetVersionRead[];
}

export interface WidgetDetail {
  version: WidgetVersionRead;
  script: string;
  params: Record<string, unknown>;
  json_schema: Record<string, unknown>;
}

export interface PriceBreakdownItem {
  code: string;
  concept: string;
  amount: number;
}

export interface PriceResult {
  total: number;
  currency: string;
  breakdown: PriceBreakdownItem[];
  warnings: string[];
}

export interface WidgetTest {
  id: number;
  widget_id: number;
  name: string;
  kind: 'synthetic' | 'real' | 'manual';
  input_line: Record<string, unknown>;
  expected_total: number;
  expected_breakdown: PriceBreakdownItem[] | null;
  tolerance_abs: number;
  tolerance_pct: number;
  note: string | null;
  invoice_id: string | null;
  created_at: string;
}

export interface TestRunResult {
  test_id: number;
  test_name: string;
  test_kind: string;
  passed: boolean;
  expected_total: number;
  actual_total: number | null;
  delta_abs: number | null;
  delta_pct: number | null;
  error_message: string | null;
}

export interface TestsRunSummary {
  version_id: number;
  total: number;
  passed: number;
  failed: number;
  results: TestRunResult[];
}

export interface WidgetAuditEntry {
  id: number;
  widget_id: number;
  version_id: number | null;
  action: string;
  actor: string | null;
  details: Record<string, unknown> | null;
  at: string;
}

// ─── Fase 4: shipments + invoices + reconciliations ────────────────
export interface Shipment {
  id: number;
  chain_id: string;
  tracking: string;
  shipped_at: string;
  weight_kg: number;
  cp: string;
  country_iso: string;
  zone: string | null;
  service: string;
  payment_type: string;
  declared_value: number;
  order_type: string | null;
  order_ref: string | null;
}

export interface ShipmentImportResult {
  inserted: number;
  skipped: number;
  chain_id: string;
  notes: string[];
}

export interface InvoiceRead {
  id: number;
  chain_id: string;
  chain_country_name: string | null;
  chain_operator_name: string | null;
  invoice_number: string;
  issued_at: string;
  period_yyyymm: string;
  total_amount: number;
  currency: string;
  source_filename: string | null;
  source_format: string | null;
  parsed_by_llm: boolean;
  status: string;
  created_at: string;
  created_by: string | null;
  line_count: number;
  reconciliation_id: number | null;
}

export interface InvoiceLine {
  id: number;
  invoice_id: number;
  line_kind: 'unit' | 'aggregate';
  tracking: string | null;
  concept_code: string | null;
  concept_text: string | null;
  amount: number;
  quantity: number | null;
  raw: Record<string, unknown> | null;
}

export type ReconciliationStatus = 'match' | 'discrepancy' | 'missing_in_invoice' | 'extra_in_invoice';

export interface ReconciliationLineRead {
  id: number;
  status: ReconciliationStatus;
  match_mode: string | null;
  tracking: string | null;
  shipment_id: number | null;
  shipment_weight_kg: number | null;
  shipment_cp: string | null;
  shipment_zone: string | null;
  shipment_service: string | null;
  shipment_shipped_at: string | null;
  estimated_total: number | null;
  invoiced_total: number | null;
  delta_abs: number | null;
  delta_pct: number | null;
  breakdown_estimate: PriceBreakdownItem[] | null;
  breakdown_invoice: PriceBreakdownItem[] | null;
  invoice_line_ids: number[];
  note: string | null;
}

export interface ReconciliationSummary {
  id: number;
  invoice_id: number;
  widget_version_id: number;
  widget_version_label: string | null;
  shipments_count: number;
  matched_count: number;
  discrepancy_count: number;
  missing_in_invoice_count: number;
  extra_in_invoice_count: number;
  estimated_total: number;
  invoiced_total: number;
  delta_abs: number;
  delta_pct: number;
  tolerance_abs: number;
  tolerance_pct: number;
  ran_at: string;
  ran_by: string | null;
  // Fase 5
  confirmed_at: string | null;
  confirmed_by: string | null;
  confirmation_note: string | null;
  tests_generated_count: number;
}

export interface ReconciliationDetail {
  summary: ReconciliationSummary;
  lines: ReconciliationLineRead[];
}

export interface Dispute {
  id: number;
  chain_id: string;
  invoice_id: number;
  reconciliation_line_id: number | null;
  title: string;
  description: string;
  amount_disputed: number;
  status: string;
  opened_at: string;
  opened_by: string | null;
  closed_at: string | null;
  resolution_note: string | null;
}

// ─── Fase 5: salud de widgets + tests reales ─────────────────────
export interface WidgetHealthRow {
  widget_id: number;
  chain_id: string;
  chain_country_name: string | null;
  chain_operator_name: string | null;
  chain_is_active: boolean;
  active_version_id: number | null;
  active_version_label: string | null;
  latest_period: string | null;
  lines_processed: number;
  lines_within_tolerance: number;
  tolerance_ratio: number;
  coverage_at_codes: string[];
  drift_alert: boolean;
  drift_reason: string | null;
  real_tests_count: number;
  last_updated: string | null;
}

export interface WidgetHealthOverview {
  rows: WidgetHealthRow[];
  total_widgets: number;
  widgets_with_drift: number;
  widgets_without_data: number;
  total_real_tests: number;
  avg_tolerance_ratio: number;
}

export interface ConfirmReconciliationBody {
  actor: string;
  note?: string | null;
}

// ─── Fase D: catalogación ──────────────────────────────────────────
export interface Operator3PLRead {
  id: number;
  code: string;
  name: string;
  legal_name: string | null;
  usage_count: number;
  chain_ids_using: string[];
}
export interface LastMileCarrierRead {
  id: number;
  code: string;
  name: string;
  usage_count: number;
  chain_ids_using: string[];
}
export interface YodeymaEntityRead {
  code: string;
  legal_name: string;
  country_iso: string | null;
  vat_number: string | null;
  usage_count: number;
  chain_ids_using: string[];
}
export interface SupervisorRead {
  id: number;
  name: string;
  email: string | null;
  usage_count: number;
  chain_ids_using: string[];
}
export interface CatalogAuditLogEntry {
  id: number;
  entity_type: string;
  entity_id: string;
  action: string;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  actor: string | null;
  at: string;
  details: Record<string, unknown> | null;
}

// ─── Fase Visibility: dashboard operations + widget timeline ────────
export interface ChainsBlock {
  total: number;
  active: number;
  inactive: number;
}
export interface ReconciliationsBlock {
  last_30d_count: number;
  last_30d_confirmed: number;
  last_30d_estimated_total: number;
  last_30d_invoiced_total: number;
  last_30d_delta_abs: number;
  last_30d_avg_tolerance_ratio: number;
}
export interface DisputeTopRow {
  id: number;
  title: string;
  chain_id: string;
  amount_disputed: number;
  status: string;
  age_days: number;
  assigned_to: string | null;
}
export interface DisputesBlock {
  open_count: number;
  open_amount: number;
  recovered_amount: number;
  top_oldest: DisputeTopRow[];
}
export interface WidgetsBlock {
  total: number;
  with_drift: number;
  without_data: number;
  avg_tolerance_ratio: number;
}
export interface TopOperatorRow {
  operator_3pl_id: number;
  operator_3pl_name: string;
  chains_count: number;
  reconciliations_last_30d: number;
  invoiced_total_last_30d: number;
  avg_tolerance_ratio: number;
}
export interface OperationsOverview {
  chains: ChainsBlock;
  reconciliations: ReconciliationsBlock;
  disputes: DisputesBlock;
  widgets: WidgetsBlock;
  top_operators: TopOperatorRow[];
}

export interface WidgetTimelinePoint {
  period_yyyymm: string;
  lines_processed: number;
  lines_within_tolerance: number;
  tolerance_ratio: number;
  drift_alert: boolean;
  drift_reason: string | null;
  coverage_at_codes: string[];
  updated_at: string;
}
export interface WidgetTestRow {
  id: number;
  name: string;
  kind: string;
  input_line: Record<string, unknown>;
  expected_total: number;
  tolerance_abs: number;
  tolerance_pct: number;
  invoice_id: string | null;
  note: string | null;
  created_at: string | null;
}
export interface WidgetTimeline {
  widget_id: number;
  chain_id: string;
  chain_country_name: string | null;
  chain_operator_name: string | null;
  active_version_label: string | null;
  timeline: WidgetTimelinePoint[];
  real_tests: WidgetTestRow[];
  real_tests_count: number;
}

// ─── Fase Notify ────────────────────────────────────────────────────
export interface NotificationRead {
  id: number;
  recipient: string;
  kind: string;
  title: string;
  body: string | null;
  payload: Record<string, unknown> | null;
  link_path: string | null;
  created_at: string;
  read_at: string | null;
  email_sent_at: string | null;
  source_chain_id: string | null;
  source_dispute_id: number | null;
  source_reconciliation_id: number | null;
  source_widget_id: number | null;
}
export interface NotificationSummary {
  unread_count: number;
  total_count: number;
  items: NotificationRead[];
}

// ─── Fase Config: system settings + operator period ─────────────────
export interface SystemSettingsView {
  tolerance_default_abs: number;
  tolerance_default_pct: number;
  drift_min_ratio: number;
  drift_min_lines: number;
  llm_model: string;
  llm_api_key_present: boolean;
}

export interface SystemSettingsPatch {
  actor?: string;
  tolerance_default_abs?: number;
  tolerance_default_pct?: number;
  drift_min_ratio?: number;
  drift_min_lines?: number;
  llm_model?: string;
}

export interface OperatorPeriodConfig {
  operator_3pl_id: number;
  code: string;
  name: string;
  timezone: string;
  fiscal_period_start_day: number;
  period_label: string;
}

export interface OperatorPeriodPatch {
  actor?: string;
  timezone?: string;
  fiscal_period_start_day?: number;
}

// ─── Fase B.1: acuerdos contractuales ────────────────────────────────
export interface AgreementDocumentRead {
  id: number;
  filename: string;
  content_type: string | null;
  size_bytes: number;
  role: 'contract' | 'tariffs' | 'addendum' | 'other';
  uploaded_by: string | null;
  uploaded_at: string;
  notes: string | null;
}
export interface AgreementRead {
  id: number;
  chain_id: string;
  kind: string;
  name: string | null;
  valid_from: string | null;
  valid_to: string | null;
  priority: number;
  mode: 'additive' | 'override';
  at_codes_covered: string[];
  active_version_id: number | null;
  active_version_label: string | null;
  documents_count: number;
  is_vigente_today: boolean;
  created_at: string;
}
export interface AgreementDetail {
  agreement: AgreementRead;
  documents: AgreementDocumentRead[];
}
export interface AgreementPatch {
  actor?: string;
  name?: string;
  valid_from?: string | null;
  valid_to?: string | null;
  priority?: number;
  mode?: 'additive' | 'override';
  at_codes_covered?: string[];
}

// ─── Fase B.2: cotización combinada ──────────────────────────────────
export interface QuoteRequest {
  line: Record<string, unknown>;  // shipment fields (weight_kg, cp, service…)
  when?: string;                  // ISO date; default = hoy
}
export interface QuoteAppliedAgreement {
  widget_id: number;
  name: string | null;
  mode: 'additive' | 'override';
  priority: number;
  valid_from: string | null;
  valid_to: string | null;
  version_id: number;
  version_label: string | null;
}
export interface QuoteDiscardedAgreement {
  widget_id: number;
  name: string | null;
  reason: 'out_of_validity' | 'shadowed_by_override' | 'overridden_by_higher_priority' | 'unknown';
}
export interface QuoteBreakdownLine {
  code: string;
  concept: string;
  amount: number;
  agreement_widget_id?: number;
  agreement_name?: string;
  [key: string]: unknown;
}
export interface QuoteResponse {
  total: number;
  currency: string;
  breakdown: QuoteBreakdownLine[];
  applied_agreements: QuoteAppliedAgreement[];
  discarded_agreements: QuoteDiscardedAgreement[];
  warnings: string[];
  when: string;
}

// ─── Fase B: gestión de disputas ─────────────────────────────────────
export type DisputeStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'partial' | 'closed';

export interface DisputeRead {
  id: number;
  chain_id: string;
  chain_country_name: string | null;
  chain_operator_name: string | null;
  invoice_id: number;
  invoice_number: string | null;
  invoice_period: string | null;
  reconciliation_line_id: number | null;
  reconciliation_id: number | null;
  title: string;
  description: string;
  amount_disputed: number;
  amount_resolved: number | null;
  currency: string | null;
  status: DisputeStatus | string;
  assigned_to: string | null;
  opened_at: string;
  opened_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  resolution_note: string | null;
  event_count: number;
  age_days: number;
}

export interface DisputeEvent {
  id: number;
  dispute_id: number;
  kind: 'created' | 'state_changed' | 'comment' | 'internal_note' | 'amount_proposed' | 'assigned' | string;
  actor: string | null;
  body: string | null;
  payload: Record<string, unknown> | null;
  at: string;
}

export interface DisputeDetail {
  dispute: DisputeRead;
  events: DisputeEvent[];
  context_line: ReconciliationLineRead | null;
}

export interface OperatorInvoiceTemplate {
  id: number;
  operator_3pl_id: number;
  name: string;
  file_format: string;
  fingerprint: string | null;
  mapping: Record<string, unknown>;
  sample_filename: string | null;
  created_at: string;
  created_by: string | null;
  times_used: number;
}

// ─── Fase 4.5: edición de cadena + audit ───────────────────────────
export interface ChainAuditLogEntry {
  id: number;
  chain_id: string;
  action: string;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  actor: string | null;
  details: Record<string, unknown> | null;
  at: string;
}

export interface ChainGeneralEdit {
  actor: string;
  supervisor_id?: number | null;
  yodeyma_entity_code?: string | null;
  notes?: string | null;
}

export interface ChainATConfigEdit {
  actor: string;
  subconcept_code: string;
  active: boolean;
  note?: string | null;
}

// ─── Fase 4.7: cambio de operador ──────────────────────────────────
export interface ChangeOperatorImpact {
  chain_id: string;
  current_operator_name: string;
  current_operator_id: number;
  current_carrier_names: string[];
  active_widget_version_label: string | null;
  active_widget_id: number | null;
  templates_to_block: { id: number; name: string; file_format: string; times_used: number }[];
  history_rows_to_close: number;
}

export interface ChangeOperatorBody {
  actor: string;
  new_operator_3pl_id: number;
  new_last_mile_carrier_ids: number[];
  change_reason: string;
  effective_from?: string | null;
}

export interface ChangeOperatorResult {
  chain: ChainRead;
  history_id: number;
  archived_widget_version_id: number | null;
  blocked_template_ids: number[];
  carriers_replaced: number;
}

export interface OperatorHistoryRow {
  id: number;
  chain_id: string;
  operator_3pl_id: number;
  operator_3pl_name_snapshot: string;
  last_mile_carrier_ids: number[];
  last_mile_carrier_names_snapshot: string[];
  effective_from: string;
  effective_to: string | null;
  changed_by: string | null;
  change_reason: string | null;
  archived_widget_version_id: number | null;
  blocked_template_ids: number[];
  created_at: string;
}
