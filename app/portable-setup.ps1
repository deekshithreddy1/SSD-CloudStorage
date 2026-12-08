$ErrorActionPreference='Stop'
$node=Join-Path $PSScriptRoot 'runtime\node.exe'
$address=& $node (Join-Path $PSScriptRoot 'vault-network.js')
if (!$address) {throw 'Connect this PC to your home Wi-Fi, then run setup again.'}
$selection=Join-Path $PSScriptRoot 'selected-ssd.json'
if (!(Test-Path -LiteralPath $selection)) {
    $mode=Read-Host 'Storage location: press Enter for a USB SSD, or type F to choose a local folder'
    if($mode -eq 'F'){
        Add-Type -AssemblyName System.Windows.Forms
        $picker=New-Object System.Windows.Forms.FolderBrowserDialog
        $picker.Description='Choose a private storage folder on a local fixed drive'
        try {
            if($picker.ShowDialog() -ne 'OK'){throw 'No storage folder selected.'}
            $folder=$picker.SelectedPath
        } finally {$picker.Dispose()}
        $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($folder))
        if($drive.DriveType -ne 'Fixed' -or $folder.StartsWith('\\') -or $folder.TrimEnd('\') -eq $drive.Name.TrimEnd('\')){throw 'Select a folder on a local fixed drive.'}
        if(Test-Path -LiteralPath (Join-Path $folder 'SSD Private')){throw 'Choose a new folder or import the original library in Setup.'}
        $marker=[guid]::NewGuid().ToString()
        $markerPath=Join-Path $folder '.ssd-library-location'
        $stream=[IO.File]::Open($markerPath,[IO.FileMode]::CreateNew)
        try {$bytes=[Text.Encoding]::ASCII.GetBytes($marker);$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
        [IO.File]::WriteAllText($selection,(@{folder=$folder;marker=$marker}|ConvertTo-Json -Compress))
    } elseif(!$mode){
    $observed=& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'watch-ssd.ps1') -Once | ConvertFrom-Json
    $drives=@($observed | Where-Object {$_.id})
    if (!$drives.Count){throw 'Connect a USB SSD with a Windows drive letter and run setup again.'}
    Write-Host 'Select the SSD volume to use for your private library.'
    for($i=0;$i -lt $drives.Count;$i++){Write-Host ('{0}. {1} {2} ({3:N0} GB)' -f ($i+1),$drives[$i].letter,$drives[$i].label,($drives[$i].bytes/1e9))}
    [int]$choice=0
    if (![int]::TryParse((Read-Host 'Volume number'),[ref]$choice) -or $choice -lt 1 -or $choice -gt $drives.Count){throw 'No volume selected. Run setup again to choose a drive.'}
    $drive=$drives[$choice-1]
    if((Test-Path -LiteralPath (Join-Path $drive.letter 'SSD Private')) -and !(Test-Path -LiteralPath (Join-Path $PSScriptRoot '.vault-local\profiles.json'))){throw 'An SSD Private library already exists here. Use its original installation or offline restore tool, or choose another volume.'}
    [IO.File]::WriteAllText($selection,(@{id=$drive.id}|ConvertTo-Json -Compress))
    } else {throw 'Choose USB or F for folder.'}
}
$pem=Join-Path $PSScriptRoot '.vault-local/server.pem'
$keepPem=$false
if((Test-Path $pem) -and (Test-Path (Join-Path $PSScriptRoot '.vault-local/server.key')) -and !(Test-Path (Join-Path $PSScriptRoot '.vault-local/server.pfx'))){
    & $node -e "const c=new (require('crypto').X509Certificate)(require('fs').readFileSync(process.argv[1]));process.exit(c.checkIP(process.argv[2]) && Date.parse(c.validTo)>Date.now()+86400000 ? 0 : 1)" $pem $address
    $keepPem=$LASTEXITCODE -eq 0
}
if(!$keepPem){& (Join-Path $PSScriptRoot 'prepare-tls.ps1') -Address $address}
& (Join-Path $PSScriptRoot 'start-ssd.ps1')
$ready=$false
for($i=0;$i -lt 12;$i++){
    try{$ready=(Invoke-RestMethod 'http://127.0.0.1:8787/state' -TimeoutSec 1).local}catch{}
    if($ready){break}
    Start-Sleep -Milliseconds 500
}
if(!$ready){throw 'Library did not start. Check whether another application uses port 8787.'}
Start-Process 'http://127.0.0.1:8787/'
Write-Host 'The laptop dashboard is ready. Approve the Windows prompt for phone access.'
& (Join-Path $PSScriptRoot 'allow-iphone.ps1')

if($LASTEXITCODE -ne 0){throw 'Windows firewall setup did not finish. Open SSD Library again to retry.'}
