-- L4: the live signals move to a private topic. A page gets a short-lived pass from the API
-- (POST live/sessions/:id/realtime, claim live_topic) that lets it LISTEN to «live:<id>» only; there is no
-- insert policy, so nobody but the database can send on it (the public topic let anyone send fake signals).

create or replace function public.flashlive_signal_v1(p_session uuid, p_what text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(jsonb_build_object('what', p_what), 'CHANGED', 'live:' || p_session::text, true);
exception when others then
  -- A missed signal only delays the page until its next safety refresh: never fail the write.
  raise warning 'live signal failed: %', sqlerrm;
end;
$$;

revoke all on function public.flashlive_signal_v1(uuid, text) from public, anon, authenticated;

drop policy if exists live_realtime_receive_v1 on realtime.messages;
create policy live_realtime_receive_v1
on realtime.messages
for select
to authenticated
using (
  (select realtime.topic()) like 'live:%'
  and (select realtime.topic()) = (select auth.jwt()->>'live_topic')
  and realtime.messages.topic = realtime.topic()
  and realtime.messages.extension in ('broadcast')
);

-- The delivery monitor's restrictive policy applied to every topic and blocked the live topics too. It keeps
-- its exact checks for «delivery-monitor:…» topics and no longer applies to other topics.
drop policy if exists delivery_monitor_session_receive_v2 on realtime.messages;
create policy delivery_monitor_session_receive_v2
on realtime.messages
as restrictive
for select
to authenticated
using (
  (select realtime.topic()) not like 'delivery-monitor:%'
  or (
    realtime.messages.extension = 'broadcast'
    and realtime.messages.topic = realtime.topic()
    and (select public.delivery_monitor_session_receive_v2())
  )
);
