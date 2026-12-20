import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('each report is scoped to one project and excludes legacy activity and open dates', () => {
  const sql = readFileSync(new URL('./reports.sql', import.meta.url), 'utf8');
  const reports = sql.split(';').map(s => s.trim()).filter(Boolean);
  assert.equal(reports.length, 8);
  for (const statement of reports) {
    assert.match(statement, /project_id = \{project:String\}/);
    assert.match(statement, /properties\['version'\] = '2'/);
    assert.match(statement, /\{day:Date\}/);
    assert.doesNotMatch(statement, /\b(INSERT|DROP|TRUNCATE|UPDATE|ALTER|DELETE|CREATE|INTO)\b/i);
  }
});
