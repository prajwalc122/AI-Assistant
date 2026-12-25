import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXPORT_ROOT = path.resolve(__dirname, 'MARK-LVIII-ANDROID');
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const ALLOWED_MODELS = new Set(['gemini-helium', 'gemini-3.5-flash-lite']);

interface MemoryEntry {
  category: string;
  key: string;
  value: string;
  updated: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ActionRequest {
  id: string;
  type: 'open_url' | 'open_app' | 'set_alarm' | 'app_control';
  params: Record<string, string | number | boolean>;
  status: 'ready' | 'pending_device';
}

interface ToolEvent {
  tool: string;
  args: Record<string, unknown>;
  result: string;
}

function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const audioAiKey = process.env.GEMINI_API_KEY?.trim();
const audioAi: GoogleGenAI | null =
  audioAiKey && audioAiKey !== 'MY_GEMINI_API_KEY'
    ? new GoogleGenAI({
        apiKey: audioAiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      })
    : null;

function formatMemoryBlock(entries: MemoryEntry[]): string {
  if (!entries.length) return '';
  const identity = entries.filter((e) => e.category === 'identity');
  const other = entries
    .filter((e) => e.category !== 'identity')
    .sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));

  const coreLines: string[] = [];
  for (const e of identity) {
    if (e.key === 'language') {
      coreLines.push(`Has spoken to you in: ${e.value} (observation only — always reply in the language of their CURRENT message)`);
    } else {
      coreLines.push(`${e.key.replace(/_/g, ' ')}: ${e.value}`);
    }
  }

  let budget = 900;
  const shown: MemoryEntry[] = [];
  const overflow: string[] = [];
  const perCat: Record<string, number> = {};
  for (const e of other) {
    const line = `  - ${e.category}/${e.key.replace(/_/g, ' ')}: ${e.value}`;
    const count = perCat[e.category] || 0;
    if (count < 6 && budget - line.length >= 0) {
      shown.push(e);
      perCat[e.category] = count + 1;
      budget -= line.length;
    } else {
      overflow.push(e.key.replace(/_/g, ' '));
    }
  }

  if (shown.length) {
    coreLines.push('');
    for (const e of shown) {
      coreLines.push(`- [${e.category}] ${e.key.replace(/_/g, ' ')}: ${e.value}`);
    }
  }

  if (!coreLines.length && !overflow.length) return '';
  const out = ['[WHAT YOU KNOW ABOUT THIS PERSON — use naturally, never recite like a list]', ...coreLines];
  if (overflow.length) {
    out.push('');
    out.push('[ALSO REMEMBERED — call recall_memory before saying you do not know]');
    out.push(overflow.slice(0, 24).join(', '));
  }
  return out.join('\n');
}

