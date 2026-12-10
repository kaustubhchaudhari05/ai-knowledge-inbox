import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFromHtml, extractPageContent, normaliseText } from '../src/services/contentExtractor.js';

const PAGE_URL = 'https://example.com/blog/rag-intro';

test('prefers og:title, then <title>, then <h1>, then the URL', () => {
  assert.equal(
    extractFromHtml('<head><meta property="og:title" content="OG Title"><title>Tab</title></head><body><p>x</p></body>', PAGE_URL).title,
    'OG Title',
  );
  assert.equal(extractFromHtml('<title>  Tab\n Title </title><h1>H</h1>', PAGE_URL).title, 'Tab Title');
  assert.equal(extractFromHtml('<body><h1>Heading</h1></body>', PAGE_URL).title, 'Heading');
  assert.equal(extractFromHtml('<body><p>text</p></body>', PAGE_URL).title, 'example.com/rag-intro');
  assert.equal(extractFromHtml('<p>text</p>', 'https://example.com/').title, 'example.com');
});

test('limits very long titles to 200 characters', () => {
  const { title } = extractFromHtml(`<title>${'a'.repeat(300)}</title>`, PAGE_URL);
  assert.equal(title.length, 200);
  assert.ok(title.endsWith('…'));
});

test('removes scripts, styles and page chrome; decodes entities', () => {
  const html = `
    <html><head><style>p { color: red }</style><script>alert("x")</script></head>
    <body>
      <header>Site header</header><nav>Home | About</nav>
      <p>Fish &amp; chips&nbsp;are <b>great</b>.</p>
      <noscript>Enable JS</noscript>
      <form><button>Subscribe</button></form>
      <footer>Copyright</footer>
    </body></html>`;
  const { text } = extractFromHtml(html, PAGE_URL);
  assert.equal(text, 'Fish & chips are great.');
});

test('keeps paragraphs separated by blank lines and line breaks inside them', () => {
  const html = '<body><h2>Intro</h2><p>First   paragraph\n spanning lines.</p><p>Line one<br>Line two</p><ul><li>a</li><li>b</li></ul></body>';
  assert.equal(extractFromHtml(html, PAGE_URL).text, 'Intro\n\nFirst paragraph spanning lines.\n\nLine one\nLine two\n\na\n\nb');
});

test('uses <article> when it has enough text, otherwise the whole body', () => {
  const longArticle = `<p>${'Article text. '.repeat(30)}</p>`;
  const withArticle = extractFromHtml(`<body><p>Sidebar promo</p><article>${longArticle}</article></body>`, PAGE_URL);
  assert.ok(!withArticle.text.includes('Sidebar promo'));
  assert.ok(withArticle.text.startsWith('Article text.'));

  const shortArticle = extractFromHtml('<body><p>Main body text</p><article><p>Teaser</p></article></body>', PAGE_URL);
  assert.equal(shortArticle.text, 'Main body text\n\nTeaser');
});

test('does not repeat the title in the text of pages without <head> or <body>', () => {
  assert.deepEqual(extractFromHtml('<title>Page</title><p>Readable page text.</p>', PAGE_URL), {
    title: 'Page',
    text: 'Readable page text.',
    requiresJavaScript: false,
  });
});

test('tolerates malformed HTML', () => {
  const { title, text } = extractFromHtml('<title>Broken<div><p>unclosed <span>tags</div><p>next & more', PAGE_URL);
  assert.equal(typeof title, 'string');
  assert.match(text, /unclosed tags/);
  assert.match(text, /next & more/);
});

test('returns empty text when there is nothing readable', () => {
  assert.equal(extractFromHtml('<html><body><script>x()</script><nav>menu</nav></body></html>', PAGE_URL).text, '');
});

test('flags pages whose content is rendered by JavaScript', () => {
  // The shell of a single-page app, as served by https://www.passportindia.gov.in/psp/FeeCalculator.
  const appShell =
    '<!doctype html><html><head><title>Passport Seva</title><script defer src="/psp/static/js/main.js"></script></head>' +
    '<body><noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div></body></html>';
  assert.deepEqual(extractFromHtml(appShell, PAGE_URL), { title: 'Passport Seva', text: '', requiresJavaScript: true });

  // Scripts with readable text, or no text without scripts, are not flagged.
  assert.equal(extractFromHtml('<body><script>x()</script><p>Real text.</p></body>', PAGE_URL).requiresJavaScript, false);
  assert.equal(extractFromHtml('<body><nav>menu</nav></body>', PAGE_URL).requiresJavaScript, false);
});

test('handles plain-text pages', () => {
  const result = extractPageContent({ body: 'Line 1\r\n\r\n\r\nLine   2 ', contentType: 'text/plain', finalUrl: 'https://example.com/notes.txt' });
  assert.deepEqual(result, { title: 'example.com/notes.txt', text: 'Line 1\n\nLine 2', requiresJavaScript: false });
});

test('normaliseText collapses whitespace but keeps paragraph breaks', () => {
  assert.equal(normaliseText('  a \t b \n\n\n\n c\n d  '), 'a b\n\nc\nd');
});
