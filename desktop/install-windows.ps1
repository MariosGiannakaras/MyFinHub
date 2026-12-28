[CmdletBinding()]
param(
  [switch]$Latest,
  [switch]$ValidateOnly
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Set-StrictMode -Version Latest
Add-Type -AssemblyName System.Net.Http

# Match the repository's Node 24 runtime and the verified CI toolchain.
$NodeVersion = '24.24.0'
$RepoOwner = 'MariosGiannakaras'
$RepoNames = @('MyFinHub', 'RheomIQ')
$UpdateHosts = @('github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com')
$MinInstallerBytes = 50MB
$MaxInstallerBytes = 350MB
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$BuildCache = Join-Path $env:LOCALAPPDATA 'MyFinHub-build'
$TempDir = Join-Path $env:TEMP ('MyFinHub-Desktop-Install-' + [Guid]::NewGuid().ToString('N'))

function Write-Step([string]$Message) {
  Write-Host "`n==> $Message" -ForegroundColor Cyan
}

function Get-InstalledNode24 {
  $node = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($node) {
    $npmPath = Join-Path (Split-Path $node.Source -Parent) 'npm.cmd'
    if (Test-Path -LiteralPath $npmPath -PathType Leaf) {
      $major = (& $node.Source -p "process.versions.node.split('.')[0]")
      if ($LASTEXITCODE -eq 0 -and $major -eq '24') {
        return @{ Node = $node.Source; Npm = $npmPath }
      }
    }
  }
  return $null
}

function Get-Node24 {
  $installed = Get-InstalledNode24
  if ($installed) { return $installed }

  Write-Step "Downloading verified Node.js v$NodeVersion for the desktop build"
  New-Item -ItemType Directory -Force -Path $BuildCache | Out-Null
  $archiveName = "node-v$NodeVersion-win-x64.zip"
  $archive = Join-Path $BuildCache $archiveName
  $checksums = Join-Path $BuildCache "SHASUMS256-v$NodeVersion.txt"
  $base = "https://nodejs.org/dist/v$NodeVersion"
  Invoke-WebRequest -UseBasicParsing -Uri "$base/$archiveName" -OutFile $archive -TimeoutSec 300
  Invoke-WebRequest -UseBasicParsing -Uri "$base/SHASUMS256.txt" -OutFile $checksums -TimeoutSec 30
  $expectedLine = Get-Content -LiteralPath $checksums | Where-Object { $_ -match "\s+$([Regex]::Escape($archiveName))$" } | Select-Object -First 1
  if (-not $expectedLine) { throw 'Could not verify the downloaded Node.js archive.' }
  $expected = ($expectedLine -split '\s+')[0].ToUpperInvariant()
  if ($expected -notmatch '^[0-9A-F]{64}$') { throw 'Invalid Node.js checksum metadata.' }
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToUpperInvariant()
  if ($expected -ne $actual) { throw 'Node.js archive checksum verification failed.' }

  $extractRoot = Join-Path $BuildCache "node-v$NodeVersion-win-x64"
  if (Test-Path -LiteralPath $extractRoot) { Remove-Item -LiteralPath $extractRoot -Recurse -Force }
  Expand-Archive -LiteralPath $archive -DestinationPath $BuildCache -Force
  $nodeExe = Join-Path $extractRoot 'node.exe'
  $npmCmd = Join-Path $extractRoot 'npm.cmd'
  if (-not (Test-Path -LiteralPath $nodeExe -PathType Leaf) -or -not (Test-Path -LiteralPath $npmCmd -PathType Leaf)) { throw 'Downloaded Node.js runtime is incomplete.' }
  $version = (& $nodeExe -p 'process.versions.node')
  if ($LASTEXITCODE -ne 0 -or $version -ne $NodeVersion) { throw 'Downloaded Node.js version is invalid.' }
  return @{ Node = $nodeExe; Npm = $npmCmd }
}

function Assert-ReleaseUri([Uri]$Uri) {
  if (-not $Uri.IsAbsoluteUri -or $Uri.Scheme -ne 'https' -or
      $UpdateHosts -notcontains $Uri.Host -or $Uri.UserInfo -or -not $Uri.IsDefaultPort) {
    throw 'Untrusted update URL.'
  }
}

function Copy-ReleaseBody([IO.Stream]$Source, [IO.Stream]$Target, [long]$MaxBytes, [long]$ExpectedBytes, [Threading.CancellationToken]$Token) {
  $buffer = New-Object byte[] (64KB)
  [long]$received = 0
  while ($true) {
    $count = $Source.ReadAsync($buffer, 0, $buffer.Length, $Token).GetAwaiter().GetResult()
    if ($count -eq 0) { break }
    $received += $count
    if ($received -gt $MaxBytes -or ($ExpectedBytes -ge 0 -and $received -gt $ExpectedBytes)) { throw 'Update exceeds verified size limit.' }
    $Target.Write($buffer, 0, $count)
  }
  if ($ExpectedBytes -ge 0 -and $received -ne $ExpectedBytes) { throw 'Incomplete update download.' }
  return $received
}

# Use bounded streaming, a total deadline and explicit redirect validation.
# No authentication headers or arbitrary download URLs are accepted.
function Invoke-ReleaseRequest([Uri]$Uri, [long]$MaxBytes, [int]$TimeoutSeconds, [long]$ExpectedBytes = -1, [string]$Destination = '', [switch]$AllowNotFound) {
  $handler = [Net.Http.HttpClientHandler]::new()
  $handler.AllowAutoRedirect = $false
  $client = [Net.Http.HttpClient]::new($handler)
  $client.Timeout = [TimeSpan]::FromSeconds($TimeoutSeconds)
  $deadline = [Threading.CancellationTokenSource]::new()
  $deadline.CancelAfter([TimeSpan]::FromSeconds($TimeoutSeconds))
  $ownsDestination = $false
  try {
    for ($redirect = 0; $redirect -le 5; $redirect++) {
      Assert-ReleaseUri $Uri
      $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Get, $Uri)
      try {
        $request.Headers.UserAgent.ParseAdd('MyFinHub-Windows-Installer')
        if ($Uri.Host -eq 'api.github.com') {
          $request.Headers.Accept.ParseAdd('application/vnd.github+json')
          $request.Headers.Add('X-GitHub-Api-Version', '2022-11-28')
        }
        try {
          $response = $client.SendAsync($request, [Net.Http.HttpCompletionOption]::ResponseHeadersRead, $deadline.Token).GetAwaiter().GetResult()
        } catch { throw 'Controlled release request failed.' }
      } finally { $request.Dispose() }
      try {
        $code = [int]$response.StatusCode
        if ($code -in @(301, 302, 303, 307, 308)) {
          if (-not $response.Headers.Location) { throw 'Missing update redirect location.' }
          $Uri = [Uri]::new($Uri, $response.Headers.Location)
          continue
        }
        if ($code -eq 404 -and $AllowNotFound) { return @{ Missing = $true } }
        if (-not $response.IsSuccessStatusCode) { throw "Update service returned HTTP $code." }
        $declared = $response.Content.Headers.ContentLength
        if ($null -ne $declared -and ($declared -lt 0 -or $declared -gt $MaxBytes -or ($ExpectedBytes -ge 0 -and $declared -ne $ExpectedBytes))) {
          throw 'Unexpected update content length.'
        }
        $sourceStream = $response.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
        try {
          if ($Destination) {
            $target = [IO.File]::Open($Destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
            $ownsDestination = $true
          } else {
            $target = [IO.MemoryStream]::new()
          }
          try {
            $received = Copy-ReleaseBody $sourceStream $target $MaxBytes $ExpectedBytes $deadline.Token
            $target.Flush()
            if ($Destination) { return @{ Missing = $false; Size = $received } }
            return @{ Missing = $false; Size = $received; Bytes = $target.ToArray() }
          } finally { $target.Dispose() }
        } finally { $sourceStream.Dispose() }
      } finally { $response.Dispose() }
    }
    throw 'Too many update redirects.'
  } catch {
    if ($ownsDestination) { Remove-Item -LiteralPath $Destination -Force }
    throw
  } finally {
    $deadline.Dispose()
    $client.Dispose()
  }
}

function Decode-ReleaseText([byte[]]$Bytes) {
  return [Text.UTF8Encoding]::new($false, $true).GetString($Bytes)
}

function Get-ReleaseAssetPair($Release, [string]$RepoName) {
  if ($RepoNames -notcontains $RepoName -or $Release.draft -ne $false -or $Release.prerelease -ne $false -or
      $Release.tag_name -notmatch '^myfinhub-v(\d+\.\d+\.\d+)$') { throw 'Unexpected desktop release identity.' }
  $version = $Matches[1]
  $installerName = "MyFinHub-Setup-$version-x64.exe"
  $checksumName = "$installerName.sha256"
  $installers = @($Release.assets | Where-Object { $_.name -ceq $installerName })
  $checksums = @($Release.assets | Where-Object { $_.name -ceq $checksumName })
  if ($installers.Count -ne 1 -or $checksums.Count -ne 1) { throw 'Missing or duplicate installer/checksum assets.' }
  $installer = $installers[0]
  $checksum = $checksums[0]
  if (($installer.size -isnot [int] -and $installer.size -isnot [long]) -or $installer.size -lt $MinInstallerBytes -or $installer.size -gt $MaxInstallerBytes) { throw 'Unexpected installer size.' }
  if (($checksum.size -isnot [int] -and $checksum.size -isnot [long]) -or $checksum.size -lt 64 -or $checksum.size -gt 16KB) { throw 'Unexpected checksum size.' }
  $prefix = "https://github.com/$RepoOwner/$RepoName/releases/download/$($Release.tag_name)/"
  if ($installer.browser_download_url -cne ($prefix + $installerName) -or $checksum.browser_download_url -cne ($prefix + $checksumName)) { throw 'Unexpected GitHub release asset URL.' }
  return @{ Installer = $installer; Checksum = $checksum; Name = $installerName }
}

function Read-InstallerChecksum([string]$Text, [string]$Name) {
  $parts = ($Text.Trim() -split '\s+')
  if ($parts.Count -ne 2 -or $parts[0] -notmatch '^[0-9a-fA-F]{64}$' -or $parts[1].TrimStart('*') -cne $Name) {
    throw 'MyFinHub checksum metadata does not match the installer filename.'
  }
  return $parts[0].ToUpperInvariant()
}

function Assert-InstallerReceipt($Receipt) {
  $item = Get-Item -LiteralPath $Receipt.Path
  if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
      $item.Length -ne $Receipt.Size -or $Receipt.Hash -notmatch '^[0-9a-fA-F]{64}$' -or
      (Get-FileHash -Algorithm SHA256 -LiteralPath $Receipt.Path).Hash -ne $Receipt.Hash) {
    throw 'MyFinHub installer integrity verification failed.'
  }
}

