import { moxxyOwnVariables } from '@moxxy/agent-connection-kit';

const CALLBACK = 'https://antigravity.google/oauth-callback';
const CODE = /^[\w./~-]{1,2048}$/;
const OTHER_AUTH = /^(GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_CLOUD_(PROJECT|LOCATION|QUOTA_PROJECT)|GOOGLE_GENAI_USE_(VERTEXAI|GCA)|GOOGLE_GEMINI_BASE_URL|AGY_ADC_AUTH|AGY_ACP_CCPA_PROJECT|GCLOUD_PROJECT|CLOUDSDK_CORE_PROJECT)$/i;

export function googleEnvironment(inherited: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = { ...inherited, ...moxxyOwnVariables(inherited) };
  for (const name of Object.keys(env)) if (OTHER_AUTH.test(name)) env[name] = undefined;
  return { ...env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
}

function validUrl(text: string): URL | undefined {
  if (text.length > 8192 || /\s/.test(text)) return undefined;
  const url = URL.parse(text);
  if (!url || url.username || url.password || url.hash) return undefined;
  if (url.searchParams.getAll('state').length !== 1 || !url.searchParams.get('state')) return undefined;
  return url;
}

export function authorizationUrl(text: string): URL | undefined {
  const url = validUrl(text);
  if (!url || url.origin !== 'https://accounts.google.com' || !/^\/o\/oauth2\/(v2\/)?auth$/.test(url.pathname)) return undefined;
  const params = url.searchParams;
  if (params.getAll('redirect_uri').length !== 1 || params.get('redirect_uri') !== CALLBACK) return undefined;
  if (params.getAll('response_type').length !== 1 || params.get('response_type') !== 'code') return undefined;
  return url;
}

export function loginCode(pending: URL, text: string): string | undefined {
  if (CODE.test(text)) return text;
  const url = validUrl(text);
  if (!url || url.origin + url.pathname !== CALLBACK || url.searchParams.has('error')) return undefined;
  if (url.searchParams.get('state') !== pending.searchParams.get('state')) return undefined;
  const codes = url.searchParams.getAll('code');
  const code = codes[0];
  return codes.length === 1 && code && CODE.test(code) ? code : undefined;
}
