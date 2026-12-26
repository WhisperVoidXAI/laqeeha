// لاقيها: search photos by describing them. CLIP runs in this browser; photos are never uploaded.

const HF = 'https://huggingface.co/';
const CLIP = HF + 'Xenova/clip-vit-base-patch32/resolve/d15189d7028b43f1d3e65039190477f6af591c2a/onnx/';
const MODELS = {
  vision: { url: CLIP + 'vision_model_quantized.onnx', size: 89117001, sha: '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299' },
  text: { url: CLIP + 'text_model_quantized.onnx', size: 64504507, sha: '73baab855d406190da9faa498cfedf65f15cf309f4cc7385b7b032e6d08e5c3a' },
  tokenizer: { url: HF + 'openai/clip-vit-base-patch32/resolve/3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268/tokenizer.json', size: 2224041, sha: 'b556ac8c99757ffb677208af34bc8c6721572114111a6e0aaf5fa69ff0b8d842' },
};
// Downloaded only at the first search in Arabic.
const OPUS = HF + 'Xenova/opus-mt-ar-en/resolve/09c7556866400dcc53562ba8d7035119e7d9a2c1/';
const ARABIC = {
  encoder: { url: OPUS + 'onnx/encoder_model_quantized.onnx', size: 51790238, sha: 'd9b0d612acff86cf87634b49bda566d1ef39b312837de549786ea18fecefc708' },
  decoder: { url: OPUS + 'onnx/decoder_model_merged_quantized.onnx', size: 59094632, sha: 'cdb25ae736afe9d48035b0ea311ab4b25f315810fab7f3c6f6cb0d8d87af35fa' },
  tokenizer: { url: OPUS + 'tokenizer.json', size: 6734647, sha: '86c78b55d2428e4479e21ce4c27266f7c5e1d52bcabcadff29bfda77f6ad3200' },
};
const SETTINGS = {
  cache: 'laqeeha-models-1',
  samples: 20,        // files in samples/
  maxPhotos: 1000,
  minSide: 320,       // skips the tiny thumbnails that recovery tools leave behind
  minScore: 0.25,     // below this cosine similarity the photo is probably not there
  scale: 100,         // CLIP's own logit scale, turns similarities into percentages
};
const SIZE = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];
const GOLD = '#ffc94d';
const VIOLET = '#b592ff';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => 1 - Math.pow(1 - clamp(t), 3);
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const body = document.body;
const phone = matchMedia('(pointer: coarse)').matches;

let photos = [];
let run = 0;            // goes up with every new set of photos
let query = 0;          // goes up with every new search or opened photo
let found = null;       // { order, percent, scores, text } of the last search
let lines = [];

/* ---------- models and workers ---------- */

async function download(model, onBytes) {
  const cache = await caches.open(SETTINGS.cache).catch(() => null);
  const saved = await cache?.match(model.url).catch(() => null);
  if (saved) {
    const data = await saved.arrayBuffer();
    if (data.byteLength === model.size) { onBytes(model.size); return data; }
  }
  const res = await fetch(model.url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = new Uint8Array(model.size);
  const reader = res.body.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    data.set(value, at);
    at += value.length;
    onBytes(value.length);
  }
  if (at !== model.size) throw new Error('incomplete download');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('');
  if (hash !== model.sha) throw new Error('checksum mismatch');
  await cache?.put(model.url, new Response(data)).catch(() => {});
  return data.buffer;
}

class Pool {
  constructor(count) {
    this.waiting = [];
    this.open = new Map();
    this.next = 1;
    this.workers = Array.from({ length: count }, () => {
      const w = new Worker('worker.js', { type: 'module' });
      w.busy = false;
      w.onmessage = ({ data }) => {
        const job = this.open.get(data.id);
        this.open.delete(data.id);
        w.busy = false;
        if (data.error) job.reject(new Error(data.error)); else job.resolve(data);
        this.pump();
      };
      w.onerror = (e) => { for (const j of this.open.values()) j.reject(new Error(e.message || 'worker failed')); };
      return w;
    });
  }
  init(model, tokenizer) {
    return Promise.all(this.workers.map((w) => this.send(w, { job: 'init', model, tokenizer })));
  }
  send(w, message) {
    return new Promise((resolve, reject) => {
      const id = this.next++;
      this.open.set(id, { resolve, reject });
      w.busy = true;
      w.postMessage({ ...message, id });
    });
  }
  // `alive` lets queued work be dropped when the user has already moved on.
  run(message, alive = () => true) {
    return new Promise((resolve, reject) => { this.waiting.push({ message, alive, resolve, reject }); this.pump(); });
  }
  pump() {
    for (const w of this.workers) {
      if (w.busy) continue;
      let job;
      while ((job = this.waiting.shift()) && !job.alive()) job.resolve(null);
      if (!job) return;
      this.send(w, job.message).then(job.resolve, job.reject);
    }
  }
}

