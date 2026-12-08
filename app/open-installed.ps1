param([switch]$Background)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
try {
    $selection=Join-Path $PSScriptRoot 'selected-ssd.json'
    $dashboard='http://127.0.0.1:8787/'
    $existing=$null
    try{$existing=Invoke-RestMethod ($dashboard+'state') -TimeoutSec 2}catch{}
    if($existing -and $existing.installation -ne $PSScriptRoot){
        if(!$Background){[Windows.Forms.MessageBox]::Show('Another copy of SSD Library is running. Close your transfers, sign out of Windows, then sign back in to use the installed copy.','SSD Library')|Out-Null}
        return
    }
    $watcher=Join-Path $PSScriptRoot 'watch-ssd.ps1'
    function Start-Watcher {Start-Process powershell.exe -ArgumentList ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$watcher+'"') -WindowStyle Hidden}
    if(!(Test-Path $selection) -or !(Test-Path (Join-Path $PSScriptRoot '.vault-local\installed-ready'))){
        if($Background){Start-Watcher;return}
        $setup=Join-Path $PSScriptRoot 'portable-setup.ps1'
        $p=Start-Process powershell.exe -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -Command "try { & '''+$setup.Replace("'","''")+''' } catch { Write-Host $_.Exception.Message; Read-Host ''Press Enter to close''; exit 1 }"') -WindowStyle Normal -Wait -PassThru
        if($p.ExitCode -eq 0 -and (Test-Path $selection)){[IO.File]::WriteAllText((Join-Path $PSScriptRoot '.vault-local\installed-ready'),'1')}
        return
    }
    if(!$existing){
        $node=Join-Path $PSScriptRoot 'runtime\node.exe'
        Start-Process $node -ArgumentList ('"'+(Join-Path $PSScriptRoot 'laptop.js')+'"') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
    }
    Start-Watcher
    if(!$Background){
        for($i=0;$i -lt 15;$i++){try{if((Invoke-RestMethod ($dashboard+'state') -TimeoutSec 1).local){Start-Process $dashboard;return}}catch{};Start-Sleep -Milliseconds 400}
        throw 'The library could not start. Check home Wi-Fi and port 8787.'
    }
}catch{if(!$Background){[Windows.Forms.MessageBox]::Show($_.Exception.Message,'SSD Library')|Out-Null}}
