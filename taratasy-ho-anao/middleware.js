import { next } from '@vercel/functions';

const enc = new TextEncoder();

function dec(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized), c => c.charCodeAt(0));
}

export default async function middleware(request) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/acces.html' || path === '/api/login') return next();

  try {
    const token = (request.headers.get('cookie') || '')
      .split(';')
      .map(part => part.trim())
      .find(part => part.startsWith('taratasy_session='))
      ?.slice('taratasy_session='.length);

    if (token && process.env.SESSION_SECRET) {
      const parts = token.split('.');
      if (parts.length === 3) {
        const key = await crypto.subtle.importKey(
          'raw',
          enc.encode(process.env.SESSION_SECRET),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['verify']
        );
        const valid = await crypto.subtle.verify(
          'HMAC',
          key,
          dec(parts[2]),
          enc.encode(parts[0] + '.' + parts[1])
        );
        const data = JSON.parse(new TextDecoder().decode(dec(parts[1])));
        const active = valid && data.exp > Math.floor(Date.now() / 1000);

        if (active && data.role === 'admin') return next();

        if (active && data.role === 'soeur') {
          if (path === '/api/logout' || path === '/soeur' || path.startsWith('/soeur/')) {
            return next();
          }
          return Response.redirect(new URL('/soeur/', request.url), 302);
        }

        if (active && data.role === 'famille') {
          if (path === '/api/logout' || path === '/famille' || path.startsWith('/famille/')) {
            return next();
          }
          return Response.redirect(new URL('/famille/', request.url), 302);
        }
      }
    }
  } catch (error) {
    // Invalid or expired session: require a fresh login.
  }

  return Response.redirect(new URL('/acces.html', request.url), 302);
}