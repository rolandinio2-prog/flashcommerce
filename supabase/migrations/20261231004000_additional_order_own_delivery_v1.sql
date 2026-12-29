-- An additional order travels in the delivery of the first one. When its payment expires or fails it leaves that
-- delivery, so the first order does not wait for it; a released membership is never reopened. The buyer can still
-- pay with a new QR, and then the order had no delivery at all: it was paid and nobody took it. Now it gets its
-- own, to the same door. The buyer is not charged for it.
create or replace function public.flashdelivery_sync_additional_membership_payment_v1()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_delivery_id uuid;
begin
  if new.order_type <> 'DELIVERY'
     or new.payment_status is not distinct from old.payment_status then
    return new;
  end if;

  if new.payment_status in ('PAID', 'NOT_REQUIRED') then
    update public.delivery_order_memberships
       set membership_status = 'ACTIVE', updated_at = now()
     where tenant_id = new.tenant_id
       and branch_id = new.branch_id
       and order_id = new.id
       and role = 'ADDITIONAL'
       and membership_status = 'PENDING';

    if not found
       and new.status <> 'CANCELLED'
       and not exists (
         select 1 from public.delivery_order_memberships m
          where m.tenant_id = new.tenant_id
            and m.branch_id = new.branch_id
            and m.order_id = new.id
            and m.membership_status in ('PENDING', 'ACTIVE')
       ) then
      -- The trigger on deliveries adds the order as its PRIMARY member.
      insert into public.deliveries (
        tenant_id, branch_id, order_id, zone_id, status, recipient_name, recipient_phone, address_text,
        address_reference, destination, quoted_delivery_fee, distance_meters, eta_min_minutes, eta_max_minutes
      )
      select d.tenant_id, d.branch_id, new.id, d.zone_id, 'CREATED', d.recipient_name, d.recipient_phone, d.address_text,
             d.address_reference, d.destination, 0, d.distance_meters, d.eta_min_minutes, d.eta_max_minutes
        from public.delivery_order_memberships m
        join public.deliveries d
          on d.tenant_id = m.tenant_id and d.branch_id = m.branch_id and d.id = m.delivery_id
       where m.tenant_id = new.tenant_id
         and m.branch_id = new.branch_id
         and m.order_id = new.id
         and m.membership_status = 'RELEASED'
         and m.release_reason like 'PAYMENT_%'
       order by m.released_at desc
       limit 1
      returning id into v_delivery_id;

      if v_delivery_id is not null then
        insert into public.delivery_events (
          tenant_id, branch_id, delivery_id, event_type, from_status, to_status, actor_type, actor_reference, payload
        ) values (
          new.tenant_id, new.branch_id, v_delivery_id, 'DELIVERY_CREATED', null, 'CREATED', 'SYSTEM', 'PAID_AFTER_RELEASE',
          jsonb_build_object('orderId', new.id::text)
        );
      end if;
    end if;
  elsif new.payment_status in ('FAILED', 'EXPIRED', 'CANCELLED', 'REFUNDED') then
    update public.delivery_order_memberships
       set membership_status = 'RELEASED',
           released_at = now(),
           release_reason = 'PAYMENT_' || new.payment_status,
           updated_at = now()
     where tenant_id = new.tenant_id
       and branch_id = new.branch_id
       and order_id = new.id
       and role = 'ADDITIONAL'
       and membership_status = 'PENDING';
  end if;

  return new;
end;
$function$;
revoke all on function public.flashdelivery_sync_additional_membership_payment_v1() from public, anon, authenticated;
