import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress, parseHttpUrl, assertUrlAllowed } from '../src/utils/networkSafety.js';

test('isPublicAddress blocks local, private, metadata and reserved addresses', () => {
  const blocked = [
    '127.0.0.1', '127.255.0.9', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '169.254.169.254', '100.64.0.1', '224.0.0.1', '255.255.255.255', '192.0.2.10',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:169.254.169.254', '64:ff9b::a00:1', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1',
    'not-an-ip', '',
  ];
  for (const address of blocked) assert.equal(isPublicAddress(address), false, address);
});

test('isPublicAddress allows public addresses', () => {
  for (const address of ['93.184.215.14', '8.8.8.8', '172.32.0.1', '::ffff:8.8.8.8', '2606:4700:4700::1111']) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('parseHttpUrl accepts http(s) and rejects everything else with 400 INVALID_URL', () => {
  assert.equal(parseHttpUrl('https://example.com/a?b=1').hostname, 'example.com');
  for (const raw of ['not a url', 'ftp://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:pass@example.com']) {
    assert.throws(() => parseHttpUrl(raw), (err) => err.status === 400 && err.code === 'INVALID_URL', raw);
  }
});

test('assertUrlAllowed blocks local host names and private IP literals, including disguised ones', () => {
  const blocked = [
    'http://localhost/', 'http://LOCALHOST./', 'http://api.localhost/', 'http://127.0.0.1:3001/',
    'http://2130706433/', 'http://0x7f.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
    'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.5/', 'http://192.168.0.1/',
  ];
  for (const raw of blocked) {
    assert.throws(() => assertUrlAllowed(parseHttpUrl(raw)), (err) => err.status === 422 && err.code === 'URL_NOT_ALLOWED', raw);
  }
  // Host names are resolved and checked at connection time, not here.
  assertUrlAllowed(parseHttpUrl('https://example.com/'));
  assertUrlAllowed(parseHttpUrl('http://93.184.215.14/'));
});
