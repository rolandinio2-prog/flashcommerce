/**
 * Deleting a buyer account, in SQL (design/auth/PLAN.md, stage 6). $1 is always the FastPay customer.
 *
 * An order is the buyer's when it was placed with one of their store accounts or won in an auction. Orders
 * placed as a guest with the same phone, which the buyer has just proven, are cleaned too once they are over,
 * but they never prevent the deletion: anyone can type a phone.
 */
const MINE = `
  me as (select id, phone_normalized as phone from public.fastpay_customers where id=$1::uuid),
  accounts as (select a.id from public.customer_accounts a join me on a.fastpay_customer_id=me.id),
  mine as (
    select o.* from public.orders o where o.customer_account_id in (select id from accounts)
    union
    select o.* from public.live_auctions w join public.orders o on o.id=w.order_id
     where w.winner_customer_account_id in (select id from accounts))`;

/** An unpaid order nobody accepted is over after a day: it can no longer be paid or prepared. */
const IN_PROGRESS = `(
  (o.status in ('PENDING','CONFIRMED','PREPARING','READY') and not (
     o.status='PENDING' and o.payment_status not in ('PAID','REVIEW_REQUIRED')
     and greatest(o.created_at, o.scheduled_for) < now()-interval '24 hours'))
  or (o.status <> 'CANCELLED' and exists (
     select 1 from public.order_shipments h where h.order_id=o.id and h.status='PENDING')))`;

/** Money on its way back to the buyer, or that the store still has to register. */
const REFUND_DUE = `(
  exists (select 1 from public.order_refunds f
            left join public.payout_items i on i.id=f.payout_item_id
            left join public.payout_batches b on b.id=i.batch_id
           where f.order_id=o.id and b.status is distinct from 'PAID')
  or (o.status='CANCELLED'
      and exists (select 1 from public.order_payments p where p.order_id=o.id and p.method='QR' and p.status='PAID')
      and exists (select 1 from public.tenant_ledger_entries e where e.order_id=o.id and e.kind='SALE')
      and not exists (select 1 from public.order_refunds f where f.order_id=o.id)))`;

/** What has to end first, most urgent kind first. */
export const BLOCKERS = `with ${MINE}
  select kind, store, order_number, tracking_token from (
    select 1 as sort, 'AUCTION' as kind, t.name as store, o.order_number::text, o.tracking_token::text, w.closed_at as at
      from public.live_auctions w join public.tenants t on t.id=w.tenant_id left join public.orders o on o.id=w.order_id
     where w.winner_customer_account_id in (select id from accounts) and w.outcome='PENDING_PAYMENT'
    union all
    select 1, 'AUCTION', t.name, null, null, w.started_at
      from public.live_auctions w join public.tenants t on t.id=w.tenant_id
     where w.status='RUNNING' and (select b.customer_account_id from public.live_auction_bids b
             where b.auction_id=w.id order by b.amount desc, b.id limit 1) in (select id from accounts)
    union all
    select 2, 'ORDER', t.name, o.order_number::text, o.tracking_token::text, o.created_at
      from mine o join public.tenants t on t.id=o.tenant_id
     where ${IN_PROGRESS} and not exists (
       select 1 from public.live_auctions w where w.order_id=o.id and w.outcome='PENDING_PAYMENT')
    union all
    select 3, 'REFUND', t.name, o.order_number::text, o.tracking_token::text, o.created_at
      from mine o join public.tenants t on t.id=o.tenant_id where ${REFUND_DUE}
    union all
    select 4, 'RESERVATION', t.name, null, null, r.reserved_for
      from public.table_reservations r join public.tenants t on t.id=r.tenant_id join me
        on right(regexp_replace(r.customer_phone, '\\D', '', 'g'), 8)=me.phone
     where r.source='WEB' and (r.status='SEATED' or (r.status in ('PENDING','CONFIRMED') and r.reserved_until>now()))
  ) b order by sort, at desc limit 20`;

const GONE_NAME = 'Cliente eliminado';
const GONE_PHONE = '00000000';

