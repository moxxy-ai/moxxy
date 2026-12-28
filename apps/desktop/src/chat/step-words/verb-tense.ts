import type { StepWords } from './words';

/** The verbs agents start a step with: as told while it runs, and once it is done. */
const VERBS: Readonly<Record<string, readonly [now: string, done: string]>> = {
  add: ['adding', 'added'],
  analyze: ['analyzing', 'analyzed'],
  apply: ['applying', 'applied'],
  build: ['building', 'built'],
  capture: ['capturing', 'captured'],
  check: ['checking', 'checked'],
  clean: ['cleaning', 'cleaned'],
  clone: ['cloning', 'cloned'],
  close: ['closing', 'closed'],
  commit: ['committing', 'committed'],
  compare: ['comparing', 'compared'],
  compile: ['compiling', 'compiled'],
  confirm: ['confirming', 'confirmed'],
  convert: ['converting', 'converted'],
  copy: ['copying', 'copied'],
  count: ['counting', 'counted'],
  create: ['creating', 'created'],
  delete: ['deleting', 'deleted'],
  display: ['showing', 'showed'],
  download: ['downloading', 'downloaded'],
  edit: ['editing', 'edited'],
  execute: ['running', 'ran'],
  explore: ['exploring', 'explored'],
  extract: ['extracting', 'extracted'],
  fetch: ['fetching', 'fetched'],
  fill: ['filling', 'filled'],
  find: ['finding', 'found'],
  fix: ['fixing', 'fixed'],
  format: ['formatting', 'formatted'],
  generate: ['generating', 'generated'],
  get: ['getting', 'got'],
  inspect: ['inspecting', 'inspected'],
  install: ['installing', 'installed'],
  kill: ['stopping', 'stopped'],
  launch: ['launching', 'launched'],
  list: ['listing', 'listed'],
  load: ['loading', 'loaded'],
  locate: ['locating', 'located'],
  look: ['looking', 'looked'],
  make: ['making', 'made'],
  manage: ['managing', 'managed'],
  measure: ['measuring', 'measured'],
  move: ['moving', 'moved'],
  open: ['opening', 'opened'],
  prepare: ['preparing', 'prepared'],
  print: ['printing', 'printed'],
  push: ['pushing', 'pushed'],
  query: ['querying', 'queried'],
  read: ['reading', 'read'],
  rebuild: ['rebuilding', 'rebuilt'],
  remove: ['removing', 'removed'],
  rename: ['renaming', 'renamed'],
  render: ['rendering', 'rendered'],
  replace: ['replacing', 'replaced'],
  rerun: ['rerunning', 'reran'],
  resolve: ['resolving', 'resolved'],
  restart: ['restarting', 'restarted'],
  review: ['reviewing', 'reviewed'],
  run: ['running', 'ran'],
  save: ['saving', 'saved'],
  scan: ['scanning', 'scanned'],
  search: ['searching', 'searched'],
  select: ['selecting', 'selected'],
  send: ['sending', 'sent'],
  set: ['setting', 'set'],
  show: ['showing', 'showed'],
  start: ['starting', 'started'],
  stop: ['stopping', 'stopped'],
  summarize: ['summarizing', 'summarized'],
  switch: ['switching', 'switched'],
  test: ['testing', 'tested'],
  type: ['typing', 'typed'],
  typecheck: ['checking the types of', 'checked the types of'],
  update: ['updating', 'updated'],
  use: ['using', 'used'],
  validate: ['validating', 'validated'],
  verify: ['verifying', 'verified'],
  view: ['viewing', 'viewed'],
  wait: ['waiting', 'waited'],
  watch: ['watching', 'watched'],
  write: ['writing', 'wrote'],
};

/** Verbs that name a thing just as often: "source and test files". */
const ALSO_THINGS = new Set(['build', 'commit', 'display', 'format', 'look', 'query', 'search', 'set', 'test', 'type', 'typecheck', 'use', 'view', 'watch']);

const BY_WORD = new Map(Object.values(VERBS).map((pair) => [pair[0], pair] as const));
for (const [verb, pair] of Object.entries(VERBS)) BY_WORD.set(verb, pair);

const verb = (word: string | undefined) => BY_WORD.get(word?.toLowerCase() ?? '');
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "Run the tests" while it runs and once it is done, or nothing when its words do not start with a verb known here. */
export function tensed(phrase: string): StepWords | null {
  const [first, ...rest] = phrase.split(' ');
  const pair = verb(first);
  if (!pair) return null;
  const second = rest[0] === 'and' ? verb(rest[1]) : undefined;
  // A verb further on would stay in the wrong tense: such a phrase is left to its author's words.
  const later = (second ? rest.slice(2) : rest).some((word, at, all) => {
    const next = all[at + 1] ?? '';
    return /^(?:and|then)$/.test(word) && verb(next) !== undefined && !ALSO_THINGS.has(next);
  });
  if (later) return null;
  const tail = (tense: 0 | 1): string[] => (second ? ['and', second[tense], ...rest.slice(2)] : rest);
  return {
    now: [capital(pair[0]), ...tail(0)].join(' '),
    done: [capital(pair[1]), ...tail(1)].join(' '),
  };
}
