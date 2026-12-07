/*! Помічник Роберт / LABA. Підключення:
<script src="https://<хост>/assistant-widget.js" data-endpoint="https://<хост>/api/assistant/chat" defer></script>
Без data-endpoint працює демо-режим. Збирається з assistant-widget.src.js (tools/build-widget.py).
Підхопити вже наявну кнопку сайту: data-trigger-text="Потрібна підказка" або data-trigger=".css-селектор".
Карта розділів сайту: window.ZemAssistantConfig = { sitemap: [...] } до підключення скрипта. */
(function () {
  var script = document.currentScript;
  var d = (script && script.dataset) || {};
  var cfg = {
    endpoint: d.endpoint || '',
    name: d.name || 'Роберт',
    accent: d.accent || '#D4FF00',
    ink: d.ink || '#111111',
    pillText: d.pillText || 'Потрібна підказка?',
    trigger: d.trigger || '',
    triggerText: d.triggerText || '',
  };
  var G = window.ZemAssistantConfig || {};
  // id мають збігатися з data/sitemap.json на сервері. text: напис елемента меню сайту, selector: CSS-селектор, url: перехід за адресою.
  var SITEMAP = G.sitemap || [
    { id: 'services', label: 'Каталог досліджень', call: ['goServices'] },
    { id: 'order_sampling', label: 'Замовити відбір проб', call: ['navigate', 'order-sampling'] },
    { id: 'status', label: 'Статус замовлення', call: ['navigate', 'status'] },
    { id: 'sampling', label: 'Як відібрати зразок', call: ['navigate', 'sampling'] },
    { id: 'blog', label: 'Агрономічний гід', call: ['navigate', 'blog'] },
    { id: 'methods', label: 'Методи й стандарти', call: ['navigate', 'methods'] },
    { id: 'callback', label: 'Отримати консультацію', call: ['openCallModal', 'Помічник'] },
    { id: 'contacts', label: 'Контакти', call: ['navigate', 'contacts'] },
    { id: 'for_labs', label: 'Для лабораторій', call: ['navigate', 'for-labs'] },
    { id: 'about', label: 'Про LABA', call: ['navigate', 'about'] },
    { id: 'checkout', label: 'Кошик', call: ['navigate', 'checkout'] },
    { id: 'home', label: 'На головну', call: ['navigate', 'home'] },
  ];
  var IMG = { wave: '{{WAVE}}', head: '{{HEAD}}', book: '{{BOOK}}' };

  var prev = document.getElementById('zem-assistant-host');
  if (prev) prev.remove();
  var host = document.createElement('div');
  host.id = 'zem-assistant-host';
  host.style.cssText = 'position:fixed;right:0;bottom:0;z-index:2147483000;';
  var root = host.attachShadow({ mode: 'open' });

  var css =
    ':host{all:initial}[hidden]{display:none!important}*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}' +
    '.wrap{position:fixed;right:14px;bottom:6px;display:flex;flex-direction:column;align-items:flex-end}' +
    '.mascot{background:none;border:0;padding:0;cursor:pointer;line-height:0;-webkit-tap-highlight-color:transparent;border-radius:12px;animation:rise .45s cubic-bezier(.2,1.2,.4,1)}' +
    '.mascot:focus-visible{outline:3px solid ' + cfg.accent + ';outline-offset:2px}' +
    '.mascot img{height:175px;width:auto;display:block;transform-origin:50% 100%;animation:float 3.4s ease-in-out infinite;filter:drop-shadow(0 8px 6px rgba(0,0,0,.22))}' +
    '.mascot:hover img{animation:wiggle .7s ease-in-out 2}' +
    '.mascot.thinking img{animation:float 1.6s ease-in-out infinite,glow 1s ease-in-out infinite}' +
    '@keyframes rise{from{transform:translateY(110%);opacity:0}}' +
    '@keyframes float{50%{transform:translateY(-5px) rotate(-1deg)}}' +
    '@keyframes wiggle{25%{transform:rotate(-4deg)}75%{transform:rotate(4deg)}}' +
    '@keyframes glow{50%{filter:drop-shadow(0 0 14px ' + cfg.accent + ') drop-shadow(0 8px 6px rgba(0,0,0,.22))}}' +
    '.pill{display:flex;align-items:center;gap:10px;padding:6px 18px 6px 6px;border-radius:999px;border:1.5px solid ' + cfg.accent + ';background:#f6ffd1;color:' + cfg.ink + ';font-size:15px;font-weight:500;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.14);animation:pop .3s ease-out}' +
    '.pill:hover{background:' + cfg.accent + '}' +
    '.pill .pav{width:38px;height:38px;border-radius:10px;background:#fff;border:1.5px solid ' + cfg.ink + ';display:flex;align-items:center;justify-content:center;overflow:hidden}' +
    '.pill .pav img{width:32px;height:auto}' +
    '@keyframes pop{from{opacity:0;transform:translateY(6px) scale(.96)}}' +
    '.go{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;border:1.5px solid ' + cfg.ink + ';background:' + cfg.accent + ';color:' + cfg.ink + ';border-radius:12px;padding:7px 12px;font-size:13px;font-weight:700;cursor:pointer}' +
    '.go:hover{filter:brightness(.93)}' +
    '.panel{width:350px;max-width:calc(100vw - 24px);height:480px;max-height:calc(100vh - 205px);background:#fff;border:2px solid ' + cfg.ink + ';border-radius:18px;box-shadow:0 14px 38px rgba(0,0,0,.28);display:flex;flex-direction:column;overflow:hidden;margin:0 0 6px;animation:pop .2s ease-out}' +
    '.head{background:' + cfg.ink + ';color:#fff;padding:9px 12px;display:flex;align-items:center;gap:10px;font-weight:600}' +
    '.head .av{width:38px;height:38px;border-radius:50%;background:#fff;flex:none;display:flex;align-items:center;justify-content:center;overflow:hidden}' +
    '.head .av img{width:34px;height:auto}' +
    '.head small{font-weight:400;opacity:.75;display:block;font-size:11px}' +
    '.head small:before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:' + cfg.accent + ';margin-right:5px}' +
    '.head .grow{flex:1}.head button{background:none;border:0;color:#fff;font-size:22px;cursor:pointer}' +
    '.log{flex:1;overflow:auto;padding:12px;background:#F1F1ED;display:flex;flex-direction:column;gap:8px}' +
    '.m{max-width:85%;padding:8px 11px;border-radius:14px;font-size:14px;line-height:1.4;word-wrap:break-word}' +
    '.m.bot{background:#fff;color:' + cfg.ink + ';border:1px solid #dcdcd6;align-self:flex-start;border-bottom-left-radius:4px}' +
    '.m.me{background:' + cfg.accent + ';color:' + cfg.ink + ';align-self:flex-end;border-bottom-right-radius:4px;font-weight:500}' +
    '.hero{display:flex;align-items:flex-end;gap:6px;align-self:flex-start;max-width:96%}' +
    '.hero img{width:64px;height:auto;flex:none;margin-bottom:-2px}.hero .m{max-width:none}' +
    '.chips{display:flex;flex-wrap:wrap;gap:6px}' +
    '.chip{border:1.5px solid ' + cfg.ink + ';background:#fff;color:' + cfg.ink + ';border-radius:16px;padding:6px 11px;font-size:13px;cursor:pointer}' +
    '.chip:hover{background:' + cfg.accent + '}' +
    '.dots span{display:inline-block;width:6px;height:6px;margin:0 2px;border-radius:50%;background:' + cfg.ink + ';opacity:.4;animation:dot 1s infinite}' +
    '.dots span:nth-child(2){animation-delay:.15s}.dots span:nth-child(3){animation-delay:.3s}' +
    '@keyframes dot{50%{opacity:1;transform:translateY(-3px)}}' +
    'form{display:flex;gap:6px;padding:8px;border-top:1px solid #dcdcd6;background:#fff}' +
    'input{flex:1;min-width:0;border:1.5px solid #c9c9c2;border-radius:10px;padding:9px 10px;font-size:14px;outline:none}' +
    'input:focus{border-color:' + cfg.ink + '}' +
    'form button{flex:none;border:0;border-radius:10px;background:' + cfg.accent + ';color:' + cfg.ink + ';padding:0 14px;font-size:14px;font-weight:700;cursor:pointer}' +
    'form button:hover{filter:brightness(.93)}' +
    '@media (max-width:480px){.mascot img{height:112px}.panel{height:70vh}}' +
    '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';

  root.innerHTML =
    '<style>' + css + '</style><div class="wrap">' +
    '<div class="panel" role="dialog" aria-label="Чат із помічником" hidden>' +
    '<div class="head"><span class="av"><img alt="" src="' + IMG.head + '"></span><span class="grow">' + cfg.name + '<small>Помічник LABA · на звʼязку</small></span><button class="close" aria-label="Закрити чат">×</button></div>' +
    '<div class="log" aria-live="polite"></div>' +
    '<form><input type="text" maxlength="600" placeholder="Напишіть питання..." aria-label="Повідомлення" autocomplete="off"><button type="submit">Надіслати</button></form></div>' +
    '<button class="mascot" aria-label="Помічник ' + cfg.name + ': показати чи сховати чат" hidden><img alt="" src="' + IMG.wave + '"></button>' +
    '<button class="pill" hidden><span class="pav"><img alt="" src="' + IMG.head + '"></span><span class="pt"></span></button></div>';

  var $ = function (s) { return root.querySelector(s); };
  var pill = $('.pill'), panel = $('.panel'), log = $('.log'), form = $('form'), input = $('input'), mascot = $('.mascot');
  $('.pt').textContent = cfg.pillText;

  var sid;
  try { sid = sessionStorage.getItem('zm_sid'); } catch (e) {}
  if (!sid) {
    sid = 'w' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { sessionStorage.setItem('zm_sid', sid); } catch (e) {}
  }
  function flag(k, v) { try { if (v) sessionStorage.setItem(k, '1'); return sessionStorage.getItem(k) === '1'; } catch (e) { return false; } }

  function esc(t) { return t.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(t) { return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>'); }
  function add(html, who) {
    var el = document.createElement('div');
    el.className = 'm ' + who;
    el.innerHTML = html;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  var CHIPS = ['Покажи, де що на сайті', 'Як відібрати пробу?', 'Скільки коштує відбір?', 'Які аналізи потрібні?', 'Звʼязатися з менеджером'];
  var started = false;

  function norm(t) { return (t || '').replace(/\s+/g, ' ').trim(); }
  function visible(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function findTarget(item) {
    if (item.selector) { var q = document.querySelector(item.selector); if (q) return q; }
    if (!item.text) return null;
    var want = item.text.toLowerCase(), best = null;
    var els = document.querySelectorAll('a,button,[role=button],nav li,header li,li,span,div');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (host.contains(el) || !visible(el)) continue;
      var t = norm(el.textContent).toLowerCase();
      if (t.indexOf(want) !== 0 || t.length > want.length + 3) continue;
      if (!best || el.getBoundingClientRect().height < best.getBoundingClientRect().height ||
          (el.matches('a,button,[role=button]') && !best.matches('a,button,[role=button]'))) best = el;
    }
    return best;
  }
  function highlight(el) {
    var old = el.style.outline, oldOff = el.style.outlineOffset;
    el.style.outline = '3px solid ' + cfg.accent; el.style.outlineOffset = '3px';
    setTimeout(function () { el.style.outline = old; el.style.outlineOffset = oldOff; }, 2200);
  }
  function go(id) {
    var item = null;
    for (var i = 0; i < SITEMAP.length; i++) if (SITEMAP[i].id === id) item = SITEMAP[i];
    if (!item) return;
    if (item.url) { location.href = item.url; return; }
    if (item.call && typeof window[item.call[0]] === 'function') {
      if (window.innerWidth < 700) minimize();
      try { var mm = document.getElementById('megaMenu'); if (mm && mm.classList.contains('open') && window.closeMegaMenu) window.closeMegaMenu(); } catch (e) {}
      window[item.call[0]].apply(window, item.call.slice(1));
      try { window.scrollTo(0, 0); } catch (e) {}
      return;
    }
    var el = findTarget(item);
    if (!el) { add(esc('Не знайшов розділу «' + item.label + '» на цій сторінці. Спробуйте відкрити його через меню сайту.'), 'bot'); return; }
    if (window.innerWidth < 700) minimize();
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    highlight(el);
    setTimeout(function () { el.click(); }, 350);
  }
  function goButton(item) {
    var b = document.createElement('button');
    b.className = 'go'; b.type = 'button'; b.textContent = 'Перейти: ' + item.label;
    b.onclick = function () { go(item.id); };
    return b;
  }
  function labelFor(id) { for (var i = 0; i < SITEMAP.length; i++) if (SITEMAP[i].id === id) return SITEMAP[i]; return null; }
  function chipRow(labels, onPick) {
    var c = document.createElement('div');
    c.className = 'chips';
    labels.forEach(function (l) {
      var b = document.createElement('button');
      b.className = 'chip'; b.type = 'button'; b.textContent = l.text;
      b.onclick = function () { c.remove(); onPick(l); };
      c.appendChild(b);
    });
    log.appendChild(c); log.scrollTop = log.scrollHeight;
  }
  function showNav() {
    add(esc('Куди перейти? Натисніть розділ, і я проведу.'), 'bot');
    chipRow(SITEMAP.map(function (i) { return { text: i.label, id: i.id }; }), function (l) {
      add(esc(l.text), 'me');
      add(esc('Показую: ' + l.text), 'bot');
      go(l.id);
    });
  }
  function start() {
    if (started) return;
    started = true;
    var hero = document.createElement('div');
    hero.className = 'hero';
    hero.innerHTML = '<img alt="" src="' + IMG.book + '"><div class="m bot">' +
      fmt('Привіт! Я ' + cfg.name + ', робот LABA. Допоможу вибрати аналіз, підкажу по відбору проб і орієнтовній вартості, а ще покажу, де що на сайті. З чого почнемо?') + '</div>';
    log.appendChild(hero);
    chipRow(CHIPS.map(function (t) { return { text: t }; }), function (l) {
      if (l.text === CHIPS[0]) { add(esc(l.text), 'me'); showNav(); } else send(l.text);
    });
  }

  // стани: pill (згорнуто до кнопки) | open (робот і чат) | min (лише робот)
  var external = null, extPrev = '';
  function setLauncherVisible(v) {
    if (external) external.style.visibility = v ? extPrev : 'hidden';
    else pill.hidden = !v;
  }
  function open() { setLauncherVisible(false); mascot.hidden = false; panel.hidden = false; start(); input.focus(); }
  function minimize() { panel.hidden = true; }
  function dismiss() { panel.hidden = true; mascot.hidden = true; setLauncherVisible(true); }
  mascot.onclick = function () { panel.hidden ? open() : minimize(); };
  $('.close').onclick = dismiss;
  pill.onclick = open;
  root.addEventListener('keydown', function (e) { if (e.key === 'Escape') dismiss(); });

  // підхоплюємо вже наявну кнопку сайту
  function climb(el) {
    var t = norm(el.textContent);
    while (el.parentElement && el.parentElement !== document.body && norm(el.parentElement.textContent) === t) {
      var r = el.parentElement.getBoundingClientRect();
      if (r.width > 420 || r.height > 140) break;
      el = el.parentElement;
    }
    return el;
  }
  function bindExternal(el) {
    external = el; extPrev = el.style.visibility || '';
    el.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); open(); }, true);
  }
  function lookup() {
    var el = null;
    if (cfg.trigger) el = document.querySelector(cfg.trigger);
    else if (cfg.triggerText) {
      var want = cfg.triggerText.toLowerCase(), all = document.body.querySelectorAll('button,a,[role=button],div,span'), best = null;
      for (var i = 0; i < all.length; i++) {
        var n = all[i];
        if (host.contains(n) || !visible(n)) continue;
        var t = norm(n.textContent).toLowerCase();
        if (t.indexOf(want) === -1 || t.length > want.length + 12) continue;
        if (!best || n.textContent.length <= best.textContent.length) best = n;
      }
      el = best && climb(best);
    }
    return el;
  }
  if (cfg.trigger || cfg.triggerText) {
    var tries = 0, timer = setInterval(function () {
      var el = lookup();
      if (el) { clearInterval(timer); bindExternal(el); }
      else if (++tries > 20) { clearInterval(timer); pill.hidden = false; }
    }, 500);
  } else pill.hidden = false;

  window.ZemAssistant = { open: open, close: dismiss, go: go, ask: function (t) { open(); send(t); } };

  var busy = false, hist = [];
  function demoReply(t) {
    t = t.toLowerCase();
    if (/відібр/.test(t) && /пробу|проб/.test(t)) return 'Демо-режим: тут я розповім, як правильно відібрати пробу ґрунту, води чи добрив і що з нею робити далі.';
    if (/де |знайти|навігац|розділ|меню|кошик/.test(t)) return 'Демо-режим: тут я підкажу розділ сайту і покажу кнопку «Перейти».';
    if (/коштує|ціна|вартість/.test(t)) return 'Демо-режим: тут я порахую орієнтовну вартість за площею (га) і місцем робіт.';
    return 'Це демо-режим: справжня відповідь зʼявиться, коли віджет підключено до бекенду.';
  }
  function send(text) {
    text = (text || '').trim();
    if (!text || busy) return;
    busy = true;
    mascot.classList.add('thinking');
    add(esc(text), 'me');
    var typing = add('<span class="dots"><span></span><span></span><span></span></span>', 'bot');
    function done(reply, actions) {
      typing.innerHTML = fmt(reply);
      (actions || []).forEach(function (a) { var it = labelFor(a.id); if (it) log.appendChild(goButton(it)); });
      busy = false; mascot.classList.remove('thinking'); log.scrollTop = log.scrollHeight;
    }
    if (!cfg.endpoint) { setTimeout(function () { done(demoReply(text)); }, 900); return; }
    fetch(cfg.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: hist.concat([{ role: 'user', text: text }]), page: location.href }),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (x.ok) { hist.push({ role: 'user', text: text }, { role: 'assistant', text: x.j.reply }); hist = hist.slice(-10); done(x.j.reply, x.j.actions); }
        else done(x.j.error || 'Щось пішло не так.');
      })
      .catch(function () { done('Не вдалося звʼязатися з сервером. Залиште номер телефону на сайті, і менеджер вам зателефонує.'); });
  }
  form.onsubmit = function (e) { e.preventDefault(); var v = input.value; input.value = ''; send(v); };

  document.body.appendChild(host);
})();
