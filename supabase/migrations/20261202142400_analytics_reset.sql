begin;

alter table private.store_audit drop constraint store_audit_action_check;
alter table private.store_audit add constraint store_audit_action_check
  check (action in ('login_success','login_failure','password_change','product_create','product_update',
    'product_delete','settings_update','order_update','analytics_reset'));

create function public.store_reset_analytics(actor_name text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.store_pageviews;
  if found then
    perform public.store_audit_event(actor_name, 'analytics_reset', null);
  end if;
end;
$$;

revoke all on function public.store_reset_analytics(text) from public, anon, authenticated;
grant execute on function public.store_reset_analytics(text) to service_role;

commit;