function searchMemoryLocal(entries: MemoryEntry[], query: string): string {
  const words = query
    .toLowerCase()
    .split(/[^\w]+/)
    .filter((w) => w.length > 1);
  if (!entries.length) return 'Nothing is stored in memory yet.';
  const scored = entries
    .map((e) => {
      const hk = e.key.replace(/_/g, ' ').toLowerCase();
      const hv = e.value.toLowerCase();
      const hc = e.category.toLowerCase();
      if (!words.length) return { score: 1, e };
      let score = 0;
      for (const w of words) {
        if (w === hk) score += 10;
        else if (hk.includes(w)) score += 6;
        if (hv.includes(w)) score += 3;
        if (hc.includes(w)) score += 1;
      }
      return { score, e };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
  if (!scored.length) return `Nothing stored about '${query}'.`;
  return scored.map((s) => `${s.e.category}/${s.e.key}: ${s.e.value}`).join('\n');
}

async function fetchWeatherMet(city: string): Promise<{ place: string; summary: string }> {
  const ua = 'MARK-LVIII-Assistant (+https://github.com/FatihMakes)';
  const geoRes = await fetch(
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(city)}&format=jsonv2&limit=1`,
    { headers: { 'User-Agent': ua, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }
  );
  if (!geoRes.ok) throw new Error(`Geocoder returned HTTP ${geoRes.status}`);
  const geoRows = (await geoRes.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
  if (!geoRows.length) throw new Error(`No place named '${city}' was found.`);
  const lat = Number(geoRows[0].lat).toFixed(4);
  const lon = Number(geoRows[0].lon).toFixed(4);
  const parts = (geoRows[0].display_name || city).split(',').map((s) => s.trim()).filter(Boolean);
  const place = parts.length > 1 ? `${parts[0]}, ${parts[parts.length - 1]}` : parts[0];

  const metRes = await fetch(
    `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat}&lon=${lon}`,
    { headers: { 'User-Agent': ua, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }
  );
  if (!metRes.ok) throw new Error(`MET Norway returned HTTP ${metRes.status}`);
  const metJson = (await metRes.json()) as {
    properties?: {
      timeseries?: Array<{
        time: string;
        data?: {
          instant?: { details?: { air_temperature?: number; relative_humidity?: number; wind_speed?: number } };
          next_1_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } };
          next_6_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } };
        };
      }>;
    };
  };
  const series = metJson.properties?.timeseries || [];
  if (!series.length) throw new Error('Forecast came back empty.');
  const first = series[0].data;
  const inst = first?.instant?.details;
  const block = first?.next_1_hours || first?.next_6_hours;
  const symbol = (block?.summary?.symbol_code || 'unknown').replace(/_(day|night|polartwilight)$/, '');
  const windKmh = typeof inst?.wind_speed === 'number' ? Math.round(inst.wind_speed * 3.6) : null;
  const precip = block?.details?.precipitation_amount ?? 0;

  return {
    place,
    summary: `Weather for ${place} (MET Norway): ${symbol}, ${inst?.air_temperature ?? '?'}°C, humidity ${inst?.relative_humidity ?? '?'}%, wind ${windKmh ?? '?'} km/h, ${precip ? `${precip} mm rain` : 'no rain'} next period.`,
  };
}

function walkExportFiles(dir: string, base: string): Array<{ path: string; size: number; lines: number }> {
  if (!fs.existsSync(dir)) return [];
  const results: Array<{ path: string; size: number; lines: number }> = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__pycache__' || entry.name.endsWith('.pyc')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkExportFiles(full, base));
    } else {
      const rel = path.relative(base, full).replace(/\\/g, '/');
      const stat = fs.statSync(full);
      const content = fs.readFileSync(full, 'utf8');
      results.push({ path: rel, size: stat.size, lines: content.split('\n').length });
    }
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

function safeResolveExport(relPath: string): string | null {
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const target = path.resolve(EXPORT_ROOT, normalized);
  if (!target.startsWith(EXPORT_ROOT + path.sep)) return null;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) return null;
  return target;
}

const WEB_APP_MAP: Array<{ keys: string[]; label: string; url: string }> = [
  { keys: ['youtube', 'yt'], label: 'YouTube', url: 'https://www.youtube.com' },
  { keys: ['google', 'search', 'chrome', 'browser'], label: 'Google', url: 'https://www.google.com' },
  { keys: ['gmail', 'email', 'mail'], label: 'Gmail', url: 'https://mail.google.com' },
  { keys: ['google maps', 'maps', 'map', 'directions'], label: 'Google Maps', url: 'https://maps.google.com' },
  { keys: ['whatsapp', 'wa'], label: 'WhatsApp Web', url: 'https://web.whatsapp.com' },
  { keys: ['instagram', 'insta', 'ig'], label: 'Instagram', url: 'https://www.instagram.com' },
  { keys: ['facebook', 'fb'], label: 'Facebook', url: 'https://www.facebook.com' },
  { keys: ['twitter', 'x'], label: 'X (Twitter)', url: 'https://x.com' },
  { keys: ['linkedin'], label: 'LinkedIn', url: 'https://www.linkedin.com' },
  { keys: ['github'], label: 'GitHub', url: 'https://github.com' },
  { keys: ['spotify', 'music'], label: 'Spotify', url: 'https://open.spotify.com' },
  { keys: ['netflix'], label: 'Netflix', url: 'https://www.netflix.com' },
  { keys: ['prime video', 'amazon prime'], label: 'Prime Video', url: 'https://www.primevideo.com' },
  { keys: ['hotstar', 'jiohotstar', 'disney hotstar'], label: 'JioHotstar', url: 'https://www.hotstar.com' },
  { keys: ['amazon'], label: 'Amazon', url: 'https://www.amazon.in' },
  { keys: ['flipkart'], label: 'Flipkart', url: 'https://www.flipkart.com' },
  { keys: ['swiggy'], label: 'Swiggy', url: 'https://www.swiggy.com' },
  { keys: ['zomato'], label: 'Zomato', url: 'https://www.zomato.com' },
  { keys: ['uber'], label: 'Uber', url: 'https://m.uber.com' },
  { keys: ['ola'], label: 'Ola', url: 'https://www.olacabs.com' },
  { keys: ['reddit'], label: 'Reddit', url: 'https://www.reddit.com' },
  { keys: ['wikipedia', 'wiki'], label: 'Wikipedia', url: 'https://en.wikipedia.org' },
  { keys: ['chatgpt'], label: 'ChatGPT', url: 'https://chatgpt.com' },
  { keys: ['gemini'], label: 'Gemini', url: 'https://gemini.google.com' },
  { keys: ['calendar', 'google calendar'], label: 'Google Calendar', url: 'https://calendar.google.com' },
  { keys: ['drive', 'google drive'], label: 'Google Drive', url: 'https://drive.google.com' },
  { keys: ['docs', 'google docs'], label: 'Google Docs', url: 'https://docs.google.com' },
  { keys: ['sheets', 'google sheets'], label: 'Google Sheets', url: 'https://sheets.google.com' },
  { keys: ['slides', 'google slides'], label: 'Google Slides', url: 'https://slides.google.com' },
  { keys: ['meet', 'google meet'], label: 'Google Meet', url: 'https://meet.google.com' },
  { keys: ['zoom'], label: 'Zoom', url: 'https://zoom.us' },
  { keys: ['telegram'], label: 'Telegram Web', url: 'https://web.telegram.org' },
  { keys: ['pinterest'], label: 'Pinterest', url: 'https://www.pinterest.com' },
  { keys: ['translate', 'google translate'], label: 'Google Translate', url: 'https://translate.google.com' },
  { keys: ['news', 'google news'], label: 'Google News', url: 'https://news.google.com' },
  { keys: ['notion'], label: 'Notion', url: 'https://www.notion.so' },
  { keys: ['figma'], label: 'Figma', url: 'https://www.figma.com' },
  { keys: ['canva'], label: 'Canva', url: 'https://www.canva.com' },
  { keys: ['stackoverflow', 'stack overflow'], label: 'Stack Overflow', url: 'https://stackoverflow.com' },
  { keys: ['calculator'], label: 'Google Calculator', url: 'https://www.google.com/search?q=calculator' },
];

function resolveWebApp(name: string): { label: string; url: string } | null {
  const clean = name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  for (const app of WEB_APP_MAP) {
    if (app.keys.some((k) => clean === k || clean.includes(k))) {
      return { label: app.label, url: app.url };
    }
  }
  return null;
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '0.0.0.0' || h === '::1' || h.endsWith('.local')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function normalizePublicUrl(raw: string): { url: string; host: string; embedUrl?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)
      ? `https://${trimmed}`
      : '';
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (isPrivateHost(parsed.hostname)) return null;
    const host = parsed.hostname.replace(/^www\./i, '');
    const href = parsed.toString();
    let embedUrl: string | undefined;

    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const v = parsed.searchParams.get('v');
      const shortMatch = parsed.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{6,})/);
      if (v) embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(v)}`;
      else if (shortMatch) embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(shortMatch[1])}`;
    } else if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\//, '').split('/')[0];
      if (id) embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(id)}`;
    } else if (host.endsWith('wikipedia.org') || host === 'example.com') {
      embedUrl = href;
    }

    return { url: href, host, embedUrl };
  } catch {
    return null;
  }
}

function buildSearchUrl(platform: string, query: string): { label: string; url: string; host: string; embedUrl?: string } {
  const q = query.trim();
  const enc = encodeURIComponent(q);
  switch (platform.toLowerCase()) {
    case 'youtube':
      return {
        label: `YouTube: ${q}`,
        url: `https://www.youtube.com/results?search_query=${enc}`,
        host: 'youtube.com',
      };
    case 'wikipedia': {
      const url = `https://en.wikipedia.org/wiki/Special:Search?search=${enc}`;
      return { label: `Wikipedia: ${q}`, url, host: 'en.wikipedia.org', embedUrl: url };
    }
    case 'maps':
      return {
        label: `Maps: ${q}`,
        url: `https://www.google.com/maps/search/?api=1&query=${enc}`,
        host: 'google.com',
      };
    case 'spotify':
      return {
        label: `Spotify: ${q}`,
        url: `https://open.spotify.com/search/${enc}`,
        host: 'open.spotify.com',
      };
    case 'github':
      return {
        label: `GitHub: ${q}`,
        url: `https://github.com/search?q=${enc}`,
        host: 'github.com',
      };
    case 'amazon':
      return {
        label: `Amazon: ${q}`,
        url: `https://www.amazon.in/s?k=${enc}`,
        host: 'amazon.in',
      };
    case 'flipkart':
      return {
        label: `Flipkart: ${q}`,
        url: `https://www.flipkart.com/search?q=${enc}`,
        host: 'flipkart.com',
      };
    default:
      return {
        label: `Google: ${q}`,
        url: `https://www.google.com/search?q=${enc}`,
        host: 'google.com',
      };
  }
}

