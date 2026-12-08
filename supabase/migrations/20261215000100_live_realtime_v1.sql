-- L4: a live page hears at once that something changed, instead of asking every 3 seconds.
-- The signal carries no data (only what changed), on the public topic «live:<session id>»; each page
-- then reads the change through the API, so chat moderation and blocked buyers work as before.

create or replace function public.flashlive_signal_v1(p_session uuid, p_what text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(jsonb_build_object('what', p_what), 'CHANGED', 'live:' || p_session::text, false);
exception when others then
  -- A missed signal only delays the page until its next safety refresh: never fail the write.
  raise warning 'live signal failed: %', sqlerrm;
end;
$$;

create or replace function public.flashlive_signal_row_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_session uuid;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_table_name = 'live_sessions' then
    v_session := r.id;
  elsif tg_table_name = 'live_auction_bids' then
    select a.session_id into v_session from public.live_auctions a where a.id = r.auction_id;
  else
    v_session := r.session_id;
  end if;
  if v_session is not null then
    perform public.flashlive_signal_v1(v_session, tg_argv[0]);
  end if;
  return null;
end;
$$;

create trigger live_chat_messages_signal after insert on public.live_chat_messages
  for each row execute function public.flashlive_signal_row_v1('chat');
create trigger live_chat_messages_hidden_signal after update on public.live_chat_messages
  for each row when (old.hidden_at is distinct from new.hidden_at)
  execute function public.flashlive_signal_row_v1('chat');
create trigger live_sessions_signal after update on public.live_sessions
  for each row
  when (old.status is distinct from new.status or old.pinned_product_id is distinct from new.pinned_product_id
        or old.chat_enabled is distinct from new.chat_enabled or old.title is distinct from new.title)
  execute function public.flashlive_signal_row_v1('session');
create trigger live_session_products_signal after insert or update or delete on public.live_session_products
  for each row execute function public.flashlive_signal_row_v1('session');
create trigger live_auctions_signal after insert or update or delete on public.live_auctions
  for each row execute function public.flashlive_signal_row_v1('auction');
create trigger live_auction_bids_signal after insert on public.live_auction_bids
  for each row execute function public.flashlive_signal_row_v1('auction');

revoke all on function public.flashlive_signal_v1(uuid, text) from public, anon, authenticated;
revoke all on function public.flashlive_signal_row_v1() from public, anon, authenticated;
