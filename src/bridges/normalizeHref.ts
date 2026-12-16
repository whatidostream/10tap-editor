/** `scheme:` as in RFC 3986 (`https:`, `mailto:`, `tel:`, `myapp:`). */
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** `host:port`, which also matches SCHEME. */
const HOST_WITH_PORT = /^([^\s/?#:]+):\d+(?:[/?#]|$)/;
/** Links meant to stay relative: `/path`, `#anchor`, `?query`, `./file`. */
const RELATIVE = /^(?:\/(?!\/)|[#?.])/;
/** A bare email address such as `support@acme.com`. */
const EMAIL = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/;

/**
 * InfiniKan fork: an in-app reference — an item or attachment guid, with an
 * optional file extension (`<guid>`, `<guid>.pdf`) — is kept as written, the
 * same rule as InfiniKan's shared contentRefs GUID_WITH_EXT_RE.
 */
const IN_APP_REF =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\.[a-z0-9]{1,10})?$/i;

const isHost = (candidate: string) =>
  candidate.includes('.') || candidate.toLowerCase() === 'localhost';

const hasScheme = (href: string) => {
  if (!SCHEME.test(href)) return false;
  const hostWithPort = HOST_WITH_PORT.exec(href);
  return !(hostWithPort?.[1] && isHost(hostWithPort[1]));
};

/**
 * Adds `defaultProtocol` to links typed without one, so `www.example.com`
 * is not stored as a relative URL (#255), and `mailto:` to bare email
 * addresses. Links that have a scheme and relative links are only trimmed.
 */
export function normalizeHref(href: string, defaultProtocol = 'https'): string {
  const trimmed = href.trim();
  if (
    !trimmed ||
    RELATIVE.test(trimmed) ||
    IN_APP_REF.test(trimmed) ||
    hasScheme(trimmed)
  ) {
    return trimmed;
  }
  if (EMAIL.test(trimmed)) return `mailto:${trimmed}`;
  return `${defaultProtocol}://${trimmed.replace(/^\/\//, '')}`;
}
