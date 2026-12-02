-- Welcome-promo (LABA15): IPs, з яких уже оформлено замовлення.
-- Зберігаємо лише HMAC-хеш IP, не сам IP.
create table if not exists public.welcome_ip_purchases (
  ip_hash    text primary key,
  created_at timestamptz not null default now()
);
alter table public.welcome_ip_purchases enable row level security;
-- Доступ лише через service key з серверних функцій (політик для anon немає).
