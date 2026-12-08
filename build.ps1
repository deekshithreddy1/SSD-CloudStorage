param([string]$Node=(Get-Command node.exe).Source)
$ErrorActionPreference='Stop'
if((& $Node -p "process.arch+' '+process.version") -ne 'x64 v22.14.0'){throw 'Build with x64 Node 22.14.0 and the matching bundled license.'}
$csc=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$stage=Join-Path $env:TEMP ('ssd-build-'+[guid]::NewGuid())
$payload=Join-Path $stage 'payload'
$app=Join-Path $payload 'app'
$runtime=Join-Path $app 'runtime'
$dist=Join-Path $PSScriptRoot 'dist'
[IO.Directory]::CreateDirectory($runtime)|Out-Null
[IO.Directory]::CreateDirectory($dist)|Out-Null
try {
    $files='allow-iphone.ps1 laptop.js offline-restore.html phone-upload.js portable-setup.ps1 prepare-tls.ps1 ssd-files.js start-ssd.ps1 vault-auth.js vault-network.js vault-preview.js vault-server.js vault-store.js vault.css vault.html vault.js watch-ssd.ps1 touch-icon.png install-shortcuts.ps1 open-installed.ps1'.Split(' ')
    foreach($name in $files){Copy-Item -LiteralPath (Join-Path $PSScriptRoot "app\$name") -Destination $app}
    Copy-Item -LiteralPath $Node -Destination (Join-Path $runtime 'node.exe')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'third-party\Node-LICENSE.rtf') -Destination $runtime
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Personal use guide.html') -Destination $payload
    $icon=Join-Path $PSScriptRoot 'windows\library.ico'
    $launcher=Join-Path $payload 'SSD Library.exe'
    & $csc /nologo /target:winexe /platform:x64 "/win32icon:$icon" "/out:$launcher" (Join-Path $PSScriptRoot 'windows\Launcher.cs')
    if($LASTEXITCODE){throw 'Launcher compilation failed'}
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip=Join-Path $stage 'payload.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($payload,$zip)
    $output=Join-Path $dist 'SSD-Library-Setup.exe'
    & $csc /nologo /target:winexe /platform:x64 /reference:System.IO.Compression.dll "/win32icon:$icon" "/out:$output" "/resource:$zip,payload.zip" (Join-Path $PSScriptRoot 'windows\Setup.cs')
    if($LASTEXITCODE){throw 'Setup compilation failed'}
    Write-Output $output
} finally {
    $root=[IO.Path]::GetFullPath($env:TEMP).TrimEnd('\')+'\'
    if(([IO.Path]::GetFullPath($stage)).StartsWith($root+'ssd-build-',[StringComparison]::OrdinalIgnoreCase)){Remove-Item -LiteralPath $stage -Recurse -Force}
}
