// 우클릭 메뉴를 만들고, 누르면 현재 탭에 codecs.js + content.js 를 넣어 실행한다.
// Chrome(서비스 워커)과 Firefox(이벤트 페이지) 둘 다 이 파일 하나를 쓴다.
// Firefox 는 manifest 의 background.scripts 로 codecs.js 를 먼저 읽고, Chrome 은 아래 importScripts 로 읽는다.
if (typeof importScripts === 'function' && !globalThis.DecodeTool) importScripts('codecs.js');
const api = globalThis.browser ?? globalThis.chrome;
const T = globalThis.DecodeTool;

// ---------- 메뉴 상태 ----------
// storage.local.menuState = { decode: { charset, recent: [{ method, charset }] }, encode: { ... } }
// 저장하는 것은 방식 이름과 문자셋뿐이다. 디코딩·인코딩한 내용은 저장하지 않는다.
const RECENT_MAX = 3;
const KINDS = {
  decode: { title: '디코딩', list: T.DECODERS, allId: 'decode', allTitle: '자동으로 찾기' },
  encode: { title: '인코딩', list: T.ENCODERS, allId: 'encode', allTitle: '모두 보기' },
};
const DEFAULT_RECENT = { method: 'Base64', charset: T.DEFAULT_CHARSET }; // 한 번도 안 썼을 때

async function loadState() {
  const { menuState = {} } = await api.storage.local.get('menuState');
  const st = {};
  for (const kind of Object.keys(KINDS)) {
    const names = KINDS[kind].list.map((m) => m.name);
    const s = menuState[kind] || {};
    st[kind] = {
      charset: T.CHARSET_CHOICES.some((c) => c.id === s.charset) ? s.charset : T.DEFAULT_CHARSET,
      recent: (Array.isArray(s.recent) ? s.recent : []).filter((r) => r && names.includes(r.method)).slice(0, RECENT_MAX),
    };
  }
  return st;
}
const saveState = (st) => api.storage.local.set({ menuState: st });

const isText = (kind, method) => !!(KINDS[kind].list.find((m) => m.name === method) || {}).text;
const recentLabel = (kind, r) => T.methodLabel(r.method, r.charset, isText(kind, r.method));

// ---------- 메뉴 만들기 ----------
// 메뉴 id 에 실행할 내용을 담는다(서비스 워커가 꺼졌다 켜져도 id 만 보고 실행할 수 있게).
//   top|kind|방식|문자셋   recent|kind|번호|방식|문자셋   pick|kind|방식   cs|kind|문자셋
const SEP = '|';
// 설정 화면을 연다. domain 을 주면 그 사이트를 미리 채운다.
function openOptions(domain) {
  const hash = domain ? '#' + encodeURIComponent(domain) : '';
  api.tabs.create({ url: api.runtime.getURL('options.html' + hash) });
}
function hostOf(url) {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname : ''; } catch (_) { return ''; }
}
let building = Promise.resolve();
function setupMenus() {
  building = building.then(buildMenus, buildMenus); // 겹쳐 만들다 id 가 부딪히지 않게 차례로
  return building;
}

// 지금 지정된 단축키 { 'recent-decode': 'Alt+Shift+1', ... }. 사용자가 브라우저 설정에서 바꾼 값이 나온다.
// 지정되지 않았으면(다른 프로그램과 겹치는 등) 빈 값.
async function shortcuts() {
  try {
    const list = await api.commands.getAll();
    return Object.fromEntries(list.map((c) => [c.name, c.shortcut || '']));
  } catch (_) { return {}; }
}
const withKey = (title, key) => (key ? `${title}   [${key}]` : title);

async function buildMenus() {
  const st = await loadState();
  const keys = await shortcuts();
  await api.contextMenus.removeAll();
  const add = (props) => new Promise((resolve) => {
    api.contextMenus.create({ contexts: ['selection'], ...props }, () => {
      void api.runtime.lastError; // 확인해서 콘솔 경고를 막는다
      resolve();
    });
  });

  for (const kind of ['decode', 'encode']) {
    const r = st[kind].recent[0] || DEFAULT_RECENT;
    await add({ id: ['top', kind, r.method, r.charset || ''].join(SEP),
      title: withKey(`최근 ${KINDS[kind].title}: ${recentLabel(kind, r)}`, keys[`recent-${kind}`]) });
  }
  await add({ id: 'transform-copy', title: withKey('변환 복사', keys['transform-copy']) });
  await add({ id: 'sep-top', type: 'separator' });

  for (const kind of ['decode', 'encode']) {
    const K = KINDS[kind];
    const menu = kind + '-menu';
    await add({ id: menu, title: K.title });
    await add({ id: K.allId, parentId: menu, title: K.allTitle });
    await add({ id: kind + '-sep', parentId: menu, type: 'separator' });
    const recent = st[kind].recent.length ? st[kind].recent : [DEFAULT_RECENT];
    for (let i = 0; i < recent.length; i++) {
      const r = recent[i];
      await add({ id: ['recent', kind, i, r.method, r.charset || ''].join(SEP), parentId: menu, title: recentLabel(kind, r) });
    }
    const other = kind + '-other';
    await add({ id: other, parentId: menu, title: '기타' });
    for (const m of K.list) await add({ id: ['pick', kind, m.name].join(SEP), parentId: other, title: m.name });
    const csMenu = kind + '-charset';
    await add({ id: csMenu, parentId: menu, title: `문자셋 (${T.charsetLabel(st[kind].charset)})` });
    for (const c of T.CHARSET_CHOICES) {
      await add({ id: ['cs', kind, c.id].join(SEP), parentId: csMenu, type: 'radio', title: c.label, checked: c.id === st[kind].charset });
    }
  }
  await add({ id: 'site-rules', title: '이 사이트 규칙 등록' });
}
api.runtime.onInstalled.addListener(setupMenus);
api.runtime.onStartup.addListener(setupMenus);

