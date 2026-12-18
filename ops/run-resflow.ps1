# ════════════════════════════════════════════════════════════════
#  ResFlow — เปิดระบบทั้งชุดบนเครื่องเซิร์ฟเวอร์ และ "ลองซ้ำจนกว่าจะติด"
#  (เรียกเองตอน login ผ่าน Task Scheduler "ResFlow" ที่ ops/tools/install-autostart.js ตั้งไว้ · สั่งเองก็ได้)
#
#  ลำดับ: Docker Desktop → ฐานข้อมูล → API (8080) → จอ → ตัวอ่านสลิป (5102)
#  - ขั้นไหนไม่ติด รอแล้วลองใหม่ (10 → 20 → … สูงสุด 60 วิ) ไม่เลิกจนกว่าจะติด
#  - Docker ค้างเกิน 3 นาที → ปิด Docker Desktop แล้วเปิดใหม่
#  - API เปิดแล้วตาย (พอร์ตไม่ขึ้น) → นับเป็นไม่ติด ลองใหม่
#  - ตัวอ่านสลิปลองแค่ 5 ครั้ง (ไม่มีก็ขายได้ ไม่ควรวนค้างทั้งวัน)
#
#  ตัวไหนเปิดอยู่แล้วข้ามไป · เปิดสคริปต์ซ้อนกันไม่ได้ (ตัวที่สองจะออกทันที)
#  log: logs\start.log · logs\api.log (รอบก่อนหน้าอยู่ใน *.prev.log)
# ════════════════════════════════════════════════════════════════
$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$Logs = Join-Path $Root 'logs'
New-Item -ItemType Directory -Force $Logs | Out-Null
function Log($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m" | Add-Content -Encoding utf8 (Join-Path $Logs 'start.log') }
# .NET ตรง ๆ ไม่ใช้ Get-NetTCPConnection — บางเครื่อง PowerShell ล่มตอนโหลดโมดูลเครือข่าย สคริปต์ตายทั้งตัว
function PortBusy($p) { [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object { $_.Port -eq $p }) }

# กันเปิดซ้อน — ตอน login ทางลัด Startup กับคนกดเองอาจชนกัน
$mutex = New-Object System.Threading.Mutex($false, 'ResFlowStartup')
if (-not $mutex.WaitOne(0)) { Log 'มีสคริปต์เปิดระบบทำงานอยู่แล้ว — ออก'; exit 0 }

# รอจนเงื่อนไขเป็นจริง ไม่เกิน $sec วินาที
function WaitFor([scriptblock]$cond, [int]$sec) {
    $deadline = (Get-Date).AddSeconds($sec)
    do { if (& $cond) { return $true }; Start-Sleep -Seconds 2 } while ((Get-Date) -lt $deadline)
    return [bool](& $cond)
}

# ทำ $step ซ้ำจนสำเร็จ · $max = 0 คือไม่จำกัดครั้ง
function Retry([string]$name, [scriptblock]$step, [int]$max = 0) {
    $n = 0
    while ($true) {
        $n++
        if (& $step $n) { Log ("$name พร้อม" + $(if ($n -gt 1) { " (ครั้งที่ $n)" })); return $true }
        if ($max -and $n -ge $max) { Log "!! $name ไม่ติดหลังลอง $n ครั้ง — เลิกลอง"; return $false }
        $wait = [Math]::Min(10 * $n, 60)
        Log "!! $name ยังไม่ติด (ครั้งที่ $n) — ลองใหม่ใน $wait วิ"
        Start-Sleep -Seconds $wait
    }
}

# เปิดโปรแกรมแบบซ่อนหน้าต่าง ส่ง output ลง log (เก็บรอบก่อนไว้เป็น .prev.log)
function StartHidden([string]$exe, [string[]]$argv, [string]$dir, [string]$logName) {
    $out = Join-Path $Logs "$logName.log"
    $err = Join-Path $Logs "$logName.err.log"
    foreach ($f in $out, $err) {
        if (Test-Path $f) { Move-Item $f ($f -replace '\.log$', '.prev.log') -Force -ErrorAction SilentlyContinue }
    }
    Start-Process $exe -ArgumentList $argv -WorkingDirectory $dir -WindowStyle Hidden `
        -RedirectStandardOutput $out -RedirectStandardError $err
}

function LastLines([string]$logName) {
    $f = Join-Path $Logs "$logName.err.log"
    if (Test-Path $f) { (Get-Content $f -Tail 3 -Encoding utf8 | Where-Object { $_ }) -join ' · ' }
}

Log '── เริ่มเปิดระบบ ──'

# ── 1. Docker Desktop ────────────────────────────────────────────
function DockerUp { docker info *> $null; return ($LASTEXITCODE -eq 0) }

# ไม่ให้หน้าต่าง Docker Desktop เด้งขึ้นทุกครั้งที่เปิด — ตรงกับติ๊ก
# Settings › General › "Open Docker Dashboard when Docker Desktop starts" ออก
# รุ่นใหม่เก็บใน settings-store.json (OpenUIOnStartupDisabled) รุ่นเก่า settings.json (openUIOnStartupDisabled)
# แก้เป็นข้อความตรง ๆ ไม่ผ่าน ConvertTo-Json (PS 5.1 จัดรูป JSON ใหม่จนเพี้ยน) · เขียน UTF-8 ไม่มี BOM — Docker อ่าน BOM ไม่ได้
# Docker อ่านค่าตอนเปิด — ถ้า Docker เปิดเองตอน login มาก่อนแล้ว ค่าจะมีผลรอบเปิดเครื่องถัดไป
function DockerQuiet {
    foreach ($f in "$env:APPDATA\Docker\settings-store.json", "$env:APPDATA\Docker\settings.json") {
        if (-not (Test-Path $f)) { continue }
        try {
            $key = if ($f -like '*settings-store.json') { 'OpenUIOnStartupDisabled' } else { 'openUIOnStartupDisabled' }
            $txt = [IO.File]::ReadAllText($f)
            if ($txt -match "`"$key`"\s*:\s*true") { continue }
            if ($txt -match "`"$key`"\s*:\s*false") {
                $new = $txt -replace "(`"$key`"\s*:\s*)false", '${1}true'
            } elseif ($txt -match '^\s*\{\s*\}\s*$') {
                $new = "{ `"$key`": true }"
            } else {
                $new = $txt -replace '^\s*\{', "{`n  `"$key`": true,"
            }
            [IO.File]::WriteAllText($f, $new, (New-Object System.Text.UTF8Encoding $false))
            Log "ปิดหน้าต่าง Docker ตอนเปิด ($key)"
        } catch { Log "!! ตั้งให้ Docker ไม่โชว์หน้าต่างไม่ได้: $($_.Exception.Message)" }
    }
}
DockerQuiet                 # เรียกทุกครั้ง — Docker อาจเปิดเองตอน login ก่อนสคริปต์นี้ (ค่าตั้ง AutoStart)
Retry 'Docker' {
    param($n)
    if (DockerUp) { return $true }
    $exe = @(
        "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe",
        "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $exe) { Log '!! ไม่พบ Docker Desktop ในเครื่อง'; return $false }
    $running = Get-Process 'Docker Desktop' -ErrorAction SilentlyContinue
    if ($running -and $n -gt 1) {
        # เปิดอยู่แต่ไม่พร้อมมาแล้วรอบหนึ่ง = ค้าง → ปิดแล้วเปิดใหม่
        Log 'Docker Desktop ค้าง — ปิดแล้วเปิดใหม่'
        $running | Stop-Process -Force
        Start-Sleep -Seconds 5
        $running = $null
    }
    if (-not $running) { Log "เปิด Docker Desktop: $exe"; Start-Process $exe -WindowStyle Minimized }
    WaitFor { DockerUp } 180
} | Out-Null

# ── 2. ฐานข้อมูล ───────────────────────────────────────────────────
function DbReady { docker exec resflow-db pg_isready -U resflow -d resflow *> $null; return ($LASTEXITCODE -eq 0) }
Retry 'ฐานข้อมูล' {
    if (DbReady) { return $true }
    Push-Location $Root
    # ผ่าน cmd — PowerShell 5.1 แปลง stderr ของ docker เป็น error record อ่านใน log ไม่ออก
    $out = cmd /c "docker compose up -d db 2>&1"
    Pop-Location
    Log ("docker compose: " + (($out | Where-Object { $_ }) -join ' · '))
    WaitFor { DbReady } 60
} | Out-Null

# เครื่องนี้ทำหน้าที่อะไร — กติกาเดียวกับ ops\tools\role.js
function EnvValue([string]$key) {
    $file = Join-Path $Root '.env'
    if (-not (Test-Path $file)) { return '' }
    $m = Select-String -Path $file -Pattern "^\s*$key\s*=\s*([\w-]+)" | Select-Object -First 1
    if ($m) { $m.Matches[0].Groups[1].Value.ToLower() } else { '' }
}
$role = EnvValue 'RF_ROLE'
if (@('branch', 'both', 'hq') -notcontains $role) {
    $role = if (Test-Path (Join-Path $Root 'hq\node_modules')) { 'both' } else { 'branch' }
}

# ── 3. API (พอร์ต 8080) ────────────────────────────────────────────
if ($role -ne 'hq') { Retry 'API' {
    if (PortBusy 8080) { return $true }
    $node = (Get-Command node -ErrorAction SilentlyContinue).Source
    if (-not $node) { Log '!! ไม่พบ node ในเครื่อง'; return $false }
    # node ตรง ไม่ใช่ --watch (ร้านจริงไม่ต้องรีโหลดเมื่อแก้ไฟล์)
    StartHidden $node @('src\server.js') (Join-Path $Root 'api') 'api'
    if (WaitFor { PortBusy 8080 } 45) { return $true }
    Log "!! API ไม่ขึ้น: $(LastLines 'api')"
    return $false
} | Out-Null }

# ── 3a. ส่วนกลาง (HQ) — ลองแค่ 5 ครั้งเมื่อมีหน้าร้านอยู่ด้วย ไม่ให้ไปหน่วงจอ/ตัวอ่านสลิป ──
if ($role -ne 'branch') {
    $hqPort = EnvValue 'HQ_PORT'
    if (-not $hqPort) { $hqPort = 8090 }
    Retry 'HQ' {
        if (PortBusy $hqPort) { return $true }
        $node = (Get-Command node -ErrorAction SilentlyContinue).Source
        if (-not $node) { Log '!! ไม่พบ node ในเครื่อง'; return $false }
        StartHidden $node @('src\server.js') (Join-Path $Root 'hq') 'hq'
        if (WaitFor { PortBusy $hqPort } 45) { return $true }
        Log "!! HQ ไม่ขึ้น: $(LastLines 'hq')"
        return $false
    } $(if ($role -eq 'both') { 5 } else { 0 }) | Out-Null
}
if ($role -eq 'hq') { Log '── เปิดระบบเสร็จ ──'; $mutex.ReleaseMutex(); exit 0 }

# ── 3b. เปิดจอบนเครื่องนี้ (แคชเชียร์ · คีออสก์ …) ─────────────────────
# รายชื่อจอมาจาก "screen-edge.bat <จอ> autostart" → ResFlowScreen\autostart.txt
# เปิดก่อนตัวอ่านสลิป (โหลดโมเดลนาน) · จอที่เปิดอยู่แล้วข้าม กันเปิดซ้อนตอนสั่งเปิดระบบซ้ำจากเมนู
$autoFile = Join-Path $env:LOCALAPPDATA 'ResFlowScreen\autostart.txt'
function ApiHealthy { try { (Invoke-WebRequest 'http://localhost:8080/api/health' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { $false } }
if ((Test-Path $autoFile) -and (WaitFor { ApiHealthy } 90)) {
    # คีออสก์/แคชเชียร์เปิดใน Chrome (โปรไฟล์ ResFlowChrome-<จอ>) จออื่นใน Edge (ResFlow-<จอ>)
    $edgeCmds = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" -ErrorAction SilentlyContinue | ForEach-Object { $_.CommandLine })
    foreach ($role in (Get-Content $autoFile | ForEach-Object { $_.Trim() } | Where-Object { $_ })) {
        if ($edgeCmds | Where-Object { $_ -like "*ResFlow-$role*" -or $_ -like "*ResFlowChrome-$role*" }) { Log "จอ $role เปิดอยู่แล้ว — ข้าม"; continue }
        Log "เปิดจอ $role"
        Start-Process cmd -ArgumentList "/c `"`"$PSScriptRoot\screen-edge.bat`" $role`"" -WindowStyle Hidden
        Start-Sleep -Seconds 3
    }
} elseif (Test-Path $autoFile) { Log '!! API ไม่ตอบ /api/health — ไม่ได้เปิดจอ' }

# ── 4. ตัวอ่านสลิป (พอร์ต 5102) — มีเฉพาะเครื่องที่รัน ocr-svc\setup.bat แล้ว ───
# ตัวรัน: openvino (.venv-ov — เร็วกว่า ~3 เท่า) ถ้าติดตั้งไว้ ไม่งั้น paddle (.venv)
# บังคับใช้ตัวเดิม: ใส่ RF_OCR_ENGINE=paddle ใน .env · openvino เปิดไม่ขึ้น 2 ครั้ง → สลับเป็น paddle เอง
$pyPd = Join-Path $Root 'ocr-svc\.venv\Scripts\python.exe'
$pyOv = Join-Path $Root 'ocr-svc\.venv-ov\Scripts\python.exe'
$ocrEngine = 'auto'
$envFile = Join-Path $Root '.env'
if (Test-Path $envFile) {
    $m = Select-String -Path $envFile -Pattern '^\s*RF_OCR_ENGINE\s*=\s*(\w+)' | Select-Object -First 1
    if ($m) { $ocrEngine = $m.Matches[0].Groups[1].Value.ToLower() }
}
if (-not (Test-Path $pyPd) -and -not (Test-Path $pyOv)) {
    Log 'ยังไม่ได้ติดตั้งตัวอ่านสลิป (ocr-svc\setup.bat) — ใช้ตัวอ่านในตัว API'
} else {
    $env:PYTHONIOENCODING = 'utf-8'
    Retry 'ตัวอ่านสลิป' {
        param($n)
        if (PortBusy 5102) { return $true }
        $useOv = ($ocrEngine -ne 'paddle') -and (Test-Path $pyOv) -and ($n -le 2 -or -not (Test-Path $pyPd))
        $env:RF_OCR_ENGINE = $(if ($useOv) { 'openvino' } else { 'paddle' })
        Log "ตัวอ่านสลิป: $($env:RF_OCR_ENGINE)"
        StartHidden $(if ($useOv) { $pyOv } else { $pyPd }) @('server.py') (Join-Path $Root 'ocr-svc') 'ocr'
        # โหลดโมเดลครั้งแรกช้า
        if (WaitFor { PortBusy 5102 } 120) { return $true }
        Log "!! ตัวอ่านสลิปไม่ขึ้น: $(LastLines 'ocr')"
        return $false
    } 5 | Out-Null
}

Log '── เปิดระบบเสร็จ ──'
$mutex.ReleaseMutex()
