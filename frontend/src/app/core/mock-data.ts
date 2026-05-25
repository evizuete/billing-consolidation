// Mock data for the Facturas de Transportistas app.
// Direct TypeScript port of the original data.js — values unchanged.

import {
  Carrier,
  WeightBand,
  Surcharge,
  InvoicePeriod,
  InvoiceLine,
  PricingOrder,
  DisputeRecord
} from './models';

export const CARRIERS: Carrier[] = [
  { id: 'brt',      name: 'BRT',              country: 'IT', color: '#E30613', tag: 'BRT', service: 'Paquetería', sftp: false, api: true,  email: false, contract: 'vigente', contractEnd: '2026-12-31', tariff: 'v2026.1', spend: 184320, orders: 4720, dispute: 'open',  delta: 4.8,  pending: 1 },
  { id: 'seur',     name: 'SEUR',             country: 'ES', color: '#005EB8', tag: 'SE',  service: 'Paquetería', sftp: true,  api: true,  email: false, contract: 'vigente', contractEnd: '2027-03-31', tariff: 'v2026.1', spend: 162050, orders: 4180, dispute: 'none',  delta: 0.6,  pending: 0 },
  { id: 'gls',      name: 'GLS',              country: 'ES', color: '#FFD100', textDark: true, tag: 'GLS', service: 'Paquetería', sftp: true, api: true, email: true, contract: 'vigente', contractEnd: '2026-09-30', tariff: 'v2026.1', spend: 138700, orders: 3640, dispute: 'review', delta: 1.4, pending: 0 },
  { id: 'dhl',      name: 'DHL Parcel',       country: 'DE', color: '#FFCC00', textDark: true, tag: 'DHL', service: 'Paquetería', sftp: false, api: true,  email: false, contract: 'vigente', contractEnd: '2027-01-15', tariff: 'v2026.1', spend: 121480, orders: 2840, dispute: 'none', delta: -0.3, pending: 0 },
  { id: 'mrw',      name: 'MRW',              country: 'ES', color: '#E10E2C', tag: 'MRW', service: 'Paquetería', sftp: true, api: false, email: true, contract: 'vigente', contractEnd: '2026-06-30', tariff: 'v2025.4', spend: 76420, orders: 1920, dispute: 'none', delta: 0.2, pending: 0 },
  { id: 'cex',      name: 'Correos Express',  country: 'ES', color: '#FBBA00', textDark: true, tag: 'CEX', service: 'Paquetería', sftp: true, api: true, email: false, contract: 'vigente', contractEnd: '2027-06-30', tariff: 'v2026.1', spend: 64210, orders: 1740, dispute: 'open', delta: 7.2, pending: 1 },
  { id: 'tipsa',    name: 'TIPSA',            country: 'ES', color: '#0091CD', tag: 'TIP', service: 'Paquetería', sftp: false, api: false, email: true, contract: 'vigente', contractEnd: '2026-08-31', tariff: 'v2025.4', spend: 52890, orders: 1410, dispute: 'none', delta: 1.0, pending: 0 },
  { id: 'nacex',    name: 'Nacex',            country: 'ES', color: '#005CA9', tag: 'NCX', service: 'Paquetería', sftp: true, api: true, email: false, contract: 'vigente', contractEnd: '2027-02-28', tariff: 'v2026.1', spend: 48360, orders: 1260, dispute: 'none', delta: -0.8, pending: 0 },
  { id: 'ups',      name: 'UPS',              country: 'US', color: '#351C15', tag: 'UPS', service: 'Express',    sftp: false, api: true, email: false, contract: 'vigente', contractEnd: '2026-11-30', tariff: 'v2026.1', spend: 41020, orders: 690, dispute: 'review', delta: 3.1, pending: 0 },
  { id: 'fedex',    name: 'FedEx',            country: 'US', color: '#4D148C', tag: 'FX',  service: 'Express',    sftp: false, api: true, email: false, contract: 'vigente', contractEnd: '2026-12-31', tariff: 'v2026.1', spend: 38740, orders: 580, dispute: 'none', delta: 0.4, pending: 0 },
  { id: 'envialia', name: 'Envialia',         country: 'ES', color: '#5B8B3E', tag: 'EVA', service: 'Paquetería', sftp: true, api: false, email: true, contract: 'renegociar', contractEnd: '2026-05-31', tariff: 'v2025.4', spend: 28560, orders: 980, dispute: 'open', delta: 12.4, pending: 2 },
  { id: 'palibex',  name: 'Palibex',          country: 'ES', color: '#0A3D62', tag: 'PBX', service: 'Palet',      sftp: true, api: true, email: false, contract: 'vigente', contractEnd: '2026-10-31', tariff: 'v2026.1', spend: 24180, orders: 320, dispute: 'none', delta: -1.2, pending: 0 },
  { id: 'dsv',      name: 'DSV Road',         country: 'DK', color: '#005496', tag: 'DSV', service: 'Carga',      sftp: false, api: false, email: true, contract: 'vigente', contractEnd: '2027-04-30', tariff: 'v2026.1', spend: 21450, orders: 92, dispute: 'none', delta: 0.0, pending: 0 },
  { id: 'schenker', name: 'DB Schenker',      country: 'DE', color: '#76B900', textDark: true, tag: 'SCH', service: 'Carga', sftp: false, api: false, email: true, contract: 'vigente', contractEnd: '2027-06-30', tariff: 'v2026.1', spend: 18920, orders: 78, dispute: 'none', delta: 0.7, pending: 0 },
  { id: 'kn',       name: 'Kuehne+Nagel',     country: 'CH', color: '#005A9C', tag: 'K+N', service: 'Carga',      sftp: false, api: true, email: false, contract: 'vigente', contractEnd: '2027-12-31', tariff: 'v2026.1', spend: 16380, orders: 64, dispute: 'none', delta: -0.5, pending: 0 },
  { id: 'tourline', name: 'Tourline',         country: 'ES', color: '#F26522', tag: 'TLN', service: 'Paquetería', sftp: false, api: false, email: true, contract: 'vencido',  contractEnd: '2026-03-31', tariff: 'v2025.4', spend: 12640, orders: 540, dispute: 'review', delta: 5.8, pending: 1 },
  { id: 'geodis',   name: 'Geodis',           country: 'FR', color: '#003F8F', tag: 'GEO', service: 'Carga',      sftp: false, api: false, email: true, contract: 'vigente', contractEnd: '2027-08-31', tariff: 'v2026.1', spend: 11280, orders: 56, dispute: 'none', delta: 0.3, pending: 0 },
  { id: 'chrono',   name: 'Chronopost',       country: 'FR', color: '#FFCC00', textDark: true, tag: 'CHR', service: 'Express', sftp: true, api: true, email: false, contract: 'vigente', contractEnd: '2026-12-31', tariff: 'v2026.1', spend: 9840, orders: 280, dispute: 'none', delta: -0.1, pending: 0 }
];

