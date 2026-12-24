// CLIP's byte-level BPE tokenizer, reading the original tokenizer.json.
const WORDS = /<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/gu;

function byteAlphabet() {
  const keep = [];
  for (let i = 33; i <= 126; i++) keep.push(i);
  for (let i = 161; i <= 172; i++) keep.push(i);
  for (let i = 174; i <= 255; i++) keep.push(i);
  const map = new Array(256);
  keep.forEach((b) => (map[b] = String.fromCharCode(b)));
  let next = 256;
  for (let b = 0; b < 256; b++) if (map[b] === undefined) map[b] = String.fromCharCode(next++);
  return map;
}

export function createTokenizer(json, maxLength = 77) {
  const { vocab, merges } = json.model;
  const rank = new Map(merges.map((m, i) => [Array.isArray(m) ? m.join(' ') : m, i]));
  const bytes = byteAlphabet();
  const START = vocab['<|startoftext|>'];
  const END = vocab['<|endoftext|>'];
  const encoder = new TextEncoder();

  function bpe(word) {
    let parts = Array.from(encoder.encode(word), (b) => bytes[b]);
    parts[parts.length - 1] += '</w>';
    while (parts.length > 1) {
      let best = Infinity;
      let at = -1;
      for (let i = 0; i < parts.length - 1; i++) {
        const r = rank.get(parts[i] + ' ' + parts[i + 1]);
        if (r !== undefined && r < best) { best = r; at = i; }
      }
      if (at < 0) break;
      const [a, b] = [parts[at], parts[at + 1]];
      const merged = [];
      for (let i = 0; i < parts.length; i++) {
        if (i < parts.length - 1 && parts[i] === a && parts[i + 1] === b) { merged.push(a + b); i++; }
        else merged.push(parts[i]);
      }
      parts = merged;
    }
    return parts.map((p) => vocab[p] ?? END);
  }

  return (text) => {
    const clean = text.normalize('NFC').replace(/\s+/g, ' ').toLowerCase();
    const ids = (clean.match(WORDS) || []).flatMap(bpe).slice(0, maxLength - 2);
    return [START, ...ids, END];
  };
}
