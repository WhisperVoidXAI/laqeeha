// Runs the models inside the browser. Each worker holds one: CLIP's text half, its vision half, or the Arabic translator.
import * as ort from './vendor/ort.wasm.bundle.min.mjs';
import { createTokenizer } from './tokenizer.js';
import { createTranslator } from './arabic.js';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL('./vendor/ort-wasm-simd-threaded.wasm', import.meta.url).href };

const SIZE = 224;
let session;
let tokenize;
let translate;

function normalize(v) {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return Float32Array.from(v, (x) => x / n);
}

async function encodePixels(px) {
  const out = await session.run({ pixel_values: new ort.Tensor('float32', px, [1, 3, SIZE, SIZE]) });
  return normalize(out.image_embeds.data);
}

const jobs = {
  async init({ model, tokenizer }) {
    session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
    if (tokenizer) tokenize = createTokenizer(JSON.parse(tokenizer));
    return {};
  },
  async arabic(files) {
    translate = await createTranslator(ort, files);
    return {};
  },
  async translate({ text }) {
    return { text: await translate(text) };
  },
  async text({ text }) {
    const ids = tokenize(text);
    const out = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    });
    return { vec: normalize(out.text_embeds.data) };
  },
  async image({ px }) {
    return { vec: await encodePixels(px) };
  },
  // Score the photo again while one square is hidden, or while only that square is shown.
  async square({ px, text, x, y, w, only }) {
    const seen = only ? new Float32Array(px.length) : px;
    for (let c = 0; c < 3; c++)
      for (let r = y; r < y + w; r++) {
        const row = (c * SIZE + r) * SIZE;
        if (only) seen.set(px.subarray(row + x, row + x + w), row + x);
        else seen.fill(0, row + x, row + x + w);
      }
    const v = await encodePixels(seen);
    let score = 0;
    for (let i = 0; i < v.length; i++) score += v[i] * text[i];
    return { score };
  },
};

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ id: data.id, ...(await jobs[data.job](data)) });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e?.message || e) });
  }
};
