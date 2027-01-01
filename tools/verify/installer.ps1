# DIST-001 の自動検証。新規・上書き・削除・入れ直しで、記録が残るかを見る。
#   powershell -File tools/verify/installer.ps1
# 本物の置き場所を使うので、すでに入っている PC では何もせずに終わる。
$ErrorActionPreference = 'Stop'
$setup = (Get-ChildItem "$PSScriptRoot/../../desktop/target/release/bundle/nsis/*-setup.exe" | Sort-Object LastWriteTime | Select-Object -Last 1).FullName
$app = "$env:LOCALAPPDATA\Shadow Trainer"
$data = "$env:LOCALAPPDATA\app.shadowtrainer.desktop"
if ((Test-Path $app) -or (Test-Path $data)) { Write-Output 'すでに入っているので、確かめない'; exit 2 }
$script:failed = 0
function Assert-That([string]$name, [bool]$ok) {
  if ($ok) { Write-Output "合格 $name" } else { Write-Output "不合格 $name"; $script:failed++ }
}
function Install-App { Start-Process $setup -ArgumentList '/S' -Wait }
function Uninstall-App {
  Start-Process "$app\uninstall.exe" -ArgumentList '/S' -Wait
  # 削除の本体は、写しから動いて後で終わる
  for ($i = 0; $i -lt 60 -and (Test-Path "$app\shadow-trainer.exe"); $i++) { Start-Sleep -Milliseconds 250 }
}
function Start-Briefly {
  $env:SHADOW_TRAINER_ASIDE = '1'
  $p = Start-Process "$app\shadow-trainer.exe" -PassThru
  Start-Sleep -Seconds 4
  $alive = -not $p.HasExited
  if ($alive) { [void]$p.CloseMainWindow(); if (-not $p.WaitForExit(6000)) { Stop-Process -Id $p.Id -Force } }
  $alive
}
$note = '{"verify":"1"}'
function Test-Kept { (Test-Path "$data\settings.json") -and ((Get-Content "$data\settings.json" -Raw) -match '"verify"') }
try {
  Install-App
  Assert-That '管理者の権限なしで入り、開ける' (Start-Briefly)
  $version = & "$app\ffmpeg\ffmpeg.exe" -version | Select-Object -First 1
  Assert-That "映像の変換のプログラムとライセンスが入り、動く（$version）" (($version -like 'ffmpeg version*') -and (Test-Path "$app\ffmpeg\LGPL-3.0.txt") -and (Test-Path "$app\ffmpeg\FFmpeg-NOTICE.txt"))
  [IO.File]::WriteAllText("$data\settings.json", $note)
  Install-App
  Assert-That '上書きしても記録が残り、開ける' ((Start-Briefly) -and (Test-Kept))
  Uninstall-App
  Assert-That '消すと、アプリだけがなくなる' (-not (Test-Path "$app\shadow-trainer.exe") -and -not (Test-Path "$app\ffmpeg\ffmpeg.exe") -and (Test-Kept))
  Install-App
  Assert-That '入れ直すと、前の記録で開ける' ((Start-Briefly) -and (Test-Kept))
  Uninstall-App
} finally {
  # ここで作ったものだけを片付ける
  Start-Sleep -Seconds 1
  foreach ($folder in $app, $data) { if (Test-Path $folder) { Remove-Item -Recurse -Force $folder -ErrorAction SilentlyContinue } }
}
exit $script:failed
