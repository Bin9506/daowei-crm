param([Parameter(Mandatory=$true)][string]$Command,[int]$Timeout=300)
$ErrorActionPreference='Stop'
$rules = Get-Content 'C:\Users\Robin\.codex\rules\default.rules' -Raw
$m = [regex]::Match($rules, "ConvertTo-SecureString '([^']+)'")
if(-not $m.Success){ throw 'rules 文件里找不到凭据模板' }
$sec = ConvertTo-SecureString $m.Groups[1].Value -AsPlainText -Force
$cred = New-Object System.Management.Automation.PSCredential('15532001027',$sec)
Import-Module Posh-SSH
$s = New-SSHSession -ComputerName 192.168.2.106 -Credential $cred -AcceptKey -ConnectionTimeout 20
try{
  $r = Invoke-SSHCommand -SessionId $s.SessionId -Command $Command -TimeOut $Timeout
  $r.Output
  if($r.Error){ '--- STDERR ---'; $r.Error }
  "EXIT=$($r.ExitStatus)"
} finally { Remove-SSHSession -SessionId $s.SessionId | Out-Null }
