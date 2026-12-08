param([Parameter(Mandatory=$true)][ipaddress]$Address)
$ErrorActionPreference='Stop'
$dir=Join-Path $PSScriptRoot '.vault-local'
[IO.Directory]::CreateDirectory($dir) | Out-Null
$pfx=Join-Path $dir 'server.pfx'
$public=Join-Path $dir 'SSD Library CA.cer'
$addressFile=Join-Path $dir 'certificate-address.txt'
if ((Test-Path -LiteralPath $pfx) -and (Test-Path -LiteralPath $public) -and (Test-Path -LiteralPath $addressFile) -and ([IO.File]::ReadAllText($addressFile) -eq $Address.ToString())) {
    $old=[Security.Cryptography.X509Certificates.X509Certificate2]::new($pfx,'',[Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet)
    try {if ($old.NotAfter -gt (Get-Date).AddDays(7)) {return}} finally {$old.Dispose()}
}
function New-Request($name,$key) {
    [Security.Cryptography.X509Certificates.CertificateRequest]::new("CN=$name",$key,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
}
$rootKey=[Security.Cryptography.RSA]::Create(2048)
$serverKey=[Security.Cryptography.RSA]::Create(2048)
try {
    $now=[DateTimeOffset]::UtcNow
    $ca=New-Request 'SSD Library Home CA' $rootKey
    $ca.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true,$true,0,$true))
    $ca.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('KeyCertSign, CrlSign',$true))
    $root=$ca.CreateSelfSigned($now.AddMinutes(-10),$now.AddDays(825))
    $req=New-Request 'SSD Library' $serverKey
    $san=[Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $san.AddIpAddress($Address)
    $req.CertificateExtensions.Add($san.Build())
    $req.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
    $req.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('DigitalSignature, KeyEncipherment',$true))
    $usage=[Security.Cryptography.OidCollection]::new()
    [void]$usage.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
    $req.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($usage,$false))
    $serial=[byte[]]::new(16)
    $random=[Security.Cryptography.RandomNumberGenerator]::Create()
    $random.GetBytes($serial)
    $leaf=$req.Create($root,$now.AddMinutes(-5),$now.AddDays(190),$serial)
    $signed=[Security.Cryptography.X509Certificates.RSACertificateExtensions]::CopyWithPrivateKey($leaf,$serverKey)
    [IO.File]::WriteAllBytes($pfx+'.tmp',$signed.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx,''))
    [IO.File]::WriteAllBytes($public+'.tmp',$root.RawData)
    Move-Item -LiteralPath ($pfx+'.tmp') -Destination $pfx -Force
    Move-Item -LiteralPath ($public+'.tmp') -Destination $public -Force
    [IO.File]::WriteAllText($addressFile,$Address.ToString())
    Write-Host 'A new public iPhone certificate is ready in .vault-local. Install it on each participating iPhone.'
} finally {
    foreach($item in @($random,$signed,$leaf,$root,$serverKey,$rootKey)){if($item){$item.Dispose()}}
}
