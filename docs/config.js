// Adresse des Cloudflare Workers nach dem Deploy hier eintragen (mit /api am Ende).
// Beispiel: 'https://oeffi-live.deinname.workers.dev/api'
const WORKER_URL = 'https://oeffi-live.markus-schutting.workers.dev/api';

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

export const API_URL = isLocal ? '/api' : WORKER_URL;
export const REFRESH_SECONDS = 30;
