import { createServer } from 'node:http';
import { createRelay } from './service.mjs';

const { OPENPANEL_URL, OPENPANEL_CLIENT_ID, OPENPANEL_CLIENT_SECRET, PORT = '4782' } = process.env;
if (!OPENPANEL_URL || !OPENPANEL_CLIENT_ID || !OPENPANEL_CLIENT_SECRET ||
    new URL(OPENPANEL_URL).protocol !== 'https:') {
  throw new Error('Configure OPENPANEL_URL (https), OPENPANEL_CLIENT_ID and OPENPANEL_CLIENT_SECRET before startup.');
}
const relay = createRelay({
  openPanelUrl: OPENPANEL_URL,
  clientId: OPENPANEL_CLIENT_ID,
  clientSecret: OPENPANEL_CLIENT_SECRET,
  maxRequestsPerMinute: Number(process.env.MAX_REQUESTS_PER_MINUTE ?? 30),
});
const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, relay);
server.listen(Number(PORT), process.env.HOST ?? '127.0.0.1');
