export const imageLimit = 350_000;

export function readWebp(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const tag = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  const read24 = offset => bytes[offset] | bytes[offset + 1] << 8 | bytes[offset + 2] << 16;
  if (bytes.length < 26 || bytes.length > imageLimit || tag(0) !== 'RIFF' || tag(8) !== 'WEBP' ||
      view.getUint32(4, true) !== bytes.length - 8) return null;
  let dimensions;
  let canvas;
  let colorProfile = false;
  let flags = 0;
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) return null;
    const kind = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const next = start + size + (size % 2);
    if (next > bytes.length) return null;
    if (kind === 'VP8X' && offset === 12 && size === 10 && !(bytes[start] & ~0x30)) {
      flags = bytes[start];
      canvas = [read24(start + 4) + 1, read24(start + 7) + 1];
    } else if (kind === 'ICCP' && (flags & 0x20) && !colorProfile && !dimensions && size <= 32_768) {
      colorProfile = true;
    } else if (kind === 'VP8 ' && !dimensions && size >= 10 &&
        bytes[start + 3] === 157 && bytes[start + 4] === 1 && bytes[start + 5] === 42) {
      dimensions = [view.getUint16(start + 6, true) & 16383, view.getUint16(start + 8, true) & 16383];
    } else if (kind === 'VP8L' && !dimensions && size >= 5 && bytes[start] === 47) {
      const packed = view.getUint32(start + 1, true);
      dimensions = [(packed & 16383) + 1, ((packed >>> 14) & 16383) + 1];
    } else if (kind !== 'ALPH' || !canvas) {
      return null;
    }
    offset = next;
  }
  if (Boolean(flags & 0x20) !== colorProfile) return null;
  if (!dimensions || dimensions.some(value => value < 1 || value > 1600)) return null;
  if (canvas && canvas.some((value, index) => value !== dimensions[index])) return null;
  return dimensions;
}
