# Run as a clean, non-interactive Windows test user. Never replace an existing installation.
$ErrorActionPreference = 'Stop'
$build = Join-Path $PSScriptRoot '..\build'
$setup = (Get-Item -LiteralPath (Join-Path $build 'CodePaw-Setup.exe')).FullName
$version = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\package.json') | ConvertFrom-Json).version
$expected = (Get-FileHash -LiteralPath (Join-Path $build 'CodePaw.exe')).Hash
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CodePaw'
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'CodePaw.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'CodePaw.lnk'
foreach ($path in @($key, $menu, $desktop)) {
    if (Test-Path -LiteralPath $path) { throw "Refusing to change existing installation or shortcut: $path" }
}

function Invoke-SetupProcess([string]$file, [string]$arguments) {
    $process = Start-Process -FilePath $file -ArgumentList $arguments -Environment $testProfile -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw "$file returned $($process.ExitCode)" }
}

function Test-InstalledCopy([string]$dir) {
    # Resolve any 8.3 components after Setup has created the directory.
    $dir = [IO.Path]::GetFullPath($dir)
    $registration = Get-ItemProperty -LiteralPath $key
    if ($registration.InstallLocation -ne $dir -or $registration.DisplayVersion -ne $version) {
        throw "Expected $dir ($version), registered $($registration.InstallLocation) ($($registration.DisplayVersion))"
    }
    $exe = Join-Path $dir 'CodePaw.exe'
    if ((Get-FileHash -LiteralPath $exe).Hash -ne $expected) { throw 'Installed binary differs from build' }
    if (!(Test-Path -LiteralPath $menu) -or (Test-Path -LiteralPath $desktop)) { throw 'Unexpected shortcuts' }
    # WScript.Shell replaces characters outside the current ANSI code page with '?'.
    $shell = New-Object -ComObject Shell.Application
    $parent = $shell.NameSpace([IO.Path]::GetDirectoryName($menu))
    $target = $parent.ParseName([IO.Path]::GetFileName($menu)).GetLink.Path
    if ($target -ne $exe) { throw "Wrong Start menu target: $target (expected $exe)" }
}

$id = [guid]::NewGuid().ToString('N')
$root = Join-Path ([IO.Path]::GetTempPath()) "CodePaw-$id"
$testProfile = @{ APPDATA = (Join-Path $root 'Roaming'); LOCALAPPDATA = (Join-Path $root 'Local') }
$location = Join-Path $testProfile.APPDATA 'CodePaw\workspace-location.json'
$data = Join-Path $root '数据 目录 🐈'
$database = Join-Path $data 'codepaw.db'
$markers = @()
New-Item -ItemType Directory -Path $root | Out-Null
try {
    foreach ($profile in $testProfile.Values) {
        $dir = Join-Path $profile 'CodePaw'
        New-Item -ItemType Directory -Path $dir | Out-Null
        $marker = Join-Path $dir "test-$id.txt"
        New-Item -ItemType File -Path $marker -Value $id | Out-Null
        $markers += $marker
    }
    $fs = New-Object -ComObject Scripting.FileSystemObject
    foreach ($folder in @('安装 测试 🐈', 'reinstall')) {
        $parent = if ($folder -eq 'reinstall') { $root } else { $fs.GetFolder($root).ShortPath }
        $dir = Join-Path $parent $folder
        if ($folder -eq 'reinstall') {
            Invoke-SetupProcess $setup "/S /D=$dir"
        } else {
            Invoke-SetupProcess $setup "/S /DATA=`"$data`" /D=$dir"
        }
        Test-InstalledCopy $dir
        $paths = Get-Content -LiteralPath $location -Raw -Encoding utf8 | ConvertFrom-Json
        if ($paths.current -ne $data -or $paths.pending -or !(Test-Path -LiteralPath $database)) {
            throw 'Installer did not preserve the selected data directory'
        }
        $dbHash = (Get-FileHash -LiteralPath $database).Hash
        $extra = Join-Path $dir 'unrelated.txt'
        New-Item -ItemType File -Path $extra -Value $id | Out-Null
        # Running setup again must use the registered location.
        Invoke-SetupProcess $setup '/S'
        Test-InstalledCopy $dir
        Invoke-SetupProcess (Join-Path $dir 'CodePaw-Uninstall.exe') '/S'
        if ((Get-FileHash -LiteralPath $database).Hash -ne $dbHash -or !(Test-Path -LiteralPath $location)) {
            throw 'Upgrade or uninstall changed the selected workspace'
        }
        foreach ($path in @($key, $menu, (Join-Path $dir 'CodePaw.exe'), (Join-Path $dir 'CodePaw-Uninstall.exe'))) {
            if (Test-Path -LiteralPath $path) { throw "Uninstall did not remove $path" }
        }
        foreach ($path in @($extra) + $markers) {
            if ((Get-Content -Raw -LiteralPath $path) -ne $id) { throw "Uninstall altered $path" }
        }
        Remove-Item -LiteralPath $extra
        [IO.Directory]::Delete($dir)
        Write-Output "Install, upgrade, uninstall and user data retention passed in $folder"
    }
} finally {
    # Windows may create Shell caches in the temporary profiles.
    $testRoot = Get-Item -LiteralPath $root
    foreach ($profile in $testProfile.Values) {
        $item = Get-Item -LiteralPath $profile
        if ($item.LinkType -or $item.Parent.FullName -ne $testRoot.FullName -or $testRoot.Name -ne "CodePaw-$id") {
            throw "Unexpected test profile path: $profile"
        }
        Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
    if (Test-Path -LiteralPath $database) {
        Remove-Item -LiteralPath $database
        [IO.Directory]::Delete($data)
    }
    if (!(Get-ChildItem -LiteralPath $root -Force)) {
        [IO.Directory]::Delete($root)
    }
}
