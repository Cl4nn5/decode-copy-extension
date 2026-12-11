// 실행: node test/codecs.test.js
const assert = require('assert');
const T = require('../codecs.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ', name); } catch (e) { failed++; console.log('  FAIL', name, '\n       ', e.message); }
}

test('예시 값: Base64 → URL 이 1등', () => {
  const r = T.decodeAll('aHR0cHM6Ly9raW8uYWMvYy9kS0hZSmFUMHh5VVFMV1JOemt5a2li');
  assert.strictEqual(r[0].text, 'https://kio.ac/c/dKHYJaT0xyUQLWRNzkykib');
  assert.strictEqual(T.linkOf(r[0].text), 'https://kio.ac/c/dKHYJaT0xyUQLWRNzkykib');
});

test('띄어쓰기 제거', () => {
  const r = T.decodeAll(' aHR0cHM6Ly9 raW8uYWMvYy9kS0hZ\nSmFUMHh5VVFMV1JOemt5a2li ');
  assert.strictEqual(r[0].text, 'https://kio.ac/c/dKHYJaT0xyUQLWRNzkykib');
});

test('중첩: Base64(Base64(URL))', () => {
  const inner = Buffer.from('https://example.com/a').toString('base64');
  const outer = Buffer.from(inner).toString('base64');
  const r = T.decodeAll(outer);
  assert.strictEqual(r[0].text, 'https://example.com/a');
  assert.strictEqual(r[0].steps.length, 2);
});

test('한글 UTF-8 Base64', () => {
  const r = T.decodeAll(Buffer.from('안녕하세요 국룰').toString('base64'));
  assert.strictEqual(r[0].text, '안녕하세요 국룰');
});

test('한글 EUC-KR Hex', () => {
  // "국룰" EUC-KR = B1B9 B7EA
  const r = T.decodeAll('B1B9B7EA');
  assert.strictEqual(r[0].text, '국룰');
  assert.ok(r[0].label.includes('EUC-KR'), r[0].label);
});

test('URL %인코딩 한글', () => {
  const r = T.decodeAll('%EA%B5%AD%EB%A3%B0');
  assert.strictEqual(r[0].text, '국룰');
});

test('Base32 / Base58 / Binary / ROT13 / 이스케이프', () => {
  assert.strictEqual(T.decodeAll('NBSWY3DPEB3W64TMMQ======')[0].text, 'hello world');
  assert.strictEqual(T.decodeAll('StV1DL6CwTryKyV')[0].text, 'hello world');
  assert.strictEqual(T.decodeAll('0110100001101001')[0].text, 'hi');
  assert.ok(T.decodeAll('uryyb jbeyq').some((c) => c.text === 'helloworld'));
  assert.strictEqual(T.decodeAll('\\uad6d\\ub8f0')[0].text, '국룰');
});

test('인코딩 왕복', () => {
  const src = '국룰 hello';
  const enc = Object.fromEntries(T.encodeAll(src).items.map((e) => [e.label.replace(' (UTF-8)', ''), e.text]));
  assert.strictEqual(enc.Base64, Buffer.from(src).toString('base64'));
  assert.strictEqual(enc.Base64URL, Buffer.from(src).toString('base64url'));
  assert.strictEqual(enc.Hex, Buffer.from(src).toString('hex').toUpperCase());
  assert.strictEqual(enc['URL(%)'], encodeURIComponent(src));
  for (const [k, v] of Object.entries(enc)) {
    if (k === 'Binary' || k === 'ROT13') continue;
    const top = T.decodeAll(v)[0];
    assert.ok(top && top.text.replace(/\s/g, '') === src.replace(/\s/g, '') || top.text === src, `${k}: ${top && top.text}`);
  }
});

