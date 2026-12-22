export const config = { matcher: ['/', '/services', '/services/:mat', '/blog', '/sampling', '/order-sampling', '/methods', '/about', '/contacts', '/for-labs', '/contract'] };

const BASE = 'https://laba.zemlerob.com.ua';

const PAGE_META = {
  '/':               { img: 'og-image.png',          title: 'LABA — онлайн-сервіс лабораторних досліджень для агробізнесу', desc: 'Замовляйте аналізи ґрунту, води, добрив, насіння, зерна й рослин онлайн. Відбір проб, статус замовлення й результати з агрономічними висновками.' },
  '/services':       { img: 'og-services.png',        title: 'Каталог аналізів ґрунту, води, добрив — LABA', desc: 'Пакети й окремі дослідження: агрохімічний аналіз ґрунту, якість води, добрива, посівна якість насіння, зерно, рослинна діагностика. Ціни й терміни онлайн.' },
  '/blog':           { img: 'og-blog.png',            title: 'Агрономічний гід — статті про аналізи й живлення', desc: 'Практичні статті для агрономів: які аналізи робити перед посівом, як читати результати, діагностика живлення рослин і якість насіння.' },
  '/sampling':       { img: 'og-sampling.png',        title: 'Як відібрати пробу ґрунту, води, рослин — LABA', desc: 'Покрокові інструкції з відбору та пакування проб ґрунту, води, рослин, добрив, насіння й зерна. PDF-пам\'ятки й етикетки для зразків.' },
  '/order-sampling': { img: 'og-order-sampling.png',  title: 'Замовити відбір проб ґрунту — LABA', desc: 'Виїзд фахівця для відбору проб ґрунту за контурами ваших полів (KML, KMZ, GeoJSON, SHP). Оформіть заявку онлайн.' },
  '/methods':        { img: 'og-methods.png',         title: 'Методи лабораторних досліджень і стандарти — LABA', desc: 'Каталог методів і стандартів, за якими виконуються дослідження ґрунту, води, добрив і рослин: pH, Mehlich 3, DTPA, ICP та інші.' },
  '/about':          { img: 'og-about.png',           title: 'Про LABA — онлайн-сервіс лабораторних досліджень', desc: 'Одне вікно для лабораторних досліджень у агробізнесі: ви замовляєте онлайн, ми організовуємо відбір, аналіз у лабораторіях-партнерах і висновки.' },
  '/contacts':       { img: 'og-contacts.png',        title: 'Контакти LABA — замовлення аналізів і консультації', desc: 'Зв\'яжіться з LABA: +380 67 181 99 67, Пн-Пт 09:00–18:00. Допоможемо обрати аналіз, організувати відбір і доставку зразків.' },
  '/for-labs':       { img: 'og-for-labs.png',        title: 'Стати лабораторією-партнером LABA', desc: 'Отримуйте замовлення від агровиробників через LABA: ми беремо на себе продажі, заявки й клієнтів, ви робите дослідження. Залиште заявку.' },
  '/contract':       { img: 'og-contract.png',        title: 'Публічний договір (оферта) — LABA', desc: 'Умови замовлення, оплати, відбору й доставки зразків, скасування та повернення коштів сервісу LABA (ТОВ «ЗЕМЛЕРОБ ХАБ»).' },
};

