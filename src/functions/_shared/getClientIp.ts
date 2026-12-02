import { HttpRequest } from '@azure/functions';

/**
 * Best-effort client IP for abuse/rate-limit purposes only — never used for
 * authorization.
 *
 * This Function App is reached directly (no Front Door, CDN or Application
 * Gateway in front of it), so Azure's own front end always appends the true
 * connecting client IP as the LAST entry of `x-forwarded-for` ("a, b, ip:port"),
 * creating the header if the caller sent none. Every earlier entry came from the
 * caller's own request headers and is attacker-controlled, so it must never be
 * trusted for rate limiting — we take the last hop only. Returns undefined when
 * the header is entirely absent (e.g. local dev with no proxy) so callers skip
 * rate limiting rather than guess.
 */
export function getClientIp(request: HttpRequest): string | undefined {
  const header = request.headers.get('x-forwarded-for');
  if (!header) return undefined;
  const last = header.split(',').pop()?.trim();
  if (!last) return undefined;
  // Strip a trailing ":port" for IPv4 ("1.2.3.4:5678" -> "1.2.3.4"); leave
  // IPv6 (contains multiple colons, may be bracketed) untouched.
  const ipv4WithPort = /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}):\d+$/;
  const match = last.match(ipv4WithPort);
  return match ? match[1] : last;
}
