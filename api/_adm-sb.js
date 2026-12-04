'use strict';

function cfg() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ''), key };
}

async function sb(method, path, body, prefer) {
  const c = cfg();
  if (!c) throw new Error('Supabase not configured');
  const headers = { apikey: c.key, Authorization: 'Bearer ' + c.key, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(c.url + '/rest/v1/' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
  if (!res.ok) {
    const err = new Error('Supabase ' + res.status + ': ' + (typeof data === 'string' ? data : JSON.stringify(data)));
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}

function cors(req, res, methods) {
  require('./_auth').applyCors(req, res, methods);
}

function readBody(req) {
  try { return typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); } catch (_) { return null; }
}

module.exports = { sb, cfg, cors, readBody };
