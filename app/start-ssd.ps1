$ErrorActionPreference='Stop'
$node=Join-Path $PSScriptRoot 'runtime\node.exe'
if (-not (Test-Path -LiteralPath $node)) { $node=(Get-Command node.exe).Source }
$entry=Join-Path $PSScriptRoot 'laptop.js'
try {$running=(Invoke-RestMethod 'http://127.0.0.1:8787/state' -TimeoutSec 2).local} catch {$running=$false}
if (-not $running) {
    Start-Process -FilePath $node -ArgumentList ('"'+$entry+'"') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
} elseif ($env:SESSIONNAME) {
    Start-Process 'http://127.0.0.1:8787/'
}
$watcher=Join-Path $PSScriptRoot 'watch-ssd.ps1'
Start-Process powershell.exe -ArgumentList ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$watcher+'"') -WindowStyle Hidden
