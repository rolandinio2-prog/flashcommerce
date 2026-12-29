-- Ops reads the locked delivery codes every 5 seconds: without this it would read every code ever issued.
create index if not exists delivery_pod_challenges_locked_idx
  on public.delivery_pod_challenges (tenant_id, delivery_id)
  where status = 'LOCKED';
