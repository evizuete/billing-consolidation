// Domain models for the Yodeyma carrier-invoice app.
// Mirror of the original data.js shape, expressed in TypeScript.

export type CarrierService = 'Paquetería' | 'Palet' | 'Carga' | 'Express';
export type ContractStatus = 'vigente' | 'renegociar' | 'vencido';
export type DisputeStatus = 'open' | 'review' | 'none';

export interface Carrier {
  id: string;
  name: string;
  country: string;
  color: string;
  textDark?: boolean;
  tag: string;
  service: CarrierService;
  sftp: boolean;
  api: boolean;
  email: boolean;
  contract: ContractStatus;
  contractEnd: string;
  tariff: string;
  spend: number;
  orders: number;
  dispute: DisputeStatus;
  delta: number;
  pending: number;
}

export interface WeightBand {
  label: string;
  min: number;
  max: number;
  perKg?: number;
}

export interface Surcharge {
  id: string;
  name: string;
  value: string;
  desc: string;
  period?: string;
}

export interface InvoicePeriod {
  id: string;
  carrier: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  invoiceNumber: string;
  invoiceDate: string;
  received: string;
  estimatedTotal: number;
  invoicedTotal: number;
  deltaAbs: number;
  deltaPct: number;
  orders: number;
  flagged: number;
  threshold: { pct: number; abs: number };
  purchaseOrder: string;
  status: string;
}

export type LineStatus = 'ok' | 'warn' | 'err';

export interface InvoiceLine {
  ref: string;
  date: string;
  dest: string;
  cp: string;
  zone: string;
  weight: number;
  service: string;
  est: number;
  fact: number;
  delta: number;
  status: LineStatus;
  reason?: string;
}

export interface PricingOrder {
  id: string;
  carrier: string;
  dest: string;
  cp: string;
  zone: string;
  weight: number;
  dim: string;
  service: string;
  value: number;
  computed: number;
}

export interface DisputeRecord {
  id: string;
  title: string;
  carrier: string;
  invoice: string;
  status: string;
  amount: number;
  rootCause: string;
  affectedLines: number;
  createdBy: string;
  createdAt: string;
  approval: { needs: string; state: string };
}

export type SemaforoStyle = 'dot' | 'chip' | 'arrow' | 'bar';
export type DensityStyle = 'compact' | 'comfy' | 'cozy';

export interface Tweaks {
  semaforo: SemaforoStyle;
  density: DensityStyle;
}

export interface Period {
  month: number; // 0–11
  year: number;
}

export interface PendingItem {
  icon: string;
  title: string;
  sub: string;
  amount?: string;
  urgency: 'urgent' | 'soon' | 'info';
  href: string;
}
