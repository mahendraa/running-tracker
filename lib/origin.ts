// Public origin of the site, correct behind a reverse proxy (nginx, Caddy, Traefik).
// The proxy must forward Host or X-Forwarded-Host / X-Forwarded-Proto.
export function getOrigin(request: Request): string {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const proto =
    request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '');
  if (host) return `${proto}://${host}`;
  return new URL(request.url).origin;
}