let ai;
function loadAI() {
  ai ??= (async () => {
    const total = Object.values(MODELS).reduce((s, m) => s + m.size, 0);
    let got = 0;
    const onBytes = (n) => { got += n; progress.model = got / total; progress.mb = Math.round(got / 1e6); showProgress(); };
    const [vision, text, tokenizer] = await Promise.all([download(MODELS.vision, onBytes), download(MODELS.text, onBytes), download(MODELS.tokenizer, onBytes)]);
    progress.model = 1;
    showProgress();
    const cores = navigator.hardwareConcurrency || 4;
    const roomy = (navigator.deviceMemory || 8) >= 8;
    const eyes = new Pool(phone ? 1 : clamp(Math.floor(cores / 2), 1, roomy ? 3 : 2));
    const words = new Pool(1);
    await words.init(text, new TextDecoder().decode(tokenizer));
    await eyes.init(vision);
    return { eyes, words };
  })().catch((e) => { ai = null; throw e; });
  return ai;
}

// `onProgress` always belongs to the newest search, so an older one never writes over it.
let arabic;
let onProgress = () => {};
function loadArabic() {
  arabic ??= (async () => {
    const total = Object.values(ARABIC).reduce((s, m) => s + m.size, 0);
    let got = 0;
    const onBytes = (n) => { got += n; onProgress(Math.round(got / 1e6), Math.round(total / 1e6)); };
    const [encoder, decoder, tokenizer] = await Promise.all(Object.values(ARABIC).map((m) => download(m, onBytes)));
    const pool = new Pool(1);
    await pool.send(pool.workers[0], { job: 'arabic', encoder, decoder, tokenizer: new TextDecoder().decode(tokenizer) });
    return pool;
  })().catch((e) => { arabic = null; throw e; });
  return arabic;
}

/* ---------- reading photos ---------- */

const progress = { model: 0, mb: 0, read: 0, seen: 0, total: 0 };
function showProgress() {
  if (body.dataset.state !== 'loading') return;
  const { model, mb, read, seen, total } = progress;
  const part = model < 1 ? model : total ? seen / total : 0;
  $('fill').style.width = part * 100 + '%';
  if (model < 1) $('status').textContent = `بنزّل موديل الذكاء الاصطناعي: ${mb} من 156MB`;
  else if (!seen) $('status').textContent = total && read < total ? `بقرأ الصور: ${read} من ${total}` : 'بجهّز الذكاء الاصطناعي…';
  else $('status').textContent = `الـ AI عم يتفرّج على الصور: ${seen} من ${total}`;
}

async function toBlob(source) {
  return source.file ?? (await fetch(source.url)).blob();
}

async function readPhoto(source) {
  const bitmap = await createImageBitmap(await toBlob(source), { imageOrientation: 'from-image' });
  const { width: w, height: h } = bitmap;
  if (Math.max(w, h) < SETTINGS.minSide) { bitmap.close(); return null; }

  const small = canvasOf(SIZE, SIZE);
  const g = small.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, SIZE, SIZE);
  const raw = g.getImageData(0, 0, SIZE, SIZE).data;
  const px = new Float32Array(3 * SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++)
    for (let c = 0; c < 3; c++) px[c * SIZE * SIZE + i] = (raw[i * 4 + c] / 255 - MEAN[c]) / STD[c];

  const side = Math.min(w, h);
  const thumb = canvasOf(180, 180);
  const t = thumb.getContext('2d');
  t.imageSmoothingQuality = 'high';
  t.drawImage(bitmap, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 180, 180);
  bitmap.close();
  return { source, name: source.name, px, thumb };
}

async function eachOf(list, atOnce, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => { while (i < list.length) await fn(list[i++]); }));
}

// Recovery tools often bring back the same photo twice. Same size + same hash = same photo.
async function dropCopies(sources) {
  const sizes = new Map();
  for (const s of sources) if (s.file) sizes.set(s.file.size, (sizes.get(s.file.size) || 0) + 1);
  const seen = new Set();
  const keep = [];
  for (const s of sources) {
    if (s.file && sizes.get(s.file.size) > 1) {
      const key = s.file.size + ':' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await s.file.arrayBuffer()))).join();
      if (seen.has(key)) continue;
      seen.add(key);
    }
    keep.push(s);
  }
  return keep;
}

const samples = () => Array.from({ length: SETTINGS.samples }, (_, i) => {
  const name = String(i + 1).padStart(2, '0') + '.jpg';
  return { url: 'samples/' + name, name };
});

const isImage = (f) => /^image\/(jpeg|png|webp|gif|bmp|avif)$/.test(f.type) || (!f.type && /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name));

