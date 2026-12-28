'use strict';
/**
 * Serveur de l'Étude – chat humain + prise de rendez-vous.
 * Aucune dépendance : Node.js 18+ suffit (npm start).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------- Configuration (modifiable par variables d'environnement) ----------
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'changeme';
const CAPACITY = Number(process.env.DAILY_CAPACITY) || 10;          // max personnes / jour
const OPEN_DAYS = (process.env.OPEN_DAYS || '1,2,3,4,5').split(',').map(Number); // 0=dim … 6=sam
const WINDOW = { start: process.env.OPEN_FROM || '07:00', end: process.env.OPEN_TO || '18:30' }; // horaires d'arrivée (HH:MM)
const HORIZON_DAYS = 45;                                            // réservation jusqu'à J+45
const ADDRESS = "Yopougon Toits Rouges, en face de l'escadron 2/1 de la gendarmerie";
const PUBLIC_DIR = path.join(__dirname, 'public');
const DB_FILE = path.join(DATA_DIR, 'db.json');

if (ADMIN_PASSWORD === 'changeme') {
  console.warn('⚠️  ADMIN_PASSWORD par défaut : définissez la variable ADMIN_PASSWORD avant la mise en ligne !');
}

// ---------- Base de données (fichier JSON) ----------
let db;
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
catch { db = { seq: 0, apptSeq: 0, convSeq: 0, conversations: {}, appointments: [], closedDates: [] }; }
const byToken = new Map(Object.values(db.conversations).map(c => [c.token, c]));

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}

// ---------- Dates (Abidjan = UTC, sans heure d'été) ----------
const DAY = 86400000;
const todayStr = () => new Date().toISOString().slice(0, 10);
const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const weekday = s => new Date(s + 'T00:00:00Z').getUTCDay();
const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const fmtDate = s => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  .format(new Date(s + 'T00:00:00Z'));
const fmtTime = t => t.replace(':', 'h');

const ACTIVE = ['pending', 'confirmed'];
const countOn = date => db.appointments.filter(a => a.date === date && ACTIVE.includes(a.status)).length;
const isClosed = date => !OPEN_DAYS.includes(weekday(date)) || db.closedDates.includes(date);
const isFull = date => countOn(date) >= CAPACITY;
const lastBookable = () => addDays(todayStr(), HORIZON_DAYS);

/** Premier jour ouvert et non complet strictement après `after`. */
function nextAvailable(after) {
  for (let d = addDays(after, 1); d <= lastBookable(); d = addDays(d, 1)) {
    if (!isClosed(d) && !isFull(d)) return d;
  }
  return null;
}

function availability() {
  const days = [];
  for (let i = 1; i <= HORIZON_DAYS; i++) {
    const date = addDays(todayStr(), i);
    const n = countOn(date);
    days.push({ date, status: isClosed(date) ? 'closed' : n >= CAPACITY ? 'full' : 'open', left: Math.max(0, CAPACITY - n) });
  }
  return days;
}

// ---------- Conversations ----------
function addMessage(conv, from, text) {
  db.seq++;
  const m = { id: db.seq, from, text, at: new Date().toISOString() };
  conv.messages.push(m);
  conv.lastAt = m.at;
  return m;
}
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const normPhone = p => String(p || '').replace(/[^\d+]/g, '');
const activeApptOf = conv => db.appointments.find(a => a.convId === conv.id && ACTIVE.includes(a.status) && a.date > addDays(todayStr(), -1));

function publicAppt(a) {
  return { id: a.id, date: a.date, time: a.time, status: a.status, motif: a.motif };
}

// ---------- Utilitaires HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 20000) { reject(new HttpError(413, 'Requête trop volumineuse')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new HttpError(400, 'JSON invalide')); } });
    req.on('error', reject);
  });
}

const hits = new Map();
function rateLimit(req, key, max, windowMs) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const k = key + '|' + ip, now = Date.now();
  const arr = (hits.get(k) || []).filter(t => now - t < windowMs);
  if (arr.length >= max) throw new HttpError(429, 'Trop de requêtes, réessayez dans un instant.');
  arr.push(now); hits.set(k, arr);
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 600000)) hits.delete(k); }, 600000).unref();

