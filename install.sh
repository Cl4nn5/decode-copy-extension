#!/usr/bin/env bash
# 디코딩·변환 복사 — 설치 도우미
#
# 하는 일 (브라우저 보안 때문에 확장을 완전히 자동으로 설치할 수는 없습니다):
#   1) 이 폴더 경로를 클립보드에 복사
#   2) 브라우저의 확장 설치 화면을 열기
#   3) 남은 클릭 몇 번을 화면에 안내
#
# 사용법:  bash install.sh            (번호로 브라우저 선택)
#          bash install.sh chrome
#          bash install.sh firefox
set -u

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

pause_and_exit() {
  echo
  read -r -p "Enter 키를 누르면 창이 닫힙니다." _ || true
  exit "${1:-0}"
}

if [ ! -f "$DIR/manifest.json" ]; then
  echo "오류: 이 스크립트 옆에 manifest.json 이 없습니다."
  echo "      install.sh 를 확장 폴더(manifest.json 이 있는 폴더) 안에서 실행해 주세요."
  pause_and_exit 1
fi

# ---------- 운영체제 ----------
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) OS=windows ;;
  Darwin)               OS=mac ;;
  *)                    OS=linux ;;
esac

native_path() { # 브라우저 파일 선택 창에 붙여 넣을 경로
  if [ "$OS" = windows ]; then cygpath -w "$1"; else printf '%s' "$1"; fi
}

copy_to_clipboard() {
  case "$OS" in
    windows)
      DT_CLIP="$1" powershell.exe -NoProfile -Command 'Set-Clipboard -Value $env:DT_CLIP' 2>/dev/null ;;
    mac)
      printf '%s' "$1" | pbcopy ;;
    linux)
      if command -v wl-copy >/dev/null; then printf '%s' "$1" | wl-copy
      elif command -v xclip >/dev/null; then printf '%s' "$1" | xclip -selection clipboard
      elif command -v xsel >/dev/null; then printf '%s' "$1" | xsel --clipboard --input
      else return 1; fi ;;
  esac
}

# ---------- 브라우저 찾기·열기 ----------
find_browser() { # $1 = chrome | firefox → 실행 파일 경로 (없으면 빈 값)
  local c
  case "$OS" in
    windows)
      local pf lad
      pf="$(cygpath -u "${PROGRAMFILES:-C:\\Program Files}")"
      lad="$(cygpath -u "${LOCALAPPDATA:-}")"
      if [ "$1" = chrome ]; then
        set -- "$pf/Google/Chrome/Application/chrome.exe" \
               "/c/Program Files (x86)/Google/Chrome/Application/chrome.exe" \
               "$lad/Google/Chrome/Application/chrome.exe"
      else
        set -- "$pf/Mozilla Firefox/firefox.exe" \
               "/c/Program Files (x86)/Mozilla Firefox/firefox.exe" \
               "$lad/Mozilla Firefox/firefox.exe" \
               "$lad/Microsoft/WindowsApps/firefox.exe"
      fi
      for c in "$@"; do [ -e "$c" ] && { printf '%s' "$c"; return; }; done ;;
    mac)
      if [ "$1" = chrome ]; then c="/Applications/Google Chrome.app"; else c="/Applications/Firefox.app"; fi
      [ -d "$c" ] && printf '%s' "$c" ;;
    linux)
      if [ "$1" = chrome ]; then set -- google-chrome google-chrome-stable chromium chromium-browser
      else set -- firefox; fi
      for c in "$@"; do command -v "$c" >/dev/null && { command -v "$c"; return; }; done ;;
  esac
}

open_in_browser() { # $1 = 실행 파일, $2 = 주소
  case "$OS" in
    windows) MSYS2_ARG_CONV_EXCL='*' "$1" "$2" >/dev/null 2>&1 & ;;
    mac)     open -a "$1" "$2" ;;
    linux)   "$1" "$2" >/dev/null 2>&1 & ;;
  esac
}

