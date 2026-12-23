# Installs or updates the Orbyn venue hub on the till PC (Windows 10/11, Windows PowerShell 5.1), beside the other
# till software. It never stops, changes or removes a program, printer or service it did not make itself.
# Safe to run again: the key, the settings and the orders that wait stay as they are.
#   install.cmd                 first time: nothing prints yet. Later: update, settings kept
#   install.cmd -Print on       this PC prints the guest QR and till orders (then untick the box on the handheld)
#   install.cmd -Print off      stop printing here
#   install.cmd -Port 8788      when another program already has the port
param(
  [int]$Port = 0,
  [ValidateSet('', 'on', 'off')][string]$Print = '',
  [string]$Cloud = 'https://roshinah.orbyn.co'
)
$ErrorActionPreference = 'Stop'

$App = Join-Path $env:ProgramFiles 'Orbyn'     # only administrators can change the program
$Store = Join-Path $env:ProgramData 'Orbyn'    # settings (with the key), waiting orders, log
$Node = Join-Path $App 'node.exe'
$ConfigFile = Join-Path $Store 'config.json'
$TaskName = 'Orbyn Hub'

# The settings the hub reads. What is already there wins, unless it was asked for now.
function New-HubConfig($Old, [string]$Key, [string]$Cloud, [int]$Port, [string]$Print, [string]$Folder) {
  $printers = @()
  if ($Print -eq 'on') {
    $printers = @(
      [ordered]@{ name = 'Food kitchen'; host = '192.168.100.64'; port = 9100; sections = @('rest') },
      [ordered]@{ name = 'Drinks'; host = '192.168.100.150'; port = 9100; sections = @('Drinks', 'Drinks: Traditional Cold', 'Drinks: Traditional Hot', 'Drinks: Fresh Juices') }
    )
  } elseif ($Print -eq '' -and $Old) { $printers = @($Old.printers) }
  if (-not $Port) { if ($Old) { $Port = [int]$Old.port } else { $Port = 8787 } }
  if ($Old) { $Key = $Old.key; $Cloud = $Old.cloud }
  [ordered]@{
    cloud = $Cloud; key = $Key; port = $Port; host = '127.0.0.1'; pollSeconds = 3; printWidth = 48
    dataDir = (Join-Path $Folder 'data'); logFile = (Join-Path $Folder 'data\hub.log'); printers = $printers
  }
}

# Only this hub's own node.exe, never another one on the PC.
function Stop-Hub {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Disable-ScheduledTask -TaskName $TaskName | Out-Null; Stop-ScheduledTask -TaskName $TaskName }
  Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Node } | ForEach-Object { Stop-Process -Id $_.Id -Force; $_.WaitForExit(5000) | Out-Null }
}

function Set-FolderRights([string]$Path, [string]$LocalService) {
  # Administrators and Windows: everything. LOCAL SERVICE (the hub): what is given. Everybody else: nothing.
  $acl = New-Object System.Security.AccessControl.DirectorySecurity
  $acl.SetSecurityDescriptorSddlForm("O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;$LocalService;;;LS)")
  Set-Acl -LiteralPath $Path -AclObject $acl
}

function New-Shortcut([string]$Name, [string]$Url) {
  $edge = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe').'(default)'
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) "$Name.lnk"))
  $s.TargetPath = $edge; $s.Arguments = "--app=$Url"; $s.Save()
}