export const BRT_ZONES = ['IT-Norte', 'IT-Centro', 'IT-Sur', 'IT-Islas'];

export const BRT_WEIGHT_BANDS: WeightBand[] = [
  { label: '0–1 kg', min: 0, max: 1 },
  { label: '1–3 kg', min: 1, max: 3 },
  { label: '3–5 kg', min: 3, max: 5 },
  { label: '5–10 kg', min: 5, max: 10 },
  { label: '10–20 kg', min: 10, max: 20 },
  { label: '20–30 kg', min: 20, max: 30 },
  { label: '30+ kg', min: 30, max: 999, perKg: 0.42 }
];

export const BRT_MATRIX: Record<string, (number | string)[]> = {
  'IT-Norte':  [3.40, 3.85, 4.20, 4.95, 6.20, 8.60, '+0.42/kg'],
  'IT-Centro': [3.85, 4.30, 4.75, 5.55, 7.10, 9.85, '+0.48/kg'],
  'IT-Sur':    [4.30, 4.95, 5.55, 6.40, 8.20, 11.40, '+0.55/kg'],
  'IT-Islas':  [5.15, 5.95, 6.75, 7.80, 10.40, 14.20, '+0.74/kg']
};

export const BRT_SURCHARGES: Surcharge[] = [
  { id: 'fuel', name: 'Recargo combustible', value: '8,4%', desc: 'Indexado mensual sobre Brent', period: 'Mar 2026' },
  { id: 'remote', name: 'Zonas remotas', value: '+ 4,80 €', desc: 'Aplica a CAP listados en anexo III' },
  { id: 'oversize', name: 'Bulto sobredimensionado', value: '+ 6,20 €', desc: '> 100 cm en cualquier dimensión' },
  { id: 'insurance', name: 'Seguro valor', value: '0,35 %', desc: 'Sobre valor declarado, mínimo 2,40 €' }
];

