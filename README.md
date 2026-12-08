# SSD Library for Windows
Install by opening SSD-Library-Setup.exe. The installer suggests a folder beneath the Windows system drive, your username, and users\funapps. Click Browse to choose another folder. Connect the USB SSD to the Windows laptop and use a private Wi-Fi network. Open SSD Library from Start or the desktop shortcut. It also opens when the paired SSD reconnects while you are signed in.

When moving an existing library, finish active transfers and select the old app folder in the second installer field. Sign out and back in if the previous copy is still serving the dashboard. Keep the original files until you have checked your profiles and an existing upload.

See **Personal use guide.html** for admin setup, user codes, encrypted backups and recovery, the phone address, and iPhone Home Screen setup. Back up the private recovery information separately. Only share the clean installer with other households.

## Build and test
On 64-bit Windows with x64 Node.js v22.14.0 and the Windows .NET Framework C# compiler, run the following from this repository in PowerShell.

```powershell
node --test app/vault.test.js
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

The build packages the specified Node runtime and its license and writes dist\SSD-Library-Setup.exe. The app runs without a separate Node installation.

## GitHub distribution
This project targets https://github.com/deekshithreddy1/SSD-CloudStorage. Push main to build and test on Windows in GitHub Actions. Push a new version tag (for example v1.0.0) to attach the installer to a GitHub Release. The download link on the website uses the latest release.

Open Settings > Pages and choose Deploy from a branch, main, /docs. The static page runs locally by opening docs/index.html and links to the local dist installer in that mode. Keep repository visibility set to your intended audience. Never commit an installed library.

## Storage
Press Enter during first setup for an attached USB SSD, or type F for a private directory on a fixed drive. A folder marker identifies the configured location. Encrypted files are written beneath SSD Private in that location.