function Install-Hub {
  $src = Split-Path -Parent $PSScriptRoot
  $srcNode = Join-Path $PSScriptRoot 'node.exe'
  if (-not (Test-Path -LiteralPath $srcNode)) { throw "node.exe is missing next to install.ps1. Use the complete Orbyn folder." }
  $sign = Get-AuthenticodeSignature -LiteralPath $srcNode
  if ($sign.Status -ne 'Valid' -or $sign.SignerCertificate.Subject -notmatch 'OpenJS Foundation') { throw 'node.exe is not the original from the Node.js makers. Nothing was installed.' }

  # Any user may make folders in ProgramData: settings that an administrator did not put there are not trusted.
  if (Test-Path -LiteralPath $Store) {
    $owner = (Get-Acl -LiteralPath $Store).GetOwner([Security.Principal.SecurityIdentifier]).Value
    if ($owner -ne 'S-1-5-32-544' -or (Get-Item -LiteralPath $Store -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "$Store was not made by this installer. Look at it first. Nothing was installed." }
  }
  $old = $null
  if (Test-Path -LiteralPath $ConfigFile) { $old = Get-Content -LiteralPath $ConfigFile -Raw | ConvertFrom-Json }
  $key = ''
  if (-not $old) {
    $secret = Read-Host 'Paste the hub key (Owner screen > Rules > Till settings > Venue hub)' -AsSecureString
    $key = (New-Object System.Net.NetworkCredential('', $secret)).Password.Trim()
    if ($key -notmatch '^hub_[A-Za-z0-9_-]+$') { throw 'That is not a hub key. It starts with hub_. Nothing was installed.' }
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    try { Invoke-WebRequest -UseBasicParsing -Uri "$Cloud/api/hub/board?only=kitchen" -Headers @{ authorization = "Bearer $key" } -TimeoutSec 20 | Out-Null }
    catch { throw "The key could not be checked with $Cloud. Is the internet on, and is the key right? Nothing was installed. ($($_.Exception.Message))" }
  }
  $cfg = New-HubConfig $old $key $Cloud $Port $Print $Store

  # Another program on the port: leave it alone and say so. Our own hub, about to be updated, does not count.
  $busy = Get-NetTCPConnection -State Listen -LocalPort $cfg.port -ErrorAction SilentlyContinue |
    ForEach-Object { Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue } | Where-Object { $_.Path -ne $Node } | Select-Object -First 1
  if ($busy) { throw "Port $($cfg.port) is used by '$($busy.ProcessName)'. It was left alone and nothing was changed. Run again with another port: install.cmd -Port 8788" }

  if (-not (Test-Path -LiteralPath $Store)) { New-Item -ItemType Directory -Path $Store | Out-Null }
  Set-FolderRights $Store '0x1200a9'      # the hub reads its settings
  $data = Join-Path $Store 'data'
  New-Item -ItemType Directory -Path $data -Force | Out-Null
  Set-FolderRights $data '0x1301bf'       # and writes only here

  # What the PC looked like before us, so any later problem with the other till software can be compared.
  $before = Join-Path $Store 'before-orbyn.txt'
  if (-not (Test-Path -LiteralPath $before)) {
    & {
      'PRINTERS'; Get-Printer -ErrorAction SilentlyContinue | Format-Table Name, DriverName, PortName -AutoSize
      'PORTS IN USE'; Get-NetTCPConnection -State Listen | Sort-Object LocalPort | Format-Table LocalAddress, LocalPort, @{ n = 'Program'; e = { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName } } -AutoSize
      'RUNNING SERVICES'; Get-Service | Where-Object Status -eq 'Running' | Format-Table Name, DisplayName -AutoSize
      'START-UP'; Get-CimInstance Win32_StartupCommand | Format-Table Name, Location -AutoSize
    } | Out-String -Width 200 | Set-Content -LiteralPath $before -Encoding utf8
  }

  Stop-Hub
  New-Item -ItemType Directory -Path $App -Force | Out-Null
  Copy-Item -LiteralPath $srcNode -Destination $Node -Force
  Copy-Item -LiteralPath (Join-Path $src 'hub.mjs') -Destination $App -Force
  Copy-Item -LiteralPath (Join-Path $src 'lib') -Destination $App -Recurse -Force
  # No byte-order mark: the hub's JSON reader refuses one.
  [IO.File]::WriteAllText($ConfigFile, ($cfg | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))

  # shortcut: after a crash the hub is back within a minute, not at once; use a real service if that is ever too slow.
  $again = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)
  $task = @{
    TaskName  = $TaskName
    Action    = New-ScheduledTaskAction -Execute $Node -Argument "hub.mjs `"$ConfigFile`"" -WorkingDirectory $App
    Trigger   = @((New-ScheduledTaskTrigger -AtStartup), $again)
    Principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount -RunLevel Limited
    Settings  = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  }
  Register-ScheduledTask @task -Description 'Orbyn: keeps the till working and printing with no internet.' -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName

  New-Shortcut 'Orbyn Till' "http://localhost:$($cfg.port)/staff/till"
  New-Shortcut 'Orbyn Till (internet)' "$($cfg.cloud)/staff/till"

  $status = $null
  foreach ($i in 1..30) {
    try { $status = Invoke-RestMethod -Uri "http://localhost:$($cfg.port)/hub/status" -TimeoutSec 3; if ($status.snapshotAt) { break } } catch { }
    Start-Sleep -Seconds 2
  }
  if (-not ($status -and $status.snapshotAt)) { throw "Installed, but the hub has not answered with a copy of the tables. Look in $data\hub.log" }
  ''
  "Orbyn is running on this PC. Open 'Orbyn Till' on the desktop."
  if (@($cfg.printers).Count) { "It prints on: $(@($cfg.printers | ForEach-Object { $_.name }) -join ', '). Now untick 'Also print guest and till orders' on the handheld." }
  else { 'It prints nothing yet. When you are ready: install.cmd -Print on' }
}

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $pass = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Port', $Port, '-Cloud', "`"$Cloud`"")
  if ($Print) { $pass += @('-Print', $Print) }
  Start-Process powershell.exe -Verb RunAs -ArgumentList $pass
  exit 0
}
$code = 0
try { Install-Hub } catch { Write-Host "`nNOT DONE: $($_.Exception.Message)" -ForegroundColor Red; $code = 1 }
Read-Host "`nPress Enter to close" | Out-Null
exit $code
