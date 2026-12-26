// Arabic search: turns everyday Arabic into standard Arabic, then translates it to the English that CLIP understands.

/* ---------- everyday words ----------
   The translation model learned standard Arabic. These are common Jordanian and Levantine words it gets wrong. */

const WORDS = {
  // animals
  'بسة': 'قطة', 'بسينة': 'قطة', 'بسس': 'قطط', 'بساس': 'قطط', 'جاجة': 'دجاجة', 'جاج': 'دجاج', 'احصنة': 'خيول', 'حصنة': 'خيول',
  // things
  'طابة': 'كرة', 'طابات': 'كرات', 'فطبول': 'قدم', 'فوتبول': 'قدم', 'طيارة': 'طائرة', 'طيارات': 'طائرات', 'موتور': 'دراجة نارية', 'ماتور': 'دراجة نارية', 'بسكليت': 'دراجة', 'بسكليتة': 'دراجة',
  'تلفون': 'هاتف', 'موبايل': 'هاتف', 'خلوي': 'هاتف', 'كمبيوتر': 'حاسوب', 'لابتوب': 'حاسوب محمول', 'كيبورد': 'لوحة المفاتيح', 'شباك': 'نافذة', 'شبابيك': 'نوافذ', 'حيط': 'حائط', 'حيطان': 'جدران', 'كنباية': 'أريكة', 'كنبة': 'أريكة',
  'تخت': 'سرير', 'اوضة': 'غرفة', 'دار': 'منزل', 'نظارات': 'نظارة', 'كندرة': 'حذاء', 'بوت': 'حذاء', 'شنطة': 'حقيبة', 'شنتة': 'حقيبة', 'بنطلون': 'بنطال', 'بلوزة': 'قميص', 'لمبة': 'مصباح', 'لمبات': 'مصابيح',
  // food and drink
  'كاسة': 'كوب', 'كباية': 'كوب', 'نعنع': 'نعناع', 'كيكة': 'كعكة', 'كيك': 'كعكة', 'جاتو': 'كعكة', 'بندورة': 'طماطم', 'بوظة': 'آيس كريم', 'اكلة': 'طعام', 'مي': 'ماء', 'مية': 'ماء', 'موية': 'ماء',
  // people
  'زلمة': 'رجل', 'زلام': 'رجال', 'مرة': 'امرأة', 'نسوان': 'نساء', 'ولد': 'طفل', 'ولاد': 'أطفال', 'اولاد': 'أطفال', 'بيبي': 'طفل رضيع', 'ختيار': 'رجل عجوز', 'ختيارة': 'امرأة عجوز', 'شب': 'شاب', 'صبية': 'فتاة', 'بنت': 'فتاة', 'بنات': 'فتيات', 'عروسة': 'عروس', 'ناس': 'أشخاص',
  // outside
  'سما': 'سماء', 'صحرا': 'صحراء', 'شتا': 'مطر', 'دنيا': 'جو', 'حشيش': 'عشب', 'وردة': 'زهرة', 'ورد': 'زهور', 'شط': 'شاطئ', 'مركب': 'قارب', 'مراكب': 'قوارب', 'غيم': 'غيوم', 'غيمة': 'سحابة', 'شجر': 'أشجار', 'مسا': 'مساء', 'ضو': 'ضوء', 'بناية': 'مبنى', 'بنايات': 'مباني', 'تلج': 'ثلج',
  // looks
  'صفرا': 'صفراء', 'حمرا': 'حمراء', 'زرقا': 'زرقاء', 'خضرا': 'خضراء', 'بيضا': 'بيضاء', 'سودا': 'سوداء', 'زهري': 'وردي', 'زهرية': 'وردية', 'زغير': 'صغير', 'زغيرة': 'صغيرة', 'حلو': 'جميل', 'حلوة': 'جميلة', 'مبسوط': 'سعيد', 'مبسوطة': 'سعيدة', 'زعلان': 'حزين', 'زعلانة': 'حزينة', 'نايم': 'نائم', 'نايمة': 'نائمة', 'قاعد': 'جالس', 'قاعدة': 'جالسة', 'لابس': 'يرتدي', 'لابسة': 'ترتدي', 'ماسك': 'يحمل', 'ماسكة': 'تحمل', 'مليان': 'مليء', 'مليانة': 'مليئة', 'زمان': 'قديمة', 'عتيق': 'قديم', 'عتيقة': 'قديمة',
  // small words
  'جنب': 'بجانب', 'جوا': 'داخل', 'جوة': 'داخل', 'برا': 'في الخارج', 'اللي': 'الذي', 'هاي': 'هذه', 'هاد': 'هذا', 'هاظ': 'هذا', 'كتير': 'كثير', 'لحاله': 'وحده', 'لحالها': 'وحدها',
  'عم': '', 'عمال': '', 'بدي': '', 'وين': '', 'ورجيني': '', 'فرجيني': '', 'لاقيلي': '',
};
// "بالبحر" means "in the sea" here, not "by means of the sea".
const PLACES = new Set(['سماء', 'بحر', 'صحراء', 'ماء', 'شارع', 'ليل', 'بيت', 'منزل', 'غرفة', 'حديقة', 'غابة', 'ملعب', 'مطبخ', 'شاطئ', 'جبل', 'مطر', 'ثلج']);

