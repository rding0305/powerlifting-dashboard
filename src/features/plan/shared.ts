/** Shared bits of the Plan screens (kept apart from components for fast refresh). */
import type { Block } from '../../lib/schemas';

export const field =
  'mt-1 block min-h-11 w-full rounded-md border border-iron-2 bg-surface px-3 text-body text-iron';

export const TYPE_LABEL: Record<Block['type'], string> = {
  hypertrophy: 'Hypertrophy',
  strength: 'Strength',
  peaking: 'Peaking',
  deload: 'Deload',
  pivot: 'Pivot',
  'max-test': 'Max test',
};

export const STATUS_LABEL: Record<Block['status'], string> = {
  active: 'Running',
  draft: 'Draft',
  done: 'Done',
};

export const newId = () => crypto.randomUUID();