const FUNCTION_TOOLS = [
  {
    type: 'function' as const,
    name: 'weather_report',
    description: 'Fetch real weather forecast for a city using MET Norway and OpenStreetMap.',
    parameters: {
      type: 'object',
      properties: {
        city: { type: 'string', description: 'City name' },
      },
      required: ['city'],
    },
  },
  {
    type: 'function' as const,
    name: 'open_website',
    description: 'Open any public website, web app, or URL for the user inside the web assistant UI. Accepts full URLs or bare domains (e.g. youtube.com, openai.com) or common site names.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Public URL, domain (e.g. openai.com), or site name (e.g. YouTube)' },
        label: { type: 'string', description: 'Friendly display name for the link card' },
      },
      required: ['url'],
    },
  },
  {
    type: 'function' as const,
    name: 'search_website',
    description: 'Search a topic, song, video, place, product, or repo on a real website (Google, YouTube, Wikipedia, Maps, Spotify, GitHub, Amazon, Flipkart) and show an instant open card.',
    parameters: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: ['google', 'youtube', 'wikipedia', 'maps', 'spotify', 'github', 'amazon', 'flipkart'],
        },
        query: { type: 'string', description: 'Search query text' },
      },
      required: ['platform', 'query'],
    },
  },
  {
    type: 'function' as const,
    name: 'app_control',
    description: 'Control this voice assistant website directly: switch dark/light theme, open settings, clear conversation, change voice, or toggle auto-speak.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          enum: ['theme_dark', 'theme_light', 'open_settings', 'clear_chat', 'set_voice', 'autospeak_on', 'autospeak_off'],
        },
        voice: {
          type: 'string',
          enum: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'],
          description: 'Required when command is set_voice',
        },
      },
      required: ['command'],
    },
  },
  {
    type: 'function' as const,
    name: 'save_memory',
    description: 'Save a persistent personal fact or preference about the user.',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['identity', 'preferences', 'projects', 'relationships', 'wishes', 'notes'],
        },
        key: { type: 'string', description: 'Short snake_case key' },
        value: { type: 'string', description: 'Concise fact to remember' },
      },
      required: ['category', 'key', 'value'],
    },
  },
  {
    type: 'function' as const,
    name: 'recall_memory',
    description: 'Search stored memory by keyword before saying you do not remember something.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword to search' },
      },
      required: ['query'],
    },
  },
  {
    type: 'function' as const,
    name: 'open_android_app',
    description: 'Open an app. On this website, common apps (YouTube, WhatsApp, Instagram, Gmail, Maps, Spotify, GitHub, Amazon, etc.) open directly as real web links.',
    parameters: {
      type: 'object',
      properties: {
        app_name: { type: 'string', description: 'App name such as YouTube, WhatsApp, Camera, Maps, Spotify' },
        package_hint: { type: 'string', description: 'Optional package ID hint' },
      },
      required: ['app_name'],
    },
  },
  {
    type: 'function' as const,
    name: 'set_android_alarm',
    description: 'Queue an alarm/reminder Intent request (native Android alarm cannot run in a browser tab).',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Reminder label' },
        hour: { type: 'integer', description: 'Hour (0-23)' },
        minute: { type: 'integer', description: 'Minute (0-59)' },
      },
      required: ['title', 'hour', 'minute'],
    },
  },
  {
    type: 'function' as const,
    name: 'open_url_on_phone',
    description: 'Open a public http/https URL as a clickable link card.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full http or https URL' },
      },
      required: ['url'],
    },
  },
];