async function begin(sources) {
  const me = ++run;
  query++;
  found = null;
  lines = [];
  body.removeAttribute('data-result');
  body.dataset.state = 'loading';
  photos = [];
  Object.assign(progress, { read: 0, seen: 0, total: sources.length });
  showProgress();
  $('hint').className = '';

  try {
    const loading = loadAI();
    loading.catch(() => {});
    sources = (await dropCopies(sources)).slice(0, SETTINGS.maxPhotos);
    progress.total = sources.length;
    const jobs = [];
    await eachOf(sources, 3, async (source) => {
      const photo = await readPhoto(source).catch(() => null);
      if (me !== run) return;
      if (!photo) { progress.total--; showProgress(); return; }
      photos.push(photo);
      scatter(photo);
      progress.read++;
      showProgress();
      jobs.push(loading.then(({ eyes }) => eyes.run({ job: 'image', px: photo.px }, () => me === run)).then((r) => {
        if (!r || me !== run) return;
        photo.vec = r.vec;
        photo.flash = 1;
        photo.alpha = 0.9;
        progress.seen++;
        showProgress();
      }));
    });
    await Promise.all(jobs);
    await loading;
    if (me !== run) return;
    if (!photos.length) return backToStart('ما لقيت صور بهالفولدر. جرّب فولدر فيه صور JPG أو PNG.');
    arrange();
    body.dataset.state = 'ready';
    place(true);
    drawVector();
    say(phone ? 'اوصف الصورة بالعربي أو بالإنجليزي واضغط على العدسة' : 'اوصف الصورة بالعربي أو بالإنجليزي واضغط Enter');
    if (!phone) setTimeout(() => $('query').focus(), 80);
  } catch (e) {
    console.error(e);
    if (me === run) backToStart('صار خطأ وما كمّل التحميل. تأكد من الإنترنت وجرّب مرة ثانية.');
  }
}

const NOTE = document.querySelector('.note').textContent;
function backToStart(message = NOTE) {
  run++;
  query++;
  found = null;
  lines = [];
  body.removeAttribute('data-result');
  body.dataset.state = 'start';
  document.querySelector('.note').textContent = message;
}

/* ---------- the map: photos that look alike sit together ---------- */

function mapRect() {
  const m = $('stage').getBoundingClientRect();
  const r = $('map').getBoundingClientRect();
  return { x: r.left - m.left, y: r.top - m.top, w: r.width, h: r.height };
}

function scatter(p) {
  const s = $('stage').getBoundingClientRect();
  p.x = p.tx = (0.05 + Math.random() * 0.9) * s.width;
  p.y = p.ty = (0.06 + Math.random() * 0.76) * s.height;
  p.size = p.tsize = clamp(Math.sqrt((s.width * s.height) / Math.max(24, progress.total)) * 0.5, 18, 120);
  p.turn = p.tturn = (Math.random() - 0.5) * 0.7;
  p.phase = Math.random() * 7;
  p.alpha = 0.32;
  p.shown = 0;
  p.flash = 0;
  p.mark = 0;
  p.go = 0;
}

// Two main directions of the photo vectors (PCA by power iteration), plus each photo's nearest neighbours.
function arrange() {
  const n = photos.length;
  const d = photos[0].vec.length;
  const mean = new Float64Array(d);
  for (const p of photos) for (let i = 0; i < d; i++) mean[i] += p.vec[i] / n;
  const rows = photos.map((p) => Float64Array.from(p.vec, (v, i) => v - mean[i]));
  const axes = [];
  for (let a = 0; a < 2; a++) {
    let v = Float64Array.from({ length: d }, (_, i) => Math.sin(i * 12.9898 + a * 78.233 + 1));
    for (let k = 0; k < 60; k++) {
      const next = new Float64Array(d);
      for (const r of rows) { const s = dot(r, v); for (let i = 0; i < d; i++) next[i] += s * r[i]; }
      for (const u of axes) { const s = dot(next, u); for (let i = 0; i < d; i++) next[i] -= s * u[i]; }
      const len = Math.sqrt(dot(next, next)) || 1;
      v = next.map((x) => x / len);
    }
    axes.push(v);
  }
  axes.forEach((axis, a) => {
    const value = rows.map((r) => dot(r, axis));
    const top = Math.max(...value.map(Math.abs)) || 1;
    const rank = value.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
    rank.forEach(([v, i], k) => {
      const even = n > 1 ? (k / (n - 1)) * 2 - 1 : 0;
      photos[i][a ? 'my' : 'mx'] = 0.5 + 0.5 * (0.35 * (v / top) + 0.65 * even);
    });
  });
  photos.forEach((p, i) => {
    p.near = photos.map((q, j) => [i === j ? -1 : dot(p.vec, q.vec), j]).sort((x, y) => y[0] - x[0]).slice(0, Math.min(2, n - 1)).map((x) => x[1]);
  });
}