test('변환 규칙: 정확히 일치, 도메인별', () => {
  const rules = { 'example.com': [{ from: '국룰', to: '아도겐' }], 'other.com': [{ from: '국룰', to: 'X' }] };
  assert.strictEqual(T.applyRules('국룰', T.rulesForHost('example.com', rules)).text, '아도겐');
  assert.strictEqual(T.applyRules('이건 국룰이지', T.rulesForHost('www.example.com', rules)).text, '이건 아도겐이지');
  assert.strictEqual(T.applyRules('국룰', T.rulesForHost('notexample.com', rules)).count, 0);
  assert.strictEqual(T.normalizeDomain('https://Example.com:8080/path'), 'example.com');
});

// ---------- 메뉴에서 방식·문자셋을 고른 경우 (2026-12-11 성공 기준) ----------
test('성공 기준 1: Base64 (UTF-8) → 결과 하나', () => {
  const r = T.decodeWith('aHR0cHM6Ly9raW8uYWMvYy9kS0hZSmFUMHh5VVFMV1JOemt5a2li', 'Base64', 'utf-8');
  assert.strictEqual(r.text, 'https://kio.ac/c/dKHYJaT0xyUQLWRNzkykib');
  assert.strictEqual(r.label, 'Base64 (UTF-8)');
});

test('성공 기준 2: 디코딩 문자셋 EUC-KR, Hex B1B9B7EA → 국룰', () => {
  assert.strictEqual(T.decodeWith('B1B9B7EA', 'Hex', 'euc-kr').text, '국룰');
});

test('성공 기준 3: 인코딩 문자셋 EUC-KR, 국룰 → Hex B1B9B7EA', () => {
  assert.strictEqual(T.encodeWith('국룰', 'Hex', 'euc-kr').text, 'B1B9B7EA');
  const all = T.encodeAll('국룰', 'euc-kr');
  assert.strictEqual(all.items.find((e) => e.label === 'Hex (EUC-KR)').text, 'B1B9B7EA');
});

test('ASCII: 밖의 글자는 읽을 수 없다고 알림', () => {
  assert.strictEqual(T.decodeWith('68656C6C6F', 'Hex', 'ascii').text, 'hello');
  assert.ok(/ASCII/.test(T.decodeWith('B1B9B7EA', 'Hex', 'ascii').error));
  assert.strictEqual(T.encodeWith('hi', 'Hex', 'ascii').text, '6869');
  assert.ok(/ASCII/.test(T.encodeWith('국룰', 'Base64', 'ascii').error));
  const all = T.encodeAll('국룰', 'ascii');
  assert.ok(all.error && all.items.every((e) => !/ASCII/.test(e.label))); // 글자 방식 결과만 남음
});

test('문자셋별 인코딩 → 같은 문자셋 디코딩 왕복', () => {
  const samples = { 'utf-8': '국룰 hello', 'euc-kr': '국룰 안녕하세요' /* Node 의 EUC-KR 은 확장 글자(똠 등)를 몰라 기본 글자만 시험 */, 'shift_jis': 'こんにちは ｶﾅ', 'gb18030': '国语 😀',
    'big5': '中文', 'utf-16le': '국룰', 'utf-16be': '국룰', 'windows-1252': 'café €' };
  for (const [cs, src] of Object.entries(samples)) {
    for (const m of ['Base64', 'Hex', 'URL(%)', 'Base32', 'Base58']) {
      const e = T.encodeWith(src, m, cs);
      assert.ok(!e.error, `${m} ${cs}: ${e.error}`);
      assert.strictEqual(T.decodeWith(e.text, m, cs).text, src, `${m} ${cs}`);
    }
  }
  assert.strictEqual(T.encodeWith('국룰', 'URL(%)', 'euc-kr').text, '%B1%B9%B7%EA');
  assert.strictEqual(T.encodeWith('😀', 'Hex', 'gb18030').text, '9439FC36');
});

test('형식이 아니거나 나타낼 수 없으면 이유를 알림', () => {
  assert.ok(T.decodeWith('!!!', 'Base64', 'utf-8').error);
  assert.ok(T.encodeWith('😀', 'Hex', 'euc-kr').error);
  assert.strictEqual(T.decodeWith('uryyb', 'ROT13', 'euc-kr').label, 'ROT13'); // 문자셋과 상관없는 방식
});

console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
process.exit(failed ? 1 : 0);
