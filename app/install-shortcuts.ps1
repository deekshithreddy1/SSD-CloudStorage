param([switch]$Desktop,[string]$ShortcutRoot)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$exe=Join-Path $root 'SSD Library.exe'
$shell=New-Object -ComObject WScript.Shell
function Add-Shortcut($location,$arguments) {
    if($ShortcutRoot){
        $folder=Join-Path $ShortcutRoot $location
        [IO.Directory]::CreateDirectory($folder)|Out-Null
    }else{$folder=[Environment]::GetFolderPath($location)}
    $shortcut=$shell.CreateShortcut((Join-Path $folder 'SSD Library.lnk'))
    $shortcut.TargetPath=$exe
    $shortcut.WorkingDirectory=$root
    $shortcut.IconLocation=$exe+',0'
    $shortcut.Arguments=$arguments
    $shortcut.Save()
}
Add-Shortcut 'Programs' ''
Add-Shortcut 'Startup' '--background'
if($Desktop){Add-Shortcut 'DesktopDirectory' ''}
