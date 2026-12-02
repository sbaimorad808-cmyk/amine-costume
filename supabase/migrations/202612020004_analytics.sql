begin;

create table private.store_pageviews (
  id uuid primary key,
  visitor text not null check (visitor ~ '^[0-9a-f]{64}$'),
  source text not null check (source in ('instagram','facebook','tiktok','whatsapp','search','other','direct')),
  connection text not null check (connection in ('wifi','cellular','ethernet','other','unknown')),
  viewed_at timestamptz not null default now()
);
create index store_pageviews_viewed_at on private.store_pageviews (viewed_at);
alter table private.store_pageviews enable row level security;

create function public.store_track_view(view_id uuid, visitor_key text, source_key text, connection_key text) returns void
language sql security definer set search_path = ''
as $$
  delete from private.store_pageviews where viewed_at < now() - interval '30 days';
  insert into private.store_pageviews (id, visitor, source, connection)
  values (view_id, visitor_key, source_key, connection_key)
  on conflict (id) do nothing;
$$;

create function public.store_analytics(day_count integer) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with views as materialized (
    select visitor, source, connection from private.store_pageviews
    where viewed_at >= now() - make_interval(days => greatest(1, least(30, day_count)))
  )
  select jsonb_build_object(
    'visitors', (select count(distinct visitor) from views),
    'pageviews', (select count(*) from views),
    'sources', coalesce((select jsonb_object_agg(source, total)
      from (select source, count(*) as total from views group by source) as grouped), '{}'::jsonb),
    'connections', coalesce((select jsonb_object_agg(connection, total)
      from (select connection, count(*) as total from views group by connection) as grouped), '{}'::jsonb)
  );
$$;

revoke all on function public.store_track_view(uuid,text,text,text), public.store_analytics(integer)
  from public, anon, authenticated;
grant execute on function public.store_track_view(uuid,text,text,text), public.store_analytics(integer)
  to service_role;

commit;
