// Optional: your own page relay on Cloudflare Workers (free plan is plenty).
// It fetches a recipe page for the app, because recipe sites don't let other
// websites read their pages straight from the browser.
// Deploy: dash.cloudflare.com → Workers & Pages → Create → Hello World → Edit code,
// paste this file, Deploy. Then put https://<your-worker>.workers.dev/?url= in
// the app's Settings → Advanced → Page relay address.

export default {
  async fetch(request) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET' };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    const target = new URL(request.url).searchParams.get('url');
    if (!target || !/^https?:\/\//i.test(target)) return new Response('Missing ?url=', { status: 400, headers: cors });
    const res = await fetch(target, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
    });
    const headers = new Headers(cors);
    headers.set('Content-Type', res.headers.get('Content-Type') || 'text/html');
    return new Response(res.body, { status: res.status, headers });
  },
};
