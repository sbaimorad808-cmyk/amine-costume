begin;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.store_state (
  id boolean primary key default true check (id),
  version bigint not null default 0,
  data jsonb not null
);
create table private.store_orders (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  request_data jsonb not null,
  reference text not null unique,
  name text not null,
  phone text not null,
  items jsonb not null,
  status text not null default 'new' check (status in ('new','contacted','confirmed','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index store_orders_created on private.store_orders (created_at desc, id desc);
create index store_orders_status_created on private.store_orders (status, created_at desc, id desc);
create table private.store_recovery (
  id uuid primary key,
  token text not null,
  expires_at timestamptz not null
);
alter table private.store_state enable row level security;
alter table private.store_orders enable row level security;
alter table private.store_recovery enable row level security;

create function public.store_read() returns jsonb
language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('version',version,'state',data) from private.store_state where id $$;

create function public.store_write(expected_version bigint, new_data jsonb) returns boolean
language sql security definer set search_path = ''
as $$
  with changed as (
    update private.store_state set version=version+1, data=new_data where id and version=expected_version returning id
  ) select exists (select 1 from changed);
$$;

create function public.store_order_create(details jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  existing private.store_orders%rowtype;
  order_ref text;
  catalog jsonb;
  entry jsonb;
  product jsonb;
  saved_items jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(details->>'requestId', 0));
  select * into existing from private.store_orders where request_id=(details->>'requestId')::uuid;
  if found then
    if existing.request_data <> details then raise sqlstate 'AC002'; end if;
    return jsonb_build_object('reference',existing.reference);
  end if;
  select data->'products' into catalog from private.store_state where id for share;
  for entry in select value from jsonb_array_elements(details->'items') loop
    select candidate into product from jsonb_array_elements(catalog) candidate
      where candidate->>'photo'=entry->>'id' and candidate->'published'='true'::jsonb;
    if not found then raise sqlstate 'AC001'; end if;
    saved_items := saved_items || jsonb_build_array(entry || jsonb_build_object('name', product->>'name', 'fr', product->>'fr'));
  end loop;
  loop
    order_ref := 'AC-' || upper(substr(gen_random_uuid()::text,1,8));
    insert into private.store_orders (request_id,request_data,reference,name,phone,items)
      values ((details->>'requestId')::uuid,details,order_ref,details->>'name',details->>'phone',saved_items)
      on conflict (reference) do nothing;
    exit when found;
  end loop;
  return jsonb_build_object('reference',order_ref);
end;
$$;

create function private.store_order_json(ord private.store_orders) returns jsonb
language sql stable set search_path = ''
as $$ select jsonb_build_object('id',ord.id,'reference',ord.reference,'name',ord.name,'phone',ord.phone,
  'items',ord.items,'status',ord.status,'createdAt',ord.created_at,'updatedAt',ord.updated_at) $$;

create function public.store_order_list(desired_status text,search_text text,page_number integer) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with matches as (
    select ord.*, row_number() over (order by created_at desc, id desc) as num
    from private.store_orders ord where (desired_status is null or status=desired_status)
      and (search_text='' or strpos(lower(name),lower(search_text))>0 or strpos(phone,search_text)>0 or
        strpos(lower(reference),lower(search_text))>0)
    order by created_at desc,id desc limit 26 offset greatest(page_number,0)*25
  )
  select jsonb_build_object(
    'orders',coalesce(jsonb_agg(
      jsonb_build_object('id',id,'reference',reference,'name',name,'phone',phone,'items',items,'status',status,
        'createdAt',created_at,'updatedAt',updated_at) order by num
    ) filter (where num<=greatest(page_number,0)*25+25),'[]'::jsonb),
    'more',count(*)>25
  ) from matches;
$$;

create function public.store_order_status(order_id uuid,next_status text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare changed private.store_orders;
begin
  update private.store_orders set status=next_status,updated_at=now() where id=order_id returning * into changed;
  if not found then raise sqlstate 'AC003'; end if;
  return private.store_order_json(changed);
end;
$$;

create function public.store_recovery_issue(grant_id uuid, access text) returns void
language sql security definer set search_path = ''
as $$
  delete from private.store_recovery where expires_at<=now();
  insert into private.store_recovery values (grant_id,access,now()+interval '10 minutes');
$$;

create function public.store_recovery_consume(grant_id uuid) returns text
language sql security definer set search_path = ''
as $$
  delete from private.store_recovery where id=grant_id and expires_at>now() returning token;
$$;

revoke all on function public.store_read(), public.store_write(bigint,jsonb), public.store_order_create(jsonb),
  public.store_order_list(text,text,integer), public.store_order_status(uuid,text),
  public.store_recovery_issue(uuid,text), public.store_recovery_consume(uuid) from public, anon, authenticated;
grant execute on function public.store_read(), public.store_write(bigint,jsonb), public.store_order_create(jsonb),
  public.store_order_list(text,text,integer), public.store_order_status(uuid,text),
  public.store_recovery_issue(uuid,text), public.store_recovery_consume(uuid) to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('store-images','store-images',true,350000,array['image/webp'])
on conflict (id) do update set public=true,file_size_limit=350000,allowed_mime_types=array['image/webp'];
commit;
