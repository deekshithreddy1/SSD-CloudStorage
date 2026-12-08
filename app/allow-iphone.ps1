$ErrorActionPreference = 'Stop'
$admin = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $PSCommandPath + '"'
    try {
        $child = Start-Process powershell.exe -ArgumentList $arguments -Verb RunAs -Wait -PassThru
        exit $child.ExitCode
    } catch {
        Write-Host 'Windows administrator approval is required to enable iPhone access.'
        exit 1
    }
}
try {
    $nodePath=Join-Path $PSScriptRoot 'runtime\node.exe'
    if (-not (Test-Path -LiteralPath $nodePath)) { $nodePath=(Get-Command node.exe -CommandType Application).Source }
    $rule = Get-NetFirewallRule -Name SSDLibraryHome -ErrorAction SilentlyContinue
    if ($rule) {
        Set-NetFirewallRule -Name SSDLibraryHome -Program $nodePath -Enabled True
    } else {
        New-NetFirewallRule -Name SSDLibraryHome -DisplayName 'SSD Library on home Wi-Fi' -Direction Inbound -Action Allow -Profile Private -InterfaceType Wireless -RemoteAddress LocalSubnet -Protocol TCP -LocalPort 8787 -Program $nodePath | Out-Null
    }
    $active = Get-NetFirewallRule -PolicyStore ActiveStore -Name SSDLibraryHome
    if ($active.Enabled -ne 'True' -or $active.Action -ne 'Allow') { throw 'Windows did not activate the rule.' }
    Write-Host 'Firewall rule active. On your iPhone, open the home Wi-Fi address shown in SSD Library.'
    exit 0
} catch {
    Write-Host $_.Exception.Message
    Read-Host 'Press Enter to close'
    exit 1
}