// ---------- 누르면 실행 ----------
// content.js 는 버전마다 다른 이름으로 자리 잡는다. 확장을 업데이트해도 이미 열린 페이지에 남은
// 예전 코드 대신 새 코드가 실행되게 하려는 것이다. (content.js 의 KEY 와 같은 규칙)
const CONTENT_KEY = '__decodeTool_' + api.runtime.getManifest().version;
async function runInFrame(tabId, frameId, action, selectionText) {
  const target = { tabId, frameIds: [frameId] };
  await api.scripting.executeScript({ target, files: ['codecs.js', 'content.js'] });
  await api.scripting.executeScript({
    target,
    func: (k, a, s) => globalThis[k].run(a, s),
    args: [CONTENT_KEY, action, selectionText],
  });
}

// 메뉴 id → 실행할 일. 최근 사용과 문자셋 상태도 여기서 바꾼다.
async function actionFor(menuId) {
  if (menuId === 'decode') return { kind: 'decode' };          // 자동으로 찾기
  if (menuId === 'encode') return { kind: 'encode' };          // 모두 보기
  if (menuId === 'transform-copy') return { kind: 'transform-copy' };
  const p = String(menuId).split(SEP);
  const kind = p[1];
  if (!KINDS[kind]) return null;
  const st = await loadState();
  if (p[0] === 'cs') {
    st[kind].charset = p[2];
    await saveState(st);
    setupMenus();
    return null; // 문자셋만 바꾸고 실행은 하지 않는다
  }
  let method, charset;
  if (p[0] === 'top') { method = p[2]; charset = p[3]; }
  else if (p[0] === 'recent') { method = p[3]; charset = p[4]; }
  else if (p[0] === 'pick') { method = p[2]; charset = st[kind].charset; }
  else return null;
  if (isText(kind, method)) charset = null; // 문자셋과 상관없는 방식
  else charset = charset || st[kind].charset;
  // 최근 사용: 같은 방식·문자셋은 하나만, 가장 최근 것이 맨 앞
  const key = (r) => r.method + SEP + (r.charset || '');
  const entry = { method, charset };
  st[kind].recent = [entry, ...st[kind].recent.filter((r) => key(r) !== key(entry))].slice(0, RECENT_MAX);
  await saveState(st);
  setupMenus(); // 결과 창을 먼저 띄우도록 기다리지 않는다
  return { kind, method, charset };
}

api.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'site-rules') { openOptions(hostOf((tab && tab.url) || info.pageUrl || '')); return; }
  const action = await actionFor(info.menuItemId);
  if (!action || !tab || tab.id == null) return;
  const frameId = info.frameId ?? 0;
  try {
    await runInFrame(tab.id, frameId, action, info.selectionText || '');
  } catch (e) {
    // 다른 출처의 iframe 안이면 권한이 없을 수 있다 → 최상위 프레임에서 다시 시도
    if (frameId !== 0) {
      try { await runInFrame(tab.id, 0, action, info.selectionText || ''); return; } catch (_) { /* 아래로 */ }
    }
    // chrome://, 웹 스토어, PDF 뷰어 등 확장이 들어갈 수 없는 페이지
    console.warn('[디코딩 도구] 이 페이지에서는 실행할 수 없습니다:', e && e.message);
  }
});

// ---------- 단축키 ----------
// 구분선 위 3개 메뉴와 똑같이 동작한다. 단축키에는 선택 정보가 따라오지 않으므로
// 페이지에서 선택한 글자를 직접 읽는다(최상위 프레임). 선택이 없으면 결과 창 쪽에서 알려 준다.
api.commands.onCommand.addListener(async (command, tab) => {
  let menuId;
  if (command === 'transform-copy') menuId = 'transform-copy';
  else if (command === 'recent-decode' || command === 'recent-encode') {
    const kind = command === 'recent-decode' ? 'decode' : 'encode';
    const r = (await loadState())[kind].recent[0] || DEFAULT_RECENT;
    menuId = ['top', kind, r.method, r.charset || ''].join(SEP);
  } else return;
  if (!tab) [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.id == null) return;
  const action = await actionFor(menuId);
  if (!action) return;
  try {
    await runInFrame(tab.id, 0, { ...action, fromShortcut: true }, '');
  } catch (e) {
    console.warn('[디코딩 도구] 이 페이지에서는 실행할 수 없습니다:', e && e.message);
  }
});
// Firefox 는 단축키가 바뀌면 알려 준다. Chrome 은 알려 주지 않아서 설정 화면이 열릴 때 다시 만든다.
if (api.commands.onChanged) api.commands.onChanged.addListener(() => setupMenus());

api.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'open-options') openOptions(msg.domain);
  if (msg && msg.type === 'refresh-menus') setupMenus();
});