function Install-FromSource {
  $toolchain = Get-Node24
  $oldPath = $env:PATH
  try {
    $env:PATH = "$(Split-Path $toolchain.Node -Parent);$oldPath"
    Write-Step 'Installing deterministic root, API and desktop dependencies'
    & $toolchain.Node (Join-Path $Root 'scripts\lockfile-coherence.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Lockfile coherence failed.' }
    & $toolchain.Npm ci --prefix $Root
    if ($LASTEXITCODE -ne 0) { throw 'Root npm ci failed.' }
    & $toolchain.Npm ci --prefix (Join-Path $Root 'api')
    if ($LASTEXITCODE -ne 0) { throw 'API npm ci failed.' }
    & $toolchain.Npm ci --prefix (Join-Path $Root 'desktop')
    if ($LASTEXITCODE -ne 0) { throw 'Desktop npm ci failed.' }

    Write-Step 'Running source, dependency and finance validation'
    & $toolchain.Npm run hygiene --prefix $Root
    if ($LASTEXITCODE -ne 0) { throw 'Source hygiene failed.' }
    & $toolchain.Npm run check --prefix (Join-Path $Root 'api')
    if ($LASTEXITCODE -ne 0) { throw 'API validation failed.' }
    & $toolchain.Npm audit --audit-level=high --prefix $Root
    if ($LASTEXITCODE -ne 0) { throw 'Root dependency audit failed.' }
    & $toolchain.Npm audit --audit-level=high --prefix (Join-Path $Root 'api')
    if ($LASTEXITCODE -ne 0) { throw 'API dependency audit failed.' }
    & $toolchain.Npm run check:source --prefix $Root
    if ($LASTEXITCODE -ne 0) { throw 'MyFinHub source validation failed.' }
    & $toolchain.Npm run check --prefix (Join-Path $Root 'desktop')
    if ($LASTEXITCODE -ne 0) { throw 'Desktop validation failed.' }

    Write-Step 'Creating the verified Windows installer'
    & $toolchain.Npm run desktop:dist --prefix $Root
    if ($LASTEXITCODE -ne 0) { throw 'Windows installer build failed.' }
    $manifest = Get-Content -LiteralPath (Join-Path $Root 'desktop\package.json') -Raw | ConvertFrom-Json
    if ($manifest.version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid desktop package version.' }
    $installer = Get-Item -LiteralPath (Join-Path $Root "release\desktop\MyFinHub-Setup-$($manifest.version)-x64.exe")
    if ($installer.PSIsContainer -or ($installer.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $installer.Length -lt $MinInstallerBytes -or $installer.Length -gt $MaxInstallerBytes) { throw 'Invalid Windows installer output.' }
    return @{ Path = $installer.FullName; Size = $installer.Length; Hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $installer.FullName).Hash }
  } finally { $env:PATH = $oldPath }
}

function Get-LatestRelease {
  foreach ($repoName in $RepoNames) {
    $result = Invoke-ReleaseRequest -Uri "https://api.github.com/repos/$RepoOwner/$repoName/releases?per_page=30" -MaxBytes 2MB -TimeoutSeconds 30 -AllowNotFound
    if ($result.Missing) { continue }
    $releases = (Decode-ReleaseText $result.Bytes) | ConvertFrom-Json
    $release = $releases | Where-Object { $_.draft -eq $false -and $_.prerelease -eq $false -and $_.tag_name -match '^myfinhub-v\d+\.\d+\.\d+$' } | Select-Object -First 1
    if ($release) { return Get-ReleaseAssetPair $release $repoName }
  }
  throw 'No published MyFinHub desktop release is available yet.'
}

function Install-LatestRelease {
  Write-Step 'Downloading the latest published MyFinHub desktop release'
  $pair = Get-LatestRelease
  $checksum = Invoke-ReleaseRequest -Uri $pair.Checksum.browser_download_url -MaxBytes 16KB -ExpectedBytes $pair.Checksum.size -TimeoutSeconds 30
  $expected = Read-InstallerChecksum (Decode-ReleaseText $checksum.Bytes) $pair.Name
  New-Item -ItemType Directory -Path $TempDir | Out-Null
  $installer = Join-Path $TempDir $pair.Name
  $partial = "$installer.part"
  $null = Invoke-ReleaseRequest -Uri $pair.Installer.browser_download_url -MaxBytes $MaxInstallerBytes -ExpectedBytes $pair.Installer.size -TimeoutSeconds 1800 -Destination $partial
  $receipt = @{ Path = $partial; Size = $pair.Installer.size; Hash = $expected }
  Assert-InstallerReceipt $receipt
  Move-Item -LiteralPath $partial -Destination $installer
  $receipt.Path = $installer
  return $receipt
}

function Assert-Rejected([scriptblock]$Action) {
  $rejected = $false
  try { $null = & $Action } catch { $rejected = $true }
  if (-not $rejected) { throw 'Expected invalid fallback installer input to be rejected.' }
}

if ($env:OS -ne 'Windows_NT') { throw 'This installer must run on Windows.' }
if ([Environment]::Is64BitOperatingSystem -ne $true) { throw 'MyFinHub desktop currently requires 64-bit Windows.' }

if ($ValidateOnly) {
  # Offline synthetic checks only: no prompts, downloads, installation or
  # access to existing user configuration/provisioning files.
  if (-not (Get-InstalledNode24)) { throw 'Fallback source validation requires installed Node 24 and its npm.' }
  $name = 'MyFinHub-Setup-9.0.0-x64.exe'
  $prefix = "https://github.com/$RepoOwner/MyFinHub/releases/download/myfinhub-v9.0.0/"
  $release = [pscustomobject]@{ draft = $false; prerelease = $false; tag_name = 'myfinhub-v9.0.0'; assets = @(
    [pscustomobject]@{ name = $name; size = [long]$MinInstallerBytes; browser_download_url = ($prefix + $name) },
    [pscustomobject]@{ name = "$name.sha256"; size = 100; browser_download_url = ($prefix + "$name.sha256") }
  ) }
  $pair = Get-ReleaseAssetPair $release 'MyFinHub'
  if ($pair.Name -cne $name) { throw 'Valid release fixture failed.' }
  $hash = 'a' * 64
  if ((Read-InstallerChecksum "$hash  $name" $name) -ne $hash.ToUpperInvariant()) { throw 'Valid checksum fixture failed.' }
  Assert-Rejected { Read-InstallerChecksum "$hash  other.exe" $name }
  Assert-Rejected { Assert-ReleaseUri ([Uri]'https://untrusted.invalid/setup.exe') }
  $release.assets[0].browser_download_url = 'https://github.com/other/project/releases/download/9/setup.exe'
  Assert-Rejected { Get-ReleaseAssetPair $release 'MyFinHub' }
  $release.assets[0].browser_download_url = $prefix + $name
  $release.assets[0].size = $MaxInstallerBytes + 1
  Assert-Rejected { Get-ReleaseAssetPair $release 'MyFinHub' }

  $source = [IO.MemoryStream]::new([byte[]]@(1, 2, 3))
  $target = [IO.MemoryStream]::new()
  try {
    $token = [Threading.CancellationToken]::None
    if ((Copy-ReleaseBody $source $target 3 3 $token) -ne 3 -or $target.Length -ne 3) { throw 'Valid stream fixture failed.' }
    $source.Position = 0
    Assert-Rejected { Copy-ReleaseBody $source $target 2 -1 $token }
    $source.Position = 0
    Assert-Rejected { Copy-ReleaseBody $source $target 4 4 $token }
  } finally { $target.Dispose(); $source.Dispose() }
  Write-Host 'MyFinHub Windows installer validation passed without provisioning.' -ForegroundColor Green
  return
}

# Never request, read or persist infrastructure configuration. Remove inherited
# server-only keys and developer public overrides from this installer process
# so the installed app starts with its application-owned runtime defaults.
foreach ($name in @('CARD_VAULT_KEY', 'CARD_VAULT_KEY_VERSION', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY')) {
  [Environment]::SetEnvironmentVariable($name, $null, 'Process')
}

try {
  if ($Latest) { $receipt = Install-LatestRelease }
  else { $receipt = Install-FromSource }

  Write-Step 'Installing MyFinHub and creating Desktop/Start Menu shortcuts'
  Assert-InstallerReceipt $receipt
  $process = Start-Process -FilePath $receipt.Path -ArgumentList '/S' -PassThru -Wait
  if ($process.ExitCode -ne 0) { throw "MyFinHub installer exited with code $($process.ExitCode)." }

  $installedExe = Join-Path $env:LOCALAPPDATA 'Programs\MyFinHub\MyFinHub.exe'
  if (-not (Test-Path -LiteralPath $installedExe -PathType Leaf)) {
    $installedExe = Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Programs') -Filter 'MyFinHub.exe' -Recurse -ErrorAction SilentlyContinue |
      Select-Object -First 1 -ExpandProperty FullName
  }
  if ($installedExe -and (Test-Path -LiteralPath $installedExe -PathType Leaf)) {
    Start-Process -FilePath $installedExe | Out-Null
  } else {
    Write-Warning 'Installation completed, but MyFinHub.exe was not found automatically. Use the MyFinHub Desktop/Start Menu shortcut.'
  }

  Write-Host 'MyFinHub Windows installation completed.' -ForegroundColor Green
  if ($Latest) { Write-Host 'Application code updated from the latest verified GitHub desktop release.' }
  else { Write-Host 'Application code installed from this checked-out source tree.' }
  Write-Host 'Finance data itself synchronizes through the shared Supabase database; reinstalling is not needed for data changes.'
} finally {
  # Only our uniquely named temporary download directory; never existing
  # installation, user configuration, provisioning files or finance data.
  if ($Latest -and (Test-Path -LiteralPath $TempDir)) { Remove-Item -LiteralPath $TempDir -Recurse -Force }
}
