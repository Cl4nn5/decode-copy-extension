// 도메인별 변환 규칙 설정. 저장 형식: storage.local.domainRules = { "example.com": [{ from, to }, ...] }
const api = globalThis.browser ?? globalThis.chrome;
const T = globalThis.DecodeTool;

let rules = {};
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e[k] = v;
  }
  for (const k of kids) if (k != null) e.append(k);
  return e;
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await api.storage.local.set({ domainRules: rules });
    const s = $('status');
    s.classList.add('on');
    setTimeout(() => s.classList.remove('on'), 900);
  }, 300);
}

function render() {
  const list = $('list');
  list.textContent = '';
  const domains = Object.keys(rules).sort();
  if (!domains.length) list.append(el('p', { class: 'empty' }, '아직 등록한 사이트가 없습니다.'));
  for (const d of domains) {
    const card = el('div', { class: 'card' });
    card.dataset.domain = d;
    card.append(el('div', { class: 'card-head' },
      el('h2', {}, d),
      el('button', { type: 'button', onclick: () => { rules[d].push({ from: '', to: '' }); save(); render(); focusLast(d); } }, '+ 규칙 추가'),
      el('button', { type: 'button', class: 'del', onclick: () => {
        if (rules[d].some((r) => r.from) && !confirm(`${d} 의 규칙을 모두 지울까요?`)) return;
        delete rules[d]; save(); render();
      } }, '사이트 삭제')));
    rules[d].forEach((r, i) => {
      card.append(el('div', { class: 'row' },
        el('input', { placeholder: '바꿀 말 (예: 국룰)', value: r.from, oninput: (e) => { r.from = e.target.value; save(); } }),
        el('span', { class: 'arrow' }, '→'),
        el('input', { placeholder: '바뀔 말 (예: 아도겐)', value: r.to, oninput: (e) => { r.to = e.target.value; save(); } }),
        el('button', { type: 'button', class: 'del', title: '이 규칙 삭제', onclick: () => { rules[d].splice(i, 1); save(); render(); } }, '삭제')));
    });
    list.append(card);
  }
}

function cardOf(d) { return [...document.querySelectorAll('.card')].find((c) => c.dataset.domain === d); }
function focusLast(d) {
  const inputs = cardOf(d)?.querySelectorAll('.row input');
  if (inputs && inputs.length) inputs[inputs.length - 2].focus();
}

function addDomain() {
  const d = T.normalizeDomain($('domain').value);
  if (!d) return;
  if (!rules[d]) { rules[d] = [{ from: '', to: '' }]; save(); }
  $('domain').value = '';
  render();
  const c = cardOf(d);
  c.scrollIntoView({ block: 'center' });
  c.classList.add('flash');
  setTimeout(() => c.classList.remove('flash'), 1200);
  focusLast(d);
}

$('add').addEventListener('click', addDomain);
$('domain').addEventListener('keydown', (e) => { if (e.key === 'Enter') addDomain(); });

// ---------- 규칙 백업 (파일로 저장 / 불러오기) ----------
// 확장을 지우거나 Firefox 임시 설치가 끝나면 저장소가 지워지므로, 저장소 바깥(파일)에 사본을 둔다.
// 파일 형식: { "app": "디코딩·변환 복사", "type": "domainRules", "format": 1, "savedAt": "...", "domainRules": { 사이트: [{ from, to }] } }
function backupNote(msg) { $('backup-note').textContent = msg; }

function cleanRules(input) {
  const out = {};
  let count = 0;
  for (const [domain, list] of Object.entries(input || {})) {
    const d = T.normalizeDomain(domain);
    if (!d || !Array.isArray(list)) continue;
    const rows = list.filter((r) => r && typeof r.from === 'string' && r.from && (r.to == null || typeof r.to === 'string'))
      .map((r) => ({ from: r.from, to: r.to || '' }));
    if (rows.length) { out[d] = rows; count += rows.length; }
  }
  return { rules: out, count };
}

