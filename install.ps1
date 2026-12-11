# 디코딩·변환 복사 — Windows 설치 도우미 (크롬용_설치하기.bat / 파이어폭스용_설치하기.bat 이 실행합니다)
#
# 하는 일 (브라우저 보안 때문에 확장을 완전히 자동으로 설치할 수는 없습니다):
#   1) 확장 파일을 지워질 일 없는 곳으로 복사. 어디에 둘지 묻고, Enter 만 누르면 %LOCALAPPDATA% 아래.
#      (고른 곳 아래에 디코딩-변환복사-크롬 / -파이어폭스 폴더를 만든다. 고른 곳은 설치위치.txt 에 적어 두고 다음에 기본값으로 쓴다)
#      이때 manifest.json 에서 그 브라우저가 모르는 항목을 빼서, 확장 화면에 경고가 뜨지 않게 한다.
#   2) 그 경로를 클립보드에 복사
#   3) 브라우저의 확장 설치 화면을 열고, 남은 클릭을 안내
param([string]$Browser = '')

$ErrorActionPreference = 'Stop'
$src  = $PSScriptRoot
$files = @('manifest.json', 'background.js', 'codecs.js', 'content.js', 'options.html', 'options.js', '설치_및_사용_가이드.md')

function Exit-Pause([int]$code) {
    Write-Host ''
    Read-Host 'Enter 키를 누르면 창이 닫힙니다' | Out-Null
    exit $code
}

# ---------- 압축을 풀었는지 확인 ----------
$missing = $files | Where-Object { -not (Test-Path (Join-Path $src $_)) }
if ($missing) {
    Write-Host '설치할 파일을 찾지 못했습니다.' -ForegroundColor Red
    Write-Host '받은 zip 파일을 먼저 압축 풀기 하세요:'
    Write-Host '  zip 파일 우클릭 → [모두 압축 풀기] → [압축 풀기]'
    Write-Host '그다음, 풀린 폴더 안의 크롬용_설치하기.bat 또는 파이어폭스용_설치하기.bat 을 다시 더블클릭하세요.'
    Exit-Pause 1
}

# ---------- 브라우저 고르기 ----------
if (-not $Browser) {
    Write-Host '어느 브라우저에 설치할까요?'
    Write-Host '  1) Chrome (크롬)'
    Write-Host '  2) Firefox (파이어폭스)'
    $Browser = Read-Host '번호를 입력하고 Enter'
}
switch -Regex ($Browser.Trim()) {
    '^(1|chrome|크롬)$'              { $Browser = 'chrome' }
    '^(2|firefox|파이어폭스|파폭)$'  { $Browser = 'firefox' }
    default { Write-Host '1 또는 2 를 입력해 주세요.' -ForegroundColor Red; Exit-Pause 1 }
}

# ---------- 파일 복사 ----------
# 원본 manifest.json 은 Chrome·Firefox 항목을 모두 담고 있어서, 그대로 쓰면 Chrome 이
# "'background.scripts' requires manifest version of 2 or lower" 경고를 띄운다.
# 그래서 브라우저마다 다른 폴더에 복사하고, 그 브라우저가 모르는 항목을 뺀다.
$folder = if ($Browser -eq 'chrome') { '디코딩-변환복사-크롬' } else { '디코딩-변환복사-파이어폭스' }

# ---------- 설치 위치 고르기 ----------
$saved = Join-Path $src '설치위치.txt'
$defaultParent = $env:LOCALAPPDATA
if (Test-Path $saved) {
    $prev = (Get-Content -Raw -Encoding UTF8 $saved).Trim()
    if ($prev -and [System.IO.Path]::IsPathRooted($prev)) { $defaultParent = $prev }
}
Write-Host ''
Write-Host '확장 파일을 어느 폴더에 둘까요?'
Write-Host "  그냥 Enter 를 누르면: $defaultParent"
Write-Host '  다른 곳에 두려면 폴더 경로를 입력하세요. 예: D:\내 프로그램'
Write-Host "  (그 폴더 안에 $folder 폴더를 만듭니다. 설치한 뒤에는 이 폴더를 지우거나 옮기지 마세요)"
$answer = Read-Host '폴더 경로 또는 Enter'
if ($null -eq $answer) { $answer = '' }  # 입력이 끝난 경우 등 null 이 올 수 있다
$answer = "$answer".Trim().Trim('"')
$parent = if ($answer) { $answer } else { $defaultParent }
if (-not [System.IO.Path]::IsPathRooted($parent)) {
    Write-Host "전체 경로(예: D:\내 프로그램)로 입력해 주세요: $parent" -ForegroundColor Red
    Exit-Pause 1
}
$dest = Join-Path $parent $folder
try {
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    foreach ($f in $files) { Copy-Item -Force (Join-Path $src $f) (Join-Path $dest $f) }
    $m = Get-Content -Raw -Encoding UTF8 (Join-Path $src 'manifest.json') | ConvertFrom-Json
    if ($Browser -eq 'chrome') {
        $m.background.PSObject.Properties.Remove('scripts')        # Firefox 전용
        $m.PSObject.Properties.Remove('browser_specific_settings')  # Firefox 전용
    } else {
        $m.background.PSObject.Properties.Remove('service_worker') # Chrome 전용
        $m.PSObject.Properties.Remove('key')                       # Chrome 전용 (확장 ID 고정용 공개키)
    }
    [System.IO.File]::WriteAllText((Join-Path $dest 'manifest.json'), ($m | ConvertTo-Json -Depth 10), (New-Object System.Text.UTF8Encoding $false))
    # 다음에 다시 설치할 때(특히 Firefox 를 껐다 켠 뒤) 같은 곳을 기본값으로 쓰도록 적어 둔다
    try { [System.IO.File]::WriteAllText($saved, $parent, (New-Object System.Text.UTF8Encoding $false)) } catch { }
} catch {
    Write-Host "파일을 복사하지 못했습니다: $($_.Exception.Message)" -ForegroundColor Red
    Exit-Pause 1
}
Write-Host ''
Write-Host "[1/3] 확장 파일을 여기에 복사했습니다. 받은 폴더는 이제 지워도 됩니다."
Write-Host "      $dest"