/* Names the model mistranslates (it turns "حمص" into the city of Homs). A word of the same kind that it knows well
   stands in for the name, and the English name goes back in after the translation. */
const NAMES = {
  'حمص': ['food', 'hummus'], 'فلافل': ['food', 'falafel'], 'منسف': ['food', 'mansaf'], 'كنافة': ['food', 'knafeh'], 'مقلوبة': ['food', 'maqluba'], 'شاورما': ['food', 'shawarma'], 'تبولة': ['food', 'tabbouleh'], 'بطيخ': ['food', 'watermelon'], 'بطيخة': ['food', 'watermelon'],
  'جمل': ['animal', 'camel'], 'جمال': ['animal', 'camels'], 'بعير': ['animal', 'camel'], 'ناقة': ['animal', 'camel'], 'فيل': ['animal', 'elephant'],
  'وادي رم': ['place', 'Wadi Rum'], 'البترا': ['place', 'Petra'], 'بترا': ['place', 'Petra'], 'جرش': ['place', 'Jerash'],
};
const STAND_INS = {
  food: [['تفاح', /\bapples?\b/i], ['موز', /\bbananas?\b/i]],
  animal: [['أسد', /\blions?\b/i], ['قرد', /\bmonkeys?\b/i]],
  place: [['باريس', /\bparis\b/i], ['لندن', /\blondon\b/i]],
};

// Everyday present tense: "بركض", "بيركض", "بتركض", "بركضوا"
const VERBS = { 'ركض': 'ركض', 'لعب': 'لعب', 'اكل': 'أكل', 'شرب': 'شرب', 'نام': 'نام', 'ضحك': 'ضحك', 'طبخ': 'طبخ', 'سبح': 'سبح', 'مشي': 'مشي', 'قرا': 'قرأ', 'كتب': 'كتب', 'طير': 'طير', 'نط': 'قفز', 'سوق': 'قود', 'رسم': 'رسم', 'غني': 'غني', 'رقص': 'رقص', 'حضن': 'حضن', 'صلي': 'صلي', 'عيط': 'بكي', 'شتغل': 'عمل' };
// Standard words that only look as if they start with "عالـ" or "هالـ".
const WHOLE = /^(عالم|عالمي|عالميه|عالي|عاليه|عالق|عالقه|عالج|هاله|هالك|هالات)$/;

// Spelling differences that do not change the word: أ/ا, ة/ه, ى/ي.
const key = (w) => w.replace(/[أإآ]/g, 'ا').replace(/ة$/, 'ه').replace(/ى$/, 'ي');
const words = new Map(Object.entries(WORDS).map(([k, v]) => [key(k), v]));
for (const [said, verb] of Object.entries(VERBS)) {
  for (const p of ['ب', 'بي']) { words.set(key(p + said), 'ي' + verb); words.set(key(p + said + 'وا'), 'ي' + verb + 'ون'); }
  words.set(key('بت' + said), 'ت' + verb);
}
const names = new Map(Object.entries(NAMES).map(([k, v]) => [k.split(' ').map(key).join(' '), v]));

// A word and the ways to split "و", "ب", "ل", "ك" and "ال" off its front, longest front last.
function splits(w) {
  const out = [['', w]];
  for (const find of [/^(ال)(..+)$/, /^([وبلك])(..+)$/, /^(و?[بك]?ال|و?لل)(..+)$/]) {
    const m = find.exec(w);
    if (m && !out.some(([front]) => front === m[1])) out.push([m[1], m[2]]);
  }
  return out;
}

function standardWord(w) {
  const joined = !WHOLE.test(key(w)) && /^(و?)([عه])(ال..+)$/.exec(w);
  if (joined) return joined[1] + (joined[2] === 'ع' ? 'على ' : '') + standardWord(joined[3]);
  for (const [front, rest] of splits(w)) {
    let found = words.get(key(rest));
    if (found === '') return '';
    if (found === undefined && !PLACES.has(rest)) continue;
    found ??= rest;
    if (/^و?بال$/.test(front) && PLACES.has(found)) return front.replace('بال', 'في ال') + found;
    return (found.includes(' ') ? front.replace('ال', '').replace('لل', 'ل') : front) + found;   // "الكيبورد" -> "لوحة المفاتيح"
  }
  return w;
}

