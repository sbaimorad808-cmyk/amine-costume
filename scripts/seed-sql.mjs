import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { defaultSettings } from '../server/seed.mjs';

const products = runInNewContext(readFileSync('assets/js/products.js', 'utf8') + '\ncatalog;').map(
  (product, index) => ({ ...product, images: [product.image], published: true, position: index + 1 })
);
const state = { products, stock: products.map(product => product.image), settings: defaultSettings, media: {} };
console.log("insert into private.store_state (id,data) values (true, '" + JSON.stringify(state).replaceAll("'", "''") + "'::jsonb) on conflict (id) do nothing;");
