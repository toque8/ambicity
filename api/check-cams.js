export const config = { runtime: 'edge' };

export default async function handler(req) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== 'Bearer ' + secret) {
    return new Response('Unauthorized', { status: 401 });
  }

  const url = new URL(req.url);
  const origin = url.origin;
  const token = process.env.TG_BOT_TOKEN;
  const chat = process.env.TG_CHAT_ID;

  async function sendTelegram(text) {
    if (!token || !chat) return false;
    try {
      const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text })
      });
      return r.ok;
    } catch(e) {
      return false;
    }
  }

  if (url.searchParams.get('test') === '1') {
    const ok = await sendTelegram('Ambicity: тестовый алерт, мониторинг работает.');
    return new Response(JSON.stringify({ test: true, alerted: ok }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }

  let cams = [];
  try {
    const r = await fetch(origin + '/streams.json', { cache: 'no-store' });
    cams = await r.json();
  } catch(e) {
    return new Response(JSON.stringify({ error: 'streams.json unreachable' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const results = [];
  for (const cam of cams) {
    const target = cam.sourceParams && cam.sourceParams.url;
    let ok = false, status = 0, detail = '';
    if (!target) {
      detail = 'no url';
    } else {
      try {
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 9000);
        const r = await fetch(target, {
          headers: {
            'User-Agent': (cam.sourceParams && cam.sourceParams.userAgent) || 'Mozilla/5.0',
            'Referer': (cam.sourceParams && cam.sourceParams.referer) || 'https://www.earthcam.com/'
          },
          signal: ctrl.signal,
          cache: 'no-store'
        });
        clearTimeout(to);
        status = r.status;
        const text = await r.text();
        ok = r.ok && text.includes('#EXTM3U');
        if (!ok) detail = 'HTTP ' + status + (text.includes('#EXTM3U') ? '' : ' (not a playlist)');
      } catch(e) {
        detail = e.name === 'AbortError' ? 'timeout' : e.message;
      }
    }
    results.push({ id: cam.id, city: cam.city, ok, status, detail });
  }

  const down = results.filter(r => !r.ok);
  let alerted = false;
  if (down.length) {
    const lines = down.map(d => '❌ ' + d.city + ' — ' + (d.detail || 'HTTP ' + d.status)).join('\n');
    alerted = await sendTelegram('Ambicity: камеры недоступны\n' + lines + '\n' + new Date().toISOString());
  }

  return new Response(JSON.stringify({ checked: results.length, down: down.length, alerted, results }, null, 2), {
    status: down.length ? 503 : 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}