function place(entering) {
  if (!photos.length || !photos[0].near) return;
  const r = mapRect();
  const n = photos.length;
  const size = clamp(Math.sqrt((r.w * r.h) / n) * 0.66, 14, Math.min(130, r.h * 0.3));
  const gap = size * 1.12;
  const half = size / 2 + 4;
  const X = photos.map((p) => half + p.mx * (r.w - 2 * half));
  const Y = photos.map((p) => half + p.my * (r.h - 2 * half));
  for (let k = 0; k < (n > 300 ? 60 : 500); k++) {
    let moved = false;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        let dx = X[i] - X[j];
        let dy = Y[i] - Y[j];
        const ox = gap - Math.abs(dx);
        const oy = gap - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) { dx = (dx < 0 ? -1 : 1) * ox * 0.26; X[i] += dx; X[j] -= dx; }
        else { dy = (dy < 0 ? -1 : 1) * oy * 0.26; Y[i] += dy; Y[j] -= dy; }
      }
    for (let i = 0; i < n; i++) { X[i] = clamp(X[i], half, r.w - half); Y[i] = clamp(Y[i], half, r.h - half); }
    if (!moved) break;
  }
  const now = performance.now();
  photos.forEach((p, i) => {
    p.tx = r.x + X[i];
    p.ty = r.y + Y[i];
    p.tsize = size;
    p.tturn = 0;
    p.go = entering ? now + 200 + p.mx * 700 : 0;
    if (entering) p.alpha = 0.92;
  });
}

const stage = $('stage');
const sg = stage.getContext('2d');
let fly = null;
let last = performance.now();

function fitStage() {
  const r = stage.getBoundingClientRect();
  const d = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(r.width * d);
  const h = Math.round(r.height * d);
  if (stage.width !== w || stage.height !== h) { stage.width = w; stage.height = h; }
  sg.setTransform(d, 0, 0, d, 0, 0);
  return r;
}

