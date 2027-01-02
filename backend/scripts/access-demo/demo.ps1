param([ValidateSet('Init','Database','StopDatabase','Backend','Worker','Web','Mobile','Check','Evidence','Keypad','Copy','Verify','Group','Browser','Inspect','Exercise','CancelGroup','StopApps','StopWorker')][string]$Action='Check',
 [ValidateSet('owner','paid','unpaid','unrelated')][string]$Account='owner',[switch]$Mock,[switch]$Child,
 [ValidateSet('LeadingZero','Revoke','ShortSession','Preparing','Active','Revoked')][string]$Acceptance)
$ErrorActionPreference='Stop'
# Keep environment filtering, location and exit scoped to a new PowerShell process
# even when a developer invokes this script with the call operator.
if (!$Child) {
  $launch=@('-NoProfile','-File',$PSCommandPath,$Action,'-Account',$Account,'-Child')
  if($Mock){$launch+='-Mock'}
  if($Acceptance){$launch+='-Acceptance',$Acceptance}
  & powershell.exe @launch
  if ($LASTEXITCODE -ne 0) {throw 'The isolated demo command failed.'}
  return
}
if ($env:NODE_ENV -eq 'production') { throw 'Production is forbidden' }
$homeDir=Join-Path $env:LOCALAPPDATA 'FitPod\access-097'
$bundle=Join-Path $homeDir 'synthetic.clixml'
$bin='C:\Program Files\PostgreSQL\18\bin'
$backend=(Resolve-Path "$PSScriptRoot\..\..").Path
$env:NODE_ENV='test'
$env:FITPOD_ACCESS_MOCK_ENABLED=if($Mock){'true'}else{'false'}
$env:EXPO_NO_DOTENV='1'
$env:EXPO_OFFLINE='1'
Get-ChildItem Env: | Where-Object Name -match '^(PG|DATABASE|TEST_DATABASE|PAYHERE|GOOGLE|JWT|ACCESS_PASSCODE|EXPO_PUBLIC_|FITPOD_(?!ACCESS_MOCK_ENABLED|LOCAL_PAUSE_JOBS))' | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name,$null,'Process') }
function New-DemoSecret {
  $b=New-Object byte[] 32
  $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($b)
  $rng.Dispose()
  return [BitConverter]::ToString($b).Replace('-','').ToLowerInvariant()
}
if ($Action -eq 'Init' -and !(Test-Path -LiteralPath $homeDir)) {
  $dir=New-Item -ItemType Directory -Path $homeDir
  $acl=Get-Acl $dir.FullName
  $acl.SetAccessRuleProtection($true,$false)
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  Set-Acl $dir.FullName $acl
  $values=@{}
  foreach($key in 'owner','paid','unpaid','unrelated','shared','booking','worker','jwt','cipher','store','marker','setup'){
    $values[$key]=ConvertTo-SecureString (New-DemoSecret) -AsPlainText -Force
  }
  $values | Export-Clixml -LiteralPath $bundle -NoClobber
}
if (!(Test-Path $bundle) -or ((Get-Item $homeDir).Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Private local setup required'}
$values=Import-Clixml -LiteralPath $bundle
function Get-DemoValue($key) { ([Net.NetworkCredential]::new('fixture',$values[$key])).Password }
Set-Location $homeDir
if($Action -in 'Worker','StopWorker','StopApps','Exercise','Keypad'){
  $listener=Get-NetTCPConnection -LocalPort 5298 -State Listen -ErrorAction SilentlyContinue |
    Where-Object LocalAddress -in '127.0.0.1','0.0.0.0','::'
  foreach($item in $listener){
    $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$($item.OwningProcess)"
    $script=[regex]::Escape((Join-Path $PSScriptRoot 'run.cjs'))
    $known=$proc.Name -eq 'node.exe' -and $proc.CommandLine -match ('\s"?' + $script + '"?\s+Worker\s*$')
    if(!$known){throw 'Port 5298 belongs to another or unverified listener. Wait for keypad checks or inspect the listener. No process stopped.'}
    if($Action -notin 'StopWorker','StopApps'){
      throw "Demo worker already owns port 5298 (PID $($item.OwningProcess)). Use StopWorker and wait for release before restarting or using the keypad."
    }
  }
}
if($Action -in 'StopApps','StopWorker'){
  $targets=if($Action -eq 'StopWorker'){'Worker'}else{'Web','Backend','Worker'}
  foreach($name in $targets){
    [IO.File]::WriteAllText((Join-Path $homeDir ($name+'.stop')),[guid]::NewGuid().ToString())
  }
  $ports=if($Action -eq 'StopWorker'){@(5298)}else{@(5297,5298,5397)}
  $deadline=[DateTime]::UtcNow.AddSeconds(20)
  do {
    Start-Sleep -Milliseconds 250
    $busy=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
      Where-Object { $_.Port -in $ports -and $_.Address.ToString() -in '127.0.0.1','0.0.0.0','::' }
    if(!$busy){Write-Output 'Isolated listeners released';return}
  } while([DateTime]::UtcNow -lt $deadline)
  throw 'Listener still busy. Inspect Get-NetTCPConnection before restarting. No process was killed.'
}
if($Action -eq 'Copy'){
  Set-Clipboard -Value (Get-DemoValue $Account)
  Write-Output 'Synthetic login copied to local clipboard. Clear it after use.'
  return
}
if($Action -eq 'Mobile'){
  Set-Location "$backend\..\customer-mobile"
  $env:NODE_ENV='development'
  $env:EXPO_PUBLIC_FITPOD_PROFILE='access-demo'
  $env:EXPO_PUBLIC_API_URL='https://127.0.0.1:5297/api'
  node node_modules/expo/bin/cli start --dev-client --localhost --port 8197
  exit $LASTEXITCODE
}
if($Action -eq 'Web'){
  $env:NODE_ENV='production'
  node "$PSScriptRoot\web.cjs"
  exit $LASTEXITCODE
}
if($Action -in 'Backend','Worker','Keypad','Verify','Group','Browser','Inspect','Exercise','CancelGroup' -and !$Mock){throw 'Explicit -Mock required'}
$keys=@('marker')
switch ($Action) {
  Init { $keys+='owner','paid','unpaid','unrelated','shared','booking','worker','setup' }
  Backend { $keys+='shared','booking','jwt','cipher' }
  Worker { $keys+='worker','cipher','store' }
  Keypad { $keys+='worker','store' }
  Verify { $keys+='owner','paid','unpaid','unrelated' }
  Inspect { $keys+='owner','paid','unpaid','unrelated' }
  CancelGroup { $keys+='owner','paid','unpaid','unrelated','store' }
  Exercise { $keys+='owner','paid','unpaid','unrelated','store','worker' }
  Browser { $keys+='owner' }
  Group { $keys+='booking','cipher' }
  Check { $keys+='booking' }
  Database { $keys+='booking' }
  StopDatabase { $keys+='booking' }
  Evidence { $keys+='setup','store' }
}
$config=@{}
if($Acceptance){
  $required=@{LeadingZero='Group';Revoke='Group';ShortSession='Backend';Preparing='Browser';Active='Browser';Revoked='Browser'}
  if(!$Mock -or $Action -ne $required[$Acceptance]){throw 'Invalid isolated acceptance command'}
  $config.acceptance=$Acceptance
  if($Acceptance -eq 'ShortSession'){$env:JWT_EXPIRES_IN='90s'}
}
foreach($key in $keys){$config[$key]=Get-DemoValue $key}
if($Action -eq 'Keypad'){
  $config.bookingId=Read-Host 'Synthetic booking UUID'
  $config.code=([Net.NetworkCredential]::new('fixture',(Read-Host 'Numeric code' -AsSecureString))).Password
}
$lock=$null
$held=$false
try {
  if($Action -in 'Init','Database','StopDatabase'){
    $lock=[Threading.Mutex]::new($false,'Global\FitPodAccess097Cluster16597')
    try { $held=$lock.WaitOne(90000) } catch [Threading.AbandonedMutexException] { $held=$true }
    if(!$held){throw 'Another isolated database operation is still running.'}
  }
  $config | ConvertTo-Json -Compress | node "$PSScriptRoot\run.cjs" $Action
  $result=$LASTEXITCODE
} finally {
  if($held){$lock.ReleaseMutex()}
  if($lock){$lock.Dispose()}
}
exit $result