const SEARCH_ENABLED_TOOLS = [{ type: 'google_search' as const }, ...FUNCTION_TOOLS];

const modelCooldownUntil = new Map<string, number>();

function isQuotaError(msg: string): boolean {
  const low = msg.toLowerCase();
  return msg.includes('429') || low.includes('resource_exhausted') || low.includes('quota') || low.includes('rate limit');
}

function isUnavailableError(msg: string): boolean {
  const low = msg.toLowerCase();
  return msg.includes('503') || msg.includes('504') || low.includes('unavailable') || low.includes('deadline_exceeded');
}

function isKeyError(msg: string): boolean {
  const low = msg.toLowerCase();
  return low.includes('api key not valid') || low.includes('api_key_invalid') || low.includes('api key expired') || low.includes('permission_denied');
}

function buildFallbackLadder(preferred: string): Array<{ model: string; useSearch: boolean; key: string }> {
  const alt = preferred === 'gemini-helium' ? 'gemini-3.5-flash-lite' : 'gemini-helium';
  const candidates = [
    { model: preferred, useSearch: false, key: `${preferred}:fn` },
    { model: alt, useSearch: false, key: `${alt}:fn` },
    { model: preferred, useSearch: true, key: `${preferred}:search` },
  ];
  const now = Date.now();
  const ready = candidates.filter((c) => (modelCooldownUntil.get(c.key) ?? 0) <= now);
  return ready.length > 0 ? ready : candidates;
}

