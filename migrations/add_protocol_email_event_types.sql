-- Типи подій для відправки протоколів клієнту (api/protocol-send.js)
insert into event_types (event_type, label, icon, color, sort_order) values
  ('protocol_emailed',      'Протоколи надіслано клієнту',   '✉️', '#7C3AED', 35),
  ('protocol_email_failed', 'Не вдалося надіслати протоколи', '⚠️', '#DC2626', 36)
on conflict (event_type) do nothing;
