// Adresse des Cloudflare Workers (mit /api am Ende) – wird nur auf GitHub Pages verwendet.
const WORKER_URL = 'https://oeffi-live.markus-schutting.workers.dev/api';

// Auf GitHub Pages (…github.io) geht es über den Worker.
// Auf der eigenen Domain (oeffi.schutting.win) und lokal liefert derselbe Server auch /api.
const onGitHubPages = location.hostname.endsWith('.github.io');

export const API_URL = onGitHubPages ? WORKER_URL : '/api';
export const REFRESH_SECONDS = 30;
