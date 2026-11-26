import { describe, expect, it } from 'vitest';
import { platesPerSide } from './plates.js';

const weights = (load: number, unit: 'lb' | 'kg') =>
  platesPerSide(load, unit)?.map((p) => p.weight) ?? null;

describe('platesPerSide', () => {
  it('loads lb from the heaviest plate', () => {
    expect(weights(315, 'lb')).toEqual([45, 45, 45]);
    expect(weights(272.5, 'lb')).toEqual([45, 45, 10, 10, 2.5, 1.25]);
    expect(weights(45, 'lb')).toEqual([]);
  });

  it('loads kg with competition plates', () => {
    expect(weights(180, 'kg')).toEqual([25, 25, 25, 5]);
    expect(weights(102.5, 'kg')).toEqual([25, 15, 1.25]);
  });

  it('gives competition colours in kg', () => {
    expect(platesPerSide(100, 'kg')?.map((p) => p.color)).toEqual(['plate-red', 'plate-yellow']);
    expect(platesPerSide(60, 'kg')?.map((p) => p.color)).toEqual(['plate-blue']);
  });

  it('refuses loads below the bar or that the plates cannot make', () => {
    expect(weights(40, 'lb')).toBeNull();
    expect(weights(46, 'lb')).toBeNull(); // 0.5 lb a side: no such plate
  });
});
