# ════════════════════════════════════════════════════════════════
#  ResFlow — ตั้งให้ระบบเปิดเองทุกครั้งที่ login เข้า Windows (ทำครั้งเดียว)
#
#  ลงทะเบียน Task Scheduler ชื่อ "ResFlow" (เมื่อ login + หน่วง 30 วิ) → เรียก run-resflow.ps1
#  ถอนการตั้งค่า: .\install-autostart.ps1 -Remove
#
#  ทำไมไม่ใช้ทางลัดในโฟลเดอร์ Startup แบบเดิม: แอนตี้ไวรัสลบทางลัดที่เปิด PowerShell ซ่อนหน้าต่างทิ้งเงียบ ๆ
#  ทำไมเรียกผ่าน cmd: บนเครื่องร้าน PowerShell ที่ Task Scheduler เปิดตรง ๆ ค้างนิ่งไม่ทำงาน แต่ผ่าน cmd ได้
#
#  ⚠️ ต้องให้ Windows login เองตอนเปิดเครื่อง (Docker Desktop ทำงานเฉพาะตอนมีผู้ใช้ login)
#     ตั้งได้ด้วยคำสั่ง netplwiz → เอาติ๊ก "Users must enter a user name and password" ออก
# ════════════════════════════════════════════════════════════════
param([switch]$Remove)

$TaskName = 'ResFlow'
# ทางลัดของวิธีเดิม — ลบทิ้งทั้งตอนติดตั้งและถอน กันเปิดซ้อน
$oldLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'ResFlow.lnk'
Remove-Item $oldLnk -Force -ErrorAction SilentlyContinue

if ($Remove) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Output "ถอนการเปิดอัตโนมัติแล้ว"
    exit 0
}

$script = Join-Path $PSScriptRoot 'run-resflow.ps1'
$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -WorkingDirectory $PSScriptRoot `
    -Argument "/c powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$trigger.Delay = 'PT30S'   # ให้ Windows เข้าหน้าจอให้เสร็จก่อน
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
# ไม่จำกัดเวลา — สคริปต์อาจวนรอ Docker นานถ้าเครื่องเพิ่งอัปเดต
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal `
    -Settings $settings -Description 'ResFlow — เปิด Docker ฐานข้อมูล API (ลองซ้ำจนติด)' `
    -Force -ErrorAction Stop | Out-Null
Write-Output "ตั้งแล้ว: Task Scheduler → $TaskName (ทำงานทุกครั้งที่ $user login)"
