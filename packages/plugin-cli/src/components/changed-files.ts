/** What a call is about to change. */
export interface FileChange {
  readonly verb: 'write' | 'edit' | 'change';
  readonly files: ReadonlyArray<string>;
  /** The inputs that make up the same request. */
  readonly inputKeys: ReadonlyArray<string>;
}

/** The tools that change one file, with the input that names it. */
const ONE_FILE: ReadonlyMap<string, { readonly verb: FileChange['verb']; readonly key: string }> = new Map([
  ['Write', { verb: 'write', key: 'file_path' }],
  ['Edit', { verb: 'edit', key: 'file_path' }],
  ['MultiEdit', { verb: 'edit', key: 'file_path' }],
  ['NotebookEdit', { verb: 'edit', key: 'notebook_path' }],
]);

/** The lines of a patch that name a file, its new place included. */
const PATCH_FILE = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm;

/** The files a call names to change, or null when it names none. */
export function fileChangeOf(name: string, input: Record<string, unknown>): FileChange | null {
  const one = ONE_FILE.get(name);
  if (one) {
    const files = texts(input[one.key]);
    return files.length > 0 ? { verb: one.verb, files, inputKeys: [one.key] } : null;
  }
  if (name !== 'apply_patch') return null;
  const files = patchedFiles(input);
  return files.length > 0 ? { verb: 'change', files, inputKeys: Object.keys(input).sort() } : null;
}

/** An agent sends a patch as a list of changes, as its text, or asks about one of its files (`filepath`). */
function patchedFiles(input: Record<string, unknown>): string[] {
  const listed = Array.isArray(input.changes) ? (input.changes as ReadonlyArray<Record<string, unknown> | null>) : [];
  const written = typeof input.patchText === 'string' ? [...input.patchText.matchAll(PATCH_FILE)] : [];
  const named = [...listed.flatMap((change) => [change?.path, change?.move_path]), ...written.map((line) => line[1]?.trim()), input.filepath];
  return [...new Set(texts(...named))];
}

function texts(...values: unknown[]): string[] {
  return values.filter((value): value is string => typeof value === 'string' && value !== '');
}
