// 디코딩·인코딩·변환 규칙의 순수 로직. 브라우저(content script)와 Node(테스트) 양쪽에서 쓴다.
//
// ▶ 새 디코딩 방식 추가: DECODERS 배열에 한 줄 추가
//     { name: '이름', decode: s => 바이트배열(Uint8Array) | 문자열 | null }
//   (선택) bias: 점수 보정값. 바이트를 돌려주면 CHARSETS 의 모든 문자셋으로 글자를 만들어 본다. null 이면 "해당 없음".
// ▶ 새 문자셋 추가: CHARSETS 배열에 TextDecoder 이름 한 줄 추가
// ▶ 새 인코딩 방식 추가: ENCODERS 배열에 한 줄 추가
//     바이트를 받는 방식: { name, fromBytes: 바이트 => 문자열 }  (고른 문자셋으로 바이트를 만들어 준다)
//     글자를 받는 방식:   { name, text: true, encode: s => 문자열 }  (문자셋과 상관없음)
// ▶ 메뉴의 "문자셋 ▸" 선택지: CHARSET_CHOICES
(function (root) {
  const VERSION = 2;
  // 확장을 업데이트해도 이미 열린 탭에는 옛 코드가 남아 있을 수 있어, 판이 같을 때만 건너뛴다
  if (root.DecodeTool && root.DecodeTool.version === VERSION) return;

  // ---------- 바이트 도우미 ----------
  const utf8 = (s) => new TextEncoder().encode(s);

  function decodeBits(str, alphabet, bits) {
    let buf = 0, n = 0;
    const out = [];
    for (const ch of str) {
      const v = alphabet.indexOf(ch);
      if (v < 0) return null;
      buf = (buf << bits) | v;
      n += bits;
      if (n >= 8) {
        n -= 8;
        out.push((buf >> n) & 0xff);
        buf &= (1 << n) - 1;
      }
    }
    return new Uint8Array(out);
  }

  function encodeBits(bytes, alphabet, bits, padTo) {
    let buf = 0, n = 0, out = '';
    for (const b of bytes) {
      buf = (buf << 8) | b;
      n += 8;
      while (n >= bits) {
        n -= bits;
        out += alphabet[(buf >> n) & ((1 << bits) - 1)];
      }
      buf &= (1 << n) - 1;
    }
    if (n > 0) out += alphabet[(buf << (bits - n)) & ((1 << bits) - 1)];
    if (padTo) while (out.length % padTo) out += '=';
    return out;
  }

  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const HEX = '0123456789abcdef';

  function fromBase64(s, alphabet) {
    const t = s.replace(/=+$/, '');
    if (t.length < 2 || t.length % 4 === 1) return null;
    return decodeBits(t, alphabet, 6);
  }

  function fromBase32(s) {
    const t = s.replace(/=+$/, '');
    if (t.length < 2 || t !== t.toUpperCase() && t !== t.toLowerCase()) return null;
    if (![0, 2, 4, 5, 7].includes(t.length % 8)) return null;
    return decodeBits(t.toUpperCase(), B32, 5);
  }

  function fromHex(s) {
    const t = s.replace(/^0x/i, '');
    if (t.length < 2 || t.length % 2 || !/^[0-9a-fA-F]+$/.test(t)) return null;
    return decodeBits(t.toLowerCase(), HEX, 4);
  }

  function fromBase58(s) {
    if (s.length < 2 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(s)) return null;
    let num = 0n;
    for (const ch of s) num = num * 58n + BigInt(B58.indexOf(ch));
    const bytes = [];
    while (num > 0n) { bytes.unshift(Number(num & 0xffn)); num >>= 8n; }
    for (const ch of s) { if (ch === '1') bytes.unshift(0); else break; }
    return new Uint8Array(bytes);
  }

  function toBase58(bytes) {
    let num = 0n;
    for (const b of bytes) num = (num << 8n) | BigInt(b);
    let out = '';
    while (num > 0n) { out = B58[Number(num % 58n)] + out; num /= 58n; }
    for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
    return out;
  }

  function fromBinary(s) {
    if (s.length < 8 || s.length % 8 || !/^[01]+$/.test(s)) return null;
    return decodeBits(s, '01', 1);
  }

  function fromPercent(s) {
    if (!/%[0-9A-Fa-f]{2}/.test(s)) return null;
    const out = [];
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) {
        out.push(parseInt(s.substr(i + 1, 2), 16));
        i += 2;
      } else if (s[i] === '+') {
        out.push(0x20);
      } else {
        const cp = s.codePointAt(i);
        const ch = String.fromCodePoint(cp);
        out.push(...utf8(ch));
        i += ch.length - 1;
      }
    }
    return new Uint8Array(out);
  }

  function rot13(s) {
    return s.replace(/[A-Za-z]/g, (c) => {
      const base = c <= 'Z' ? 65 : 97;
      return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
    });
  }

  function fromEscapes(s) {
    if (!/\\(u[0-9a-fA-F]{4}|u\{[0-9a-fA-F]+\}|x[0-9a-fA-F]{2})/.test(s)) return null;
    return s
      .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }

  const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  function fromEntities(s) {
    if (!/&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/.test(s)) return null;
    return s.replace(/&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, e) => {
      if (e[0] === '#') {
        const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
      return NAMED_ENTITIES[e.toLowerCase()] ?? m;
    });
  }

  // ---------- 디코더 목록 (플러그인) ----------
  const DECODERS = [
    { name: 'Base64', decode: (s) => fromBase64(s, B64) },
    { name: 'Base64URL', decode: (s) => fromBase64(s, B64URL) },
    { name: 'Base32', decode: fromBase32 },
    { name: 'Base58', decode: fromBase58 },
    { name: 'Hex', decode: fromHex },
    { name: 'Binary', decode: fromBinary },
    { name: 'URL(%)', decode: fromPercent },
    // text: true = 바이트가 아니라 글자를 바로 돌려주는 방식(문자셋과 상관없음)
    { name: '\\u 이스케이프', text: true, decode: fromEscapes },
    { name: 'HTML 엔티티', text: true, decode: fromEntities },
    // bias: 점수 보정. ROT13 은 아무 영문이나 '읽히는 글자'로 바꾸므로 낮게 둔다(아는 영단어가 있으면 점수로 회복)
    { name: 'ROT13', text: true, bias: -25, decode: (s) => (/[A-Za-z]/.test(s) ? rot13(s) : null) },
  ];

  // ---------- 문자셋 목록 ----------
  const CHARSETS = ['utf-8', 'euc-kr', 'shift_jis', 'gb18030', 'big5', 'utf-16le', 'utf-16be', 'windows-1252'];

  function bytesToTexts(bytes) {
    const out = [];
    const ascii = bytes.every((b) => b < 0x80);
    for (const cs of CHARSETS) {
      if (cs.startsWith('utf-16') && bytes.length % 2) continue;
      try {
        const text = new TextDecoder(cs, { fatal: true }).decode(bytes);
        // 전부 ASCII 면 ASCII 호환 문자셋은 결과가 같으므로 표시를 생략한다
        out.push({ text, charset: cs, label: ascii && !cs.startsWith('utf-16') ? null : cs.toUpperCase() });
      } catch (_) { /* 이 문자셋으로는 읽을 수 없음 */ }
    }
    return out;
  }

  // ---------- 점수 ----------
  const COMMON_WORDS = new Set(('the and for you that with this are was not have from but all can com www http https ' +
    'html net org kr login user name hello world test file data page video image link code key token id ' +
    'what when where who how yes good love time day new one two get set').split(' '));

  const URL_RE = /^(https?|ftp):\/\/[^\s/$.?#].[^\s]*$/i;
  const DOMAIN_RE = /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

  function score(text, charset, depth) {
    const chars = [...text];
    const n = chars.length;
    if (!n) return 0;
    let bad = 0, ascii = 0, hangul = 0, cjk = 0, kana = 0, latin = 0, other = 0, letters = 0, caseSwitch = 0;
    let prevCase = null, prevAscii = null, scriptSwitch = 0;
    for (const ch of chars) {
      const cp = ch.codePointAt(0);
      if (cp === 0xfffd || (cp < 0x20 && cp !== 9 && cp !== 10 && cp !== 13) || (cp >= 0x7f && cp < 0xa0) ||
          (cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xd800 && cp <= 0xdfff)) bad++;
      else if (cp < 0x7f) ascii++;
      else if ((cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0x3131 && cp <= 0x318e)) hangul++;
      else if (cp >= 0x4e00 && cp <= 0x9fff) cjk++;
      else if (cp >= 0x3040 && cp <= 0x30ff) kana++;
      else if (cp >= 0xa0 && cp <= 0x24f) latin++;
      else other++;
      if (/\s/.test(ch)) prevAscii = null;
      else {
        const a = cp < 0x7f;
        if (prevAscii !== null && a !== prevAscii) scriptSwitch++;
        prevAscii = a;
      }
      if (/[A-Za-z]/.test(ch)) {
        letters++;
        const c = ch === ch.toUpperCase();
        if (prevCase !== null && c !== prevCase) caseSwitch++;
        prevCase = c;
      }
    }
    const good = ascii + hangul + cjk * 0.7 + kana * 0.8 + latin * 0.3 + other * 0.3;
    let s = 70 * (good / n) - 150 * (bad / n);
    const t = text.trim();
    if (URL_RE.test(t)) s += 25;
    else if (EMAIL_RE.test(t) || DOMAIN_RE.test(t)) s += 12;
    if (charset === 'utf-8') s += 5;
    else if (charset === 'windows-1252') s -= 10;
    else if (charset && charset.startsWith('utf-16')) s -= 15;
    if (hangul / n > 0.3 && (charset === 'utf-8' || charset === 'euc-kr' || !charset)) s += 10;
    const words = t.toLowerCase().match(/[a-z]{2,}/g) || [];
    // 띄어쓰기가 지워진 영문(helloworld)도 알아보도록 낱말 안의 아는 단어도 센다
    const known = words.filter((w) => COMMON_WORDS.has(w)).length ||
      [...COMMON_WORDS].filter((w) => w.length >= 4 && t.toLowerCase().includes(w)).length;
    s += Math.min(10, known * 3);
    if (/\s/.test(t) && words.length >= 2 && ascii / n > 0.8) s += 5;
    // 띄어쓰기 없이 대소문자가 마구 섞인 긴 영문(아직 인코딩된 값처럼 보이는 것)은 감점
    if (!URL_RE.test(t) && n >= 12 && !/\s/.test(t) && letters > 8 && caseSwitch / letters > 0.3) s -= 15;
    // 영숫자와 다른 문자가 글자마다 번갈아 나오면(잘못된 문자셋으로 읽은 흔적) 감점
    if (n >= 4 && scriptSwitch / n > 0.25) s -= 25;
    if (n < 2) s -= 20;
    s -= (depth - 1) * 1;
    return Math.max(0, Math.min(100, Math.round(s)));
  }

  // ---------- 디코딩 전체 ----------
  const clean = (s) => String(s).replace(/\s+/g, '');

  function decodeAll(input, opts = {}) {
    const maxDepth = opts.maxDepth ?? 3;
    const keepPerLayer = opts.keepPerLayer ?? 6;
    const maxResults = opts.maxResults ?? 80;
    const start = clean(input);
    const seen = new Set([start]);
    const results = [];
    let frontier = [{ text: start, steps: [], bias: 0 }];
    for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
      const next = [];
      for (const node of frontier) {
        if ([...node.text].length < 4) continue; // 너무 짧은 결과는 더 풀지 않는다
        const src = clean(node.text);
        for (const dec of DECODERS) {
          let out;
          try { out = dec.decode(src); } catch (_) { continue; }
          if (out == null) continue;
          const variants = typeof out === 'string'
            ? [{ text: out, charset: null, label: null }]
            : out.length ? bytesToTexts(out) : [];
          for (const v of variants) {
            if (!v.text || seen.has(v.text)) continue;
            seen.add(v.text);
            const steps = [...node.steps, v.label ? `${dec.name}(${v.label})` : dec.name];
            const bias = node.bias + (dec.bias || 0); // 앞 단계의 보정도 이어받는다
            const cand = { text: v.text, steps, label: steps.join(' → '), depth, bias, score: Math.max(0, score(v.text, v.charset, depth) + bias) };
            results.push(cand);
            next.push(cand);
          }
        }
      }
      frontier = next.filter((c) => c.score >= 40).sort((a, b) => b.score - a.score).slice(0, keepPerLayer);
    }
    results.sort((a, b) => b.score - a.score || a.depth - b.depth);
    return results.slice(0, maxResults);
  }

  // ---------- 메뉴에서 고르는 문자셋 ----------
  // id 는 TextDecoder 이름(ascii 는 직접 처리). 디코딩·인코딩 둘 다 이 목록을 쓴다.
  const CHARSET_CHOICES = [
    { id: 'utf-8', label: 'UTF-8' },
    { id: 'euc-kr', label: 'EUC-KR' },
    { id: 'ascii', label: 'ASCII' },
    { id: 'utf-16le', label: 'UTF-16LE' },
    { id: 'utf-16be', label: 'UTF-16BE' },
    { id: 'shift_jis', label: 'Shift_JIS' },
    { id: 'gb18030', label: 'GB18030' },
    { id: 'big5', label: 'Big5' },
    { id: 'windows-1252', label: 'Windows-1252' },
  ];
  const DEFAULT_CHARSET = 'utf-8';
  const charsetLabel = (cs) => (CHARSET_CHOICES.find((c) => c.id === cs) || { label: String(cs).toUpperCase() }).label;
  const charsetOf = (cs) => (CHARSET_CHOICES.some((c) => c.id === cs) ? cs : DEFAULT_CHARSET);

  // 사용자에게 그대로 보여 줄 오류
  class CodecError extends Error {}
  const charName = (ch) => `'${ch}'(U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`;

  // 바이트 → 글자 (고른 문자셋 하나로)
  function bytesToText(bytes, cs) {
    if (cs === 'ascii') {
      const i = bytes.findIndex((b) => b >= 0x80);
      if (i >= 0) throw new CodecError(`ASCII 밖의 바이트(0x${bytes[i].toString(16).toUpperCase()})가 있어 ASCII로 읽을 수 없습니다. 다른 문자셋을 골라 보세요.`);
      return String.fromCharCode(...bytes);
    }
    if (cs.startsWith('utf-16') && bytes.length % 2) throw new CodecError(`바이트 수가 홀수라 ${charsetLabel(cs)}로 읽을 수 없습니다.`);
    try { return new TextDecoder(cs, { fatal: true }).decode(bytes); }
    catch (_) { throw new CodecError(`${charsetLabel(cs)}로 읽을 수 없는 바이트가 있습니다. 다른 문자셋을 골라 보세요.`); }
  }

  // 글자 → 바이트 표 (TextEncoder 는 UTF-8 만 되므로, TextDecoder 로 가능한 바이트 조합을 풀어 거꾸로 된 표를 만든다)
  const reverseTables = {};
  function reverseTable(cs) {
    if (reverseTables[cs]) return reverseTables[cs];
    const dec = new TextDecoder(cs, { fatal: true });
    const map = new Map();
    const tryBytes = (arr) => {
      let t;
      try { t = dec.decode(new Uint8Array(arr)); } catch (_) { return; }
      if (t && [...t].length === 1 && !map.has(t)) map.set(t, arr);
    };
    for (let a = 0; a < 0x100; a++) tryBytes([a]);
    if (cs !== 'windows-1252') {
      for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x40; b <= 0xfe; b++) tryBytes([a, b]);
    }
    if (cs === 'gb18030') { // 4바이트 영역(2바이트 표에 없는 BMP 글자)
      for (let a = 0x81; a <= 0x84; a++) for (let b = 0x30; b <= 0x39; b++)
        for (let c = 0x81; c <= 0xfe; c++) for (let d = 0x30; d <= 0x39; d++) tryBytes([a, b, c, d]);
    }
    return (reverseTables[cs] = map);
  }

  // 글자 → 바이트 (고른 문자셋으로)
  function textToBytes(text, cs) {
    if (cs === 'utf-8') return utf8(text);
    const out = [];
    if (cs === 'ascii') {
      for (const ch of text) {
        if (ch.codePointAt(0) >= 0x80) throw new CodecError(`${charName(ch)} 글자는 ASCII로 나타낼 수 없습니다. 다른 문자셋을 골라 보세요.`);
        out.push(ch.charCodeAt(0));
      }
      return new Uint8Array(out);
    }
    if (cs === 'utf-16le' || cs === 'utf-16be') {
      for (let i = 0; i < text.length; i++) {
        const u = text.charCodeAt(i);
        if (cs === 'utf-16le') out.push(u & 0xff, u >> 8); else out.push(u >> 8, u & 0xff);
      }
      return new Uint8Array(out);
    }
    const map = reverseTable(cs);
    for (const ch of text) {
      let b = map.get(ch);
      const cp = ch.codePointAt(0);
      if (!b && cs === 'gb18030' && cp >= 0x10000) { // BMP 밖은 계산으로
        let i = cp - 0x10000;
        const d = 0x30 + (i % 10); i = Math.floor(i / 10);
        const c = 0x81 + (i % 126); i = Math.floor(i / 126);
        b = [0x90 + Math.floor(i / 10), 0x30 + (i % 10), c, d];
      }
      if (!b) throw new CodecError(`${charName(ch)} 글자는 ${charsetLabel(cs)}로 나타낼 수 없습니다. 다른 문자셋을 골라 보세요.`);
      out.push(...b);
    }
    return new Uint8Array(out);
  }

  // ---------- 방식 하나 + 문자셋 하나로 디코딩 ----------
  // 돌려주는 값: { text, label } 또는 { error }
  function methodLabel(name, cs, isText) { return isText || !cs ? name : `${name} (${charsetLabel(cs)})`; }

  function decodeWith(input, method, charset) {
    const dec = DECODERS.find((d) => d.name === method);
    if (!dec) return { error: `모르는 방식입니다: ${method}` };
    const cs = charsetOf(charset);
    const label = methodLabel(dec.name, cs, dec.text);
    let out;
    try { out = dec.decode(clean(input)); } catch (_) { out = null; }
    if (out == null || (typeof out !== 'string' && !out.length)) return { label, error: `${dec.name} 형식이 아니라서 풀 수 없습니다.` };
    if (typeof out === 'string') return { label, text: out };
    try { return { label, text: bytesToText(out, cs) }; }
    catch (e) { if (e instanceof CodecError) return { label, error: e.message }; throw e; }
  }

  // ---------- 인코더 목록 (플러그인) ----------
  const percentBytes = (bytes) => [...bytes].map((b) => (
    /[A-Za-z0-9\-_.!~*'()]/.test(String.fromCharCode(b)) && b < 0x80 ? String.fromCharCode(b) : '%' + b.toString(16).toUpperCase().padStart(2, '0'))).join('');
  const ENCODERS = [
    { name: 'Base64', fromBytes: (b) => encodeBits(b, B64, 6, 4) },
    { name: 'Base64URL', fromBytes: (b) => encodeBits(b, B64URL, 6, 0) },
    { name: 'URL(%)', fromBytes: percentBytes },
    { name: 'Hex', fromBytes: (b) => encodeBits(b, HEX, 4, 0).toUpperCase() },
    { name: 'Base32', fromBytes: (b) => encodeBits(b, B32, 5, 8) },
    { name: 'Base58', fromBytes: toBase58 },
    { name: 'Binary', fromBytes: (b) => [...b].map((x) => x.toString(2).padStart(8, '0')).join(' ') },
    { name: '\\u 이스케이프', text: true, encode: (s) => [...s].map((c) => {
      const cp = c.codePointAt(0);
      return cp < 0x80 ? c : cp > 0xffff ? `\\u{${cp.toString(16)}}` : '\\u' + cp.toString(16).padStart(4, '0');
    }).join('') },
    { name: 'HTML 엔티티', text: true, encode: (s) => [...s].map((c) => `&#${c.codePointAt(0)};`).join('') },
    { name: 'ROT13', text: true, encode: rot13 },
  ];

  // 방식 하나 + 문자셋 하나로 인코딩. 돌려주는 값: { text, label } 또는 { error }
  function encodeWith(input, method, charset) {
    const enc = ENCODERS.find((e) => e.name === method);
    if (!enc) return { error: `모르는 방식입니다: ${method}` };
    const text = String(input).trim();
    const cs = charsetOf(charset);
    const label = methodLabel(enc.name, cs, enc.text);
    try { return { label, text: enc.text ? enc.encode(text) : enc.fromBytes(textToBytes(text, cs)) }; }
    catch (e) { if (e instanceof CodecError) return { label, error: e.message }; throw e; }
  }

  // 모든 방식으로 인코딩. 고른 문자셋으로 나타낼 수 없는 글자가 있으면 error 에 이유를 담고, 글자 방식 결과만 돌려준다.
  function encodeAll(input, charset) {
    const text = String(input).trim();
    const cs = charsetOf(charset);
    let bytes = null, error = null;
    try { bytes = textToBytes(text, cs); } catch (e) { if (e instanceof CodecError) error = e.message; else throw e; }
    const items = [];
    for (const enc of ENCODERS) {
      if (!enc.text && !bytes) continue;
      try {
        const r = enc.text ? enc.encode(text) : enc.fromBytes(bytes);
        if (r && r !== text) items.push({ label: methodLabel(enc.name, cs, enc.text), text: r });
      } catch (_) { /* 건너뜀 */ }
    }
    return { items, error };
  }

  // ---------- 변환 복사 규칙 ----------
  function normalizeDomain(s) {
    let t = String(s).trim().toLowerCase();
    t = t.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '');
    return t;
  }

  // host 에 해당하는 규칙 모으기: "example.com" 규칙은 sub.example.com 에도 적용. 더 구체적인 도메인이 우선.
  function rulesForHost(host, domainRules) {
    const h = normalizeDomain(host);
    const domains = Object.keys(domainRules || {})
      .filter((d) => d && (h === d || h.endsWith('.' + d)))
      .sort((a, b) => b.length - a.length);
    return domains.flatMap((d) => domainRules[d] || []);
  }

  // 정확히 일치하는 글자만 바꾼다(정규식 없음). 긴 말을 먼저 본다.
  function applyRules(text, rules) {
    const list = (rules || []).filter((r) => r && r.from).slice().sort((a, b) => b.from.length - a.from.length);
    let out = '', count = 0;
    for (let i = 0; i < text.length;) {
      const r = list.find((r) => text.startsWith(r.from, i));
      if (r) { out += r.to ?? ''; i += r.from.length; count++; }
      else { out += text[i]; i++; }
    }
    return { text: out, count };
  }

  function linkOf(text) {
    const t = String(text).trim();
    if (/\s/.test(t)) return null;
    if (/^https?:\/\/\S+$/i.test(t)) return t;
    if (/^www\.[^\s]+\.[a-z]{2,}\S*$/i.test(t)) return 'https://' + t;
    return null;
  }

  root.DecodeTool = {
    version: VERSION, DECODERS, CHARSETS, ENCODERS, CHARSET_CHOICES, DEFAULT_CHARSET, charsetLabel, methodLabel,
    decodeAll, decodeWith, encodeAll, encodeWith, textToBytes, score, applyRules, rulesForHost, normalizeDomain, linkOf,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.DecodeTool;
})(typeof globalThis !== 'undefined' ? globalThis : this);
