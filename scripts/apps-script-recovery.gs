function doPost(event) {
  const body = event && event.postData && event.postData.contents;
  if (!body || body.length > 1024) return reply_(false);

  try {
    const request = JSON.parse(body);
    const properties = PropertiesService.getScriptProperties();
    const secret = properties.getProperty('RECOVERY_RELAY_SECRET');
    const recipient = properties.getProperty('RECOVERY_RECIPIENT');
    if (!secret || !recipient || !matchesSecret_(request.secret, secret) ||
        typeof request.id !== 'string' || typeof request.code !== 'string' ||
        !/^[\w-]{1,100}$/.test(request.id) || !/^\d{6}$/.test(request.code)) return reply_(false);

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(500)) return reply_(false);
    try {
      const cache = CacheService.getScriptCache();
      const delivery = 'recovery:' + request.id;
      if (cache.get(delivery)) return reply_(true);
      MailApp.sendEmail({
        to: recipient,
        name: 'AMINE Costume',
        subject: 'كود استرجاع كلمة السر ديال لوحة أمين',
        body: 'كود استرجاع كلمة السر ديالك هو: ' + request.code +
          '\n\nدخل الكود فلوحة الإدارة. الكود صالح لمدة 10 دقايق وكيخدم مرة وحدة.' +
          '\nإلا ما طلبتيش الاسترجاع، تجاهل هاد الرسالة.'
      });
      cache.put(delivery, 'sent', 600);
      return reply_(true);
    } finally {
      lock.releaseLock();
    }
  } catch {
    return reply_(false);
  }
}

function matchesSecret_(candidate, expected) {
  if (typeof candidate !== 'string' || candidate.length !== 64 || expected.length !== 64) return false;
  let difference = 0;
  for (let index = 0; index < 64; index++) {
    difference |= candidate.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function reply_(ok) {
  return ContentService.createTextOutput(JSON.stringify({ ok }))
    .setMimeType(ContentService.MimeType.JSON);
}