# ---------- 브라우저 열기 ----------
if ($Browser -eq 'chrome') {
    $name = 'Chrome'; $url = 'chrome://extensions'; $pick = $dest
    $candidates = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
                    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
                    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe")
} else {
    $name = 'Firefox'; $url = 'about:debugging#/runtime/this-firefox'; $pick = Join-Path $dest 'manifest.json'
    $candidates = @("$env:ProgramFiles\Mozilla Firefox\firefox.exe",
                    "${env:ProgramFiles(x86)}\Mozilla Firefox\firefox.exe",
                    "$env:LOCALAPPDATA\Mozilla Firefox\firefox.exe",
                    "$env:LOCALAPPDATA\Microsoft\WindowsApps\firefox.exe")
}
$exe = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

# 클립보드는 하나뿐이라 두 번에 나눠 쓴다: 먼저 설치 화면 주소, 그 화면이 열린 뒤에 붙여 넣을 경로.
# (Chrome 은 보안 때문에 바깥 프로그램이 chrome://extensions 를 직접 여는 것을 막고 빈 새 탭만 연다)
Set-Clipboard -Value $url
if ($exe) {
    Start-Process -FilePath $exe -ArgumentList $url
    Write-Host "[2/3] $name 을(를) 열었습니다."
} else {
    Write-Host "[2/3] $name 을(를) 찾지 못했습니다. $name 을(를) 직접 열어 주세요." -ForegroundColor Yellow
}
Write-Host ''
Write-Host "      확장 설치 화면이 안 보이면: $name 주소창을 누르고 Ctrl+V → Enter" -ForegroundColor Cyan
Write-Host "      (설치 화면 주소 $url 을 복사해 두었습니다)"
Write-Host ''
Read-Host '      설치 화면이 보이면 이 검은 창을 한 번 누르고 Enter' | Out-Null
Set-Clipboard -Value $pick

# ---------- 남은 클릭 안내 ----------
Write-Host ''
Write-Host '[3/3] 이제 브라우저에서 아래처럼 클릭하세요.' -ForegroundColor Cyan
Write-Host '      (이번에는 붙여 넣을 경로를 복사해 두었습니다. Ctrl+V 만 누르면 됩니다.)'
if ($Browser -eq 'chrome') {
    Write-Host '  ① 오른쪽 위 [개발자 모드] 스위치를 켭니다.'
    Write-Host '  ② 왼쪽 위 [압축해제된 확장 프로그램을 로드합니다] 를 누릅니다.'
    Write-Host '  ③ 폴더 선택 창 맨 위 주소 칸을 누르고 Ctrl+V → Enter → [폴더 선택].'
    Write-Host '  ④ 목록에 [디코딩·변환 복사] 가 보이면 끝입니다.'
} else {
    Write-Host '  ① [임시 부가 기능 로드...] 버튼을 누릅니다.'
    Write-Host '  ② 파일 선택 창 아래 [파일 이름] 칸에 Ctrl+V → [열기].'
    Write-Host '  ③ 목록에 [디코딩·변환 복사] 가 보이면 끝입니다.'
    Write-Host ''
    Write-Host '  ※ Firefox 는 껐다 켜면 이 확장이 지워집니다. 그때는 파이어폭스용_설치하기.bat 을 다시 실행하세요.' -ForegroundColor Yellow
}
Write-Host ''
Write-Host '쓰는 법: 웹페이지에서 글자를 드래그 → 우클릭 → [디코딩·변환 복사] → 최근 디코딩 (모르면 디코딩 ▸ 자동으로 찾기)'
Exit-Pause 0
