begin;

-- Preserve the existing products as drafts and retain their original IDs and media.
with incoming(products) as (
  values ($catalog$
[
  {
    "photo": "navy-knit-half-zip",
    "name": "تريكو كحلي بسحّاب",
    "fr": "Pull col zippé bleu marine",
    "category": "knitwear",
    "position": 10,
    "published": true,
    "image": "/assets/images/catalog/knitwear/navy-knit-half-zip/front.webp",
    "images": [
      "/assets/images/catalog/knitwear/navy-knit-half-zip/front.webp",
      "/assets/images/catalog/knitwear/navy-knit-half-zip/back.webp"
    ]
  },
  {
    "photo": "ecru-knit-polo",
    "name": "تريكو إكرو بياقة بولو",
    "fr": "Polo en maille écru",
    "category": "knitwear",
    "position": 20,
    "published": true,
    "image": "/assets/images/catalog/knitwear/ecru-knit-polo/front.webp",
    "images": [
      "/assets/images/catalog/knitwear/ecru-knit-polo/front.webp",
      "/assets/images/catalog/knitwear/ecru-knit-polo/back.webp"
    ]
  },
  {
    "photo": "brown-knit-half-zip",
    "name": "تريكو بني بسحّاب",
    "fr": "Pull col zippé marron",
    "category": "knitwear",
    "position": 30,
    "published": true,
    "image": "/assets/images/catalog/knitwear/brown-knit-half-zip/front.webp",
    "images": [
      "/assets/images/catalog/knitwear/brown-knit-half-zip/front.webp",
      "/assets/images/catalog/knitwear/brown-knit-half-zip/back.webp"
    ]
  },
  {
    "photo": "grey-blazer-elbow-patches",
    "name": "سترة رمادية برقع المرفق",
    "fr": "Veste grise à coudières",
    "category": "jackets",
    "position": 40,
    "published": true,
    "image": "/assets/images/catalog/jackets/grey-blazer-elbow-patches/front.webp",
    "images": [
      "/assets/images/catalog/jackets/grey-blazer-elbow-patches/front.webp",
      "/assets/images/catalog/jackets/grey-blazer-elbow-patches/back.webp"
    ]
  },
  {
    "photo": "light-grey-blazer",
    "name": "سترة رمادية فاتحة",
    "fr": "Veste gris clair",
    "category": "jackets",
    "position": 50,
    "published": true,
    "image": "/assets/images/catalog/jackets/light-grey-blazer/front.webp",
    "images": [
      "/assets/images/catalog/jackets/light-grey-blazer/front.webp",
      "/assets/images/catalog/jackets/light-grey-blazer/back.webp"
    ]
  }
]
$catalog$::jsonb)
), media(paths) as (
  select jsonb_agg(image.path)
  from incoming
  cross join lateral jsonb_array_elements(incoming.products) as product(item)
  cross join lateral jsonb_array_elements(product.item->'images') as image(path)
)
update private.store_state as store
set data = store.data || jsonb_build_object(
  'products', coalesce((
    select jsonb_agg(item || '{"published":false}'::jsonb order by position)
    from jsonb_array_elements(store.data->'products') with ordinality as previous(item, position)
  ), '[]'::jsonb) || incoming.products,
  'stock', coalesce(store.data->'stock', '[]'::jsonb) || media.paths,
  'settings', (store.data->'settings') || '{"heroProduct":"grey-blazer-elbow-patches"}'::jsonb
), version = store.version + 1
from incoming, media
where store.id and not exists (
  select 1 from jsonb_array_elements(store.data->'products') as previous(item)
  join jsonb_array_elements(incoming.products) as product(item)
    on previous.item->>'photo' = product.item->>'photo'
);

commit;
