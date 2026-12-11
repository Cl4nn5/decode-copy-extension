// 페이지 안에 띄우는 작은 결과 창과 변환 복사. background.js 가 우클릭·단축키 때 넣어 실행한다.
(function () {
  const api = globalThis.browser ?? globalThis.chrome;
  // 버전마다 다른 이름으로 자리 잡는다(확장을 업데이트해도 이미 열린 페이지에서 새 코드가 돌도록).
  // background.js 의 CONTENT_KEY 와 같은 규칙.
  const KEY = '__decodeTool_' + api.runtime.getManifest().version;
  if (globalThis[KEY]) return;
  const T = globalThis.DecodeTool;

  // ---------- 선택한 글자 ----------
  function selectedText(fallback) {
    const el = document.activeElement;
    if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|url|email|tel|password|)$/i.test(el.type)))) {
      try {
        const v = el.value.substring(el.selectionStart, el.selectionEnd);
        if (v) return v;
      } catch (_) { /* 선택 위치를 못 읽는 입력칸 */ }
    }
    const s = String(window.getSelection() || '');
    return s || fallback || '';
  }

  // ---------- 클립보드 ----------
  function execCopy(text) {
    let ok = false;
    const onCopy = (e) => {
      e.clipboardData.setData('text/plain', text);
      e.preventDefault();
      e.stopImmediatePropagation(); // 페이지가 복사 내용을 덧붙이거나 바꾸지 못하게
      ok = true;
    };
    window.addEventListener('copy', onCopy, true);
    try { document.execCommand('copy'); } catch (_) { /* 무시 */ }
    window.removeEventListener('copy', onCopy, true);
    return ok;
  }

  async function copyText(text) {
    if (execCopy(text)) return true;
    // 허락이 없으면 writeText 가 끝나지 않고 멈춰 있을 수 있어 1.5초 뒤에는 실패로 본다
    try {
      return await Promise.race([
        navigator.clipboard.writeText(text).then(() => true),
        new Promise((res) => setTimeout(() => res(false), 1500)),
      ]);
    } catch (_) { return false; }
  }

  // ---------- 작은 창 ----------
  const STYLE = `
    :host { all: initial; }
    .panel { position: fixed; right: 16px; bottom: 16px; width: 400px; max-width: calc(100vw - 32px);
      max-height: 60vh; display: flex; flex-direction: column; background: #fff; color: #1f2328;
      border: 1px solid #d0d7de; border-radius: 10px; box-shadow: 0 8px 28px rgba(0,0,0,.18);
      font: 13px/1.45 system-ui, -apple-system, "Segoe UI", "Malgun Gothic", sans-serif; z-index: 2147483647; }
    .head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid #eaeef2; }
    .title { font-weight: 600; flex: none; }
    .src { flex: 1; min-width: 0; color: #656d76; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
    .x { flex: none; border: 0; background: none; font-size: 18px; line-height: 1; cursor: pointer; color: #656d76; padding: 2px 6px; border-radius: 6px; }
    .x:hover { background: #f3f4f6; }
    .list { overflow: auto; padding: 4px 0; }
    .item { padding: 8px 10px; border-bottom: 1px solid #f3f4f6; }
    .item:last-child { border-bottom: 0; }
    .meta { display: flex; align-items: center; gap: 6px; color: #656d76; font-size: 11px; margin-bottom: 3px; }
    .meta .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .score { flex: none; font-variant-numeric: tabular-nums; }
    .val { white-space: pre-wrap; word-break: break-all; max-height: 8em; overflow: auto; user-select: text; }
    .val a { color: #0969da; }
    .top .val { font-size: 18px; font-weight: 700; }
    .low .val { color: #8c959f; }
    button.copy { flex: none; border: 1px solid #d0d7de; background: #f6f8fa; border-radius: 6px; font: inherit; font-size: 11px; padding: 1px 8px; cursor: pointer; color: #1f2328; }
    button.copy:hover { background: #eef1f4; }
    .empty, .note { padding: 12px 10px; color: #656d76; }
    .note button { border: 1px solid #d0d7de; background: #f6f8fa; border-radius: 6px; font: inherit; padding: 2px 8px; cursor: pointer; }
    .toast { position: fixed; right: 16px; bottom: 16px; max-width: 360px; padding: 8px 12px; border-radius: 8px;
      background: #1f2328; color: #fff; font: 13px/1.45 system-ui, "Malgun Gothic", sans-serif; z-index: 2147483647;
      box-shadow: 0 6px 20px rgba(0,0,0,.2); word-break: break-all; }
    @media (prefers-color-scheme: dark) {
      .panel { background: #161b22; color: #e6edf3; border-color: #30363d; }
      .head, .item { border-color: #21262d; }
      .src, .meta, .x, .empty, .note { color: #8b949e; }
      .x:hover { background: #21262d; }
      .val a { color: #4493f8; }
      .low .val { color: #6e7681; }
      button.copy, .note button { background: #21262d; border-color: #30363d; color: #e6edf3; }
      button.copy:hover, .note button:hover { background: #30363d; }
    }`;

  let host = null, toastTimer = null;
  function root() {
    if (host && host.isConnected) return host.shadowRoot;
    host = document.createElement('decode-tool-panel');
    const sr = host.attachShadow({ mode: 'open' });
    const st = document.createElement('style');
    st.textContent = STYLE;
    sr.appendChild(st);
    (document.body || document.documentElement).appendChild(host);
    return sr;
  }
  function clear() {
    const sr = root();
    for (const el of [...sr.children]) if (el.tagName !== 'STYLE') el.remove();
    clearTimeout(toastTimer);
    return sr;
  }
  function close() { if (host) host.remove(); host = null; }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && host) close(); }, true);

  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    for (const k of kids) if (k != null) el.append(k);
    return el;
  }

  function copyButton(text) {
    const b = h('button', { class: 'copy', type: 'button' }, '복사');
    b.addEventListener('click', async () => {
      b.textContent = (await copyText(text)) ? '복사됨' : '복사 실패';
      setTimeout(() => { b.textContent = '복사'; }, 1200);
    });
    return b;
  }

  function valueNode(text) {
    const link = T.linkOf(text);
    if (!link) return text;
    return h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, text);
  }

  function showPanel(title, source, items, emptyMsg) {
    const sr = clear();
    const list = h('div', { class: 'list' });
    if (!items.length) list.append(h('div', { class: 'empty' }, emptyMsg));
    items.forEach((it, i) => {
      const cls = ['item', it.top ? 'top' : '', it.low ? 'low' : ''].join(' ');
      list.append(h('div', { class: cls },
        h('div', { class: 'meta' },
          h('span', { class: 'label', title: it.label }, it.label),
          it.score != null ? h('span', { class: 'score' }, `${it.score}점`) : null,
          copyButton(it.text)),
        h('div', { class: 'val' }, valueNode(it.text))));
    });
    sr.append(h('div', { class: 'panel', role: 'dialog' },
      h('div', { class: 'head' },
        h('span', { class: 'title' }, title),
        h('span', { class: 'src', title: source }, source),
        h('button', { class: 'x', type: 'button', title: '닫기 (Esc)', onclick: close }, '×')),
      list));
  }

  function toast(msg) {
    const sr = clear();
    sr.append(h('div', { class: 'toast' }, msg));
    toastTimer = setTimeout(close, 2500);
  }

  // ---------- 세 가지 기능 ----------
  // 방식을 고르지 않으면 모든 방식(자동으로 찾기 / 모두 보기), 고르면 그 결과 하나만 크게
  function decode(text, method, charset) {
    const src = text.replace(/\s+/g, '');
    if (method) {
      const r = T.decodeWith(src, method, charset);
      showPanel('디코딩', src, r.error ? [] : [{ label: r.label, text: r.text, top: true }], r.error);
      return;
    }
    const results = T.decodeAll(src);
    showPanel('디코딩', src, results.map((r, i) => ({ ...r, top: i === 0, low: r.score < 30 })),
      '디코딩할 수 있는 방식을 찾지 못했습니다.');
  }

  function encode(text, method, charset) {
    const src = text.trim();
    if (method) {
      const r = T.encodeWith(src, method, charset);
      showPanel('인코딩', src, r.error ? [] : [{ label: r.label, text: r.text, top: true }], r.error);
      return;
    }
    const { items, error } = T.encodeAll(src, charset);
    showPanel('인코딩', src, items, error || '인코딩할 글자가 없습니다.');
    if (error && items.length) { // 문자셋으로 나타낼 수 없는 글자가 있으면 그 이유를 맨 위에 알린다
      const list = root().querySelector('.list');
      list.prepend(h('div', { class: 'note' }, error));
    }
  }

  async function transformCopy(text) {
    const domain = location.hostname;
    const { domainRules = {}, transformTrim = true } = await api.storage.local.get(['domainRules', 'transformTrim']);
    if (transformTrim) text = text.trim(); // 앞뒤 공백·줄바꿈 제거 (설정에서 끌 수 있음, 기본 켜짐)
    const { text: out, count } = T.applyRules(text, T.rulesForHost(domain, domainRules));
    const ok = await copyText(out);
    if (!ok) {
      // 브라우저가 자동 복사를 막은 경우: 버튼을 눌러 복사하게 한다
      showPanel('변환 복사', domain, [{ label: count ? `${count}곳 바꿈 — 복사 버튼을 눌러 주세요` : '바꿀 말 없음 — 원문', text: out, top: true }], '');
      return;
    }
    if (count) { toast(`변환 복사됨 (${count}곳): ${out.length > 60 ? out.slice(0, 60) + '…' : out}`); return; }
    // 규칙이 없거나 맞는 말이 없음: 원문을 복사하고 알려준다
    const sr = clear();
    sr.append(h('div', { class: 'panel' },
      h('div', { class: 'head' },
        h('span', { class: 'title' }, '변환 복사'),
        h('span', { class: 'src' }, domain),
        h('button', { class: 'x', type: 'button', title: '닫기 (Esc)', onclick: close }, '×')),
      h('div', { class: 'note' }, '이 사이트 규칙에 맞는 말이 없어 원문 그대로 복사했습니다. ',
        h('button', { type: 'button', onclick: () => { api.runtime.sendMessage({ type: 'open-options', domain }); close(); } }, '이 사이트 규칙 등록'))));
    toastTimer = setTimeout(close, 6000);
  }

  // action: { kind: 'decode' | 'encode' | 'transform-copy', method?, charset?, fromShortcut? }
  globalThis[KEY] = {
    run(action, fallbackText) {
      const a = typeof action === 'string' ? { kind: action } : action || {};
      const text = selectedText(fallbackText);
      if (!text.trim()) {
        // 우클릭 메뉴는 글자를 선택해야만 보이지만, 단축키는 선택 없이도 누를 수 있다
        if (a.fromShortcut) toast('먼저 글자를 선택하세요');
        return;
      }
      if (a.kind === 'decode') decode(text, a.method, a.charset);
      else if (a.kind === 'encode') encode(text, a.method, a.charset);
      else if (a.kind === 'transform-copy') transformCopy(text);
    },
  };
})();
