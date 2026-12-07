import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream';
import { AppError } from '../utils/errors.js';
import { assertUrlAllowed, isPublicAddress, parseHttpUrl, urlNotAllowedError } from '../utils/networkSafety.js';

export const FETCH_DEFAULTS = Object.freeze({
  timeoutMs: 10_000,
  maxRedirects: 5,
  maxBytes: 5 * 1024 * 1024,
});

const USER_AGENT = 'AI-Knowledge-Inbox/0.1';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SUPPORTED_CONTENT_TYPES = ['text/html', 'application/xhtml+xml', 'text/plain'];
const DNS_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'EAI_FAIL', 'ENODATA']);

/**
 * DNS lookup used for the actual connection. Every resolved address is checked,
 * so the address that was validated is the one connected to (no DNS rebinding gap).
 */
function createSafeLookup(dnsLookup, isAddressAllowed) {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err);
      if (!addresses || addresses.length === 0) {
        return callback(Object.assign(new Error(`No addresses for ${hostname}`), { code: 'ENOTFOUND' }));
      }
      if (addresses.some(({ address }) => !isAddressAllowed(address))) {
        return callback(urlNotAllowedError());
      }
      if (options.all) return callback(null, addresses);
      return callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

function toFetchError(err, signal, timeoutMs) {
  if (err instanceof AppError) return err;
  if (signal.aborted) {
    return new AppError(504, 'URL_TIMEOUT', `The website did not respond within ${timeoutMs / 1000} seconds`);
  }
  if (DNS_ERROR_CODES.has(err.code)) {
    return new AppError(502, 'URL_UNREACHABLE', 'Could not resolve the website address', { reason: err.code });
  }
  return new AppError(502, 'URL_UNREACHABLE', 'Could not connect to the website', { reason: err.code ?? err.name });
}

function sendRequest(url, { lookup, signal }) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(
      url,
      {
        method: 'GET',
        lookup,
        signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      resolve,
    );
    request.on('error', reject);
    request.end();
  });
}

function createDecoder(contentEncoding) {
  const encoding = (contentEncoding ?? '').trim().toLowerCase();
  if (encoding === '' || encoding === 'identity') return null;
  if (encoding === 'gzip' || encoding === 'x-gzip') return zlib.createGunzip();
  if (encoding === 'deflate') return zlib.createInflate();
  if (encoding === 'br') return zlib.createBrotliDecompress();
  throw new AppError(502, 'URL_FETCH_FAILED', 'The website used an unsupported compression format');
}

/** Reads the (decompressed) body, stopping as soon as it exceeds maxBytes. */
async function readBody(response, maxBytes) {
  const decoder = createDecoder(response.headers['content-encoding']);
  let source = response;
  if (decoder) {
    pipeline(response, decoder, () => {}); // propagates errors and aborts to the decoder
    source = decoder;
  }

  const chunks = [];
  let total = 0;
  try {
    for await (const chunk of source) {
      total += chunk.length;
      if (total > maxBytes) {
        response.destroy();
        throw pageTooLarge(maxBytes);
      }
      chunks.push(chunk);
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (typeof err.code === 'string' && err.code.startsWith('Z_')) {
      // zlib errors (Z_DATA_ERROR, Z_BUF_ERROR, ...) mean a corrupt compressed body.
      throw new AppError(502, 'URL_FETCH_FAILED', 'The website sent an invalid compressed response');
    }
    throw err;
  }
  return Buffer.concat(chunks);
}

function pageTooLarge(maxBytes) {
  return new AppError(422, 'PAGE_TOO_LARGE', `The page is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
}

function mediaType(contentType) {
  return (contentType ?? '').split(';')[0].trim().toLowerCase();
}

/** Decodes using the charset from the header or <meta charset>, falling back to UTF-8. */
export function decodeBody(buffer, contentType) {
  let charset = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType ?? '')?.[1];
  if (!charset) {
    const head = buffer.subarray(0, 2048).toString('latin1');
    charset = /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(head)?.[1];
  }
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

/**
 * Creates a URL fetcher. Options exist for tests (e.g. to reach a local test
 * server); production code uses the defaults.
 */
export function createUrlFetcher({
  isAddressAllowed = isPublicAddress,
  dnsLookup = dns.lookup,
  timeoutMs = FETCH_DEFAULTS.timeoutMs,
  maxRedirects = FETCH_DEFAULTS.maxRedirects,
  maxBytes = FETCH_DEFAULTS.maxBytes,
} = {}) {
  const lookup = createSafeLookup(dnsLookup, isAddressAllowed);

  return {
    /**
     * Fetches a web page. Resolves to { finalUrl, contentType, body } where
     * body is the decoded text. Rejects with AppError (see FETCH error codes).
     */
    async fetchPage(rawUrl) {
      const signal = AbortSignal.timeout(timeoutMs);
      let url = parseHttpUrl(rawUrl);

      try {
        for (let redirects = 0; ; redirects += 1) {
          assertUrlAllowed(url, isAddressAllowed);
          const response = await sendRequest(url, { lookup, signal });
          const { statusCode, headers } = response;

          if (REDIRECT_STATUSES.has(statusCode) && headers.location) {
            response.resume();
            if (redirects >= maxRedirects) {
              throw new AppError(502, 'TOO_MANY_REDIRECTS', `The website redirected more than ${maxRedirects} times`);
            }
            try {
              url = parseHttpUrl(new URL(headers.location, url).toString());
            } catch {
              throw new AppError(502, 'URL_FETCH_FAILED', 'The website redirected to an invalid URL');
            }
            continue;
          }

          if (statusCode < 200 || statusCode >= 300) {
            response.resume();
            throw new AppError(502, 'URL_FETCH_FAILED', `The website responded with HTTP ${statusCode}`, {
              status: statusCode,
            });
          }

          const type = mediaType(headers['content-type']);
          if (type !== '' && !SUPPORTED_CONTENT_TYPES.includes(type)) {
            response.resume();
            throw new AppError(422, 'UNSUPPORTED_CONTENT_TYPE', `Unsupported content type: ${type}`, {
              contentType: type,
            });
          }
          if (Number(headers['content-length']) > maxBytes) {
            response.destroy();
            throw pageTooLarge(maxBytes);
          }

          const buffer = await readBody(response, maxBytes);
          return {
            finalUrl: url.toString(),
            contentType: type || 'text/html',
            body: decodeBody(buffer, headers['content-type']),
          };
        }
      } catch (err) {
        throw toFetchError(err, signal, timeoutMs);
      }
    },
  };
}