# ---------- 브라우저 고르기 ----------
choice="${1:-}"
if [ -z "$choice" ]; then
  echo "어느 브라우저에 설치할까요?"
  echo "  1) Chrome (크롬)"
  echo "  2) Firefox (파이어폭스)"
  read -r -p "번호를 입력하고 Enter: " choice
fi
case "$choice" in
  1|chrome|Chrome|크롬)              BROWSER=chrome ;;
  2|firefox|Firefox|파이어폭스|파폭) BROWSER=firefox ;;
  *) echo "1 또는 2 를 입력해 주세요."; pause_and_exit 1 ;;
esac

if [ "$BROWSER" = chrome ]; then
  NAME="Chrome"; URL="chrome://extensions"; PICK="$(native_path "$DIR")"
else
  NAME="Firefox"; URL="about:debugging#/runtime/this-firefox"; PICK="$(native_path "$DIR/manifest.json")"
fi

EXE="$(find_browser "$BROWSER")"
echo
# 클립보드는 하나뿐이라 두 번에 나눠 쓴다: 먼저 설치 화면 주소, 그 화면이 열린 뒤에 붙여 넣을 경로.
# (Chrome 은 보안 때문에 바깥 프로그램이 chrome://extensions 를 직접 여는 것을 막고 빈 새 탭만 연다)
copy_to_clipboard "$URL" && COPIED_URL=1 || COPIED_URL=0
if [ -z "$EXE" ]; then
  echo "[1/3] $NAME 을(를) 찾지 못했습니다. $NAME 을(를) 직접 열어 주세요."
else
  open_in_browser "$EXE" "$URL"
  echo "[1/3] $NAME 을(를) 열었습니다."
fi
if [ "$COPIED_URL" = 1 ]; then
  echo "      확장 설치 화면이 안 보이면: $NAME 주소창을 누르고 Ctrl+V → Enter  (주소 $URL 을 복사해 두었습니다)"
else
  echo "      확장 설치 화면이 안 보이면: $NAME 주소창에 $URL 을 입력하고 Enter"
fi
read -r -p "      설치 화면이 보이면 이 창에서 Enter: " _ || true
echo

if copy_to_clipboard "$PICK"; then
  echo "[2/3] 아래 경로를 클립보드에 복사했습니다. 파일 선택 창에서 Ctrl+V 로 붙여 넣으면 됩니다."
else
  echo "[2/3] 아래 경로를 파일 선택 창에 붙여 넣으세요."
fi
echo "      $PICK"
echo
echo "[3/3] 남은 클릭:"
if [ "$BROWSER" = chrome ]; then
  echo "  ① 오른쪽 위 '개발자 모드' 스위치를 켭니다."
  echo "  ② 왼쪽 위 '압축해제된 확장 프로그램을 로드합니다' 를 누릅니다."
  echo "  ③ 폴더 선택 창 위쪽 주소 칸(또는 '폴더' 칸)에 Ctrl+V → Enter → '폴더 선택'."
  echo "  ④ 목록에 '디코딩·변환 복사' 가 보이면 끝입니다."
  echo
  echo "  ※ 이 폴더를 지우거나 옮기면 확장이 동작하지 않습니다."
else
  echo "  ① '임시 부가 기능 로드...' 버튼을 누릅니다."
  echo "  ② 파일 선택 창 아래 '파일 이름' 칸에 Ctrl+V → '열기'."
  echo "  ③ 목록에 '디코딩·변환 복사' 가 보이면 끝입니다."
  echo
  echo "  ※ Firefox 는 껐다 켜면 이 확장이 지워집니다. 다시 쓰려면 이 도우미를 다시 실행하세요."
fi
echo
echo "설치 후: 웹페이지에서 글자를 드래그 → 우클릭 → 디코딩·변환 복사 → 최근 디코딩 (모르면 디코딩 ▸ 자동으로 찾기)"
echo "자세한 설명: 같은 폴더의 설치_및_사용_가이드.md"
pause_and_exit 0