export const INVOICE_PERIOD: InvoicePeriod = {
  id: 'F-BRT-2026-03',
  carrier: 'brt',
  periodLabel: 'Marzo 2026',
  periodStart: '2026-03-01',
  periodEnd: '2026-03-31',
  invoiceNumber: 'IT-BRT 2604/26',
  invoiceDate: '2026-04-04',
  received: '2026-04-08',
  estimatedTotal: 18420.65,
  invoicedTotal: 19302.18,
  deltaAbs: 881.53,
  deltaPct: 4.78,
  orders: 482,
  flagged: 17,
  threshold: { pct: 2.0, abs: 250 },
  purchaseOrder: 'CP-2026-00417',
  status: 'discrepancia'
};

export const INVOICE_LINES: InvoiceLine[] = [
  { ref: 'IT24-0044812', date: '03/03', dest: 'Milano',  cp: '20121', zone: 'IT-Norte',  weight: 2.4,  service: 'Standard', est: 4.30,  fact: 4.30,  delta: 0.00,  status: 'ok' },
  { ref: 'IT24-0044857', date: '03/03', dest: 'Bologna', cp: '40100', zone: 'IT-Centro', weight: 1.1,  service: 'Standard', est: 4.30,  fact: 4.30,  delta: 0.00,  status: 'ok' },
  { ref: 'IT24-0044901', date: '04/03', dest: 'Roma',    cp: '00100', zone: 'IT-Centro', weight: 6.8,  service: 'Standard', est: 5.55,  fact: 5.55,  delta: 0.00,  status: 'ok' },
  { ref: 'IT24-0045017', date: '05/03', dest: 'Napoli',  cp: '80100', zone: 'IT-Sur',    weight: 3.2,  service: 'Standard', est: 5.55,  fact: 6.40,  delta: 0.85,  status: 'warn', reason: 'Tramo de peso facturado: 5–10 kg' },
  { ref: 'IT24-0045129', date: '05/03', dest: 'Palermo', cp: '90100', zone: 'IT-Islas',  weight: 4.1,  service: 'Standard', est: 7.80,  fact: 12.60, delta: 4.80,  status: 'err',  reason: 'Recargo zona remota no contractual' },
  { ref: 'IT24-0045203', date: '06/03', dest: 'Torino',  cp: '10100', zone: 'IT-Norte',  weight: 14.2, service: 'Standard', est: 6.20,  fact: 6.20,  delta: 0.00,  status: 'ok' },
  { ref: 'IT24-0045274', date: '07/03', dest: 'Catania', cp: '95100', zone: 'IT-Islas',  weight: 0.6,  service: 'Standard', est: 5.15,  fact: 9.95,  delta: 4.80,  status: 'err',  reason: 'Recargo zona remota no contractual' },
  { ref: 'IT24-0045311', date: '08/03', dest: 'Firenze', cp: '50100', zone: 'IT-Centro', weight: 1.9,  service: 'Standard', est: 4.30,  fact: 4.30,  delta: 0.00,  status: 'ok' },
  { ref: 'IT24-0045408', date: '09/03', dest: 'Bari',    cp: '70100', zone: 'IT-Sur',    weight: 8.3,  service: 'Standard', est: 6.40,  fact: 6.40,  delta: 0.00,  status: 'ok' },
  { ref: 'IT24-0045502', date: '10/03', dest: 'Venezia', cp: '30100', zone: 'IT-Norte',  weight: 22.4, service: 'Standard', est: 8.60,  fact: 8.60,  delta: 0.00,  status: 'ok' },
  { ref: 'IT24-0045671', date: '11/03', dest: 'Cagliari',cp: '09100', zone: 'IT-Islas',  weight: 2.8,  service: 'Standard', est: 5.95,  fact: 10.75, delta: 4.80,  status: 'err',  reason: 'Recargo zona remota no contractual' },
  { ref: 'IT24-0045784', date: '12/03', dest: 'Genova',  cp: '16100', zone: 'IT-Norte',  weight: 5.4,  service: 'Standard', est: 6.20,  fact: 6.85,  delta: 0.65,  status: 'warn', reason: 'Suplemento sobredimensión no documentado' }
];

