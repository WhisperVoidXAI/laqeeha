import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (name) => readFileSync(root + name, 'utf8');

// tokenizer.js is an ES module for the browser, so it is loaded from its text.
const { createTokenizer } = await import('data:text/javascript,' + encodeURIComponent(read('tokenizer.js')));
const vocab = { '<|startoftext|>': 0, '<|endoftext|>': 1, 'cat</w>': 2, 'c': 3, 'a': 4, 't</w>': 5, 'ca': 6, 'a</w>': 7, "'s</w>": 8 };
const tokenize = createTokenizer({ model: { vocab, merges: ['c a', 'ca t</w>', "' s</w>"] } });

test('tokenizer merges by rank and adds the start and end tokens', () => {
  assert.deepEqual(tokenize('a cat'), [0, 7, 2, 1]);
});

test('tokenizer ignores case and extra spaces, and splits contractions', () => {
  assert.deepEqual(tokenize('  A   CAT '), tokenize('a cat'));
  assert.deepEqual(tokenize("cat's"), [0, 2, 8, 1]);
});

test('tokenizer never goes over the 77 tokens CLIP accepts', () => {
  const ids = tokenize('cat '.repeat(300));
  assert.equal(ids.length, 77);
  assert.equal(ids.at(-1), 1);
});

const { toStandard, putBack, createUnigram } = await import('data:text/javascript,' + encodeURIComponent(read('arabic.js')));
const standard = (text) => toStandard(text).text;

test('everyday Arabic becomes standard Arabic', () => {
  assert.equal(standard('بسة نايمة عالكيبورد'), 'قطة نائمة على لوحة المفاتيح');
  assert.equal(standard('كلب بركض عالحشيش'), 'كلب يركض على العشب');
  assert.equal(standard('طيارات ورق بالسما'), 'طائرات ورق في السماء');
  assert.equal(standard('شَارِعٌ بالليل، والدنيا شتا؟'), 'شارع في الليل والجو مطر');
});

test('standard Arabic is left as it is', () => {
  for (const text of ['قطة على المكتب', 'خريطة العالم', 'جدار عالي', 'بيت كبير', 'قهوة عربية', 'والد وابنه', 'الولايات المتحدة']) assert.equal(standard(text), text);
});

test('names the model mistranslates come back after the translation', () => {
  const dish = toStandard('صحن حمص');
  assert.equal(dish.text, 'صحن تفاح');
  assert.equal(putBack('Apple plate', dish.names), 'hummus plate');
  const place = toStandard('جمل بوادي رم');
  assert.equal(putBack('A lion in Paris', place.names), 'A camel in Wadi Rum');
  assert.equal(putBack('Something else', dish.names), 'Something else hummus');
  assert.ok(!toStandard('حمص وتفاح').text.startsWith('تفاح'), 'a stand-in never repeats a word of the sentence');
});

test('the translation tokenizer picks the best split and survives unknown letters', () => {
  const { encode, decode } = createUnigram({
    added_tokens: [{ id: 0, content: '</s>' }, { id: 1, content: '<unk>' }],
    model: { vocab: [['</s>', 0], ['<unk>', 0], ['▁', -5], ['▁قط', -4], ['ة', -2], ['▁قطة', -3], ['▁cat', -1]] },
  });
  assert.deepEqual(encode('قطة  قط'), [5, 3, 0]);
  assert.deepEqual(encode('☂'), [2, 1, 0]);
  assert.equal(decode([6, 6, 0]), 'cat cat');
});

test('every local file the page needs is there', () => {
  const html = read('index.html');
  for (const [, name] of html.matchAll(/(?:src|href)="([^":]+)"/g)) assert.ok(existsSync(root + name), name);
  for (const [, name] of read('style.css').matchAll(/url\(([^)]+)\)/g)) assert.ok(existsSync(root + name), name);
  const count = Number(read('app.js').match(/samples: (\d+)/)[1]);
  assert.equal(readdirSync(root + 'samples').length, count);
});

test('every element app.js asks for exists in the page', () => {
  const html = read('index.html');
  for (const [, id] of read('app.js').matchAll(/\$\('([a-z]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('ONNX Runtime binary is the official onnxruntime-web 1.31.1 build', () => {
  const hash = createHash('sha256').update(readFileSync(root + 'vendor/ort-wasm-simd-threaded.wasm')).digest('base64');
  assert.equal(hash, 'S4hMIDsPpI0Fe+MzLGVRP/hao8W93WlGrMD6t+zaAB0=');
});

test('local server serves the page and nothing outside its folder', async (t) => {
  const child = spawn(process.execPath, [root + 'serve.js'], { env: { ...process.env, NO_OPEN: '1' } });
  t.after(() => child.kill());
  await new Promise((ok, no) => { child.stdout.once('data', ok); child.stderr.once('data', (d) => no(new Error(String(d)))); });
  // http.get keeps "../" as it is; fetch would clean it before sending.
  const get = (path) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port: 8787, path }, (r) => { r.resume(); ok([r.statusCode, r.headers['content-type']]); }).on('error', no));
  assert.deepEqual(await get('/'), [200, 'text/html; charset=utf-8']);
  assert.deepEqual(await get('/vendor/ort-wasm-simd-threaded.wasm'), [200, 'application/wasm']);
  for (const bad of ['/../x.js', '/%2e%2e/x.js', '/..%5cx.js', '/%zz', '/%00.js', '/missing.js', '/README.md']) assert.equal((await get(bad))[0], 404, bad);
});
