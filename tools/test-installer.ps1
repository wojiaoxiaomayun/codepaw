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
    $process = Start-Process -FilePath $file -ArgumentList $arguments -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw "$file returned $($process.ExitCode)" }
}

function Test-InstalledCopy([string]$dir) {
    $registration = Get-ItemProperty -LiteralPath $key
    if ($registration.InstallLocation -ne $dir -or $registration.DisplayVersion -ne $version) {
        throw 'Incorrect installation location or version'
    }
    $exe = Join-Path $dir 'CodePaw.exe'
    if ((Get-FileHash -LiteralPath $exe).Hash -ne $expected) { throw 'Installed binary differs from build' }
    if (!(Test-Path -LiteralPath $menu) -or (Test-Path -LiteralPath $desktop)) { throw 'Unexpected shortcuts' }
    $shell = New-Object -ComObject WScript.Shell
    if ($shell.CreateShortcut($menu).TargetPath -ne $exe) { throw 'Wrong Start menu target' }
}

$id = [guid]::NewGuid().ToString('N')
$root = Join-Path ([IO.Path]::GetTempPath()) "CodePaw-$id"
$markers = @()
$newDirs = @()
try {
    foreach ($profile in @($env:LOCALAPPDATA, $env:APPDATA)) {
        $dir = Join-Path $profile 'CodePaw'
        if (!(Test-Path -LiteralPath $dir)) {
            New-Item -ItemType Directory -Path $dir | Out-Null
            $newDirs += $dir
        }
        $marker = Join-Path $dir "test-$id.txt"
        New-Item -ItemType File -Path $marker -Value $id | Out-Null
        $markers += $marker
    }
    foreach ($folder in @('安装 测试', 'reinstall')) {
        $dir = Join-Path $root $folder
        Invoke-SetupProcess $setup "/S /D=$dir"
        Test-InstalledCopy $dir
        $extra = Join-Path $dir 'unrelated.txt'
        New-Item -ItemType File -Path $extra -Value $id | Out-Null
        # Running setup again must use the registered location.
        Invoke-SetupProcess $setup '/S'
        Test-InstalledCopy $dir
        Invoke-SetupProcess (Join-Path $dir 'CodePaw-Uninstall.exe') '/S'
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
    [IO.Directory]::Delete($root)
} finally {
    foreach ($marker in $markers) {
        if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker }
    }
    foreach ($dir in $newDirs) {
        if ((Test-Path -LiteralPath $dir) -and !(Get-ChildItem -LiteralPath $dir -Force)) {
            [IO.Directory]::Delete($dir)
        }
    }
}
