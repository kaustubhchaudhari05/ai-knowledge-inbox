import net from 'node:net';
import { AppError } from './errors.js';

/**
 * Address ranges that must never be fetched (SSRF protection):
 * loopback, private networks, link-local (incl. cloud metadata 169.254.169.254),
 * carrier-grade NAT, multicast, documentation and other reserved ranges.
 */
const BLOCKED_IPV4 = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

const BLOCKED_IPV6 = [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  // IPv4-mapped addresses (::ffff:a.b.c.d) need no rule: BlockList checks them
  // against the IPv4 rules above. NAT64 and 6to4 embed IPv4 in other ways.
  ['64:ff9b::', 96], // NAT64
  ['64:ff9b:1::', 48],
  ['100::', 64], // discard
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4 (embeds IPv4)
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
];

const blockList = new net.BlockList();
for (const [address, prefix] of BLOCKED_IPV4) blockList.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of BLOCKED_IPV6) blockList.addSubnet(address, prefix, 'ipv6');

/** True only for a syntactically valid, publicly routable IP address. */
export function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 0) return false;
  return !blockList.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export function invalidUrlError(message) {
  return new AppError(400, 'INVALID_URL', message);
}

export function urlNotAllowedError() {
  return new AppError(422, 'URL_NOT_ALLOWED', 'This URL points to a private or local address and cannot be fetched');
}

/**
 * Parses a user-supplied URL. Only http(s) without embedded credentials is accepted.
 * The WHATWG parser normalises tricks such as http://2130706433/ to 127.0.0.1.
 */
export function parseHttpUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw invalidUrlError('url is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw invalidUrlError('Only http and https URLs are supported');
  }
  if (url.username || url.password) {
    throw invalidUrlError('URLs with a username or password are not supported');
  }
  if (!url.hostname) {
    throw invalidUrlError('url must include a host name');
  }
  return url;
}

/** Host name without IPv6 brackets or a trailing dot, lower-cased. */
export function bareHostname(url) {
  return url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
}

/**
 * Rejects URLs whose host is obviously local, or an IP literal that is not allowed.
 * Host names are checked again after DNS resolution, at connection time.
 */
export function assertUrlAllowed(url, isAddressAllowed = isPublicAddress) {
  const host = bareHostname(url);
  if (host === 'localhost' || host.endsWith('.localhost')) throw urlNotAllowedError();
  if (net.isIP(host) !== 0 && !isAddressAllowed(host)) throw urlNotAllowedError();
}
