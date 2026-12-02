begin;

create table private.store_rate_limits (
  bucket text primary key,
  attempts integer not null,
  expires_at timestamptz not null
);
create index store_rate_expires on private.store_rate_limits (expires_at);
create table private.store_auth_state (
  actor uuid primary key,
  epoch integer not null default 0,
  recovery_until timestamptz,
  resetting_until timestamptz
);
create table private.store_sessions (
  session_key text primary key,
  actor uuid not null,
  expires_at timestamptz not null,
  idle_until timestamptz not null
);
create index store_sessions_actor on private.store_sessions(actor);
create table private.store_audit (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default now(),
  actor text,
  action text not null check (action in ('login_success','login_failure','password_change',
    'product_create','product_update','product_delete','settings_update','order_update')),
  target text check (length(target) <= 80)
);
alter table private.store_rate_limits enable row level security;
alter table private.store_auth_state enable row level security;
alter table private.store_sessions enable row level security;
alter table private.store_audit enable row level security;

create function public.store_take_limit(bucket_key text, max_attempts integer, window_seconds integer) returns integer
language plpgsql security definer set search_path = ''
as $$
declare blocked_until timestamptz;
begin
  delete from private.store_rate_limits where expires_at <= now();
  insert into private.store_rate_limits as limits values (bucket_key, 1, now() + make_interval(secs => window_seconds))
  on conflict (bucket) do update set attempts = limits.attempts + 1
  where limits.attempts < max_attempts;
  if found then return 0; end if;
  select expires_at into blocked_until from private.store_rate_limits where bucket = bucket_key;
  return greatest(1, ceil(extract(epoch from blocked_until - now()))::integer);
end;
$$;

create function public.store_auth_epoch(actor_id uuid) returns integer
language sql stable security definer set search_path = ''
as $$ select coalesce((select epoch from private.store_auth_state where actor = actor_id), 0); $$;

create function public.store_session_issue(actor_id uuid, expected_epoch integer, token_hash text, ttl integer)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from auth.users where id = actor_id for share;
  if not found or public.store_auth_epoch(actor_id) <> expected_epoch then return false; end if;
  delete from private.store_sessions where expires_at <= now() or idle_until <= now();
  insert into private.store_sessions values (token_hash, actor_id, now() + make_interval(secs => ttl), now() + interval '15 minutes');
  return true;
end;
$$;

create function public.store_session_use(actor_id uuid, actor_email text, token_hash text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update private.store_sessions set idle_until = now() + interval '15 minutes'
  where session_key = token_hash and actor = actor_id and expires_at > now() and idle_until > now()
    and exists (select 1 from auth.users where id = actor_id and lower(email) = actor_email);
  return found;
end;
$$;

create function public.store_session_revoke(actor_id uuid, token_hash text) returns void
language sql security definer set search_path = ''
as $$ delete from private.store_sessions where session_key = token_hash and actor = actor_id; $$;

create function public.store_recovery_window(actor_id uuid, expected_epoch integer, issue boolean) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if issue then
    perform 1 from auth.users where id = actor_id for share;
    if not found or public.store_auth_epoch(actor_id) <> expected_epoch then return false; end if;
    insert into private.store_auth_state (actor, recovery_until) values (actor_id, now() + interval '10 minutes')
    on conflict (actor) do update set recovery_until = excluded.recovery_until;
    return true;
  end if;
  return exists (select 1 from private.store_auth_state where actor = actor_id and recovery_until > now());
end;
$$;

create function public.store_recovery_grant(actor_id uuid, expected_epoch integer, grant_id uuid, access text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update private.store_auth_state set recovery_until = null where actor = actor_id
    and epoch = expected_epoch and recovery_until > now() and (resetting_until is null or resetting_until <= now());
  if not found then return false; end if;
  delete from private.store_recovery;
  perform public.store_recovery_issue(grant_id, access);
  return true;
end;
$$;

create function public.store_recovery_take(actor_id uuid, grant_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare access text;
begin
  perform 1 from private.store_auth_state where actor = actor_id
    and (resetting_until is null or resetting_until <= now()) for update;
  if not found then return null; end if;
  access := public.store_recovery_consume(grant_id);
  if access is not null then
    delete from private.store_recovery;
    update private.store_auth_state set resetting_until = now() + interval '30 seconds', recovery_until = null
    where actor = actor_id;
  end if;
  return access;
end;
$$;

create function public.store_audit_event(actor_name text, action_name text, target_id text) returns void
language sql security definer set search_path = ''
as $$
  insert into private.store_audit(actor, action, target) values (left(actor_name,254), action_name, target_id);
  delete from private.store_audit where id <= (
    select id from private.store_audit order by id desc offset 999 limit 1
  ) - 1;
$$;

create function private.store_password_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from private.store_auth_state where actor = new.id)
     or exists (select 1 from private.store_sessions where actor = new.id) then
    insert into private.store_auth_state(actor, epoch) values (new.id, 1)
    on conflict (actor) do update set epoch = private.store_auth_state.epoch + 1,
      recovery_until = null, resetting_until = null;
    delete from private.store_sessions where actor = new.id;
    delete from private.store_recovery;
    perform public.store_audit_event(new.email, 'password_change', null);
  end if;
  return new;
end;
$$;
create trigger store_password_changed after update of encrypted_password on auth.users
for each row when (old.encrypted_password is distinct from new.encrypted_password)
execute function private.store_password_changed();

create function public.store_write_audited(expected_version bigint, new_data jsonb, actor_name text, action_name text, target_id text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not public.store_write(expected_version, new_data) then return false; end if;
  perform public.store_audit_event(actor_name, action_name, target_id);
  return true;
end;
$$;

create function public.store_order_status_audited(order_id uuid, next_status text, actor_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare changed jsonb;
begin
  changed := public.store_order_status(order_id, next_status);
  perform public.store_audit_event(actor_name, 'order_update', order_id::text || ' · ' || next_status);
  return changed;
end;
$$;

create function public.store_audit_recent() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', happened_at, 'actor', actor, 'action', action, 'target', target)
    order by id desc), '[]'::jsonb)
  from (select * from private.store_audit order by id desc limit 50) as entries;
$$;

revoke all on function public.store_take_limit(text,integer,integer), public.store_auth_epoch(uuid),
  public.store_session_issue(uuid,integer,text,integer), public.store_session_use(uuid,text,text),
  public.store_session_revoke(uuid,text), public.store_recovery_window(uuid,integer,boolean),
  public.store_recovery_grant(uuid,integer,uuid,text), public.store_recovery_take(uuid,uuid),
  public.store_audit_event(text,text,text), public.store_write_audited(bigint,jsonb,text,text,text),
  public.store_order_status_audited(uuid,text,text), public.store_audit_recent()
  from public, anon, authenticated;
grant execute on function public.store_take_limit(text,integer,integer), public.store_auth_epoch(uuid),
  public.store_session_issue(uuid,integer,text,integer), public.store_session_use(uuid,text,text),
  public.store_session_revoke(uuid,text), public.store_recovery_window(uuid,integer,boolean),
  public.store_recovery_grant(uuid,integer,uuid,text), public.store_recovery_take(uuid,uuid),
  public.store_audit_event(text,text,text), public.store_write_audited(bigint,jsonb,text,text,text),
  public.store_order_status_audited(uuid,text,text), public.store_audit_recent()
  to service_role;

commit;