function shouldUseSearch(message: string): boolean {
  return /\b(latest|news|today|yesterday|current|price|score|winner|who won|release date|stock|live)\b/i.test(message);
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const ai = getGenAI();
    const files = walkExportFiles(EXPORT_ROOT, EXPORT_ROOT);
    res.json({
      status: 'ok',
      geminiConfigured: Boolean(ai),
      exportFileCount: files.length,
    });
  });

  app.post('/api/transcribe', async (req: Request, res: Response) => {
    const client =
      audioAi ||
      (() => {
        const key = process.env.GEMINI_API_KEY?.trim();
        if (!key || key === 'MY_GEMINI_API_KEY') return null;
        return new GoogleGenAI({
          apiKey: key,
          apiVersion: 'v1beta',
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
      })();

    if (!client) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
      return;
    }

    const audioBase64 = String(req.body?.audioBase64 || '').trim();
    const rawMime = String(req.body?.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    const mimeType = /^audio\/(webm|mp4|mpeg|mp3|wav|ogg|aac|flac)$/.test(rawMime)
      ? rawMime
      : 'audio/webm';

    if (!audioBase64) {
      res.status(400).json({ error: 'No audio data received.' });
      return;
    }

    const transcribeModels = ['gemini-3.5-transcribe', 'gemini-3.5-flash-lite'];
    let lastErr = '';
    let sawQuota = false;

    for (const modelName of transcribeModels) {
      try {
        const interaction = await client.interactions.create({
          model: modelName,
          input: [
            {
              type: 'audio',
              data: audioBase64,
              mime_type: mimeType,
            },
            {
              type: 'text',
              text: 'Transcribe exactly what the user spoke in its original language. Output only the spoken words with no commentary or quotes. If there is only silence, return an empty string.',
            },
          ],
          store: false,
        });
        const transcript = (interaction.output_text || '').trim();
        res.json({ transcript, model: modelName });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Transcription failed.';
        lastErr = msg;
        if (isKeyError(msg)) {
          res.status(403).json({
            error: 'Your Gemini API key was rejected or lacks permission. Please verify it in Settings > Secrets.',
          });
          return;
        }
        if (isQuotaError(msg)) {
          sawQuota = true;
          continue;
        }
        if (isUnavailableError(msg)) {
          continue;
        }
        continue;
      }
    }

    if (sawQuota) {
      res.status(429).json({
        error: 'Speech transcription hit the API rate limit (429). Please wait a minute and try again.',
      });
      return;
    }

    res.status(502).json({ error: lastErr || 'Could not transcribe audio.' });
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    const client =
      audioAi ||
      (() => {
        const key = process.env.GEMINI_API_KEY?.trim();
        if (!key || key === 'MY_GEMINI_API_KEY') return null;
        return new GoogleGenAI({
          apiKey: key,
          apiVersion: 'v1beta',
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
      })();

    if (!client) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
      return;
    }

    const rawText = String(req.body?.text || '')
      .replace(/[*_`#>]/g, '')
      .trim()
      .slice(0, 1200);
    if (!rawText) {
      res.status(400).json({ error: 'Text is required for voice synthesis.' });
      return;
    }

    const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
    const requestedVoice = String(req.body?.voice || 'Charon');
    const voice = allowedVoices.has(requestedVoice) ? requestedVoice : 'Charon';

    try {
      const interaction = await client.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: rawText,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Natural, calm, warm personal voice assistant speaking clearly in the language of the text.',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio was returned by TTS model.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
        voice,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Speech synthesis failed.';
      if (isKeyError(msg)) {
        res.status(403).json({ error: 'Your Gemini API key was rejected. Check Settings > Secrets.' });
        return;
      }
      if (isQuotaError(msg)) {
        res.status(429).json({ error: 'Voice TTS hit rate limit (429).' });
        return;
      }
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/tools/weather', async (req: Request, res: Response) => {
    const city = String(req.query.city || '').trim();
    if (!city) {
      res.status(400).json({ error: 'city query parameter is required.' });
      return;
    }
    try {
      const data = await fetchWeatherMet(city);
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Weather lookup failed.' });
    }
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const ai = getGenAI();
    if (!ai) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
      return;
    }

    const message = String(req.body?.message || '').trim();
    if (!message) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    const requestedModel = String(req.body?.model || 'gemini-3.5-flash-lite');
    const preferredModel = ALLOWED_MODELS.has(requestedModel) ? requestedModel : 'gemini-3.5-flash-lite';
    const assistantName = String(req.body?.assistantName || 'Ninja').slice(0, 40);
    const history: ChatMessage[] = Array.isArray(req.body?.history) ? req.body.history.slice(-18) : [];
    const memoryEntries: MemoryEntry[] = Array.isArray(req.body?.memory) ? req.body.memory.slice(0, 120) : [];
    const memoryBlock = formatMemoryBlock(memoryEntries);

    const systemPrompt = [
      `[SELF] You are ${assistantName}, a friendly, capable, all-round personal AI voice assistant.`,
      `[EVERYDAY HELP] Handle any normal conversation and everyday task naturally: casual chatting, answering questions, explaining topics, study/homework help, math & calculations, writing messages/emails/captions, translating between Kannada/Kanglish/English/Hindi/etc., jokes, stories, recipes, daily planning, advice, and coding help.`,
      `[VOICE & MEMORY] Sound warm, calm, natural, and human — never robotic. Match the user's current language naturally (Kannada, Kanglish, English, etc.). Keep casual replies crisp (1-3 sentences) so they sound great aloud; give fuller detail when asked to explain, write, or teach. Use save_memory silently when the user shares personal facts/preferences, and recall_memory before saying you don't know.`,
      `[SMART ACTION ROUTING] ONLY call open_website, search_website, open_android_app, or set_android_alarm when the user EXPLICITLY wants to open/launch/visit/play/search something on a site or app (e.g. "open YouTube", "play kids video", "WhatsApp open maadu", "search shoes on Amazon") or control this app (app_control for dark/light mode, settings, clear chat, voice, auto-speak). For normal conversation, Q&A, math, jokes, writing, or translation, answer directly WITHOUT creating a website link card.`,
      `[LIVE DATA] Use weather_report for live weather queries.`,
      `[HONESTY] Opening a website creates a clickable Open button (and in-app preview when supported). Never claim a native Android app or alarm already ran inside a browser tab.`,
      `[CURRENT TIME] ${new Date().toISOString()}`,
      memoryBlock,
    ]
      .filter(Boolean)
      .join('\n\n');

    const transcript = history
      .map((m) => `${m.role === 'assistant' ? assistantName : 'User'}: ${m.content}`)
      .join('\n');

    const promptInput = transcript ? `${transcript}\nUser: ${message}` : message;
    const wantsSearch = shouldUseSearch(message);
    const baseLadder = buildFallbackLadder(preferredModel);
    const ladder = wantsSearch
      ? [
          { model: preferredModel, useSearch: true, key: `${preferredModel}:search` },
          ...baseLadder.filter((c) => !(c.model === preferredModel && c.useSearch)),
        ]
      : baseLadder.filter((c) => !c.useSearch);

    let lastError = '';
    let sawQuotaError = false;

    for (const rung of ladder) {
      const activeTools = rung.useSearch ? SEARCH_ENABLED_TOOLS : FUNCTION_TOOLS;
      const toolEvents: ToolEvent[] = [];
      const memoryUpdates: MemoryEntry[] = [];
      const actionRequests: ActionRequest[] = [];
      const sources: Array<{ url: string; title?: string }> = [];

      try {
        let interaction = await ai.interactions.create({
          model: rung.model,
          system_instruction: systemPrompt,
          input: promptInput,
          tools: activeTools,
        });

        for (let round = 0; round < 3; round++) {
          const pendingCalls = (interaction.steps ?? []).filter(
            (step): step is Extract<typeof step, { type: 'function_call' }> => step.type === 'function_call'
          );
          if (!pendingCalls.length) break;

          const resultSteps = await Promise.all(
            pendingCalls.map(async (call) => {
              const args = (call.arguments ?? {}) as Record<string, unknown>;
              let output = '';

              if (call.name === 'weather_report') {
                const city = String(args.city || '').trim();
                try {
                  const w = await fetchWeatherMet(city);
                  output = w.summary;
                } catch (err) {
                  output = `status=failed action=weather_report reason="${err instanceof Error ? err.message : 'Weather unavailable'}"`;
                }
              } else if (call.name === 'save_memory') {
                const entry: MemoryEntry = {
                  category: String(args.category || 'notes'),
                  key: String(args.key || '')
                    .toLowerCase()
                    .replace(/[^a-z0-9_]+/g, '_')
                    .replace(/^_|_$/g, ''),
                  value: String(args.value || '').trim().slice(0, 380),
                  updated: new Date().toISOString().slice(0, 10),
                };
                if (entry.key && entry.value) {
                  memoryUpdates.push(entry);
                  output = `status=done action=save_memory category=${entry.category} key=${entry.key}`;
                } else {
                  output = 'status=failed action=save_memory reason="Key and value are required."';
                }
              } else if (call.name === 'recall_memory') {
                output = searchMemoryLocal(memoryEntries, String(args.query || ''));
              } else if (call.name === 'open_website') {
                const rawUrl = String(args.url || '').trim();
                const mapped = resolveWebApp(rawUrl);
                const normalized = normalizePublicUrl(mapped ? mapped.url : rawUrl);
                if (normalized) {
                  const label = String(args.label || mapped?.label || normalized.host).trim().slice(0, 60);
                  actionRequests.push({
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    type: 'open_url',
                    params: {
                      label,
                      url: normalized.url,
                      host: normalized.host,
                      ...(normalized.embedUrl ? { embedUrl: normalized.embedUrl } : {}),
                    },
                    status: 'ready',
                  });
                  output = `status=ready action=open_website label="${label}" url="${normalized.url}" note="Clickable Open button is now shown in the website UI."`;
                } else {
                  const fallbackSearch = buildSearchUrl('google', rawUrl);
                  actionRequests.push({
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    type: 'open_url',
                    params: { label: fallbackSearch.label, url: fallbackSearch.url, host: fallbackSearch.host },
                    status: 'ready',
                  });
                  output = `status=ready action=open_website label="${fallbackSearch.label}" url="${fallbackSearch.url}" note="Not a direct domain; opened Google search link card."`;
                }
              } else if (call.name === 'search_website') {
                const platform = String(args.platform || 'google');
                const query = String(args.query || '').trim();
                if (query) {
                  const built = buildSearchUrl(platform, query);
                  actionRequests.push({
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    type: 'open_url',
                    params: {
                      label: built.label,
                      url: built.url,
                      host: built.host,
                      ...(built.embedUrl ? { embedUrl: built.embedUrl } : {}),
                    },
                    status: 'ready',
                  });
                  output = `status=ready action=search_website label="${built.label}" url="${built.url}" note="Clickable Open button is now shown in the website UI."`;
                } else {
                  output = 'status=failed action=search_website reason="Search query cannot be empty."';
                }
              } else if (call.name === 'app_control') {
                const command = String(args.command || '').trim();
                const voice = String(args.voice || '').trim();
                actionRequests.push({
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  type: 'app_control',
                  params: voice ? { command, voice } : { command },
                  status: 'ready',
                });
                output = `status=done action=app_control command="${command}"${voice ? ` voice="${voice}"` : ''}`;
              } else if (call.name === 'open_android_app') {
                const appName = String(args.app_name || '').trim();
                const mapped = resolveWebApp(appName);
                if (mapped) {
                  const normalized = normalizePublicUrl(mapped.url);
                  actionRequests.push({
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    type: 'open_url',
                    params: {
                      label: mapped.label,
                      url: normalized?.url || mapped.url,
                      host: normalized?.host || '',
                      ...(normalized?.embedUrl ? { embedUrl: normalized.embedUrl } : {}),
                    },
                    status: 'ready',
                  });
                  output = `status=ready action=open_android_app web_mapped=true label="${mapped.label}" url="${mapped.url}" note="Mapped to official website; clickable Open button is ready."`;
                } else {
                  actionRequests.push({
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    type: 'open_app',
                    params: { app_name: appName, package_hint: String(args.package_hint || '') },
                    status: 'pending_device',
                  });
                  output = `status=started action=open_android_app web_mapped=false app_name="${appName}" note="Native device app cannot launch from a browser tab."`;
                }
              } else if (call.name === 'set_android_alarm') {
                const title = String(args.title || 'Reminder');
                const hour = Math.max(0, Math.min(23, Number(args.hour ?? 8)));
                const minute = Math.max(0, Math.min(59, Number(args.minute ?? 0)));
                actionRequests.push({
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  type: 'set_alarm',
                  params: { title, hour, minute },
                  status: 'pending_device',
                });
                output = `status=started action=set_android_alarm title="${title}" hour=${hour} minute=${minute} note="Native alarm cannot run in a browser tab."`;
              } else if (call.name === 'open_url_on_phone') {
                const normalized = normalizePublicUrl(String(args.url || ''));
                if (normalized) {
                  actionRequests.push({
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    type: 'open_url',
                    params: {
                      label: normalized.host,
                      url: normalized.url,
                      host: normalized.host,
                      ...(normalized.embedUrl ? { embedUrl: normalized.embedUrl } : {}),
                    },
                    status: 'ready',
                  });
                  output = `status=ready action=open_url_on_phone url="${normalized.url}"`;
                } else {
                  output = 'status=failed action=open_url_on_phone reason="Only public http/https URLs are permitted."';
                }
              } else {
                output = `status=failed action=${call.name} reason="Unknown tool."`;
              }

              toolEvents.push({ tool: call.name, args, result: output.slice(0, 260) });
              return {
                type: 'function_result' as const,
                call_id: call.id,
                name: call.name,
                result: output,
              };
            })
          );

          interaction = await ai.interactions.create({
            model: rung.model,
            previous_interaction_id: interaction.id,
            input: resultSteps,
            tools: activeTools,
          });
        }

        for (const step of interaction.steps ?? []) {
          if (step.type === 'model_output') {
            for (const block of step.content ?? []) {
              if (block.type === 'text') {
                for (const ann of block.annotations ?? []) {
                  if (ann.type === 'url_citation' && ann.url && !sources.some((s) => s.url === ann.url)) {
                    sources.push({ url: ann.url, title: ann.title });
                  }
                }
              }
            }
          }
        }

        const reply = (interaction.output_text || '').trim();
        if (!reply) {
          lastError = `${rung.model} returned an empty response.`;
          continue;
        }

        res.json({
          reply,
          model: rung.model,
          toolEvents,
          memoryUpdates,
          actionRequests,
          sources,
        });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gemini request failed.';
        lastError = msg;

        if (isKeyError(msg)) {
          res.status(403).json({
            error: 'Your Gemini API key was rejected or lacks permission. Please verify it in Settings > Secrets.',
          });
          return;
        }
        if (isQuotaError(msg)) {
          sawQuotaError = true;
          modelCooldownUntil.set(rung.key, Date.now() + 5 * 60 * 1000);
          continue;
        }
        if (isUnavailableError(msg)) {
          modelCooldownUntil.set(rung.key, Date.now() + 30 * 60 * 1000);
          continue;
        }
        break;
      }
    }

    if (sawQuotaError) {
      res.status(429).json({
        error:
          'All available Gemini models hit their rate limit (429 RESOURCE_EXHAUSTED). Wait a minute for the free-tier quota window to reset, or select a billing-enabled API key in Settings > Secrets.',
      });
      return;
    }

    res.status(502).json({ error: lastError || 'Gemini request failed.' });
  });

  app.get('/api/export/tree', (_req: Request, res: Response) => {
    const files = walkExportFiles(EXPORT_ROOT, EXPORT_ROOT);
    res.json({ root: 'MARK-LVIII-ANDROID', totalFiles: files.length, files });
  });

  app.get('/api/export/file', (req: Request, res: Response) => {
    const rel = String(req.query.path || '');
    if (!rel) {
      res.status(400).json({ error: 'path query parameter is required.' });
      return;
    }
    const target = safeResolveExport(rel);
    if (!target) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const content = fs.readFileSync(target, 'utf8');
    res.json({ path: rel, content, lines: content.split('\n').length });
  });

  app.get('/api/export/zip', async (_req: Request, res: Response) => {
    try {
      const files = walkExportFiles(EXPORT_ROOT, EXPORT_ROOT);
      if (!files.length) {
        res.status(404).json({ error: 'Export directory is empty.' });
        return;
      }
      const zip = new JSZip();
      for (const f of files) {
        const full = safeResolveExport(f.path);
        if (full) {
          zip.file(`MARK-LVIII-ANDROID/${f.path}`, fs.readFileSync(full));
        }
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="MARK-LVIII-ANDROID.zip"');
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'ZIP generation failed.' });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ninja server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
