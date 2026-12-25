# Cài tự động chương trình đọc Zalo của Tiệm Xôi Mềm trên Windows.
# Mở PowerShell rồi dán:
#   irm https://raw.githubusercontent.com/memngon-rgb/quan-ly-doanh-nghiep/claude/tender-sagan-kjqkbj/zalo-worker/cai-dat-windows.ps1 | iex
# Chạy lại nhiều lần vẫn an toàn (cập nhật bản mới, giữ khoá và phiên Zalo đã lưu).
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$ProgressPreference = 'SilentlyContinue'
$Repo = 'https://github.com/memngon-rgb/quan-ly-doanh-nghiep/archive/refs/heads/claude/tender-sagan-kjqkbj.zip'
$Dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'mem\zalo-worker'
$SupabaseUrl = 'https://cvzbpqhncnygmdndliks.supabase.co'

function Step($n, $t) { Write-Host "`n[$n/6] $t" -ForegroundColor Green }
function RefreshPath {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ";$env:APPDATA\npm"
}

try {
  Step 1 'Kiểm tra Node.js'
  RefreshPath
  $node = Get-Command node -ErrorAction SilentlyContinue
  $ok = $false
  if ($node) { $v = (& node -v) -replace '^v', ''; $p = $v.Split('.'); $ok = ([int]$p[0] -gt 20) -or ([int]$p[0] -eq 20 -and [int]$p[1] -ge 6) }
  if (-not $ok) {
    Write-Host 'Chưa có Node.js 20.6+, đang cài (có thể hiện hộp hỏi quyền, bấm Yes)...'
    winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
    RefreshPath
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Cài Node.js chưa xong. Tắt PowerShell, mở lại rồi dán lệnh lần nữa.' }
  }
  Write-Host ('Node.js ' + (& node -v))

  Step 2 'Tải chương trình mới nhất'
  $tmp = Join-Path $env:TEMP ('mem-' + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  Invoke-WebRequest $Repo -OutFile "$tmp\src.zip" -UseBasicParsing
  Expand-Archive "$tmp\src.zip" -DestinationPath $tmp -Force
  $src = Get-ChildItem $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'zalo-worker') } | Select-Object -First 1
  New-Item -ItemType Directory -Path $Dir -Force | Out-Null
  # chép đè code, giữ .env / session.json / node_modules
  Copy-Item (Join-Path $src.FullName 'zalo-worker\*') $Dir -Recurse -Force
  Remove-Item $tmp -Recurse -Force
  Set-Location $Dir
  Write-Host "Đặt tại $Dir"

  Step 3 'Cài thư viện'
  & npm.cmd install --omit=dev --no-audit --no-fund | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'npm install lỗi' }

  Step 4 'Khoá Supabase'
  $envFile = Join-Path $Dir '.env'
  $hasKey = (Test-Path $envFile) -and ((Get-Content $envFile -Raw) -match 'SUPABASE_SERVICE_ROLE_KEY=(eyJ\S{20,}|sb_secret_\S{10,})')
  if (-not $hasKey) {
    Write-Host 'Mở Supabase -> Project Settings -> API Keys -> mục Secret keys -> bấm nút Copy cạnh sb_secret_...'
    Start-Process 'https://supabase.com/dashboard/project/cvzbpqhncnygmdndliks/settings/api-keys'
    do {
      $sec = Read-Host 'Dán khoá sb_secret_ vào đây (chuột phải để dán, chữ sẽ không hiện) rồi Enter' -AsSecureString
      $key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
      if ($key -notmatch '^(eyJ\S{20,}|sb_secret_\S{10,})$') { Write-Host 'Khoá không đúng (phải bắt đầu bằng sb_secret_ hoặc eyJ). Thử lại.' -ForegroundColor Yellow }
    } until ($key -match '^(eyJ\S{20,}|sb_secret_\S{10,})$')
    Set-Content -Path $envFile -Encoding ascii -Value "SUPABASE_URL=$SupabaseUrl`nSUPABASE_SERVICE_ROLE_KEY=$key`nHISTORY_PAGES=6`nHISTORY_DAYS=7"
    Write-Host 'Đã lưu khoá vào .env trên máy này.'
  } else { Write-Host 'Đã có khoá, giữ nguyên.' }

  Step 5 'Cho chạy 24/7 và tự bật khi mở máy'
  & npm.cmd install -g pm2 pm2-windows-startup --no-audit --no-fund | Out-Host
  RefreshPath
  try { & pm2.cmd delete mem-zalo *> $null } catch {}
  & pm2.cmd start (Join-Path $Dir 'src\index.js') --name mem-zalo --cwd $Dir --node-args="--env-file=.env" | Out-Host
  & pm2.cmd save | Out-Host
  & pm2-startup.cmd install | Out-Host

  Step 6 'Đăng nhập Zalo'
  Start-Sleep -Seconds 12
  Write-Host 'Mở trang web để quét mã QR bằng Zalo trên điện thoại...'
  Start-Process 'https://mem-workspace.vercel.app/#/marketing/cskh'
  if (Test-Path (Join-Path $Dir 'qr.png')) { Start-Process (Join-Path $Dir 'qr.png') }
  & pm2.cmd logs mem-zalo --lines 15 --nostream | Out-Host
  Write-Host "`nXONG. Quét QR trên web (hoặc ảnh qr.png vừa mở). Có thể đóng cửa sổ này, chương trình vẫn chạy." -ForegroundColor Green
} catch {
  Write-Host "`nLỖI: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'Chụp màn hình cửa sổ này gửi cho Claude.'
}
