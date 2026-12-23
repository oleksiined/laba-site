// GET /api/admin-clients?q=...            — пошук клієнтів серед замовлень (назва, ПІБ, телефон, email, ЄДРПОУ/РНОКПП)
// GET /api/admin-clients?check=1&phone=&code= — перевірка дублікатів за телефоном і кодом платника
'use strict';
const { sb, cors } = require('./_adm-sb');
const { digits, phoneKey } = require('./_adm-order');

const FIELDS = 'name,phone,email,company,edrpou,rnokpp,payer_type,legal_address,ipn,accounting_email,created_at';

function clientCode(o) { return digits(o.edrpou) || digits(o.rnokpp) || ''; }

async function loadClients() {
  const rows = await sb('GET', 'orders?select=' + FIELDS + '&order=created_at.desc&limit=5000');
  const map = new Map();
  for (const o of rows || []) {
    const code = clientCode(o);
    const pk = phoneKey(o.phone);
    const key = code ? 'c' + code : (pk ? 'p' + pk : 'n' + String(o.name || '').toLowerCase());
    if (!map.has(key)) {
      const isPerson = o.payer_type === 'private' || o.payer_type === 'person';
      const isCompany = !isPerson && !!(o.company || code);
      map.set(key, {
        type: isCompany ? 'company' : 'person',
        name: o.company || o.name || '',
        contact: isCompany ? (o.name || '') : '',
        phone: o.phone || '', email: o.email || '', code,
        payer_type: o.payer_type || (isCompany ? 'legal' : 'private'),
        orders: 0,
      });
    }
    const c = map.get(key);
    c.orders++;
    if (!c.phone && o.phone) c.phone = o.phone;
    if (!c.email && o.email) c.email = o.email;
  }
  return [...map.values()];
}

const LAT = { а:'a', б:'b', в:'v', г:'h', ґ:'g', д:'d', е:'e', є:'ie', ж:'zh', з:'z', и:'y', і:'i', ї:'i', й:'i', к:'k', л:'l', м:'m', н:'n', о:'o', п:'p', р:'r', с:'s', т:'t', у:'u', ф:'f', х:'kh', ц:'ts', ч:'ch', ш:'sh', щ:'shch', ю:'iu', я:'ia', ь:'', ъ:'', э:'e', ы:'y', ё:'io' };
const latinize = s => String(s || '').toLowerCase().replace(/['’`ʼ]/g, '').replace(/[а-яёіїєґ]/g, ch => (ch in LAT ? LAT[ch] : ch));
const latKey = s => latinize(s).replace(/y/g, 'i').replace(/[^a-z0-9]/g, '');

function matches(c, q) {
  const text = q.toLowerCase();
  const d = digits(q);
  if ([c.name, c.contact, c.email].some(v => v && String(v).toLowerCase().includes(text))) return true;
  const lq = latKey(q);
  if (lq.length >= 3 && [c.name, c.contact].some(v => v && latKey(v).includes(lq))) return true;
  if (d.length >= 3) {
    if (digits(c.phone).includes(d)) return true;
    if (c.code && c.code.includes(d)) return true;
  }
  return false;
}

module.exports = async function handler(req, res) {
  cors(req, res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!require('./_auth').requireAdmin(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const qs = new URL(req.url || '/', 'http://x').searchParams;
  try {
    const all = await loadClients();
    if (qs.get('check')) {
      const pk = phoneKey(qs.get('phone'));
      const code = digits(qs.get('code'));
      const dup = all.filter(c => (pk.length >= 9 && phoneKey(c.phone) === pk) || (code && c.code === code));
      return res.status(200).json({ ok: true, duplicates: dup.slice(0, 5) });
    }
    const q = String(qs.get('q') || '').trim();
    if (q.length < 2) return res.status(200).json({ ok: true, clients: [] });
    return res.status(200).json({ ok: true, clients: all.filter(c => matches(c, q)).slice(0, 15) });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
};
module.exports.loadClients = loadClients;