// ---------- Authentification du personnel ----------
const sessions = new Map(); // token -> expiration
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function requireAdmin(req) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, '');
  const exp = sessions.get(t);
  if (!exp || exp < Date.now()) { sessions.delete(t); throw new HttpError(401, 'Session expirée'); }
}

// ---------- Logique rendez-vous ----------
function requestAppointment(conv, date, motif) {
  if (!validDate(date)) throw new HttpError(400, 'Date invalide.');
  
  // Vérification stricte des contraintes demandées
  if (date <= todayStr()) throw new HttpError(400, 'Impossible de réserver une date passée ou aujourd\'hui.');
  if (date > lastBookable()) throw new HttpError(400, 'Cette date est trop éloignée.');
  if (isClosed(date)) throw new HttpError(400, 'Le commissaire de justice n\'est pas disponible ce jour-là (week-end, jour férié ou absence).');
  
  // Vérification de la capacité maximale (10 personnes par jour)
  if (countOn(date) >= CAPACITY) throw new HttpError(400, 'Cette journée est complète (10 personnes maximum).');

  if (activeApptOf(conv) || db.appointments.some(a => ACTIVE.includes(a.status) && a.date > todayStr() && normPhone(a.phone) === normPhone(conv.phone)))
    throw new HttpError(409, 'Vous avez déjà une demande de rendez-vous en cours. Annulez-la d\'abord pour en faire une nouvelle.');

  db.apptSeq++;
  const appt = { id: db.apptSeq, convId: conv.id, name: conv.name, phone: conv.phone, motif: clean(motif, 200), date: date,
    time: null, status: 'pending', createdAt: new Date().toISOString() };
  db.appointments.push(appt);
  
  const txt = `📅 Demande de rendez-vous enregistrée pour le ${fmtDate(date)}, entre ${fmtTime(WINDOW.start)} et ${fmtTime(WINDOW.end)}. Elle est en attente de validation par l'Étude : nous vous confirmerons l'heure ici même.`;
  addMessage(conv, 'system', txt);
  conv.unread++;
  return { appt, moved: false, requested: date };
}

/** Déplace un RDV au prochain jour disponible (remis en attente). */
function moveToNextDay(appt, conv, reason) {
  const next = nextAvailable(appt.date);
  if (!next) return false;
  const old = appt.date;
  appt.date = next; appt.time = null; appt.status = 'pending';
  addMessage(conv, 'system', `📅 ${reason} Votre rendez-vous du ${fmtDate(old)} est reporté au ${fmtDate(next)}, entre ${fmtTime(WINDOW.start)} et ${fmtTime(WINDOW.end)}. Nous vous confirmerons l'heure ici même.`);
  return true;
}

