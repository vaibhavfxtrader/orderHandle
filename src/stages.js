// The five production stages, in order. An order's `stage` column is the
// number of ticks completed, so stage 0 means "nothing yet" and 5 means done.
export const STAGES = [
  { key: 'written', label: 'Order written' },
  { key: 'raw', label: 'Raw cutting' },
  { key: 'mm', label: 'MM done' },
  { key: 'machine', label: 'On machine' },
  { key: 'girdle', label: 'Gone for girdle' },
  { key: 'ready', label: 'Stone ready' },
];

export const STAGE_COUNT = STAGES.length;
