import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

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

test('keeps API, agent, and sign-in categories separate for the same model', () => {
  const sql = readFileSync(new URL('./reports.sql', import.meta.url), 'utf8');
  const models = sql.split('-- AI models')[1].split('-- Moxxy tools')[0];
  const grouping = models.split('GROUP BY')[1];
  for (const field of ['harness', 'connection', 'authKind']) {
    assert.ok(models.includes("p['" + field + "']"));
    assert.ok(grouping.includes(field));
  }
});

test('eight dashboard definitions cover all event names and filter each series to v2', async () => {
  const { dashboards } = await import('./dashboards.mjs');
  const { ANALYTICS_EVENT_NAMES, measurements } = await import('@moxxy/desktop-ipc-contract/telemetry');
  assert.equal(new Set(dashboards.map(d => d.name)).size, 8);
  const names = new Set();
  for (const dashboard of dashboards) {
    assert.ok(dashboard.reports.length >= 2);
    assert.equal(new Set(dashboard.reports.map(r => r.name)).size, dashboard.reports.length);
    for (const report of dashboard.reports) {
      assert.ok(report.series.length);
      for (const event of report.series.filter(s => s.type === 'event')) {
        assert.ok(event.filters.some(f => f.name === 'properties.version' && f.operator === 'is' && f.value[0] === '2'));
        names.add(event.name);
      }
    }
  }
  assert.deepEqual(names, new Set([...ANALYTICS_EVENT_NAMES, ...Object.keys(measurements)]));
  const models = dashboards.find(d => d.name === 'AI Models');
  const fields = models.reports.flatMap(r => r.breakdowns.map(b => b.name));
  for (const key of ['model', 'provider', 'effort', 'harness', 'authKind', 'connection']) {
    assert.ok(fields.includes('properties.' + key));
  }
});

test('counts every tool call an aggregated event stands for, also in the OpenPanel charts', async () => {
  const sql = readFileSync(new URL('./reports.sql', import.meta.url), 'utf8');
  const tools = sql.split('-- Moxxy tools')[1].split('-- Performance')[0];
  assert.match(tools, /ifNull\(toUInt64OrNull\(p\['count'\]\), 1\)/);
  assert.doesNotMatch(tools, /\bcount\(\) AS attempts/);
  const performance = sql.split('-- Performance')[1].split('-- Release quality')[0];
  assert.doesNotMatch(performance, /desktop_tool/);

  const { dashboards } = await import('./dashboards.mjs');
  const charts = dashboards.find(d => d.name === 'Moxxy Tools').reports;
  for (const name of ['Operations by tool', 'Tool outcomes']) {
    const chart = charts.find(r => r.name === name);
    assert.deepEqual(chart.series.map(s => [s.segment, s.property]), [['property_sum', 'properties.count']]);
  }
  const time = charts.find(r => r.name === 'Mean time per successful call');
  assert.deepEqual(time.series.map(s => s.property), ['properties.durationMs', 'properties.count', undefined]);
  // OpenPanel 2 takes a formula as one more series and leaves the report-level field unused.
  assert.equal(time.formula, undefined);
  assert.deepEqual(time.series[2], { type: 'formula', id: 'C', formula: 'A/B', displayName: 'Mean time per successful call', hideSeries: ['A', 'B'] });
  const setup = dashboards.find(d => d.name === 'Acquisition & Activation').reports
    .find(r => r.name === 'Automatic runtime and CLI setup');
  assert.deepEqual(setup.breakdowns.map(b => b.name), ['properties.step', 'properties.outcome']);
});

// Inside the image build the ignore file itself is left out: there the SQL tests above show it.
const dockerignore = new URL('./Dockerfile.dockerignore', import.meta.url);
test('sends the report queries into the image build, where the tests read them', { skip: !existsSync(dockerignore) }, () => {
  const ignore = readFileSync(dockerignore, 'utf8').split('\n').map(l => l.trim());
  assert.ok(ignore.includes('!apps/telemetry-relay/reports.sql'));
});
