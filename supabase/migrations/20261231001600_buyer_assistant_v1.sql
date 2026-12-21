-- Buyer chat assistant (design/chat/PLAN.md, stage C1).
-- A conversation belongs to one store branch, or to FastPay support when tenant_id is null.
-- The buyer reaches it with a random token (only its hash is kept); the store answers from Ops.

create table public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete cascade,
  access_hash text not null,
  -- BOT: the assistant answers. HANDOFF: waiting for or talking with a person. CLOSED: the store closed it.
  status text not null default 'BOT' check (status in ('BOT', 'HANDOFF', 'CLOSED')),
  -- The pilot quota ran out when the conversation started: only a person answers.
  ai_enabled boolean not null default true,
  handoff_reason text,
  handoff_at timestamptz,
  order_id uuid references public.orders(id) on delete set null,
  staff_unread boolean not null default false,
  -- Set while the assistant writes a reply, so one buyer message is answered at a time.
  busy_until timestamptz,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  check ((tenant_id is null) = (branch_id is null))
);

create index assistant_conversations_inbox_idx
  on public.assistant_conversations (tenant_id, branch_id, status, last_message_at desc);
create index assistant_conversations_age_idx
  on public.assistant_conversations (last_message_at);

create table public.assistant_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.assistant_conversations(id) on delete cascade,
  author text not null check (author in ('BUYER', 'ASSISTANT', 'STAFF', 'SYSTEM')),
  staff_user_id uuid,
  staff_name text,
  body text not null check (char_length(body) between 1 and 2000),
  -- Product and order cards shown under an assistant message.
  cards jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index assistant_messages_conversation_idx
  on public.assistant_messages (conversation_id, id);

-- Monthly usage per store (scope 'tenant:<uuid>') or for FastPay support (scope 'fastpay').
create table public.assistant_usage (
  scope text not null,
  month date not null,
  conversations integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cache_read_tokens bigint not null default 0,
  cache_write_tokens bigint not null default 0,
  cost_micro_usd bigint not null default 0,
  primary key (scope, month)
);

alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;
alter table public.assistant_usage enable row level security;
revoke all on public.assistant_conversations from anon, authenticated;
revoke all on public.assistant_messages from anon, authenticated;
revoke all on public.assistant_usage from anon, authenticated;
