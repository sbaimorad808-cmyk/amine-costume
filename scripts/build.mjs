import { cp, mkdir, writeFile, copyFile } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist', { recursive: true });
await cp('assets', 'dist/assets', { recursive: true });
await Promise.all(['index.html','product.html','admin.html','404.html','_headers'].map(file => copyFile(file, 'dist/' + file)));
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