function tile(g, img, x, y, s, turn, radius) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.beginPath();
  g.roundRect(-s / 2, -s / 2, s, s, radius);
  g.clip();
  g.drawImage(img, -s / 2, -s / 2, s, s);
  g.restore();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const box = fitStage();
  sg.clearRect(0, 0, box.width, box.height);
  const state = body.dataset.state;
  const quiet = state === 'start';

  for (const p of photos) {
    if (now > p.go) {
      const k = 1 - Math.exp(-dt * 5.5);
      p.x += (p.tx - p.x) * k;
      p.y += (p.ty - p.y) * k;
      p.size += (p.tsize - p.size) * k;
      p.turn += (p.tturn - p.turn) * k;
    }
    p.shown += ((quiet ? 0.16 : p.alpha) - p.shown) * (1 - Math.exp(-dt * 6));
    p.flash *= Math.exp(-dt * 2.6);
    if (p.wave && now > p.wave) { p.flash = p.heat; p.wave = 0; }
    p.dx = p.x + Math.sin(now / 1700 + p.phase) * 2.4;
    p.dy = p.y + Math.cos(now / 1900 + p.phase * 1.7) * 2.4;
  }

  if (state === 'ready' && photos[0]?.near) {
    sg.lineWidth = 1.2;
    sg.strokeStyle = found ? '#8f63ff3d' : '#8f63ff66';
    sg.beginPath();
    for (const p of photos) for (const j of p.near) { sg.moveTo(p.dx, p.dy); sg.lineTo(photos[j].dx, photos[j].dy); }
    sg.stroke();
  }

  const draw = (p) => {
    const s = p.size * (1 + p.flash * 0.1 + (p.mark === 1 ? 0.12 : 0));
    sg.globalAlpha = clamp(p.shown + p.flash * 0.6);
    if (p.mark || p.flash > 0.04) {
      sg.save();
      sg.shadowColor = p.mark === 1 || p.flash > 0.5 ? GOLD : '#8f63ff';
      sg.shadowBlur = p.mark === 1 ? 34 : p.mark ? 20 : 26 * p.flash;
      sg.fillStyle = p.mark === 1 ? GOLD : VIOLET;
      if (!p.mark) sg.globalAlpha *= p.flash;
      const e = p.mark === 1 ? 4 : 2.5;
      sg.translate(p.dx, p.dy);
      sg.rotate(p.turn);
      sg.beginPath();
      sg.roundRect(-s / 2 - e, -s / 2 - e, s + 2 * e, s + 2 * e, s * 0.17 + e);
      sg.fill();
      sg.restore();
      sg.globalAlpha = clamp(p.shown + p.flash * 0.6);
    }
    tile(sg, p.thumb, p.dx, p.dy, s, p.turn, s * 0.17);
    sg.globalAlpha = 1;
  };
  for (const p of photos) if (!p.mark) draw(p);

  if (lines.length) {
    const c = document.querySelector('.photo').getBoundingClientRect();
    const tall = innerHeight >= innerWidth;
    const end = tall ? [c.left + c.width / 2 - box.left, $('result').getBoundingClientRect().bottom - box.top] : [c.left - box.left, c.top + c.height * 0.5 - box.top];
    for (const l of [...lines].reverse()) {
      const t = ease((now - l.at) / 650);
      if (t <= 0) continue;
      const a = [l.photo.dx, l.photo.dy];
      const bend = tall ? [[a[0], (a[1] + end[1]) / 2], [end[0], (a[1] + end[1]) / 2]] : [[a[0] + (end[0] - a[0]) * 0.45, a[1]], [end[0] - (end[0] - a[0]) * 0.35, end[1]]];
      sg.beginPath();
      sg.moveTo(...a);
      for (let i = 1; i <= 40; i++) {
        const u = (i / 40) * t;
        const v = 1 - u;
        sg.lineTo(...[0, 1].map((k) => v * v * v * a[k] + 3 * v * v * u * bend[0][k] + 3 * v * u * u * bend[1][k] + u * u * u * end[k]));
      }
      sg.lineCap = 'round';
      sg.strokeStyle = l.best ? GOLD : VIOLET;
      sg.lineWidth = l.best ? 5 : 2;
      sg.shadowColor = sg.strokeStyle;
      sg.shadowBlur = l.best ? 18 : 6;
      sg.globalAlpha = l.best ? 1 : 0.75;
      sg.stroke();
      sg.shadowBlur = 0;
      sg.globalAlpha = 1;
    }
  }
  for (const p of photos) if (p.mark) draw(p);

  if (fly) {
    const t = ease((now - fly.at) / 620);
    const c = document.querySelector('.photo').getBoundingClientRect();
    const mix = (a, b) => a + (b - a) * t;
    const w = mix(fly.photo.size, c.width);
    const h = mix(fly.photo.size, c.height);
    const x = mix(fly.photo.dx, c.left - box.left + c.width / 2);
    const y = mix(fly.photo.dy, c.top - box.top + c.height / 2);
    const s = Math.max(w / fly.img.width, h / fly.img.height);
    sg.save();
    sg.shadowColor = GOLD;
    sg.shadowBlur = 40;
    sg.beginPath();
    sg.roundRect(x - w / 2, y - h / 2, w, h, 16);
    sg.fillStyle = GOLD;
    sg.fill();
    sg.shadowBlur = 0;
    sg.clip();
    sg.drawImage(fly.img, x - (fly.img.width * s) / 2, y - (fly.img.height * s) / 2, fly.img.width * s, fly.img.height * s);
    sg.restore();
    if (now - fly.at > 640) { fly.done(); fly = null; }
  }
  drawPhoto(now);
}

/* ---------- searching ---------- */

function say(text, alert) {
  $('hint').textContent = text;
  $('hint').className = alert ? 'alert' : '';
}

