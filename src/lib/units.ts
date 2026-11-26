/** Weights are stored as entered with their unit; maths runs in kg; display uses the athlete's unit. */
import type { Unit, Weight } from './commonSchemas.js';

/** Exact by definition (international pound). */
export const KG_PER_LB = 0.45359237;

export function toKg(w: Weight): number {
  return w.unit === 'kg' ? w.value : w.value * KG_PER_LB;
}

export function fromKg(kg: number, unit: Unit): number {
  return unit === 'kg' ? kg : kg / KG_PER_LB;
}

/** "272.5 lb": converted to `unit` and rounded to the nearest quarter. */
export function formatWeight(w: Weight, unit: Unit): string {
  const value = Math.round(fromKg(toKg(w), unit) * 4) / 4;
  return `${String(value)} ${unit}`;
}
