'use strict';
/* Dashboard de iluminação para Sonoff iHost (eWeLink Cube Open API v2)
   Roda em Docker no próprio iHost. Sem dependências externas. */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 8321);
const DATA_DIR = process.env.DATA_DIR || '/data';
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const PHOTOS_DIR = path.join(DATA_DIR, 'photos'); /* fotos dos cômodos: ficam só no iHost, nunca no código público */
const PUBLIC = path.join(__dirname, 'public');

/* Estrutura padrão: parte de cima da casa (editável na tela de configuração) */
const DEFAULT_ROOMS = [
  { id: 'quarto1', name: 'Quarto 1', icon: '🛏️', lights: [
    { id: 'q1-principal', name: 'Luz principal' }, { id: 'q1-sanca', name: 'Sanca' },
    { id: 'q1-spot', name: 'Spots' }, { id: 'q1-pendente', name: 'Pendente' } ] },
  { id: 'closet', name: 'Closet', icon: '👔', lights: [
    { id: 'closet-1', name: 'Canal 1' }, { id: 'closet-2', name: 'Canal 2' }, { id: 'closet-3', name: 'Canal 3' } ] },
  { id: 'banheiro1', name: 'Banheiro 1', icon: '🚿', lights: [
    { id: 'b1-1', name: 'Canal 1' }, { id: 'b1-2', name: 'Canal 2' }, { id: 'b1-3', name: 'Canal 3' }, { id: 'b1-4', name: 'Canal 4' } ] },
  { id: 'quarto2', name: 'Quarto 2', icon: '🛏️', lights: [
    { id: 'q2-central', name: 'Luz central' }, { id: 'q2-cortina', name: 'Luz cortina' } ] },
  { id: 'banheiro2', name: 'Banheiro 2', icon: '🚿', lights: [
    { id: 'b2-1', name: 'Canal 1' }, { id: 'b2-2', name: 'Canal 2' }, { id: 'b2-3', name: 'Canal 3' }, { id: 'b2-4', name: 'Canal 4' } ] },
  { id: 'quarto3', name: 'Quarto 3', icon: '🛏️', lights: [
    { id: 'q3-central', name: 'Luz central' }, { id: 'q3-cortina', name: 'Luz cortina' } ] },
  { id: 'banheiro3', name: 'Banheiro 3', icon: '🚿', lights: [
    { id: 'b3-1', name: 'Canal 1' }, { id: 'b3-2', name: 'Canal 2' }, { id: 'b3-3', name: 'Canal 3' }, { id: 'b3-4', name: 'Canal 4' } ] },
  { id: 'hall', name: 'Hall', icon: '🚪', lights: [
    { id: 'hall-corredor', name: 'Corredor' }, { id: 'hall-spots', name: 'Spots' } ] },
];

let config = { ihostHost: 'ihost.local', token: '', rooms: DEFAULT_ROOMS, mapping: {}, photos: {} };
try {
  const saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  config = { ...config, ...saved };
} catch { /* primeira execução */ }

function saveConfig() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

async function cube(method, apiPath, body) {
  const url = `http://${config.ihostHost}${apiPath}`;
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json',
      ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(`iHost respondeu ${res.status}: ${data.message || text.slice(0, 200)}`);
  return data;
}

function deviceChannels(device) {
  const caps = device.capabilities || [];
  const toggles = caps.filter((c) => c.capability === 'toggle').map((c) => String(c.name || '1'));
  if (toggles.length) return toggles.sort();
  if (caps.some((c) => c.capability === 'power')) return ['power'];
  return [];
}
function channelState(device, channel) {
  const st = device.state || {};
  if (channel === 'power') return st.power?.powerState || null;
  return st.toggle?.[channel]?.toggleState || null;
}

