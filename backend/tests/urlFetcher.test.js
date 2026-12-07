import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { createUrlFetcher, decodeBody } from '../src/services/urlFetcher.js';

// A local test server. Fetchers in these tests relax the address check for
// 127.0.0.1 only, so no real website is ever contacted.
let server;
let origin;
let port;
const hangingResponses = [];

const routes = {
  '/page': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<html><head><title>Hello</title></head><body><p>Hi there</p></body></html>');
  },
  '/redirect': (req, res) => {
    res.writeHead(302, { Location: '/page' });
    res.end();
  },
  '/loop': (req, res) => {
    res.writeHead(301, { Location: '/loop' });
    res.end();
  },
  '/to-metadata': (req, res) => {
    res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
    res.end();
  },
  '/to-ftp': (req, res) => {
    res.writeHead(302, { Location: 'ftp://example.com/file' });
    res.end();
  },
  '/missing': (req, res) => {
    res.writeHead(404, { 'Content-Type': 'text/html' });
    res.end('not found');
  },
  '/image': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(Buffer.alloc(10));
  },
  '/big': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('x'.repeat(2048));
  },
  '/gzip-bomb': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
    res.end(zlib.gzipSync('x'.repeat(100_000)));
  },
  '/gzip': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
    res.end(zlib.gzipSync('<p>compressed</p>'));
  },
  '/latin1': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=iso-8859-1' });
    res.end(Buffer.from([0x63, 0x61, 0x66, 0xe9])); // "café"
  },
  '/hang': (req, res) => {
    hangingResponses.push(res); // never answers
  },
  '/echo-headers': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(JSON.stringify(req.headers));
  },
};

before(async () => {
  server = http.createServer((req, res) => (routes[req.url] ?? routes['/missing'])(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  origin = `http://127.0.0.1:${port}`;
});

after(async () => {
  for (const res of hangingResponses) res.destroy();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const allowLoopbackOnly = (address) => address === '127.0.0.1';

function testFetcher(options = {}) {
  return createUrlFetcher({ isAddressAllowed: allowLoopbackOnly, ...options });
}

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    assert.equal(err.status, status);
    return true;
  });
}

test('fetches an HTML page', async () => {
  const page = await testFetcher().fetchPage(`${origin}/page`);
  assert.equal(page.finalUrl, `${origin}/page`);
  assert.equal(page.contentType, 'text/html');
  assert.match(page.body, /<title>Hello<\/title>/);
});

test('sends a generic user agent', async () => {
  const page = await testFetcher().fetchPage(`${origin}/echo-headers`);
  assert.equal(JSON.parse(page.body)['user-agent'], 'AI-Knowledge-Inbox/0.1');
});

test('follows redirects and reports the final URL', async () => {
  const page = await testFetcher().fetchPage(`${origin}/redirect`);
  assert.equal(page.finalUrl, `${origin}/page`);
});

test('re-validates every redirect destination', async () => {
  await rejectsWith(testFetcher().fetchPage(`${origin}/to-metadata`), 422, 'URL_NOT_ALLOWED');
  await rejectsWith(testFetcher().fetchPage(`${origin}/to-ftp`), 502, 'URL_FETCH_FAILED');
});

test('stops after too many redirects', async () => {
  await rejectsWith(testFetcher({ maxRedirects: 3 }).fetchPage(`${origin}/loop`), 502, 'TOO_MANY_REDIRECTS');
});

test('reports HTTP errors from the website', async () => {
  await assert.rejects(testFetcher().fetchPage(`${origin}/missing`), (err) => {
    assert.equal(err.code, 'URL_FETCH_FAILED');
    assert.equal(err.details.status, 404);
    return true;
  });
});

test('rejects unsupported content types', async () => {
  await rejectsWith(testFetcher().fetchPage(`${origin}/image`), 422, 'UNSUPPORTED_CONTENT_TYPE');
});

test('rejects pages over the size limit, also after decompression', async () => {
  await rejectsWith(testFetcher({ maxBytes: 1024 }).fetchPage(`${origin}/big`), 422, 'PAGE_TOO_LARGE');
  await rejectsWith(testFetcher({ maxBytes: 10_000 }).fetchPage(`${origin}/gzip-bomb`), 422, 'PAGE_TOO_LARGE');
});

test('decompresses gzip and decodes the declared charset', async () => {
  assert.equal((await testFetcher().fetchPage(`${origin}/gzip`)).body, '<p>compressed</p>');
  assert.equal((await testFetcher().fetchPage(`${origin}/latin1`)).body, 'café');
});

test('times out slow websites', async () => {
  await rejectsWith(testFetcher({ timeoutMs: 200 }).fetchPage(`${origin}/hang`), 504, 'URL_TIMEOUT');
});

test('reports unreachable websites', async () => {
  const closed = http.createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const closedPort = closed.address().port;
  await new Promise((resolve) => closed.close(resolve));

  await rejectsWith(testFetcher().fetchPage(`http://127.0.0.1:${closedPort}/`), 502, 'URL_UNREACHABLE');

  const failingDns = (hostname, options, callback) => callback(Object.assign(new Error('nope'), { code: 'ENOTFOUND' }));
  await rejectsWith(testFetcher({ dnsLookup: failingDns }).fetchPage('http://no-such-host.test/'), 502, 'URL_UNREACHABLE');
});

test('checks DNS results and connects to the checked address', async () => {
  const resolveTo = (address) => (hostname, options, callback) => callback(null, [{ address, family: 4 }]);

  // A public-looking name that resolves to a private address is refused.
  await rejectsWith(
    createUrlFetcher({ dnsLookup: resolveTo('10.0.0.5') }).fetchPage('http://internal.example.test/'),
    422,
    'URL_NOT_ALLOWED',
  );

  // The connection uses the address returned by the checked lookup.
  const page = await testFetcher({ dnsLookup: resolveTo('127.0.0.1') }).fetchPage(`http://site.example.test:${port}/page`);
  assert.match(page.body, /Hello/);
});

test('the default fetcher never contacts local addresses', async () => {
  const fetcher = createUrlFetcher();
  await rejectsWith(fetcher.fetchPage(`${origin}/page`), 422, 'URL_NOT_ALLOWED');
  await rejectsWith(fetcher.fetchPage(`http://localhost:${port}/page`), 422, 'URL_NOT_ALLOWED');
  await rejectsWith(fetcher.fetchPage('http://169.254.169.254/latest/meta-data/'), 422, 'URL_NOT_ALLOWED');
});

test('decodeBody uses <meta charset> and falls back to UTF-8', () => {
  const latin1 = Buffer.concat([Buffer.from('<meta charset="iso-8859-1"><p>caf'), Buffer.from([0xe9])]);
  assert.match(decodeBody(latin1, 'text/html'), /café/);
  assert.equal(decodeBody(Buffer.from('héllo'), 'text/html; charset=bogus-charset'), 'héllo');
});
