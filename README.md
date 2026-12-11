# 디코딩·변환 복사 (브라우저 확장)

**처음이면 [설치_및_사용_가이드.md](설치_및_사용_가이드.md)를 먼저 읽으세요.**
이 앱이 나에게 필요한지, 설치하는 법, 쓰는 법이 모두 들어 있습니다.

빠른 설치: Windows는 `크롬용_설치하기.bat` 또는 `파이어폭스용_설치하기.bat` 더블클릭. macOS·Linux는 터미널에서 `bash install.sh`.

---

아래는 확장을 고치고 싶은 분을 위한 내용입니다.

## 파일
- `manifest.json` 확장 설정 (Chrome·Firefox 공용, Manifest V3)
- `background.js` 우클릭 메뉴(최근 사용, 기타 방식, 문자셋 선택). 누르면 그 탭에 `codecs.js`와 `content.js`를 넣어 실행합니다.
  메뉴를 만들려고 `codecs.js`의 방식 목록을 읽습니다(Chrome은 `importScripts`, Firefox는 manifest의 `background.scripts`).
- `codecs.js` 디코딩·인코딩·점수·변환 규칙 로직 (브라우저 API를 쓰지 않음, Node로 시험 가능)
- `content.js` 페이지 위 작은 결과 창과 복사
- `options.html`, `options.js` 설정 화면: 변환 규칙, 단축키(지금 키 표시 + 브라우저 단축키 화면 열기)
- 단축키: `manifest.json`의 `commands`(`recent-decode` Alt+Shift+1, `recent-encode` Alt+Shift+2, `transform-copy` Alt+Shift+3).
  `background.js`가 `commands.getAll()`로 지금 키를 읽어 메뉴 이름에 `[키]`로 붙입니다.
- `content.js`는 `__decodeTool_<버전>` 이름으로 자리 잡습니다. 확장을 업데이트해도 이미 열린 페이지에서 새 코드가 돌게 하려는 것입니다.
- `크롬용_설치하기.bat`, `파이어폭스용_설치하기.bat` → `install.ps1 chrome|firefox` Windows 설치 도우미. 설치할 폴더를 묻고(Enter = `%LOCALAPPDATA%`) 그 아래 `디코딩-변환복사-크롬`(또는 `-파이어폭스`)로 확장 파일을 복사하고, 설치 화면을 열고, 경로를 클립보드에 넣습니다.
  - 원본 `manifest.json`은 두 브라우저 항목(`background.service_worker`와 `scripts`, `browser_specific_settings`)을 모두 담고 있습니다. 복사할 때 그 브라우저가 모르는 항목을 빼서 Chrome의 `'background.scripts' requires manifest version of 2 or lower` 경고를 없앱니다.
  - bat은 UTF-8로 저장하고 첫 줄에서 `chcp 65001`로 바꿉니다. ps1은 PowerShell 5.1이 한글을 읽도록 UTF-8 BOM으로 저장합니다.
  - 고른 폴더는 bat 옆 `설치위치.txt`에 적어 두고 다음 실행 때 기본값으로 씁니다(배포 zip에는 넣지 않음).
  - 이 PC의 설치본은 `설치본\` 폴더에 있습니다(배포 zip에는 넣지 않음).
  - 복사할 파일 목록은 `install.ps1`의 `$files`에 있습니다. 확장 파일을 추가하면 여기에도 추가하세요.
- `install.sh` macOS·Linux(그리고 Git Bash)용 설치 도우미. 파일은 복사하지 않습니다.
- `test/codecs.test.js` 로직 시험: `node test/codecs.test.js`
- `test/harness.html` 확장 없이 화면만 시험하는 페이지. 로컬 서버로 열어야 합니다.
- `docs/intent/` 처음 요구사항 정리. 확장 동작에는 필요 없습니다.

## 방식 추가하기 (`codecs.js`)
- 새 디코딩 방식: `DECODERS`에 `{ name, decode: s => 바이트 | 문자열 | null }` 한 줄
- 새 문자셋: `CHARSETS`에 이름 한 줄 (브라우저 `TextDecoder`가 아는 이름)
- 새 인코딩 방식: `ENCODERS`에 바이트를 받는 방식이면 `{ name, fromBytes: 바이트 => 문자열 }`, 글자를 받는 방식이면 `{ name, text: true, encode: s => 문자열 }` 한 줄
- 메뉴의 문자셋 선택지: `CHARSET_CHOICES`. 인코딩은 `TextEncoder`가 UTF-8만 되므로 `textToBytes()`가 `TextDecoder`로 거꾸로 된 표를 만들어 씁니다(ASCII·UTF-16은 직접 처리).
- 방식이 메뉴에 나오므로 방식을 추가하면 메뉴에도 바로 생깁니다.
- 참고: Node의 `TextDecoder('euc-kr')`는 확장 글자(똠 등)를 모르지만 브라우저의 EUC-KR(CP949)은 압니다.
- 점수 계산은 `score()` 함수에 있습니다.

## 확장 ID와 규칙 보존
- Chrome은 직접 설치한 확장의 ID를 폴더 위치로 만듭니다. 그래서 `manifest.json`에 고정 공개키(`key`)를 넣어 ID를 고정했습니다(`chfehlceglkenkelhigbnnndojjmlmhl`). 폴더를 옮겨도 같은 확장으로 인식되어 저장소가 유지됩니다. 개인키는 만들지 않았습니다. .crx로 묶을 일이 없으면 필요 없습니다.
- Firefox는 `browser_specific_settings.gecko.id`로 이미 고정되어 있습니다. `install.ps1`은 Firefox용 복사본에서 `key`를 뺍니다.
- 확장을 삭제하면 브라우저가 저장소를 지웁니다. 그래서 설정 화면에 규칙 백업(파일로 저장/불러오기)이 있습니다.
  파일 형식: `{ "app": "디코딩·변환 복사", "type": "domainRules", "format": 1, "savedAt": "...", "domainRules": { ... } }`
- 설정 화면 시험: 로컬 서버로 `test/options-harness.html`을 엽니다(브라우저 API 흉내).

## 저장 형식
`storage.local.domainRules = { "example.com": [{ "from": "국룰", "to": "아도겐" }] }`

`storage.local.transformTrim` — 변환 복사 전에 선택 글자 앞뒤를 trim 할지 (값이 없으면 켜짐, 백업 파일에는 넣지 않음)

`storage.local.menuState = { "decode": { "charset": "euc-kr", "recent": [{ "method": "Hex", "charset": "euc-kr" }] }, "encode": { ... } }`
(최근 사용은 3개까지, 가장 최근 것이 맨 앞. 문자셋과 상관없는 방식은 `charset: null`. 내용은 저장하지 않음)

## 라이선스

[PolyForm Noncommercial 1.0.0](LICENSE.md) — 개인·비영리 용도로는 자유롭게 쓰고 고치고 나눌 수 있습니다. 상업적 용도로는 쓸 수 없습니다.