let vector = null;
function drawVector(vec) {
  const c = $('vector');
  const r = c.getBoundingClientRect();
  c.width = r.width * Math.min(2, devicePixelRatio || 1);
  c.height = r.height * Math.min(2, devicePixelRatio || 1);
  const g = c.getContext('2d');
  const top = vec ? [...vec].map(Math.abs).sort((a, b) => b - a)[11] : 1;
  const me = (vector = { vec });
  const from = performance.now();
  const step = (now) => {
    if (vector !== me) return;
    g.clearRect(0, 0, c.width, c.height);
    const w = c.width / 512;
    let busy = false;
    for (let i = 0; i < 512; i++) {
      const t = ease((now - from - i * 1.3) / 380);
      if (t < 1) busy = true;
      const v = vec ? clamp(vec[i] / top, -1, 1) * t : 0;
      g.fillStyle = v > 0 ? '#ffc94d' : '#8f63ff';
      g.globalAlpha = 0.16 + Math.abs(v) * 0.84;
      const h = Math.max(0.05, Math.abs(v)) * c.height;
      g.fillRect(i * w, (c.height - h) / 2, w * 0.7, h);
    }
    if (busy && vec) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

async function search(text) {
  text = text.trim();
  if (!text || body.dataset.state !== 'ready') return;
  const me = ++query;
  let meaning = '';                            // the English translation of an Arabic sentence
  if (/[\u0600-\u06ff]/.test(text)) {
    say('بفهم جملتك…');
    onProgress = (mb, all) => { if (me === query) say(mb < all ? `بنزّل فهم العربي، مرة وحدة بس: ${mb} من ${all}MB` : 'بجهّز فهم العربي…'); };
    let translator;
    try { translator = await loadArabic(); } catch (e) {
      console.error(e);
      if (me === query) say('ما كمّل تنزيل فهم العربي. تأكد من الإنترنت وجرّب مرة ثانية، أو اكتب بالإنجليزي.', true);
      return;
    }
    const answer = await translator.run({ job: 'translate', text }, () => me === query);
    if (!answer || me !== query) return;
    if (!/[a-z]/i.test(answer.text)) return say('ما فهمت هالجملة. جرّب توصفها بكلمات ثانية.', true);
    text = answer.text;
    meaning = `\u2068${text}\u2069`;            // keeps English in order inside an Arabic line
  }
  const { words } = await loadAI();
  const answer = await words.run({ job: 'text', text }, () => me === query);
  if (!answer || me !== query) return;
  const vec = answer.vec;
  const scores = photos.map((p) => dot(p.vec, vec));
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const best = scores[order[0]];
  const weight = scores.map((s) => Math.exp(SETTINGS.scale * (s - best)));
  const sum = weight.reduce((a, b) => a + b, 0);

  drawVector(vec);
  say(meaning ? `فهمتها: ${meaning}` : 'هيك الـ AI بيشوف جملتك: 512 رقم');
  const low = scores[order.at(-1)];
  const r = mapRect();
  const now = performance.now();
  photos.forEach((p, i) => {
    p.mark = 0;
    p.heat = Math.pow((scores[i] - low) / (best - low || 1), 2);
    p.wave = now + 350 + ((p.y - r.y) / r.h) * 500;
  });
  lines = [];
  fly = null;
  if (found) body.removeAttribute('data-result');
  found = null;
  photos.forEach((p) => (p.alpha = 0.6));
  await wait(1050);
  if (me !== query) return;

  if (best < SETTINGS.minScore) {
    photos.forEach((p) => (p.alpha = 0.92));
    place();
    return say(meaning ? `ما لقيت إشي بيشبه: ${meaning}` : 'ما لقيت بين هالصور إشي بيشبه هالوصف. جرّب كلمات ثانية.', true);
  }
  found = { order, percent: weight.map((w) => w / sum), scores, text: vec };
  guard(open(order[0]));
}

const percent = (v) => (v * 100 < 1 ? '<1%' : Math.min(99, Math.round(v * 100)) + '%');

// A failed search or a photo that was moved or deleted must not leave the page stuck.
// An error from a search the user already left is only logged.
function guard(job) {
  const me = query;
  job.catch((e) => { console.error(e); if (me === query) failed(); });
}

function failed() {
  query++;
  lines = [];
  body.removeAttribute('data-result');
  photos.forEach((p) => { p.mark = 0; p.alpha = 0.92; });
  place();
  say('صار خطأ، جرّب مرة ثانية. إذا الصورة انحذفت أو انتقلت، اختار الفولدر من جديد.', true);
}

async function open(index) {
  const me = ++query;
  const { order, percent: share, scores, text } = found;
  const photo = photos[index];
  const rest = order.filter((i) => i !== index).slice(0, 2);
  view = null;
  body.dataset.result = '';
  $('result').style.opacity = 0;
  place();
  photos.forEach((p) => { p.mark = 0; p.alpha = 0.42; });
  const now = performance.now();
  photo.mark = 1;
  photo.alpha = 1;
  rest.forEach((i) => { photos[i].mark = 2; photos[i].alpha = 0.95; });
  lines = [index, ...rest].map((i, k) => ({ photo: photos[i], best: !k, at: now + 420 + k * 130 }));

  const [bitmap] = await Promise.all([toBlob(photo.source).then((b) => createImageBitmap(b, { imageOrientation: 'from-image' })), wait(620)]);
  if (me !== query) return bitmap.close();
  prepareView(photo, bitmap);
  bitmap.close();
  await new Promise((done) => (fly = { photo, img: view.plain, at: performance.now(), done }));
  if (me !== query) return;

  $('result').style.opacity = '';
  $('file').textContent = photo.name;
  $('photo').setAttribute('aria-label', photo.name);
  $('others').replaceChildren(...rest.map((i) => {
    const b = document.createElement('button');
    const c = canvasOf(140, 140);
    c.getContext('2d').drawImage(photos[i].thumb, 0, 0, 140, 140);
    b.type = 'button';
    b.title = photos[i].name;
    b.append(c, percent(share[i]));
    b.onclick = () => guard(open(i));
    return b;
  }));
  const from = performance.now();
  const count = (t) => {
    if (me !== query) return;
    const k = ease((t - from) / 800);
    $('percent').textContent = k < 1 ? Math.floor(Math.min(0.99, share[index]) * 100 * k) + '%' : percent(share[index]);
    if (k < 1) requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
  look(photo, text, scores[index], me).catch(console.error);
}

/* ---------- where the AI looks ----------
   Measured, not guessed: score the photo again with only one square visible, then with one square hidden.
   Squares that match the sentence alone, or that hurt the match when they go missing, light up. */

let view = null;
const GRID = 32;      // 224 / 32 = 7px cells, so every square lands exactly on the grid

function prepareView(photo, bitmap) {
  const c = $('photo');
  const r = c.getBoundingClientRect();
  const d = Math.min(2, Math.max(1, devicePixelRatio || 1));
  const w = (c.width = Math.round(r.width * d));
  const h = (c.height = Math.round(r.height * d));
  const plain = canvasOf(w, h);
  const g = plain.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  const shape = bitmap.width / bitmap.height / (w / h);
  const cover = Math.max(w / bitmap.width, h / bitmap.height);
  let s = cover;
  if (shape < 0.72 || shape > 1.5) {           // tall or very wide photos are shown whole
    s = Math.min(w / bitmap.width, h / bitmap.height);
    g.filter = 'blur(24px) brightness(.45)';
    g.drawImage(bitmap, (w - bitmap.width * cover) / 2, (h - bitmap.height * cover) / 2, bitmap.width * cover, bitmap.height * cover);
    g.filter = 'none';
  }
  const at = { w: bitmap.width * s, h: bitmap.height * s };
  at.x = (w - at.w) / 2;
  at.y = (h - at.h) / 2;
  g.drawImage(bitmap, at.x, at.y, at.w, at.h);

  const src = g.getImageData(0, 0, w, h);
  const dim = canvasOf(w, h);
  const lit = canvasOf(w, h);
  const a = new ImageData(w, h);
  const b = new ImageData(w, h);
  for (let i = 0; i < src.data.length; i += 4) {
    const m = (src.data[i] + src.data[i + 1] + src.data[i + 2]) / 3;
    a.data[i] = m * 0.44; a.data[i + 1] = m * 0.37; a.data[i + 2] = m * 0.66; a.data[i + 3] = 255;
    b.data[i] = src.data[i] + 58; b.data[i + 1] = src.data[i + 1] + 42; b.data[i + 2] = src.data[i + 2] + 6; b.data[i + 3] = 255;
  }
  dim.getContext('2d').putImageData(a, 0, 0);
  lit.getContext('2d').putImageData(b, 0, 0);
  view = { photo, plain, dim, lit, at, layer: canvasOf(w, h), mask: canvasOf(GRID, GRID), shown: new Float32Array(GRID * GRID), square: null, dimmed: 0, glow: 0, ready: false, ai: true };
  $('view').textContent = 'الصورة الأصلية';
}

async function look(photo, text, score, me) {
  const mine = view;
  const { eyes } = await loadAI();
  await wait(700);
  const measure = async (only, w) => {
    const sum = new Float32Array(GRID * GRID);
    const hits = new Float32Array(GRID * GRID);
    const squares = [];
    for (let y = 0; y + w <= SIZE; y += 28) for (let x = 0; x + w <= SIZE; x += 28) squares.push([x, y]);
    await Promise.all(squares.map(async ([x, y]) => {
      const r = await eyes.run({ job: 'square', px: photo.px, text, x, y, w, only }, () => me === query).catch(() => null);
      if (!r || view !== mine) return;
      const value = only ? r.score : score - r.score;
      const cell = SIZE / GRID;
      for (let j = y / cell; j < (y + w) / cell; j++)
        for (let i = x / cell; i < (x + w) / cell; i++) { sum[j * GRID + i] += value; hits[j * GRID + i]++; }
      if (!mine.ready) mine.square = [x, y, w];
    }));
    return spread(soften(sum.map((s, i) => s / (hits[i] || 1))));
  };
  const alone = await measure(true, 112);
  if (view !== mine || me !== query) return;
  mine.goal = alone.map((v) => clamp((v - 0.45) / 0.5));
  mine.ready = true;
  mine.square = null;
  const missing = await measure(false, 56);
  if (view !== mine || me !== query) return;
  mine.goal = spread(alone.map((v, i) => 1.5 * v + missing[i])).map((v) => clamp((v - 0.5) / 0.42));
}

// Stretch values to 0..1
function spread(v) {
  const low = Math.min(...v);
  const range = Math.max(...v) - low || 1;
  return v.map((x) => (x - low) / range);
}

function soften(v) {
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const out = new Float32Array(v.length);
    for (let y = 0; y < GRID; y++)
      for (let x = 0; x < GRID; x++) {
        let s = 0;
        let n = 0;
        for (let k = -4; k <= 4; k++) {
          const i = x + k * dx;
          const j = y + k * dy;
          if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
          const g = Math.exp((-k * k) / 4.5);
          s += g * v[j * GRID + i];
          n += g;
        }
        out[y * GRID + x] = s / n;
      }
    v = out;
  }
  return v;
}

let photoTime = performance.now();
function drawPhoto(now) {
  const dt = Math.min(0.05, (now - photoTime) / 1000);
  photoTime = now;
  if (!view) return;
  const c = $('photo');
  const g = c.getContext('2d');
  const scanning = view.square || view.ready;
  view.dimmed += ((view.ai && scanning ? 1 : 0) - view.dimmed) * (1 - Math.exp(-dt * 5));
  view.glow += ((view.ready ? 1 : 0) - view.glow) * (1 - Math.exp(-dt * 3));
  g.globalAlpha = 1;
  g.drawImage(view.plain, 0, 0);
  if (view.dimmed < 0.01) return;
  g.globalAlpha = view.dimmed;
  g.drawImage(view.dim, 0, 0);

  const { at } = view;
  if (view.goal) {
    const mg = view.mask.getContext('2d');
    const img = mg.createImageData(GRID, GRID);
    for (let i = 0; i < view.shown.length; i++) {
      view.shown[i] += (view.goal[i] - view.shown[i]) * (1 - Math.exp(-dt * 4));
      img.data[i * 4 + 3] = view.shown[i] * 255;
    }
    mg.putImageData(img, 0, 0);
    const lg = view.layer.getContext('2d');
    lg.globalCompositeOperation = 'source-over';
    lg.clearRect(0, 0, view.layer.width, view.layer.height);
    lg.imageSmoothingQuality = 'high';
    lg.drawImage(view.mask, at.x, at.y, at.w, at.h);
    lg.globalCompositeOperation = 'source-in';
    lg.drawImage(view.lit, 0, 0);
    g.globalAlpha = view.dimmed * view.glow;
    g.drawImage(view.layer, 0, 0);
  }
  if (view.square) {
    const [x, y, w] = view.square;
    const box = [at.x + (x / SIZE) * at.w, at.y + (y / SIZE) * at.h, (w / SIZE) * at.w, (w / SIZE) * at.h];
    g.save();
    g.globalAlpha = view.dimmed;
    g.beginPath();
    g.rect(...box);
    g.clip();
    g.drawImage(view.plain, 0, 0);
    g.restore();
    g.globalAlpha = view.dimmed;
    g.strokeStyle = GOLD;
    g.lineWidth = Math.max(2, c.width / 250);
    g.strokeRect(...box);
  }
  g.globalAlpha = 1;
}

/* ---------- buttons, drag and drop ---------- */

function take(files) {
  const list = files.filter((f) => isImage(f.file ?? f)).map((f) => ({ file: f, name: f.name })).sort((a, b) => a.name.localeCompare(b.name));
  if (list.length) begin(list); else backToStart('ما لقيت صور بهالفولدر. جرّب فولدر فيه صور JPG أو PNG.');
}

const canFolder = !phone && 'webkitdirectory' in document.createElement('input');
if (!canFolder) $('pick').textContent = 'اختار صورك';
$('pick').onclick = () => $(canFolder ? 'folder' : 'files').click();
for (const id of ['folder', 'files']) $(id).onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) take(f); };
$('demo').onclick = () => begin(samples());
$('again').onclick = () => backToStart();
$('search').onsubmit = (e) => { e.preventDefault(); if (phone) $('query').blur(); guard(search($('query').value)); };
$('view').onclick = () => { if (!view) return; view.ai = !view.ai; $('view').textContent = view.ai ? 'الصورة الأصلية' : 'نظرة الـ AI'; };

async function filesIn(entry) {
  if (entry.isFile) return [await new Promise((ok, no) => entry.file(ok, no))];
  const reader = entry.createReader();
  const out = [];
  for (;;) {
    const some = await new Promise((ok, no) => reader.readEntries(ok, no));
    if (!some.length) return out;
    for (const e of some) out.push(...(await filesIn(e)));
  }
}
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault();
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const files = (await Promise.all(entries.map(filesIn))).flat();
  if (files.length) take(files);
});

let resizing;
new ResizeObserver(() => { clearTimeout(resizing); resizing = setTimeout(() => { if (body.dataset.state === 'ready') { place(); drawVector(vector?.vec); } }, 120); }).observe(document.querySelector('main'));

$('nojs')?.remove();
requestAnimationFrame(frame);

// The sample photos drift behind the start screen.
(async () => {
  progress.total = SETTINGS.samples;
  await eachOf(samples(), 3, async (s) => {
    const p = await readPhoto(s).catch(() => null);
    if (!p || run) return;
    scatter(p);
    photos.push(p);
  });
})();
