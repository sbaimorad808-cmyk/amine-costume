begin;
update private.store_state as store
set data = jsonb_set(store.data, '{products}', (
  select jsonb_agg(
    case when product.item->>'category' = 'suits'
      and product.item->>'photo' in ('camel-jacket', 'navy-jacket', 'blue-jacket', 'brown-jacket')
      then jsonb_set(product.item, '{category}', '"jackets"'::jsonb)
      else product.item end order by product.position
  )
  from jsonb_array_elements(store.data->'products') with ordinality as product(item, position)
)), version = store.version + 1
where exists (
  select 1 from jsonb_array_elements(store.data->'products') as product(item)
  where product.item->>'category' = 'suits'
    and product.item->>'photo' in ('camel-jacket', 'navy-jacket', 'blue-jacket', 'brown-jacket')
);
commit;
