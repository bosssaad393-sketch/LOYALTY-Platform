// Hands every request to the running system until the closing time. After that nothing is handed on, and index.html (the closing page) shows.
export const config = { matcher: '/(.*)', runtime: 'nodejs' };
const CLOSES = Date.parse('2026-12-24T23:30:00+03:00');
const SYSTEM = 'https://sb-2z028j6iwoc7.vercel.run';

export default function middleware(request) {
  const { pathname, search } = new URL(request.url);
  if (Date.now() > CLOSES || pathname === '/closed') return;
  // The bare address, typed or opened from a message, is the start page; from inside the system it is the guest page.
  const typed = request.headers.get('sec-fetch-dest') === 'document' && request.headers.get('sec-fetch-site') !== 'same-origin';
  return new Response(null, { headers: { 'x-middleware-rewrite': SYSTEM + (pathname === '/' && typed ? '/start' : pathname) + search } });
}