async function listDevices() {
  const data = await cube('GET', '/open-api/v2/rest/devices');
  const list = data.data?.device_list || data.data || [];
  return (Array.isArray(list) ? list : []).map((d) => ({
    serial: d.serial_number, name: d.name || d.serial_number,
    category: d.display_category || d.type || '', online: d.online !== false,
    channels: deviceChannels(d),
    states: Object.fromEntries(deviceChannels(d).map((ch) => [ch, channelState(d, ch)])),
  })).filter((d) => d.channels.length);
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const payload = type.startsWith('application/json') ? JSON.stringify(body) : body;
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(payload);
}
async function readBody(req, limit = 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('Arquivo grande demais. Use uma foto menor.'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { return {}; }
}
const PHOTO_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
function photoPath(roomId) {
  const ext = config.photos?.[roomId];
  if (!ext || !/^[a-zA-Z0-9_-]+$/.test(roomId)) return null;
  const full = path.join(PHOTOS_DIR, roomId + ext);
  return fs.existsSync(full) ? full : null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/state' && req.method === 'GET') {
      let devices = [], error = null;
      if (config.token) { try { devices = await listDevices(); } catch (e) { error = e.message; } }
      const bySerial = Object.fromEntries(devices.map((d) => [d.serial, d]));
      const rooms = config.rooms.map((room) => { const pp = photoPath(room.id);
        return { ...room, hasPhoto: !!pp, photoVer: pp ? Math.floor(fs.statSync(pp).mtimeMs) : 0,
        lights: room.lights.map((light) => {
        const m = config.mapping[light.id];
        const dev = m ? bySerial[m.serial] : null;
        return { ...light, mapped: !!m, deviceName: dev?.name || null,
          online: dev ? dev.online : null,
          state: dev && m ? (dev.states[m.channel] ?? null) : null };
      }) }; });
      return send(res, 200, { connected: !!config.token && !error, error, ihostHost: config.ihostHost, rooms });
    }
    if (url.pathname === '/api/toggle' && req.method === 'POST') {
      const { lightId, state } = await readBody(req);
      const m = config.mapping[lightId];
      if (!m) return send(res, 400, { error: 'Este botão ainda não foi ligado a um relé. Abra a configuração.' });
      const value = state === 'on' ? 'on' : 'off';
      const body = m.channel === 'power'
        ? { state: { power: { powerState: value } } }
        : { state: { toggle: { [m.channel]: { toggleState: value } } } };
      await cube('PUT', `/open-api/v2/rest/devices/${encodeURIComponent(m.serial)}`, body);
      return send(res, 200, { ok: true, state: value });
    }
    if (url.pathname === '/api/config' && req.method === 'GET') {
      return send(res, 200, { ihostHost: config.ihostHost, hasToken: !!config.token,
        rooms: config.rooms, mapping: config.mapping,
        photos: Object.fromEntries(config.rooms.map((r) => [r.id, !!photoPath(r.id)])) });
    }
    if (url.pathname === '/api/config' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.ihostHost) config.ihostHost = String(body.ihostHost).trim().replace(/^https?:\/\//, '').replace(/\/$/, '');
      if (body.mapping) config.mapping = body.mapping;
      if (body.rooms) config.rooms = body.rooms;
      saveConfig();
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/token' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.ihostHost) config.ihostHost = String(body.ihostHost).trim().replace(/^https?:\/\//, '').replace(/\/$/, '');
      const data = await cube('GET', '/open-api/v2/rest/bridge/access_token?app_name=dashboard-iluminacao');
      const token = data.data?.token || data.token;
      if (!token) return send(res, 502, { error: 'O iHost não devolveu o token. Aperte o botão físico do iHost e tente de novo em seguida.' });
      config.token = token; saveConfig();
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/devices' && req.method === 'GET') {
      if (!config.token) return send(res, 400, { error: 'Primeiro conecte ao iHost para pegar o token.' });
      return send(res, 200, { devices: await listDevices() });
    }
    if (url.pathname === '/api/photo' && req.method === 'POST') {
      const { roomId, dataUrl } = await readBody(req, 10 * 1024 * 1024);
      if (!config.rooms.some((r) => r.id === roomId)) return send(res, 400, { error: 'Cômodo não encontrado.' });
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
      if (!m) return send(res, 400, { error: 'Envie uma foto JPG, PNG ou WebP.' });
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > 6 * 1024 * 1024) return send(res, 400, { error: 'Foto grande demais (máx. 6 MB).' });
      const magicOk = (m[1] === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8)
        || (m[1] === 'image/png' && buf[0] === 0x89 && buf[1] === 0x50)
        || (m[1] === 'image/webp' && buf.toString('ascii', 0, 4) === 'RIFF');
      if (!magicOk) return send(res, 400, { error: 'Esse arquivo não parece ser uma foto válida.' });
      fs.mkdirSync(PHOTOS_DIR, { recursive: true });
      const old = photoPath(roomId); if (old) fs.unlinkSync(old);
      config.photos = { ...(config.photos || {}), [roomId]: PHOTO_TYPES[m[1]] };
      fs.writeFileSync(path.join(PHOTOS_DIR, roomId + PHOTO_TYPES[m[1]]), buf);
      saveConfig();
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/photo' && req.method === 'DELETE') {
      const roomId = url.searchParams.get('roomId') || '';
      const full = photoPath(roomId); if (full) fs.unlinkSync(full);
      if (config.photos) delete config.photos[roomId];
      saveConfig();
      return send(res, 200, { ok: true });
    }
    if (url.pathname.startsWith('/photos/') && req.method === 'GET') {
      const roomId = decodeURIComponent(url.pathname.slice('/photos/'.length));
      const full = photoPath(roomId);
      if (!full) return send(res, 404, { error: 'Sem foto' });
      const mime = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(full)];
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'private, max-age=300' });
      return res.end(fs.readFileSync(full));
    }
    /* arquivos estáticos */
    const file = url.pathname === '/' ? '/index.html' : url.pathname;
    const full = path.join(PUBLIC, path.normalize(file));
    if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory())
      return send(res, 404, { error: 'Não encontrado' });
    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8' }[path.extname(full)] || 'application/octet-stream';
    return send(res, 200, fs.readFileSync(full), mime);
  } catch (e) {
    return send(res, 502, { error: e.message });
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`Dashboard iHost em http://0.0.0.0:${PORT} (dados: ${DATA_DIR})`));
