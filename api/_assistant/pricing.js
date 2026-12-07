// Орієнтовний розрахунок вартості відбору проб: проби × тариф (з мінімумом) + виїзд з Черкас (туди й назад).
const { getTariffs } = require('./catalog');

const HOME_BASE = 'Черкаси';
const KM_RATE = 24; // грн/км
const VAT = 0.2;

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'laba-assistant/1.0' } });
  if (!r.ok) throw new Error('Сервіс карт недоступний');
  return r.json();
}
async function geocode(place) {
  const j = await getJson(`https://photon.komoot.io/api/?q=${encodeURIComponent(place + ', Україна')}&limit=1`);
  const c = j.features && j.features[0] && j.features[0].geometry.coordinates;
  if (!c) throw new Error(`Не вдалося знайти локацію "${place}"`);
  return c;
}
async function roadKm(a, b) {
  const j = await getJson(`https://router.project-osrm.org/route/v1/driving/${a.join(',')};${b.join(',')}?overview=false`);
  const m = j.routes && j.routes[0] && j.routes[0].distance;
  if (typeof m !== 'number') throw new Error('Не вдалося порахувати відстань');
  return m / 1000;
}

async function calcSamplingQuote(p) {
  const tariffs = await getTariffs();
  const t = tariffs.find((x) => x.service_key === p.service_key);
  if (!t) throw new Error(`Невідомий вид відбору. Доступні: ${tariffs.map((x) => `${x.service_key} (${x.name})`).join(', ')}`);
  let qty = p.samples;
  if (!qty) {
    if (!p.area_ha || !p.grid_ha) throw new Error('Потрібна кількість проб, або площа (га) і сітка (га на одну пробу). Запитай у клієнта.');
    qty = Math.ceil(p.area_ha / p.grid_ha);
  }
  const billed = Math.max(qty, t.min_units || 1);
  const work = billed * t.price;
  let km = 0, logistics = 0;
  if (p.location) {
    const [a, b] = await Promise.all([geocode(HOME_BASE), geocode(p.location)]);
    km = Math.round((await roadKm(a, b)) * 2);
    logistics = km * KM_RATE;
  }
  const net = work + logistics;
  return {
    service: t.name, unit: t.unit, price_per_unit_uah: t.price,
    qty_requested: qty, qty_billed: billed, min_units: t.min_units, min_applied: billed > qty,
    work_uah: Math.round(work), round_trip_km: km, logistics_uah: Math.round(logistics),
    total_uah: Math.round(net),
    note: 'Орієнтовна вартість. Чи включено ПДВ у тарифи і остаточну суму підтверджує менеджер.',
  };
}
module.exports = { calcSamplingQuote };
