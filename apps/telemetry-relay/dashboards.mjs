// Project-independent OpenPanel report definitions. A host binds the project and layout.
const filter = (key, value) => ({ name: 'properties.' + key, operator: 'is', type: 'string', value: [value] });

function report(name, events, by = [], options = {}) {
  const { chartType = 'bar', range = '30d', segment = 'event', property, filters = [], ...rest } = options;
  return {
    name, chartType, range, interval: 'day', ...rest,
    series: events.map((event, index) => ({
      type: 'event', id: String.fromCharCode(65 + index), name: 'desktop_' + event, segment,
      filters: [filter('version', '2'), ...filters],
      ...(property ? { property: 'properties.' + property } : {}),
    })),
    breakdowns: by.map(key => ({ name: 'properties.' + key })),
  };
}

const daily = { chartType: 'linear', segment: 'user' };
const success = [filter('outcome', 'success')];
const meanTime = { segment: 'property_average', property: 'durationMs', unit: 'ms' };

export const dashboards = [
  { name: 'Overview', reports: [
    report('Daily active installations', ['active_day'], [], daily),
    report('Launches and sessions', ['launch', 'session'], [], { chartType: 'linear' }),
    report('Total active time', ['active_time'], [], { segment: 'property_sum', property: 'durationMs', unit: 'ms' }),
  ] },
  { name: 'Acquisition & Activation', reports: [
    report('First measurement and first success', ['first_launch', 'activation'], [], daily),
    report('Setup steps reached', ['setup'], ['step'], { segment: 'user' }),
    report('Completed tasks', ['task_completed']),
  ] },
  { name: 'Retention', reports: [
    report('Returns by first measurement date', ['first_launch', 'active_day'], [],
      { chartType: 'retention', range: '3m', options: { type: 'retention', criteria: 'on' } }),
    report('Daily activity over three months', ['active_day'], [], { ...daily, range: '3m' }),
  ] },
  { name: 'Feature Adoption', reports: [
    report('Views reached', ['view'], ['view'], { segment: 'user' }),
    report('Actions and results', ['action'], ['action', 'outcome']),
    report('Voice, attachments and workflows', ['feature_used'], ['feature']),
    report('Attached files by category', ['attachment'], ['category'], { segment: 'property_sum', property: 'count' }),
  ] },
  { name: 'AI Models', reports: [
    report('Providers and models', ['model'], ['provider', 'model']),
    report('Agent and API connections', ['model'], ['harness', 'connection']),
    report('Connection and authentication category', ['model'], ['connection', 'authKind']),
    report('Reasoning settings', ['model'], ['model', 'effort']),
    report('Model outcomes', ['model'], ['model', 'outcome']),
  ] },
  { name: 'Moxxy Tools', reports: [
    report('Operations by tool', ['tool'], ['tool', 'operation']),
    report('Tool outcomes', ['tool'], ['tool', 'outcome']),
    report('Mean successful execution time', ['tool'], ['tool'], { ...meanTime, filters: success }),
  ] },
  { name: 'Performance', reports: [
    report('Mean duration by metric', ['performance'], ['metric'], meanTime),
    report('Mean first token time by model', ['model'], ['model'], { ...meanTime, property: 'firstTokenMs', filters: success }),
    report('Samples by release', ['performance'], ['appVersion', 'metric']),
  ] },
  { name: 'Release Quality', reports: [
    report('Task outcomes by release', ['task'], ['appVersion', 'outcome']),
    report('Task outcomes by OS', ['task'], ['platform', 'outcome']),
    report('Affected installations by outcome', ['task'], ['outcome'], { segment: 'user' }),
  ] },
];