// Окремі сторінки матеріалів каталогу (/services/<slug>). Тексти дублюють _SRV_MAT_SEO в index.html.
const SUPABASE_URL = 'https://lczccbminjzefmmehntq.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Axo6-4xZHWuXXlUY2zU5lA_lPbz2eFn';
const MATERIALS = {
  soil:       { id: 'MAT-01', name: 'Ґрунт',   title: 'Аналіз ґрунту: агрохімічні пакети та окремі показники — LABA', desc: 'Лабораторний аналіз ґрунту: агрохімічні чекапи, оцінка родючості, діагностика кислотності та окремі показники. Ціни, терміни, онлайн-замовлення з відбором проб — LABA.' },
  fertilizer: { id: 'MAT-02', name: 'Добрива', title: 'Аналіз добрив: склад, якість, вміст поживних речовин — LABA', desc: 'Лабораторний аналіз добрив: аміачна селітра, карбамід, комплексні добрива та інші. Пакети та окремі показники, ціни й терміни, онлайн-замовлення — LABA.' },
  water:      { id: 'MAT-06', name: 'Вода',    title: 'Аналіз води для поливу та фертигації — LABA', desc: 'Лабораторний аналіз води для агробізнесу: пакети й окремі показники, у тому числі для фертигації. Ціни, терміни, онлайн-замовлення — LABA.' },
  seeds:      { id: 'MAT-04', name: 'Насіння', title: 'Аналіз насіння: лабораторні дослідження — LABA', desc: 'Лабораторні дослідження насіння: пакети й окремі показники. Ціни, терміни, онлайн-замовлення з відбором проб — LABA.' },
  grain:      { id: 'MAT-05', name: 'Зерно',   title: 'Аналіз зерна: лабораторні дослідження — LABA', desc: 'Лабораторні дослідження зерна: пакети й окремі показники якості. Ціни, терміни, онлайн-замовлення — LABA.' },
  plants:     { id: 'MAT-03', name: 'Рослини', title: 'Аналіз рослин: елементний профіль — LABA', desc: 'Лабораторний аналіз рослин: елементний профіль і живлення культури. Ціни, терміни, онлайн-замовлення з відбором проб — LABA.' }
};

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function fetchPackages(materialId) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/catalog_packages?select=name,slug,price,short_description&material_id=eq.${materialId}&or=(status.eq.active,status.is.null)&order=sort_order.asc.nullslast,package_id`,
      { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }, signal: ctrl.signal }
    );
    clearTimeout(t);
    return r.ok ? await r.json() : [];
  } catch (e) { return []; }
}

const matNav = () => '<nav><ul>' + Object.entries(MATERIALS).map(([k, m]) => `<li><a href="${BASE}/services/${k}">Аналіз: ${esc(m.name)}</a></li>`).join('') + '</ul></nav>';

const BOT_UA = /bot|crawler|spider|facebookexternalhit|twitterbot|telegrambot|whatsapp|viber|slackbot|linkedinbot|discordbot|vkshare/i;

export default async function middleware(request) {
  const ua = request.headers.get('user-agent') || '';
  if (!BOT_UA.test(ua)) return;

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/$/, '') || '/';
  const matSlug = pathname.startsWith('/services/') ? pathname.slice('/services/'.length) : '';
  const mat = MATERIALS[matSlug];
  if (matSlug && !mat) return;
  const meta = mat ? { img: 'og-services.png', title: mat.title, desc: mat.desc } : PAGE_META[pathname];
  if (!meta) return;

  // Контент для ботів: на сторінках матеріалів — перелік пакетів із посиланнями, на /services — посилання на матеріали
  let body = '';
  if (mat) {
    const pk = await fetchPackages(mat.id);
    body = `<h1>${esc(mat.title)}</h1><p>${esc(mat.desc)}</p>` +
      (pk.length ? '<ul>' + pk.map((p) => `<li><a href="${BASE}/services/${matSlug}?card=${encodeURIComponent(p.slug || '')}">${esc(p.name)}</a>${p.price ? ` — ${esc(p.price)} грн` : ''}${p.short_description ? `<br>${esc(p.short_description)}` : ''}</li>`).join('') + '</ul>' : '') +
      `<p><a href="${BASE}/services">Усі дослідження</a></p>` + matNav();
  } else if (pathname === '/services') {
    body = `<h1>${esc(meta.title)}</h1><p>${esc(meta.desc)}</p>` + matNav();
  }

  const imgUrl = `${BASE}/${meta.img}`;
  const pageUrl = `${BASE}${pathname === '/' ? '' : pathname}`;

  const html = `<!doctype html><html><head>
<meta charset="UTF-8">
<title>${meta.title}</title>
<meta name="description" content="${esc(meta.desc)}">
<link rel="canonical" href="${pageUrl}">
<meta property="og:type" content="website">
<meta property="og:url" content="${pageUrl}">
<meta property="og:title" content="${meta.title}">
<meta property="og:description" content="${meta.desc}">
<meta property="og:image" content="${imgUrl}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="uk_UA">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${meta.title}">
<meta name="twitter:description" content="${meta.desc}">
<meta name="twitter:image" content="${imgUrl}">
</head><body>${body}</body></html>`;

  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}
