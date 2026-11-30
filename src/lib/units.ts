/**
 * Weights are stored as entered with their unit; maths runs in kg. An entered load (a plan line or
 * a logged set) shows in the unit it was entered in, since some machines read only kg or only lb;
 * derived numbers (estimates, maxes, charts) show in the athlete's unit.
 */
import type { Unit, Weight } from './commonSchemas.js';

/** Exact by definition (international pound). */
export const KG_PER_LB = 0.45359237;

export function toKg(w: Weight): number {
  return w.unit === 'kg' ? w.value : w.value * KG_PER_LB;
}

export function fromKg(kg: number, unit: Unit): number {
  return unit === 'kg' ? kg : kg / KG_PER_LB;
}

/** "272.5 lb": converted to `unit` and rounded to the nearest quarter. For derived numbers only. */
export function formatWeight(w: Weight, unit: Unit): string {
  const value = Math.round(fromKg(toKg(w), unit) * 4) / 4;
  return `${String(value)} ${unit}`;
}

/** "415" in the athlete's unit, "64 kg" in the other: a load as it was entered, not converted. */
export function enteredText(w: Weight, athleteUnit: Unit): string {
  return w.unit === athleteUnit ? String(w.value) : `${String(w.value)} ${w.unit}`;
}
