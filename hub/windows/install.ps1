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
  [string]$Cloud = 'https://roshinah.orbyn.co',
  # Filled in by itself before Windows asks for administrator rights: the cashier's selected printer.
  [string]$BillPrinter = ''
)
$ErrorActionPreference = 'Stop'

$App = Join-Path $env:ProgramFiles 'Orbyn'     # only administrators can change the program
$Store = Join-Path $env:ProgramData 'Orbyn'    # settings (with the key), waiting orders, log
$Node = Join-Path $App 'node.exe'
$ConfigFile = Join-Path $Store 'config.json'
$TaskName = 'Orbyn Hub'

# Signs what the handhelds hand in over the Wi-Fi. No letters that look alike: it is typed by hand.
function New-TillCode {
  $b = New-Object byte[] 10
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  -join ($b | ForEach-Object { 'abcdefghjkmnpqrstuvwxyz234567899'[$_ % 32] })
}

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
  $code = ''
  if ($Old) { $Key = $Old.key; $Cloud = $Old.cloud; $code = $Old.lanCode }
  if (-not $code) { $code = New-TillCode }
  [ordered]@{
    cloud = $Cloud; key = $Key; port = $Port; host = '0.0.0.0'; lanCode = $code; pollSeconds = 3; printWidth = 48
    dataDir = (Join-Path $Folder 'data'); logFile = (Join-Path $Folder 'data\hub.log'); printers = $printers
  }
}

# Straight to the Task Scheduler, not through the *-ScheduledTask commands: those go through Windows' WMI, and on
# the first real till a step after the key stopped with "The system cannot find the file specified" (23 December 2026).
function Get-TaskRoot { $s = New-Object -ComObject Schedule.Service; $s.Connect(); $s.GetFolder('\') }

function Get-HubTaskXml([string]$NodeExe, [string]$Config, [string]$Folder) {
  $x = { param($t) [Security.SecurityElement]::Escape($t) }
  # shortcut: after a crash the hub is back within a minute, not at once; use a real service if that is ever too slow.
  @"
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Orbyn: keeps the till working and printing with no internet.</Description></RegistrationInfo>
  <Triggers>
    <BootTrigger><Enabled>true</Enabled></BootTrigger>
    <TimeTrigger><Repetition><Interval>PT1M</Interval></Repetition><StartBoundary>$((Get-Date).ToString('yyyy-MM-ddTHH:mm:ss', [Globalization.CultureInfo]::InvariantCulture))</StartBoundary><Enabled>true</Enabled></TimeTrigger>
  </Triggers>
  <Principals><Principal id="Author"><UserId>S-1-5-19</UserId><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable><Enabled>true</Enabled><ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author"><Exec><Command>$(& $x $NodeExe)</Command><Arguments>$(& $x "hub.mjs `"$Config`"")</Arguments><WorkingDirectory>$(& $x $Folder)</WorkingDirectory></Exec></Actions>
</Task>
"@
}

# Only this hub's own node.exe, never another one on the PC.
function Stop-Hub {
  $t = try { (Get-TaskRoot).GetTask($TaskName) } catch { $null }
  if ($t) { $t.Enabled = $false; $t.Stop(0) }
  Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Node } | ForEach-Object { Stop-Process -Id $_.Id -Force; $_.WaitForExit(5000) | Out-Null }
}

function Set-FolderRights([string]$Path, [string]$LocalService) {
  # Administrators and Windows: everything. LOCAL SERVICE (the hub): what is given. Everybody else: nothing.
  $acl = New-Object System.Security.AccessControl.DirectorySecurity
  $acl.SetSecurityDescriptorSddlForm("O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;$LocalService;;;LS)")
  Set-Acl -LiteralPath $Path -AclObject $acl
}

# Windows' selected printer, unless its address is one of the two kitchens: a guest's bill must never come out there.
function Test-BillPrinter([string]$Address) { $Address -notin '192.168.100.64', '192.168.100.150' }

# Asked with the hub's own node.exe, as the hub will ask: Windows on an old till may not know the site's certificate.
function Test-HubKey([string]$NodeExe, [string]$Cloud, [string]$Key) {
  $env:ORBYN_KEY = $Key; $env:ORBYN_CLOUD = $Cloud
  try {
    & $NodeExe -e "fetch(process.env.ORBYN_CLOUD + '/api/hub/board?only=kitchen', { headers: { authorization: 'Bearer ' + process.env.ORBYN_KEY }, signal: AbortSignal.timeout(20000) }).then((r) => console.log(r.status), (e) => console.log(e.cause?.code || e.message))"
  } finally { Remove-Item Env:ORBYN_KEY, Env:ORBYN_CLOUD }
}

