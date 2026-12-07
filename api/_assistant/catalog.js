// Каталог для помічника. Читає ЛИШЕ публічні read-only представлення pub_* через anon-ключ (service-ключ тут не використовується).
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://lczccbminjzefmmehntq.supabase.co';
// Публічний (publishable) ключ — той самий, що вже у фронтенді сайту.
const ANON = process.env.SUPABASE_ANON_KEY || 'sb_publishable_Axo6-4xZHWuXXlUY2zU5lA_lPbz2eFn';

const TTL = 30 * 60 * 1000;
let cache = null;
let loading = null;

async function view(name) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${name}?select=*&limit=2000`, {
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
  });
  if (!r.ok) throw new Error(`Каталог недоступний (${name}: ${r.status})`);
  return r.json();
}

async function load() {
  const [services, packages, items, tariffs, articles] = await Promise.all([
    view('pub_catalog_services'),
    view('pub_catalog_packages'),
    view('pub_catalog_package_items'),
    view('pub_sampling_tariffs'),
    view('pub_blog_articles'),
  ]);
  return { at: Date.now(), services, packages, items, tariffs, articles };
}

async function getCatalog() {
  if (cache && Date.now() - cache.at < TTL) return cache;
  loading = loading || load().finally(() => { loading = null; });
  try { cache = await loading; } catch (e) { if (!cache) throw e; }
  return cache;
}

const MATERIAL = { soil: 'MAT-01', fertilizer: 'MAT-02', plants: 'MAT-03', seeds: 'MAT-04', grain: 'MAT-05', water: 'MAT-06' };
const stem = (w) => (w.length > 5 ? w.slice(0, -2) : w);
const tokens = (q) => q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2).map(stem);
const strip = (h) => String(h == null ? '' : h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function score(row, words, fields) {
  let s = 0;
  for (const w of words) for (const [f, weight] of fields) if (String(row[f] == null ? '' : row[f]).toLowerCase().includes(w)) s += weight;
  return s;
}
const turn = (v, u) => (v ? `${v} ${u}` : null);

async function searchCatalog(query, category) {
  const c = await getCatalog();
  const words = tokens(query);
  if (!words.length) return [];
  const mat = category ? MATERIAL[category] : undefined;
  const pk = c.packages
    .filter((p) => !mat || p.material_id === mat)
    .map((p) => ({ p, s: score(p, words, [['name', 3], ['package_code', 3], ['search_keywords', 2], ['short_description', 1], ['package_group', 1]]) }))
    .filter((x) => x.s > 0)
    .map(({ p, s }) => ({
      s, type: 'package', id: p.package_id, code: p.package_code, name: p.name, price: p.price, currency: p.currency,
      vat_included: p.vat_included, turnaround: turn(p.turnaround_value, p.turnaround_unit),
      indicators_count: p.indicators_count, description: String(p.short_description || '').slice(0, 220),
    }));
  const sv = c.services
    .filter((x) => (!mat || x.material_id === mat) && x.orderable_standalone !== false)
    .map((x) => ({ x, s: score(x, words, [['name', 3], ['short_name', 3], ['symbol', 2], ['search_keywords', 2], ['chips', 1], ['short_description', 1]]) }))
    .filter((r) => r.s > 0)
    .map(({ x, s }) => ({
      s, type: 'service', id: x.service_id, code: x.service_code, name: x.name, price: x.price, currency: x.currency,
      vat_included: x.vat_included, turnaround: turn(x.turnaround_value, x.turnaround_unit),
      description: String(x.short_description || '').slice(0, 220),
    }));
  return pk.concat(sv).sort((a, b) => b.s - a.s).slice(0, 8)
    .map(({ s, ...rest }) => ({ ...rest, price: rest.price == null ? 'за запитом' : rest.price }));
}

async function getPackageDetails(packageId) {
  const c = await getCatalog();
  const p = c.packages.find((x) => x.package_id === packageId);
  if (!p) throw new Error('Пакет не знайдено');
  const items = c.items
    .filter((i) => i.package_id === packageId)
    .sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
    .slice(0, 80).map((i) => i.service_name).filter(Boolean);
  return {
    id: p.package_id, code: p.package_code, name: p.name, price: p.price == null ? 'за запитом' : p.price, currency: p.currency,
    vat_included: p.vat_included, turnaround: turn(p.turnaround_value, p.turnaround_unit),
    description: strip(p.full_description || p.short_description).slice(0, 700),
    deliverables: strip(p.result_deliverables).slice(0, 300),
    included_indicators: items,
    sample: {
      min_quantity: p.min_sample_quantity, unit: p.sample_quantity_unit, min_samples: p.min_samples_count,
      storage: p.storage_conditions, max_delivery_hours: p.max_delivery_hours, container: p.container_type,
      requirements: strip(p.sample_requirements).slice(0, 400), client_preparation: strip(p.client_preparation).slice(0, 400),
    },
  };
}

async function searchArticles(query) {
  const c = await getCatalog();
  const words = tokens(query);
  if (!words.length) return [];
  return c.articles
    .map((a) => { const body = strip(a.content); return { a, body, s: score({ ...a, content: body }, words, [['title', 4], ['category', 2], ['meta_desc', 2], ['content', 1]]) }; })
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3)
    .map(({ a, body }) => {
      const i = Math.max(0, body.toLowerCase().indexOf(words[0]));
      return { title: a.title, category: a.category, summary: a.meta_desc, excerpt: body.slice(Math.max(0, i - 80), i + 520) };
    });
}

async function getTariffs() { return (await getCatalog()).tariffs; }

module.exports = { searchCatalog, getPackageDetails, searchArticles, getTariffs };
