# Takes the Orbyn venue hub off this PC: its start-up task, its firewall rule, its program folder and
# its two desktop shortcuts.
# The settings and any waiting orders stay in C:\ProgramData\Orbyn. Nothing else on the PC is touched.
$ErrorActionPreference = 'Stop'
$App = Join-Path $env:ProgramFiles 'Orbyn'
$Store = Join-Path $env:ProgramData 'Orbyn'
$Node = Join-Path $App 'node.exe'
$TaskName = 'Orbyn Hub'

function Uninstall-Hub {
  $port = 8787
  $config = Join-Path $Store 'config.json'
  if (Test-Path -LiteralPath $config) { $port = (Get-Content -LiteralPath $config -Raw | ConvertFrom-Json).port }
  $status = $null
  try { $status = Invoke-RestMethod -Uri "http://localhost:$port/hub/status" -TimeoutSec 5 } catch { }
  if ($status -and ($status.waiting -or $status.unprinted)) {
    Write-Host "$($status.waiting) steps have not reached the cloud and $($status.unprinted) tickets have not printed." -ForegroundColor Yellow
    if ((Read-Host 'Better: put the internet and printers back on and wait. Remove anyway? Type YES') -cne 'YES') { throw 'Nothing was removed.' }
  }
  $tasks = New-Object -ComObject Schedule.Service; $tasks.Connect(); $root = $tasks.GetFolder('\')
  $t = try { $root.GetTask($TaskName) } catch { $null }
  if ($t) { $t.Stop(0); $root.DeleteTask($TaskName, 0) }
  Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Node } | ForEach-Object { Stop-Process -Id $_.Id -Force; $_.WaitForExit(5000) | Out-Null }
  Get-NetFirewallRule -Name $TaskName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  foreach ($n in 'Orbyn Till', 'Orbyn Till (internet)') {
    $lnk = Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) "$n.lnk"
    if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force }
  }
  foreach ($n in 'node.exe', 'hub.mjs', 'lib') {
    $p = Join-Path $App $n
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force }
  }
  if ((Test-Path -LiteralPath $App) -and -not (Get-ChildItem -LiteralPath $App -Force)) { Remove-Item -LiteralPath $App -Force }
  "Removed. The settings and waiting orders are still in $Store."
}

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  exit 0
}
$code = 0
try { Uninstall-Hub } catch { Write-Host "`nNOT DONE: $($_.Exception.Message)" -ForegroundColor Red; $code = 1 }
Read-Host "`nPress Enter to close" | Out-Null
exit $code
