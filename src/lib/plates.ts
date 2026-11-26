/**
 * What goes on each side of the bar for a barbell load: the plate strip under the big load
 * readout. Greedy from the heaviest plate, which is how lifters load a bar.
 */
import type { Unit } from './commonSchemas.js';

export interface Plate {
  weight: number;
  /** Colour token, competition-plate style (kg colours; lb plates take the nearest kg colour). */
  color: 'plate-red' | 'plate-blue' | 'plate-yellow' | 'plate-green' | 'iron' | 'iron-2';
}

const KG: Plate[] = [
  { weight: 25, color: 'plate-red' },
  { weight: 20, color: 'plate-blue' },
  { weight: 15, color: 'plate-yellow' },
  { weight: 10, color: 'plate-green' },
  { weight: 5, color: 'iron' },
  { weight: 2.5, color: 'iron-2' },
  { weight: 1.25, color: 'iron-2' },
];

const LB: Plate[] = [
  { weight: 45, color: 'plate-blue' },
  { weight: 35, color: 'plate-yellow' },
  { weight: 25, color: 'plate-green' },
  { weight: 10, color: 'iron' },
  { weight: 5, color: 'iron-2' },
  { weight: 2.5, color: 'iron-2' },
  { weight: 1.25, color: 'iron-2' },
];

export const BAR: Record<Unit, number> = { kg: 20, lb: 45 };

/**
 * Plates per side for `load`, heaviest first, or null when it can't be loaded exactly
 * (below the bar, or not a multiple of the smallest pair).
 */
export function platesPerSide(load: number, unit: Unit): Plate[] | null {
  let side = (load - BAR[unit]) / 2;
  if (side < 0) return null;
  const out: Plate[] = [];
  for (const p of unit === 'kg' ? KG : LB) {
    while (side >= p.weight - 1e-9) {
      out.push(p);
      side -= p.weight;
    }
  }
  return Math.abs(side) < 1e-9 ? out : null;
}
