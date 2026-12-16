# 打包 -> 上传 NAS -> 解包 -> 构建并启动
param([string]$Remote = "/volume1/homes/15532001027/apps/daowei-crm")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$pkg  = Join-Path $env:TEMP "daowei-crm.tar.gz"

Write-Host "[1/5] 打包 $pkg"
if (Test-Path $pkg) { Remove-Item -LiteralPath $pkg -Force }
Push-Location (Split-Path -Parent $root)
tar -czf $pkg `
  --exclude=daowei-crm/node_modules `
  --exclude=daowei-crm/test-data* `
  --exclude=daowei-crm/data `
  --exclude=daowei-crm/backups `
  --exclude=daowei-crm/verify-out.txt `
  --exclude=daowei-crm/*.log `
  --exclude=daowei-crm/.git `
  daowei-crm
Pop-Location
if (-not (Test-Path $pkg)) { throw "打包失败" }
Write-Host ("      {0:N0} bytes" -f (Get-Item $pkg).Length)

$rules = Get-Content "C:\Users\Robin\.codex\rules\default.rules" -Raw
$m = [regex]::Match($rules, "ConvertTo-SecureString '([^']+)'")
$sec = ConvertTo-SecureString $m.Groups[1].Value -AsPlainText -Force
$cred = New-Object System.Management.Automation.PSCredential("15532001027", $sec)
Import-Module Posh-SSH

Write-Host "[2/5] 建目录"
$ssh = New-SSHSession -ComputerName 192.168.2.106 -Credential $cred -AcceptKey
Invoke-SSHCommand -SessionId $ssh.SessionId -Command "mkdir -p $Remote/data $Remote/backups" -TimeOut 60 | Out-Null

Write-Host "[3/5] 上传"
Set-SCPItem -ComputerName 192.168.2.106 -Credential $cred -AcceptKey -Destination $Remote -Path $pkg -Force | Out-Null

Write-Host "[4/5] 解包 + 构建（首次要拉镜像，可能几分钟）"
$cmd = "set -e; cd $Remote; tar xzf $(Split-Path -Leaf $pkg) --strip-components=1; rm -f $(Split-Path -Leaf $pkg); /usr/local/bin/docker-compose up -d --build 2>&1 | tail -40"
$r = Invoke-SSHCommand -SessionId $ssh.SessionId -Command $cmd -TimeOut 1800
$r.Output; if ($r.Error) { $r.Error }
if ($r.ExitStatus -ne 0) { Remove-SSHSession -SessionId $ssh.SessionId | Out-Null; throw "NAS 构建失败 EXIT=$($r.ExitStatus)" }

Write-Host "[5/5] 状态"
Start-Sleep -Seconds 5
$r2 = Invoke-SSHCommand -SessionId $ssh.SessionId -Command "cd $Remote; /usr/local/bin/docker-compose ps; echo '--- health ---'; curl -s -m 5 http://127.0.0.1:8787/api/health; echo" -TimeOut 60
$r2.Output
Remove-SSHSession -SessionId $ssh.SessionId | Out-Null
Write-Host "完成"