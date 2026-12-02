import { cp, mkdir, writeFile, copyFile, readFile } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist', { recursive: true });
await cp('assets', 'dist/assets', { recursive: true });
await Promise.all(['index.html','product.html','admin.html','404.html','robots.txt','_headers'].map(file => copyFile(file, 'dist/' + file)));
const home = await readFile('index.html', 'utf8');
const catalog = home
  .replace(/<title>[^<]*<\/title>/, '<title>الكتالوج | AMINE COSTUME</title>')
  .replace('<script src="assets/js/loader.js"></script>', '')
  .replace('<a class="brand" href="#"', '<a class="brand" href="index.html"')
  .replace(/<section class="hero campaign">[\s\S]*?<\/section>/, '')
  .replace('id="collection" data-preview', 'id="collection"')
  .replace('<h2 data-ar="التشكيلة" data-fr="La collection">التشكيلة</h2>', '<h1 data-ar="كل المنتجات" data-fr="Tous les produits">كل المنتجات</h1>')
  .replace(/<div class="collection-view-all">[\s\S]*?<\/div>/, '');
if (catalog.includes('class="hero campaign"') || !catalog.includes('<h1 data-ar="كل المنتجات"')) {
  throw new Error('Catalog generation failed');
}
await writeFile('dist/catalog.html', catalog);
await build({
  entryPoints: { admin: 'app/admin.mjs', 'image-compressor': 'app/image-compressor.mjs' },
  outdir: 'dist/assets/app', bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
  splitting: true, minify: true, loader: { '.wasm': 'file' }, assetNames: '[name]-[hash]'
});
if (!process.env.VERCEL) {
  await build({ entryPoints: ['server/worker.mjs'], outfile: 'dist/_worker.js',
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022' });
  await writeFile('dist/_routes.json', JSON.stringify({ version: 1, include: ['/api/*', '/media/*'], exclude: [] }));
}
console.log('Built local distribution in dist/');