function exportRules() {
  const { rules: data, count } = cleanRules(rules);
  if (!count) { backupNote('저장할 규칙이 없습니다.'); return; }
  const body = { app: '디코딩·변환 복사', type: 'domainRules', format: 1, savedAt: new Date().toISOString(), domainRules: data };
  const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }));
  const now = new Date(); // 파일 이름 날짜는 내 PC 시간 기준 (toISOString 은 세계 표준시라 한국에서는 하루 전이 될 수 있음)
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const a = el('a', { href: url, download: `디코딩-변환복사_규칙_${day}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  backupNote(`사이트 ${Object.keys(data).length}개, 규칙 ${count}개를 파일로 저장했습니다.`);
}

async function importRules(file) {
  let parsed;
  try { parsed = JSON.parse(await file.text()); } catch (_) { backupNote('읽을 수 없는 파일입니다. "규칙 파일로 저장"으로 만든 파일을 골라 주세요.'); return; }
  const source = parsed && parsed.domainRules ? parsed.domainRules : parsed; // 예전·직접 만든 파일도 받아 준다
  const { rules: incoming, count } = cleanRules(source);
  if (!count) { backupNote('파일에 불러올 규칙이 없습니다.'); return; }
  let added = 0, changed = 0;
  for (const [d, list] of Object.entries(incoming)) {
    rules[d] = rules[d] || [];
    for (const r of list) {
      const same = rules[d].find((x) => x.from === r.from);
      if (!same) { rules[d].push(r); added++; }
      else if (same.to !== r.to) { same.to = r.to; changed++; }
    }
    rules[d] = rules[d].filter((x) => x.from); // 그 사이트에 비어 있던 입력 줄은 정리
  }
  clearTimeout(saveTimer);
  await api.storage.local.set({ domainRules: rules });
  render();
  backupNote(`불러왔습니다: 새 규칙 ${added}개, 바뀐 규칙 ${changed}개 (같은 규칙 ${count - added - changed}개는 그대로).`);
}

$('export').addEventListener('click', exportRules);
$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = ''; // 같은 파일을 다시 골라도 동작하게
  if (f) importRules(f);
});

// ---------- 단축키 ----------
// 지금 지정된 단축키를 보여 주고, 바꾸기는 브라우저의 단축키 화면에서 한다.
const KEY_NAMES = { 'recent-decode': '최근 디코딩', 'recent-encode': '최근 인코딩', 'transform-copy': '변환 복사' };

async function renderKeys() {
  const body = $('keys');
  body.textContent = '';
  let list = [];
  try { list = await api.commands.getAll(); } catch (_) { /* 단축키를 읽지 못함 */ }
  for (const name of Object.keys(KEY_NAMES)) {
    const c = list.find((x) => x.name === name);
    const key = c && c.shortcut;
    body.append(el('tr', {},
      el('td', {}, KEY_NAMES[name]),
      el('td', {}, key ? el('kbd', {}, key) : el('span', { class: 'empty' }, '지정 안 됨'))));
  }
  // 우클릭 메뉴 이름에 보이는 단축키도 새로 맞춘다 (Chrome 은 단축키가 바뀌어도 알려 주지 않음)
  api.runtime.sendMessage({ type: 'refresh-menus' }).catch?.(() => {});
}

async function openShortcutSettings() {
  $('keys-note').textContent = '';
  try {
    if (api.commands.openShortcutSettings) { await api.commands.openShortcutSettings(); return; } // Firefox 137 이상
    await api.tabs.create({ url: 'chrome://extensions/shortcuts' }); // Chrome
  } catch (_) {
    $('keys-note').textContent = 'Firefox: 주소창에 about:addons → 톱니바퀴(⚙) → 확장 단축키 관리';
  }
}

$('change-keys').addEventListener('click', openShortcutSettings);
// 브라우저 단축키 화면에서 바꾸고 돌아오면 다시 읽는다
window.addEventListener('focus', renderKeys);
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderKeys(); });

// 변환 복사 trim 옵션. 저장 형식: storage.local.transformTrim (없으면 켜짐)
$('trim').addEventListener('change', async (e) => {
  await api.storage.local.set({ transformTrim: e.target.checked });
  const s = $('status');
  s.classList.add('on');
  setTimeout(() => s.classList.remove('on'), 900);
});

(async () => {
  renderKeys();
  const { transformTrim = true } = await api.storage.local.get('transformTrim');
  $('trim').checked = transformTrim;
  ({ domainRules: rules = {} } = await api.storage.local.get('domainRules'));
  render();
  // 변환 복사 창의 "이 사이트 규칙 등록"으로 열린 경우: 그 사이트를 미리 넣어 둔다
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash) { $('domain').value = fromHash; addDomain(); }
})();