# Edge, or Chrome on a till that has no new Edge. Both take the same settings.
function Find-Browser {
  foreach ($b in 'msedge.exe', 'chrome.exe') { foreach ($hive in 'HKLM:', 'HKCU:') {
    $path = (Get-ItemProperty "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$b" -ErrorAction SilentlyContinue).'(default)'
    if ($path) { $path = $path.Trim('"'); if (Test-Path -LiteralPath $path) { return $path } }
  } }
}

function New-Shortcut([string]$Name, [string]$Url, [string]$More = '') {
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) "$Name.lnk"))
  $s.TargetPath = Find-Browser; $s.Arguments = "--app=$Url $More".Trim(); $s.Save()
}

function Install-Hub {
  $src = Split-Path -Parent $PSScriptRoot
  $srcNode = Join-Path $PSScriptRoot 'node.exe'
  if (-not (Test-Path -LiteralPath $srcNode)) { throw "node.exe is missing next to install.ps1. Use the complete Orbyn folder." }
  # The makers' own fingerprint (nodejs.org/dist/v24.19.0/SHASUMS256.txt, win-x64/node.exe). Not the Windows signature
  # check: a till without updates does not know Microsoft's 2020 root and refuses the real file.
  if ((Get-FileHash -LiteralPath $srcNode -Algorithm SHA256).Hash -ne '3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237') { throw 'node.exe is damaged or not the original from the Node.js makers. Nothing was installed.' }
  if (-not (Find-Browser)) { throw 'This PC has no Microsoft Edge or Google Chrome. Install one of them first. Nothing was installed.' }

  # Any user may make folders in ProgramData: settings that an administrator did not put there are not trusted.
  if (Test-Path -LiteralPath $Store) {
    $owner = (Get-Acl -LiteralPath $Store).GetOwner([Security.Principal.SecurityIdentifier]).Value
    if ($owner -ne 'S-1-5-32-544' -or (Get-Item -LiteralPath $Store -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "$Store was not made by this installer. Look at it first. Nothing was installed." }
  }
  $old = $null
  if (Test-Path -LiteralPath $ConfigFile) { $old = Get-Content -LiteralPath $ConfigFile -Raw | ConvertFrom-Json }
  $key = ''
  if (-not $old) {
    # Pasting into this window is hard on a touch till, so a key that was just copied is taken from the clipboard.
    $key = try { "$(Get-Clipboard)".Trim() } catch { '' }
    if ($key -match '^hub_[A-Za-z0-9_-]+$') { Write-Host 'Using the hub key you copied. Please wait...' }
    else {
      $secret = Read-Host 'Paste the hub key (Owner screen > Rules > Till settings > Venue hub)' -AsSecureString
      $key = (New-Object System.Net.NetworkCredential('', $secret)).Password.Trim()
    }
    if ($key -notmatch '^hub_[A-Za-z0-9_-]+$') { throw 'That is not a hub key. It starts with hub_. Nothing was installed.' }
    $answer = Test-HubKey $srcNode $Cloud $key
    if ($answer -eq '401') { throw 'The owner screen does not know this key. Add a hub there again and copy the new key. Nothing was installed.' }
    if ($answer -ne '200') { throw "The key could not be checked with $Cloud. Is the internet on, and are the date and time right? Nothing was installed. ($answer)" }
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
    # Only a note for later: a list Windows cannot give is left out.
    & {
      $ErrorActionPreference = 'SilentlyContinue'
      'PRINTERS'; Get-Printer -ErrorAction SilentlyContinue | Format-Table Name, DriverName, PortName -AutoSize
      'PORTS IN USE'; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Sort-Object LocalPort | Format-Table LocalAddress, LocalPort, @{ n = 'Program'; e = { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName } } -AutoSize
      'RUNNING SERVICES'; Get-Service -ErrorAction SilentlyContinue | Where-Object Status -eq 'Running' | Format-Table Name, DisplayName -AutoSize
      'START-UP'; Get-CimInstance Win32_StartupCommand -ErrorAction SilentlyContinue | Format-Table Name, Location -AutoSize
    } | Out-String -Width 200 | Set-Content -LiteralPath $before -Encoding utf8
  }

  Stop-Hub
  New-Item -ItemType Directory -Path $App -Force | Out-Null
  Copy-Item -LiteralPath $srcNode -Destination $Node -Force
  Copy-Item -LiteralPath (Join-Path $src 'hub.mjs') -Destination $App -Force
  Copy-Item -LiteralPath (Join-Path $src 'lib') -Destination $App -Recurse -Force
  # No byte-order mark: the hub's JSON reader refuses one.
  [IO.File]::WriteAllText($ConfigFile, ($cfg | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))

  # 6 = make it or replace it, 5 = a Windows account without a password (LOCAL SERVICE).
  $task = (Get-TaskRoot).RegisterTask($TaskName, (Get-HubTaskXml $Node $ConfigFile $App), 6, 'S-1-5-19', $null, 5)
  $task.Run($null) | Out-Null

  # The handhelds hand in orders over the venue's own network when the internet is down. Nothing else is open to it.
  Get-NetFirewallRule -Name $TaskName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  try { New-NetFirewallRule -Name $TaskName -DisplayName $TaskName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $cfg.port -Program $Node -RemoteAddress LocalSubnet | Out-Null }
  catch { Write-Host "Windows Firewall could not be set ($($_.Exception.Message)). Check on a handheld that the test says 'Till: connected'." -ForegroundColor Yellow }

  # A bill goes straight to the printer selected in Windows, with no window. The selection itself is never changed.
  # The till needs an Edge profile of its own for that: an Edge that is already open ignores the setting. No Microsoft
  # sign-in box over the till. %LOCALAPPDATA% is each Windows user's own folder, filled in when they open it.
  $bill = Get-Printer -Name $BillPrinter -ErrorAction SilentlyContinue
  $address = if ($bill) { (Get-PrinterPort -Name $bill.PortName -ErrorAction SilentlyContinue).PrinterHostAddress }
  $silent = $bill -and (Test-BillPrinter $address)
  $edge = "--user-data-dir=`"%LOCALAPPDATA%\Orbyn\till`" --no-first-run --disable-sync --disable-features=msImplicitSignin,msEdgeSyncConsent" + $(if ($silent) { ' --kiosk-printing' })
  New-Shortcut 'Orbyn Till' "http://localhost:$($cfg.port)/staff/till" $edge
  New-Shortcut 'Orbyn Till (internet)' "$($cfg.cloud)/staff/till" $edge

  $status = $null
  foreach ($i in 1..30) {
    try { $status = Invoke-RestMethod -Uri "http://localhost:$($cfg.port)/hub/status" -TimeoutSec 3; if ($status.snapshotAt) { break } } catch { }
    Start-Sleep -Seconds 2
  }
  if (-not ($status -and $status.snapshotAt)) { throw "Installed, but the hub has not answered with a copy of the tables. Look in $data\hub.log" }
  ''
  "Orbyn is running on this PC. Open 'Orbyn Till' on the desktop."
  if ($silent) { "Bills print straight on '$BillPrinter'. Print one to check it is the printer by the till." }
  elseif ($bill) { "STOP AND LOOK: the printer selected in Windows, '$BillPrinter', has a KITCHEN's address ($address). Bills will ask which printer to use until that is settled." }
  else { 'No printer is selected in Windows: bills will ask which printer to use.' }
  $ip = (Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress | Select-Object -First 1
  "On each handheld, open 'Orbyn printers' and type:  Till address  $($ip):$($cfg.port)   Till code  $($cfg.lanCode)"
  'Give this PC a fixed address in the router, or the handhelds lose it one day.'
  if (@($cfg.printers).Count) { "It prints on: $(@($cfg.printers | ForEach-Object { $_.name }) -join ', '). Now untick 'Also print guest and till orders' on the handheld." }
  else { 'It prints nothing yet. When you are ready: install.cmd -Print on' }
}

if (-not $BillPrinter) { $BillPrinter = (Get-CimInstance Win32_Printer -Filter 'Default=True' -ErrorAction SilentlyContinue).Name }
$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $pass = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Port', $Port, '-Cloud', "`"$Cloud`"")
  if ($BillPrinter) { $pass += @('-BillPrinter', "`"$BillPrinter`"") }
  if ($Print) { $pass += @('-Print', $Print) }
  Start-Process powershell.exe -Verb RunAs -ArgumentList $pass
  exit 0
}
$code = 0
try { Install-Hub } catch {
  Write-Host "`nNOT DONE: $($_.Exception.Message.Trim())" -ForegroundColor Red; $code = 1
  # Not one of our own messages: say which step it was.
  if ($_.FullyQualifiedErrorId -ne $_.Exception.Message) { Write-Host "Step: line $($_.InvocationInfo.ScriptLineNumber): $("$($_.InvocationInfo.Line)".Trim())" -ForegroundColor Red }
}
Read-Host "`nPress Enter to close" | Out-Null
exit $code