/** Returns the text to translate, and the names to put back afterwards. */
export function toStandard(text) {
  const said = text.normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[؟?!،,.؛:"«»]+/g, ' ').trim()
    .replace(/(وقت|عند) المغرب/g, '$1 الغروب').replace(/دوار الشمس/g, 'عباد الشمس').split(/\s+/);
  const out = [];
  const back = [];
  for (let i = 0; i < said.length; i++) {
    let hit;
    for (const size of [2, 1]) {
      if (i + size > said.length) continue;
      const rest = said.slice(i + 1, i + size).map(key);
      for (const [front, first] of splits(said[i])) {
        const name = names.get([key(first), ...rest].join(' '));
        const free = name && STAND_INS[name[0]].find(([w]) => !text.includes(w) && !back.some((b) => b.word === w));
        if (free && !hit) hit = { size, front, word: free[0], find: free[1], english: name[1], place: name[0] === 'place' };
      }
    }
    if (!hit) { out.push(standardWord(said[i])); continue; }
    out.push(hit.place ? hit.front.replace(/ال/, '').replace(/ب$/, 'في ') + hit.word : hit.front + hit.word);
    back.push(hit);
    i += hit.size - 1;
  }
  return { text: out.join(' ').replace(/\s+/g, ' ').trim(), names: back };
}

export function putBack(english, names) {
  for (const { find, english: name } of names) english = find.test(english) ? english.replace(find, name) : `${english} ${name}`;
  return english.replace(/\ban? (?=(hummus|falafel|tabbouleh)\b)/gi, '').trim();
}

/* ---------- the translation model's tokenizer (SentencePiece unigram) ---------- */

export function createUnigram(json) {
  const { vocab } = json.model;
  const ids = new Map(vocab.map(([piece, score], id) => [piece, { id, score }]));
  const special = new Set(json.added_tokens.map((t) => t.id));
  const END = json.added_tokens.find((t) => t.content === '</s>').id;
  const UNKNOWN = json.added_tokens.find((t) => t.content === '<unk>').id;
  const longest = vocab.reduce((n, [p]) => Math.max(n, p.length), 0);
  const floor = vocab.reduce((n, [, s]) => Math.min(n, s), 0) - 10;

  // The split with the best total score (Viterbi).
  function split(text) {
    const chars = Array.from(text);
    const best = [{ score: 0 }];
    for (let end = 1; end <= chars.length; end++) {
      let piece = '';
      for (let start = end - 1; start >= 0 && end - start <= longest; start--) {
        piece = chars[start] + piece;
        const hit = ids.get(piece) ?? (end - start === 1 ? { id: UNKNOWN, score: floor } : null);
        if (!hit || special.has(hit.id) && hit.id !== UNKNOWN) continue;
        const score = best[start].score + hit.score;
        if (!best[end] || score > best[end].score) best[end] = { score, id: hit.id, from: start };
      }
    }
    const out = [];
    for (let at = chars.length; at > 0; at = best[at].from) out.unshift(best[at].id);
    return out;
  }
  return {
    encode: (text) => [...text.normalize('NFKC').trim().split(/\s+/).flatMap((w) => split('▁' + w)), END],
    decode: (list) => list.filter((id) => !special.has(id)).map((id) => vocab[id][0]).join('').replaceAll('▁', ' ').trim(),
  };
}

/* ---------- translation ---------- */

const START = 62833;      // the model starts with its padding token
const MAX_WORDS = 48;

export async function createTranslator(ort, { encoder, decoder, tokenizer }) {
  const options = { executionProviders: ['wasm'] };
  const enc = await ort.InferenceSession.create(new Uint8Array(encoder), options);
  const dec = await ort.InferenceSession.create(new Uint8Array(decoder), options);
  const { encode, decode } = createUnigram(JSON.parse(tokenizer));
  const long = (list) => new ort.Tensor('int64', BigInt64Array.from(list, BigInt), [1, list.length]);
  const pastNames = dec.inputNames.filter((n) => n.startsWith('past_key_values'));

  return async function translate(text) {
    const { text: standard, names } = toStandard(text);
    if (!standard) return '';
    const ids = encode(standard);
    const mask = long(ids.map(() => 1));
    const { last_hidden_state: hidden } = await enc.run({ input_ids: long(ids), attention_mask: mask });
    let past = Object.fromEntries(pastNames.map((n) => [n, new ort.Tensor('float32', new Float32Array(0), [1, 8, 0, 64])]));
    const out = [];
    let last = START;
    while (out.length < MAX_WORDS) {
      const r = await dec.run({ input_ids: long([last]), encoder_attention_mask: mask, encoder_hidden_states: hidden, use_cache_branch: new ort.Tensor('bool', [out.length > 0], [1]), ...past });
      const scores = r.logits.data;
      scores[START] = -Infinity;
      last = 0;
      for (let i = 1; i < scores.length; i++) if (scores[i] > scores[last]) last = i;
      if (last === 0) break;                                   // </s>
      // The encoder part never changes after the first step, and the model returns it empty from then on.
      past = Object.fromEntries(pastNames.map((n) => [n, out.length && n.includes('.encoder.') ? past[n] : r[n.replace('past_key_values', 'present')]]));
      out.push(last);
    }
    // The model learned from film subtitles, so it sometimes adds "♪" or a dash.
    const english = decode(out).replace(/[♪♫"]/g, '').replace(/^[\s-]+/, '').replace(/[\s.]+$/, '');
    return putBack(english, names);
  };
}
