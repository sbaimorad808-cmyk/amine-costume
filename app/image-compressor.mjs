const maxBytes = 350_000;
const formatError = 'هاد الصورة ما قدرناش نقراوها. جرّب صورة JPEG أو PNG أو WebP أو HEIC.';
let fallbackEncoder;

async function openBitmap(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    if (!/\.(heic|heif)$/i.test(file.name || '') && !/^image\/(heic|heif)/i.test(file.type)) {
      throw new Error(formatError);
    }
    try {
      const { heicTo } = await import('heic-to/csp');
      return await heicTo({ blob: file, type: 'bitmap', options: { imageOrientation: 'from-image' } });
    } catch { throw new Error(formatError); }
  }
}

function nativeEncode(canvas, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
}

async function webp(canvas, context, quality) {
  const native = await nativeEncode(canvas, quality);
  if (native?.type === 'image/webp') return native;
  fallbackEncoder ??= (async () => {
    const { default: encode, init } = await import('@jsquash/webp/encode.js');
    const { default: standard } = await import('@jsquash/webp/codec/enc/webp_enc.wasm');
    const { default: simd } = await import('@jsquash/webp/codec/enc/webp_enc_simd.wasm');
    await init({ locateFile: file => new URL(file.includes('_simd') ? simd : standard, import.meta.url).href });
    return encode;
  })();
  const encode = await fallbackEncoder;
  const rgba = context.getImageData(0, 0, canvas.width, canvas.height);
  return new Blob([await encode(rgba, { quality: Math.round(quality * 100) })], { type: 'image/webp' });
}

export async function compressImage(file) {
  if (!file?.size || file.size > 25_000_000) throw new Error('اختار صورة حجمها أقل من 25 ميغابايت.');
  if (!/^image\/(?:jpeg|png|webp|hei[cf](?:-sequence)?)$/i.test(file.type) &&
      !/\.(?:jpe?g|png|webp|hei[cf])$/i.test(file.name || '')) throw new Error(formatError);
  const bitmap = await openBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 50_000_000) throw new Error('قياس الصورة كبير بزاف. اختار صورة أصغر.');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    for (const longest of [1600, 1280, 1024, 800, 640]) {
      const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.74, 0.64, 0.54]) {
        const output = await webp(canvas, context, quality);
        if (output.size <= maxBytes) return output;
      }
    }
    throw new Error('ما قدرناش نجهزو هاد الصورة للرفع. اختار صورة أخرى.');
  } finally { bitmap.close(); }
}
