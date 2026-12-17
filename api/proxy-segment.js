export const config = { runtime: 'edge' };

export default async function handler(req) {
  try {
    const url = new URL(req.url);
    const segmentUrl = url.searchParams.get('src');

    if (!segmentUrl) {
      return new Response('Missing segment URL', { status: 400 });
    }

    const decodedUrl = decodeURIComponent(segmentUrl);
    const target = new URL(decodedUrl);

    const upstream = await fetch(decodedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://www.earthcam.com/',
        'Origin': 'https://www.earthcam.com'
      }
    });

    if (!upstream.ok) {
      return new Response('Segment unavailable', { status: upstream.status });
    }

    const contentType = (upstream.headers.get('Content-Type') || '').toLowerCase();
    const isPlaylist = contentType.includes('mpegurl') || target.pathname.endsWith('.m3u8');

    if (isPlaylist) {
      const baseUrl = decodedUrl.substring(0, decodedUrl.lastIndexOf('/') + 1);
      const proxyBase = url.origin + '/api/proxy-segment?src=';
      const text = await upstream.text();
      const rewritten = text.split('\n').map(line => {
        const t = line.trim();
        if (!t || t.startsWith('#')) return line;
        const abs = t.startsWith('http://') || t.startsWith('https://') ? t : baseUrl + t;
        return proxyBase + encodeURIComponent(abs);
      }).join('\n');

      return new Response(rewritten, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.apple.mpegurl',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': contentType || 'video/mp2t',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*'
      }
    });

  } catch (err) {
    return new Response('Proxy error: ' + err.message, { status: 500 });
  }
}
