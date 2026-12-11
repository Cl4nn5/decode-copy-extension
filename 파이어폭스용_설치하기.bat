@echo off
chcp 65001 >nul
rem 디코딩·변환 복사 설치 도우미 (firefox 용): 같은 폴더의 install.ps1 을 실행합니다.
if not exist "%~dp0install.ps1" (
  echo.
  echo  [!] 압축을 먼저 풀어 주세요.
  echo      받은 zip 파일 우클릭 - [모두 압축 풀기] - [압축 풀기]
  echo      그다음 풀린 폴더 안의 파이어폭스용_설치하기.bat 을 다시 더블클릭하세요.
  echo.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" firefox
