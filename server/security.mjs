export const limits = {
  login: [8, 900],
  recovery: [5, 3600],
  verify: [5, 600],
  orders: [12, 60],
  analytics: [120, 60]
};

const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');

export async function digestKey(value) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

export async function rateKey(secret, value) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode('amine-rate:' + value)));
}