export const PRICING_ORDERS: PricingOrder[] = [
  { id: 'WMS-90041', carrier: 'brt', dest: 'Roma',    cp: '00100', zone: 'IT-Centro', weight: 3.4, dim: '32×24×18', service: 'Standard', value: 89.50, computed: 5.55 },
  { id: 'WMS-90042', carrier: 'brt', dest: 'Milano',  cp: '20121', zone: 'IT-Norte',  weight: 1.6, dim: '20×15×10', service: 'Standard', value: 42.00, computed: 3.85 },
  { id: 'WMS-90043', carrier: 'brt', dest: 'Napoli',  cp: '80100', zone: 'IT-Sur',    weight: 7.8, dim: '40×30×25', service: 'Standard', value: 142.00, computed: 6.40 },
  { id: 'WMS-90044', carrier: 'brt', dest: 'Palermo', cp: '90100', zone: 'IT-Islas',  weight: 2.1, dim: '28×22×16', service: 'Standard', value: 64.00, computed: 5.95 },
  { id: 'WMS-90045', carrier: 'brt', dest: 'Bologna', cp: '40100', zone: 'IT-Centro', weight: 4.7, dim: '35×26×20', service: 'Standard', value: 98.00, computed: 5.55 },
  { id: 'WMS-90046', carrier: 'brt', dest: 'Bari',    cp: '70100', zone: 'IT-Sur',    weight: 9.1, dim: '38×32×24', service: 'Standard', value: 124.00, computed: 6.40 },
  { id: 'WMS-90047', carrier: 'brt', dest: 'Torino',  cp: '10100', zone: 'IT-Norte',  weight: 12.4, dim: '45×35×28', service: 'Standard', value: 188.00, computed: 6.20 },
  { id: 'WMS-90048', carrier: 'brt', dest: 'Catania', cp: '95100', zone: 'IT-Islas',  weight: 1.8, dim: '24×18×12', service: 'Standard', value: 38.00, computed: 5.95 }
];

export const DISPUTE_BRT: DisputeRecord = {
  id: 'DISP-2026-03-BRT',
  title: 'Disputa sobre factura IT-BRT 2604/26',
  carrier: 'brt',
  invoice: 'IT-BRT 2604/26',
  status: 'borrador',
  amount: 595.20,
  rootCause: 'Aplicación incorrecta de recargo "zona remota" en CAP Islas',
  affectedLines: 12,
  createdBy: 'C. Romero',
  createdAt: '2026-04-09',
  approval: { needs: 'M. Esteban (Op. Manager)', state: 'pendiente' }
};

export const MONTHS_SHORT = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
export const MONTHS_LONG  = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
