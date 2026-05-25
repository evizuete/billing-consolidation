// Number / currency helpers — port of the original common.jsx helpers.

export function money(v: number | null | undefined, dec = 2): string {
  if (v == null) return '—';
  const sign = v < 0 ? '−' : '';
  const a = Math.abs(v);
  return sign + a.toLocaleString('es-ES', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec
  }) + ' €';
}

export function pctStr(v: number | null | undefined, dec = 1): string {
  if (v == null) return '—';
  const sign = v > 0 ? '+' : '';
  return sign + v.toFixed(dec).replace('.', ',') + ' %';
}

export function spanishNumber(v: number): string {
  return v.toLocaleString('es-ES');
}
