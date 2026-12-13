// The five production stages, in order. An order's `stage` column is the
// number of ticks completed, so stage 0 means "nothing yet" and 5 means done.
export const STAGES = [
  { key: 'written', label: 'Order written' },
  { key: 'cutting', label: 'Cutting' },
  { key: 'mm', label: 'MM' },
  { key: 'israil', label: 'Israil' },
  { key: 'girdle', label: 'Gridle' },
  { key: 'ready', label: 'Ready' },
];

export const STAGE_COUNT = STAGES.length;
