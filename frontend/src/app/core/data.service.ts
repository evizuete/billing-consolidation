import { Injectable } from '@angular/core';
import {
  CARRIERS, BRT_ZONES, BRT_WEIGHT_BANDS, BRT_MATRIX, BRT_SURCHARGES,
  INVOICE_PERIOD, INVOICE_LINES, PRICING_ORDERS, DISPUTE_BRT
} from './mock-data';
import { Carrier } from './models';

@Injectable({ providedIn: 'root' })
export class DataService {
  readonly carriers = CARRIERS;
  readonly brtZones = BRT_ZONES;
  readonly brtWeightBands = BRT_WEIGHT_BANDS;
  readonly brtMatrix = BRT_MATRIX;
  readonly brtSurcharges = BRT_SURCHARGES;
  readonly invoicePeriod = INVOICE_PERIOD;
  readonly invoiceLines = INVOICE_LINES;
  readonly pricingOrders = PRICING_ORDERS;
  readonly disputeBrt = DISPUTE_BRT;

  carrierById(id: string | undefined | null): Carrier {
    if (!id) return this.carriers[0];
    return this.carriers.find(c => c.id === id) ?? this.carriers[0];
  }

  byId(): Record<string, Carrier> {
    const out: Record<string, Carrier> = {};
    for (const c of this.carriers) out[c.id] = c;
    return out;
  }
}
