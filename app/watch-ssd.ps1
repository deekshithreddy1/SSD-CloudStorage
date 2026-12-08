$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class GalleryDisk {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool DeviceIoControl(SafeFileHandle disk, uint control, byte[] input, int inLength, byte[] output, int outLength, out int returned, IntPtr overlap);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool GetVolumeNameForVolumeMountPoint(string mount, StringBuilder name, int length);
    public static string USBVolume(string mount) {
        using (var disk = CreateFile(@"\\.\" + mount.Substring(0,2), 0, 7, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
            var descriptor = new byte[1024];
            int used;
            if (disk.IsInvalid || !DeviceIoControl(disk, 0x2D1400, new byte[12], 12, descriptor, descriptor.Length, out used, IntPtr.Zero) || used < 32 || BitConverter.ToInt32(descriptor, 28) != 7) return null;
        }
        var id = new StringBuilder(100);
        return GetVolumeNameForVolumeMountPoint(mount,id,id.Capacity) ? id.ToString() : null;
    }
}
"@
$once=$args -contains '-Once'
if (-not $once) {
    $mutex=New-Object System.Threading.Mutex($false,'Local\PrivateSsdLibraryWatcher')
    if (-not $mutex.WaitOne(0)) { exit }
}
$previous=''
$snapshot=Join-Path $PSScriptRoot 'usb-volumes.json'
do {
    $volumes = @(foreach ($drive in [IO.DriveInfo]::GetDrives()) {
        try {
            if ($drive.IsReady -and $drive.Name -ne ($env:SystemDrive + '\') -and $drive.DriveType -in 'Fixed','Removable') {
                $volume = [GalleryDisk]::USBVolume($drive.Name)
                if ($volume) { [pscustomobject]@{id=$volume; letter=$drive.Name; label=$drive.VolumeLabel; bytes=$drive.TotalSize} }
            }
        } catch { continue }
    })
    if ($once) { [Console]::WriteLine((ConvertTo-Json -Compress -InputObject $volumes)) }
    else {
        $data=@{time=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();volumes=$volumes}
        [IO.File]::WriteAllText($snapshot+'.tmp',($data | ConvertTo-Json -Compress -Depth 4))
        if ([IO.File]::Exists($snapshot)) { [IO.File]::Copy($snapshot+'.tmp',$snapshot,$true) }
        else { [IO.File]::Move($snapshot+'.tmp',$snapshot) }
        $configuration=Join-Path $PSScriptRoot 'selected-ssd.json'
        $config=if(Test-Path $configuration){Get-Content $configuration -Raw | ConvertFrom-Json}
        if($config.folder){return}
        $selected=$config.id
        $current=(@($volumes | Where-Object {!$selected -or $_.id -eq $selected} | ForEach-Object {$_.id}) -join ',')
        if($current -and $current -ne $previous){
            try {
                $dashboard='http://127.0.0.1:8787/'
                $running=$false
                try {$running=(Invoke-RestMethod ($dashboard+'state') -TimeoutSec 1).local} catch {}
                if($running){Start-Process $dashboard}
                else {Start-Process (Join-Path (Split-Path $PSScriptRoot -Parent) 'SSD Library.exe')}
            } catch {}
        }
        $previous=$current
    }
    if ($args -contains '-Once') { break }
    Start-Sleep -Seconds 3
} while ($true)
