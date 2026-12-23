import { describe, expect, it } from 'vitest';
import { shellWords } from './shell-words';

const now = (command: string): string => shellWords(command).now;
const done = (command: string): string => shellWords(command).done;

describe('a shell command in words', () => {
  it.each([
    ['pnpm test', 'Running the tests', 'Ran the tests'],
    ['pnpm --filter @acme/test-kit exec vitest run src/a.test.ts', 'Running the tests', 'Ran the tests'],
    ['npx vitest run && echo ok', 'Running the tests', 'Ran the tests'],
    ['cargo test --all', 'Running the tests', 'Ran the tests'],
    ['python3 -m pytest -q', 'Running the tests', 'Ran the tests'],
    ['npx turbo run build --filter=@acme/cli', 'Building the project', 'Built the project'],
    ['npx tsc --noEmit -p .', 'Checking the types', 'Checked the types'],
    ['pnpm lint', 'Checking the code style', 'Checked the code style'],
    ['npm install left-pad', 'Installing packages', 'Installed packages'],
    ['git status --short', 'Checking what changed', 'Checked what changed'],
    ['git -C /private/repo --no-pager diff --stat', 'Checking what changed', 'Checked what changed'],
    ['git log --oneline -5', 'Looking at the git history', 'Looked at the git history'],
    ['git rev-parse HEAD', 'Checking the repository', 'Checked the repository'],
    ['git stash list', 'Working in git', 'Worked in git'],
    ['git commit -m "secret plan"', 'Committing the changes', 'Committed the changes'],
    ['git push origin main', 'Pushing the commits', 'Pushed the commits'],
    ['ls -la src', 'Looking through the folders', 'Looked through the folders'],
    ['mkdir -p a/b', 'Making a folder', 'Made a folder'],
    ['rm -rf dist', 'Removing files', 'Removed files'],
    ['screencapture -x /tmp/a.png', 'Taking a screenshot', 'Took a screenshot'],
    ['ffmpeg -i a.mov b.mp4', 'Working with media files', 'Worked with media files'],
    ['sleep 30', 'Waiting a moment', 'Waited a moment'],
  ])('%s', (command, running, finished) => {
    expect(now(command)).toBe(running);
    expect(done(command)).toBe(finished);
  });

  it('names the file read, by its name only', () => {
    expect(now("sed -n '1,200p' packages/core/src/store.ts")).toBe('Reading store.ts');
    expect(done('cat /private/folder/notes.md | head -20')).toBe('Read notes.md');
    expect(now('tail -n 40 build.log')).toBe('Reading build.log');
    expect(now('cat -n src/a.ts')).toBe('Reading a.ts');
    expect(shellWords('cat a.ts b.ts').group).toMatchObject({ targets: ['a.ts', 'b.ts'] });
  });

  it('names what is searched for when a person can read it', () => {
    expect(now('rg -n "useChat" packages apps')).toBe('Searching for “useChat”');
    expect(now("grep -rnE 'store|state' src")).toBe('Searching for “store”');
    expect(done('git grep -n openPanel')).toBe('Searched for “openPanel”');
    expect(now("rg '^\\s*(foo|bar)[a-z]+' src")).toBe('Searching the files');
    expect(now('find . -name "*.ts" -not -path "*/dist/*"')).toBe('Looking for .ts files');
  });

  it('tells a changed file from a read one', () => {
    expect(now("sed -i '' 's/a/b/' src/config.ts")).toBe('Editing config.ts');
    expect(now("cat > src/new.ts <<'EOF'\nnpm test\nrm -rf x\nEOF")).toBe('Writing new.ts');
  });

  it('picks the step that matters from a chain, and skips the shell’s own words', () => {
    expect(now('cd /private/app && git status && pnpm test 2>&1 | tail -20')).toBe('Running the tests');
    expect(now('export CI=1; set -e; FOO=bar timeout 60 pnpm build')).toBe('Building the project');
    expect(now('for f in a b; do cat "$f"; done')).toBe('Reading files');
    expect(now('v=$(git rev-parse HEAD); echo "$v"')).toBe('Checking the repository');
    expect(now('ip=$("$t" ip machine); rm -f old.log')).toBe('Removing files');
    expect(now('ps aux | grep electron')).toBe('Checking what is running');
    expect(now('test -f package.json && cat package.json')).toBe('Reading package.json');
    expect(now('rg "pnpm test && npm run build" docs')).not.toMatch(/tests|Building/);
  });

  it('names the task of a tool that runs many', () => {
    expect(now('npx --yes electron-vite preview')).toBe('Running npx electron-vite');
    expect(now('pnpm --filter @acme/app run verify:packaged')).toBe('Running pnpm verify:packaged');
    expect(now('npm view left-pad version')).toBe('Running npm view');
    expect(now('make')).toBe('Running make');
  });

  it('names a script file, and nothing of an inline one', () => {
    expect(now('node scripts/check-deps.mjs --token abc')).toBe('Running check-deps.mjs');
    expect(done("python3 - <<'PY'\nprint('secret')\nPY")).toBe('Ran a short script');
    expect(now('node -e "console.log(process.env.KEY)"')).toBe('Running a short script');
    expect(now('/usr/bin/sysctl -n hw.ncpu')).toBe('Running sysctl');
  });

  it('reads a command wrapped in another shell', () => {
    expect(now(`/bin/zsh -lc "cd /private && rg -n 'useChat' src"`)).toBe('Searching for “useChat”');
    expect(now(`/bin/zsh -lc 'git status --short'`)).toBe('Checking what changed');
    expect(now(`bash -c "sed -n \\"1,5p\\" src/a.ts"`)).toBe('Reading a.ts');
    expect(now(`/bin/zsh -lc 'rg '"'"'open panel'"'"' src'`)).toBe('Searching for “open panel”');
    expect(now(`/bin/zsh -lc "cat > src/new.ts <<'EOF'\nit's \\"fine\\"\nEOF"`)).toBe('Writing new.ts');
    expect(now(`/bin/zsh -lc "python3 - <<'PY'\nprint(1)\nPY\npnpm test"`)).toBe('Running a short script');
    expect(now(`env -i HOME=/private zsh -lc 'pnpm test'`)).toBe('Running the tests');
  });

  it('never repeats a command’s own text where a name should be', () => {
    expect(now(`osascript -e 'tell application "Notes" to quit'`)).toBe('Running a short script');
    expect(now(`zsh -i 'tell application "Notes"'`)).toBe('Running a short script');
    expect(now(`"$BIN/tool" --key abc`)).toBe('Running tool');
  });

  it('names only the host of a request', () => {
    expect(now('curl -sS -H "Authorization: Bearer abc" https://user:pass@api.example.com/v1?key=abc')).toBe('Contacting api.example.com');
    expect(done('curl http://localhost:3000/health')).toBe('Contacted localhost');
  });

  it('has words for a command it cannot read', () => {
    expect(now('')).toBe('Running a command');
    expect(done('$(cat run.txt)')).toBe('Ran a command');
  });
});
