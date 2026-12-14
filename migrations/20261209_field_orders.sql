-- Замовлення з автоматичного відбору: F{YY}NNNN (замість L), зразки FS{YY}NNNNNNN (замість S).
-- Нумерація окрема для кожного префікса. Зворотно сумісно: без kind працює як раніше (L / S).

create or replace function public.admin_create_order(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ex      public.orders%rowtype;
  yy      text := to_char(now() at time zone 'Europe/Kyiv', 'YY');
  kind    text := coalesce(nullif(p->>'kind', ''), 'lab');
  opfx    text;
  spfx    text;
  n       bigint;
  smax    bigint := 0;
  num     text;
  smp     jsonb := '[]'::jsonb;
  s       jsonb;
  i       int := 0;
  oid     uuid := gen_random_uuid();
  ord     jsonb;
  descr   text;
begin
  if kind not in ('lab', 'field') then
    return jsonb_build_object('ok', false, 'error', 'Невідомий тип замовлення');
  end if;
  opfx := case when kind = 'field' then 'F' else 'L' end || yy;
  spfx := case when kind = 'field' then 'FS' else 'S' end || yy;
  if coalesce(p->>'request_id', '') = '' then
    return jsonb_build_object('ok', false, 'error', 'request_id required');
  end if;

  perform pg_advisory_xact_lock(hashtext('laba_order_num'));
  perform pg_advisory_xact_lock(hashtext('laba_sample_num'));

  select * into ex from public.orders where create_request_id = p->>'request_id';
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', ex.id, 'order_num', ex.order_num);
  end if;

  select coalesce(max(substring(order_num from length(opfx) + 1)::bigint), 0) + 1 into n
    from public.orders where order_num ~ ('^' || opfx || '[0-9]+$');
  num := opfx || lpad(n::text, 4, '0');

  select coalesce(max(substring(e->>'num' from length(spfx) + 1)::bigint), 0) into smax
    from public.orders o,
         jsonb_array_elements(case when jsonb_typeof(o.samples) = 'array' then o.samples else '[]'::jsonb end) e
   where e->>'num' ~ ('^' || spfx || '[0-9]+$');

  for s in select * from jsonb_array_elements(coalesce(p->'order'->'samples', '[]'::jsonb)) loop
    i := i + 1;
    smp := smp || jsonb_build_array(
      s || jsonb_build_object('num', spfx || lpad((smax + i)::text, 7, '0'), 'index', i, 'st', 'new'));
  end loop;

  ord := (p->'order') || jsonb_build_object(
    'id', oid, 'order_num', num, 'status', 'new', 'samples', smp,
    'create_request_id', p->>'request_id', 'created_at', now());

  insert into public.orders select * from jsonb_populate_record(null::public.orders, ord);

  descr := 'Замовлення ' || num || ' створено менеджером' ||
           case when coalesce(p->>'created_by','') <> '' then ' ' || (p->>'created_by') else '' end ||
           '; відповідальний: ' || coalesce(nullif(p->'order'->>'manager',''), '—') ||
           '; знижка: ' || coalesce(p->'order'->>'discount', '0') || ' грн' ||
           case when kind = 'field' then '; тип: автоматичний відбір' else '' end;
  insert into public.order_events (order_num, entity_type, entity_id, event_type, actor_id, actor_type, new_values, description)
  values (num, 'order', num, 'order_created', nullif(p->>'created_by',''), 'employee',
          jsonb_build_object('total', p->'order'->'total', 'subtotal', p->'order'->'subtotal',
                             'discount', p->'order'->'discount', 'discount_meta', p->'order'->'discount_meta',
                             'manager', p->'order'->'manager', 'source', 'admin', 'kind', kind),
          descr);

  if p->'order'->'payment_details' is not null and (p->'order'->'payment_details'->>'received_amount') is not null then
    insert into public.order_events (order_num, entity_type, entity_id, event_type, actor_id, actor_type, new_values, description)
    values (num, 'payment', num, 'payment_received', nullif(p->>'created_by',''), 'employee',
            p->'order'->'payment_details',
            'Внесено отриману оплату при створенні замовлення');
  end if;

  return jsonb_build_object('ok', true, 'duplicate', false, 'id', oid, 'order_num', num, 'sample_nums',
    (select coalesce(jsonb_agg(e->>'num'), '[]'::jsonb) from jsonb_array_elements(smp) e));
end;
$$;

revoke all on function public.admin_create_order(jsonb) from public, anon, authenticated;
grant execute on function public.admin_create_order(jsonb) to service_role;

-- Об'єднання зразків: для замовлень з автоматичного відбору новий номер лишається в серії FS{YY}.
do $patch$
declare d text;
begin
  d := pg_get_functiondef('public.merge_order_samples(uuid,integer[])'::regprocedure);
  if d like '%^FS%' then return; end if;
  d := replace(d, 'first_s := o.samples -> idx[1];',
    E'first_s := o.samples -> idx[1];\n  if (first_s ->> ''num'') ~ ''^FS'' then prefix := ''FS'' || to_char(now() at time zone ''utc'', ''YY''); end if;');
  if d not like '%^FS%' then raise exception 'merge_order_samples patch failed'; end if;
  execute d;
end
$patch$;