/**
 * Orders lose who bought and where they live; products, amounts and dates stay, the store's accounts need them.
 * Kept until the accountant or the lawyer says for how long (docs/ATENDER-PEDIDOS-DE-DATOS.md): the bank account of
 * a refund and the document of who picks up a parcel.
 */
export const CLEAN_ORDERS = `with ${MINE},
  over as (
    select id from mine
    union
    select o.id from public.orders o join me on right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8)=me.phone
     where o.customer_account_id is null and o.order_origin <> 'COURIER_REQUEST'
       and not ${IN_PROGRESS} and not ${REFUND_DUE}),
  orders as (
    update public.orders set customer_name='${GONE_NAME}', customer_phone=null, customer_notes=null, delivery_address=null
     where id in (select id from over) returning id),
  deliveries as (
    update public.deliveries d
       set recipient_name='${GONE_NAME}', recipient_phone='${GONE_PHONE}', address_text='Dirección eliminada', address_reference=null,
           -- About a kilometre around: the zone and its price still make sense, the door does not show.
           destination=gis.ST_SnapToGrid(d.destination::gis.geometry, 0.01)::gis.geography
     where d.courier_client_id is null and d.order_id in (select id from over) returning 1),
  holds as (
    update public.live_hold_orders set customer_name='${GONE_NAME}', customer_phone='${GONE_PHONE}'
     where order_id in (select id from over) returning 1),
  receipts as (
    update public.sale_receipts set customer_name=null, customer_document=null
     where order_id in (select id from over) returning 1),
  notices as (delete from public.push_order_subscriptions where order_id in (select id from over) returning 1)
  select count(*)::int as orders from orders`;

/** Runs before the store accounts go: these rows are found through them. */
export const CLEAN_REST = [
  `with ${MINE} update public.table_reservations r
      set customer_name='${GONE_NAME}', customer_phone='${GONE_PHONE}', customer_notes=null
     from me where right(regexp_replace(r.customer_phone, '\\D', '', 'g'), 8)=me.phone
      and not (r.status='SEATED' or (r.status in ('PENDING','CONFIRMED') and r.reserved_until>now()))`,
  `with ${MINE} update public.live_chat_messages set author_name='Cliente', customer_account_id=null
     where customer_account_id in (select id from accounts)`,
  `with ${MINE} update public.live_auction_bids set bidder_name='Cliente' where customer_account_id in (select id from accounts)`,
  `with ${MINE} delete from public.checkout_drafts where customer_account_id in (select id from accounts)`,
  // Takes the sessions of each store with it.
  'delete from public.customer_accounts where fastpay_customer_id=$1::uuid',
  `delete from public.fastpay_signup_tickets t using public.fastpay_customers c
     where c.id=$1::uuid and t.phone_normalized=c.phone_normalized`,
  `delete from public.fastpay_oauth_tickets t using public.fastpay_customers c
     where c.id=$1::uuid and (t.phone_normalized=c.phone_normalized or exists (
       select 1 from public.fastpay_customer_identities i where i.customer_id=c.id and i.provider=t.provider and i.subject=t.subject))`,
  // A row left behind would keep that Google or Apple account from ever signing up again.
  'delete from public.fastpay_customer_identities where customer_id=$1::uuid',
  'delete from public.fastpay_customer_sessions where customer_id=$1::uuid',
  // Every store's contact card for this phone, with its tags and note (design/crm/PLAN.md).
  `delete from public.fastpay_store_contacts s using public.fastpay_customers c
     where c.id=$1::uuid and s.phone=c.phone_normalized`,
  // Promotion consents in every store go; the stores' send logs keep the count, not the phone.
  `delete from public.fastpay_promo_consents k using public.fastpay_customers c
     where c.id=$1::uuid and k.phone=c.phone_normalized`,
  `update public.fastpay_promo_messages m set phone='${GONE_PHONE}' from public.fastpay_customers c
     where c.id=$1::uuid and m.phone=c.phone_normalized`,
  `update public.fastpay_customers set status='DELETED', deleted_at=now(), first_name=null, last_name=null,
          phone_normalized=null, email=null, email_verified_at=null, marketing_accepted_at=null where id=$1::uuid`,
];
