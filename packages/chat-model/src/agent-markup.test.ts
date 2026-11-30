import { describe, expect, it } from 'vitest';
import { agentMarkupAsMarkdown, agentMarkupAsSpeech, agentMarkupAsText } from './agent-markup.js';

const XLSX = '/Users/me/Documents/praktyki 2026/Praktyki zawodowe - listopad 2026.xlsx';

describe('Codex file citations as links', () => {
  it('turns a citation of its own into a link named after the file', () => {
    expect(agentMarkupAsMarkdown(`Gotowe.\n\n:codex-file-citation{path="${XLSX}" artifact_kind="workbook" purpose="output"}`)).toBe(
      'Gotowe.\n\n[Praktyki zawodowe - listopad 2026.xlsx](</Users/me/Documents/praktyki 2026/Praktyki zawodowe - listopad 2026.xlsx>)',
    );
  });

  it('turns a citation inside a sentence into a link and keeps the sentence', () => {
    expect(agentMarkupAsMarkdown('The review of :codex-file-citation{path="/a/review.pdf" purpose="source"} is due Friday.')).toBe(
      'The review of [review.pdf](</a/review.pdf>) is due Friday.',
    );
  });

  it('reads the attributes in any order, unquoted values and other attributes too', () => {
    expect(agentMarkupAsMarkdown(':codex-file-citation{purpose=output sheet="Q1 = Actual" range="A1:D8" path=/tmp/a.xlsx}')).toBe(
      '[a.xlsx](</tmp/a.xlsx>)',
    );
  });

  it('accepts the two-colon form', () => {
    expect(agentMarkupAsMarkdown('::codex-file-citation{path="/tmp/a.md"}')).toBe('[a.md](</tmp/a.md>)');
  });

  it('keeps the characters Markdown would read in a path and a name', () => {
    expect(agentMarkupAsMarkdown(':codex-file-citation{path="/tmp/a*b_[c] 100%&amp;<x>.md"}')).toBe(
      '[a\\*b\\_\\[c\\] 100%\\&amp;\\<x\\>.md](</tmp/a*b_[c] 100%25%26amp;%3Cx%3E.md>)',
    );
  });

  it('reads an escaped quote inside a quoted value', () => {
    expect(agentMarkupAsMarkdown(':codex-file-citation{path="/tmp/a\\"b.md" label="x \\"y\\""}')).toBe('[a"b.md](</tmp/a"b.md>)');
  });

  it('opens a Windows path and a file URL as a path on this machine', () => {
    expect(agentMarkupAsMarkdown(':codex-file-citation{path="C:\\Users\\me\\.codex\\report.xlsx"}')).toBe(
      '[report.xlsx](<C:/Users/me/.codex/report.xlsx>)',
    );
    expect(agentMarkupAsMarkdown(':codex-file-citation{path="file:///Users/me/a%20b.md"}')).toBe('[a b.md](</Users/me/a b.md>)');
  });

  it('shows a relative or network path as text, not as a link', () => {
    expect(agentMarkupAsMarkdown('See :codex-file-citation{path="reports/final.xlsx"}.')).toBe('See reports/final.xlsx.');
    // Opening a network path signs in to that server, so it is never a link.
    expect(agentMarkupAsMarkdown(':codex-file-citation{path="//server/share/a_b.md"}')).toBe('//server/share/a\\_b.md');
  });

  it('keeps citations in code, escaped ones, other directives and broken ones as written', () => {
    const literal = [
      '`:codex-file-citation{path="/tmp/a.md"}`',
      '```\n:codex-file-citation{path="/tmp/a.md"}\n```',
      '\\:codex-file-citation{path="/tmp/a.md"}',
      ':::codex-file-citation{path="/tmp/a.md"}',
      ':codex-other{path="/tmp/a.md"}',
      ':codex-file-citation{purpose="output"}',
      ':codex-file-citation{path="/tmp/a.md" purpose="output"',
      ':codex-file-citation{path="/tmp/a.md}',
    ];
    for (const text of literal) expect(agentMarkupAsMarkdown(text)).toBe(text);
  });

  it('turns every citation in a long message', () => {
    const many = Array.from({ length: 300 }, (_, i) => `:codex-file-citation{path="/tmp/${i}.md"}`).join(' ');
    expect(agentMarkupAsMarkdown(many).match(/\]\(</g)).toHaveLength(300);
  });

  it('stays fast on a long run of broken citations', () => {
    const broken = ':codex-file-citation{path="'.repeat(20_000);
    const started = performance.now();
    expect(agentMarkupAsMarkdown(broken)).toBe(broken);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('hides a citation that is still being written, but only while the answer streams', () => {
    const tails = ['Plik:\n\n:codex-file-citation{path="/Users/me/Docu', 'Plik:\n\n:codex-file-ci', 'Plik:\n\n:co'];
    for (const text of tails) {
      expect(agentMarkupAsMarkdown(text, { streaming: true })).toBe('Plik:\n\n');
      expect(agentMarkupAsMarkdown(text)).toBe(text);
    }
    expect(agentMarkupAsMarkdown('Plik:', { streaming: true })).toBe('Plik:');
  });
});

describe('Codex file citations as plain text and speech', () => {
  it('gives the full path of each file', () => {
    const text = `Wykaz godzin\n\n:codex-file-citation{path="${XLSX}" purpose="output"}`;
    expect(agentMarkupAsText(text)).toBe(`Wykaz godzin\n\n${XLSX}`);
    expect(agentMarkupAsSpeech(text)).toBe('Wykaz godzin\n\nPraktyki zawodowe - listopad 2026.xlsx');
  });

  it('leaves text without a citation as it is', () => {
    expect(agentMarkupAsText('Gotowe: `a.md`.')).toBe('Gotowe: `a.md`.');
  });
});

describe('other markup agents write that no chat shows', () => {
  it('shows the title of a finished browser task instead of its directive', () => {
    const text = '::browser-complete{title="Sprawdzono dostęp do Tart"}';
    expect(agentMarkupAsMarkdown(text)).toBe('Sprawdzono dostęp do Tart');
    expect(agentMarkupAsText(text)).toBe('Sprawdzono dostęp do Tart');
    expect(agentMarkupAsMarkdown('::browser-complete{title="a *b* <c>"}')).toBe('a \\*b\\* \\<c\\>');
    expect(agentMarkupAsMarkdown('Done.\n\n::browser-complete{}')).toBe('Done.\n\n');
  });

  it('drops a web search citation marker, whose sources the chat does not have', () => {
    const text = '**Książka:** \ue200cite\ue202turn0search0\ue201 i dalej.';
    expect(agentMarkupAsMarkdown(text)).toBe('**Książka:**  i dalej.');
    expect(agentMarkupAsText(text)).toBe('**Książka:**  i dalej.');
    expect(agentMarkupAsSpeech(text)).toBe('**Książka:**  i dalej.');
  });

  it('hides a search citation marker still being written', () => {
    expect(agentMarkupAsText('Gotowe. \ue200cite\ue202turn0', { streaming: true })).toBe('Gotowe. ');
    expect(agentMarkupAsText('Gotowe. :br', { streaming: true })).toBe('Gotowe. ');
  });

  it('keeps the same markup inside code', () => {
    const code = '`::browser-complete{title="x"}` and:\n\n```\n\ue200cite\ue201\n```';
    expect(agentMarkupAsMarkdown(code)).toBe(code);
  });
});

it('keeps unrelated private-use text intact, including while streaming', () => {
  for (const text of ['\ue200custom\ue201', '\ue200custom continues here', '\ue200custom\ue201 ::browser-complete{title="ok"}']) {
    expect(agentMarkupAsText(text, { streaming: true })).toBe(text.replace('::browser-complete{title="ok"}', 'ok'));
  }
});

it('keeps a local file URL with a network path as plain text', () => {
  const path = 'file:////server/share/report.md';
  expect(agentMarkupAsMarkdown(`:codex-file-citation{path="${path}"}`)).toBe(path);
});