// ---------- Routes ----------
async function handleApi(req, res, url) {
  const m = req.method, p = url.pathname;
  const convById = id => db.conversations[id] || (() => { throw new HttpError(404, 'Conversation introuvable'); })();
  const convByToken = t => byToken.get(String(t)) || (() => { throw new HttpError(404, 'Conversation introuvable'); })();

  // ===== Côté visiteur =====
  if (m === 'POST' && p === '/api/chat/start') {
    rateLimit(req, 'start', 10, 600000);
    const b = await readBody(req);
    const name = clean(b.name, 60), phone = normPhone(b.phone);
    if (name.length < 2) throw new HttpError(400, 'Veuillez indiquer votre nom.');
    if (phone.replace('+', '').length < 8 || phone.length > 16) throw new HttpError(400, 'Numéro de téléphone invalide.');
    db.convSeq++;
    const conv = { id: 'c' + db.convSeq, token: crypto.randomBytes(24).toString('hex'), name, phone, createdAt: new Date().toISOString(), lastAt: null, unread: 0, messages: [] };
    addMessage(conv, 'system', `Bonjour ${name} 👋 Vous êtes en contact direct avec le personnel de l'Étude. Écrivez votre préoccupation ci-dessous, un membre de l'Étude vous répondra ici. Vous pouvez aussi prendre rendez-vous avec le bouton « Prendre rendez-vous ».`);
    db.conversations[conv.id] = conv; byToken.set(conv.token, conv); save();
    return send(res, 200, { token: conv.token });
  }

  if (m === 'GET' && p.startsWith('/api/chat/')) {
    rateLimit(req, 'poll', 120, 60000);
    const conv = convByToken(p.slice('/api/chat/'.length));
    const after = Number(url.searchParams.get('after')) || 0;
    return send(res, 200, {
      name: conv.name,
      messages: conv.messages.filter(x => x.id > after),
      window: WINDOW,
      appointments: db.appointments.filter(a => a.convId === conv.id && ACTIVE.includes(a.status) && a.date >= todayStr()).map(publicAppt)
    });
  }

  if (m === 'POST' && p === '/api/message') {
    rateLimit(req, 'msg', 20, 60000);
    const b = await readBody(req);
    const conv = convByToken(b.token);
    const text = clean(b.text, 1000);
    if (!text) throw new HttpError(400, 'Message vide.');
    addMessage(conv, 'client', text); conv.unread++; save();
    return send(res, 200, { ok: true });
  }

  if (m === 'GET' && p === '/api/availability') {
    return send(res, 200, { capacity: CAPACITY, window: WINDOW, days: availability() });
  }

  if (m === 'POST' && p === '/api/appointments') {
    rateLimit(req, 'appt', 10, 600000);
    const b = await readBody(req);
    const conv = convByToken(b.token);
    const r = requestAppointment(conv, b.date, b.motif);
    save();
    return send(res, 200, { appointment: publicAppt(r.appt), moved: r.moved, requested: r.requested });
  }

  if (m === 'POST' && p === '/api/appointments/cancel') {
    const b = await readBody(req);
    const conv = convByToken(b.token);
    const a = db.appointments.find(x => x.id === Number(b.id) && x.convId === conv.id && ACTIVE.includes(x.status));
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable.');
    a.status = 'cancelled';
    addMessage(conv, 'system', `Votre demande de rendez-vous du ${fmtDate(a.date)} a été annulée.`);
    conv.unread++; save();
    return send(res, 200, { ok: true });
  }

  // ===== Personnel =====
  if (m === 'POST' && p === '/api/admin/login') {
    rateLimit(req, 'login', 8, 600000);
    const b = await readBody(req);
    if (!safeEqual(b.password, ADMIN_PASSWORD)) throw new HttpError(401, 'Mot de passe incorrect.');
    const t = crypto.randomBytes(24).toString('hex');
    sessions.set(t, Date.now() + 12 * 3600000);
    return send(res, 200, { token: t });
  }

  if (p.startsWith('/api/admin/')) {
    requireAdmin(req);

    if (m === 'GET' && p === '/api/admin/conversations') {
      const list = Object.values(db.conversations).filter(c => c.lastAt).sort((a, b) => b.lastAt.localeCompare(a.lastAt)).map(c => {
        const last = c.messages[c.messages.length - 1];
        const a = activeApptOf(c);
        return { id: c.id, name: c.name, phone: c.phone, lastAt: c.lastAt, lastText: last ? last.text.slice(0, 80) : '', lastFrom: last?.from, unread: c.unread,
          appt: a ? { status: a.status, date: a.date, time: a.time } : null };
      });
      return send(res, 200, { conversations: list, unreadTotal: list.reduce((s, c) => s + c.unread, 0) });
    }

    let mm;
    if (m === 'GET' && (mm = p.match(/^\/api\/admin\/conversations\/(c\d+)$/))) {
      const conv = convById(mm[1]);
      if (conv.unread) { conv.unread = 0; save(); }
      return send(res, 200, {
        id: conv.id, name: conv.name, phone: conv.phone, messages: conv.messages, window: WINDOW,
        appointments: db.appointments.filter(a => a.convId === conv.id).slice(-10).reverse()
      });
    }

    if (m === 'POST' && (mm = p.match(/^\/api\/admin\/conversations\/(c\d+)\/messages$/))) {
      const conv = convById(mm[1]);
      const b = await readBody(req);
      const text = clean(b.text, 1000);
      if (!text) throw new HttpError(400, 'Message vide.');
      addMessage(conv, 'staff', text); save();
      return send(res, 200, { ok: true });
    }

    if (m === 'POST' && (mm = p.match(/^\/api\/admin\/appointments\/(\d+)$/))) {
      const a = db.appointments.find(x => x.id === Number(mm[1]));
      if (!a || !ACTIVE.includes(a.status)) throw new HttpError(404, 'Rendez-vous introuvable ou déjà clos.');
      const conv = convById(a.convId);
      const b = await readBody(req);

      if (b.action === 'confirm') {
        const time = clean(b.time || WINDOW.start, 5);
        if (!/^\d{2}:\d{2}$/.test(time) || time < WINDOW.start || time > WINDOW.end) throw new HttpError(400, `L'heure doit être entre ${WINDOW.start} et ${WINDOW.end}.`);
        a.time = time; a.status = 'confirmed';
        addMessage(conv, 'system', `✅ Votre rendez-vous est fixé pour le ${fmtDate(a.date)} à ${fmtTime(time)}. Merci de vous présenter à l'Étude (${ADDRESS}) à l'heure indiquée.`);
      } else if (b.action === 'refuse') {
        a.status = 'refused';
        addMessage(conv, 'system', `Votre demande de rendez-vous du ${fmtDate(a.date)} n'a pas pu être retenue. Un membre de l'Étude vous répond ici pour vous proposer une autre solution.`);
      } else if (b.action === 'postpone') {
        if (!moveToNextDay(a, conv, 'Pour des raisons d\'organisation,')) throw new HttpError(409, 'Aucun jour disponible prochainement.');
      } else throw new HttpError(400, 'Action inconnue.');
      conv.unread = 0; save();
      return send(res, 200, { ok: true });
    }

    if (m === 'GET' && p === '/api/admin/agenda') {
      const days = [];
      for (let i = 0; i <= 30; i++) {
        const date = addDays(todayStr(), i);
        const list = db.appointments.filter(a => a.date === date && ACTIVE.includes(a.status))
          .sort((x, y) => (x.time || '99').localeCompare(y.time || '99') || x.id - y.id)
          .map(a => ({ id: a.id, convId: a.convId, name: a.name, phone: a.phone, motif: a.motif, time: a.time, status: a.status }));
        days.push({ date, label: fmtDate(date), closed: isClosed(date), manualClosed: db.closedDates.includes(date),
          weekend: !OPEN_DAYS.includes(weekday(date)), count: list.length, capacity: CAPACITY, appointments: list });
      }
      return send(res, 200, { days, window: WINDOW });
    }

    if (m === 'POST' && p === '/api/admin/days') {
      const b = await readBody(req);
      if (!validDate(b.date) || b.date < todayStr()) throw new HttpError(400, 'Date invalide.');
      let movedCount = 0, stuck = 0;
      if (b.closed) {
        if (!db.closedDates.includes(b.date)) db.closedDates.push(b.date);
        // Les personnes déjà inscrites ce jour-là sont remises au jour suivant disponible.
        for (const a of db.appointments.filter(x => x.date === b.date && ACTIVE.includes(x.status))) {
          if (moveToNextDay(a, convById(a.convId), 'Le commissaire de justice n\'est pas disponible ce jour-là.')) { movedCount++; convById(a.convId).unread++; } else stuck++;
        }
      } else {
        db.closedDates = db.closedDates.filter(d => d !== b.date);
      }
      save();
      return send(res, 200, { ok: true, moved: movedCount, stuck });
    }
  }

  throw new HttpError(404, 'Route inconnue');
}

function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  if (rel === '/') rel = '/ETUDE.html';
  if (rel === '/admin') rel = '/admin.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Page introuvable'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.png' ? 'public, max-age=86400' : 'no-cache',
      'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
    else throw new HttpError(405, 'Méthode non autorisée');
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.code, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'Erreur interne du serveur' });
  }
}).listen(PORT, () => console.log(`Étude en ligne sur http://localhost:${PORT}  (espace personnel : /admin)`));
