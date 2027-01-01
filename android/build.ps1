param(
    [Parameter(Mandatory)][string]$Jdk,
    [Parameter(Mandatory)][string]$BuildTools,
    [Parameter(Mandatory)][string]$PlatformJar,
    [Parameter(Mandatory)][string]$KeyStore,
    [Parameter(Mandatory)][string]$Output,
    [string]$Alias = 'endless'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$sdk = (Resolve-Path -LiteralPath $BuildTools).Path
$java = (Resolve-Path -LiteralPath $Jdk).Path
$platform = (Resolve-Path -LiteralPath $PlatformJar).Path
$key = (Resolve-Path -LiteralPath $KeyStore).Path
$outputPath = [IO.Path]::GetFullPath($Output)
if ((Test-Path -LiteralPath $outputPath) -or [IO.Path]::GetExtension($outputPath) -ne '.apk') {
    throw 'Choose a new .apk output path.'
}
if (!$env:ENDLESS_STORE_PASSWORD) { throw 'Provide ENDLESS_STORE_PASSWORD to this process.' }
$env:JAVA_HOME = $java
$work = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("endless-" + [Guid]::NewGuid().ToString('N')))).FullName

function Run($Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$([IO.Path]::GetFileName($Exe)) failed (exit $LASTEXITCODE)." }
}

try {
    foreach ($folder in 'assets','classes','dex') { [void](New-Item -ItemType Directory -Path (Join-Path $work $folder)) }
    $assets = @('index.html','style.css','game.mjs','engine.mjs','view.mjs','atlas.png','icon.svg')
    foreach ($name in $assets) {
        Copy-Item -LiteralPath (Join-Path $root "docs\$name") -Destination "$work\assets"
    }
    Run "$sdk\aapt2.exe" @('compile','--dir',"$PSScriptRoot\res",'-o',"$work\res.zip")
    Run "$sdk\aapt2.exe" @('link','-I',$platform,'--manifest',"$PSScriptRoot\AndroidManifest.xml",'-A',"$work\assets",'-o',"$work\resources.apk","$work\res.zip")
    Run "$java\bin\javac.exe" @('--release','8','-classpath',$platform,'-d',"$work\classes","$PSScriptRoot\src\EndlessActivity.java")
    Run "$java\bin\jar.exe" @('--create','--file',"$work\app.jar",'-C',"$work\classes",'.')
    Run "$sdk\d8.bat" @('--min-api','26','--lib',$platform,'--release','--output',"$work\dex","$work\app.jar")
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $apk = [IO.Compression.ZipFile]::Open("$work\resources.apk", [IO.Compression.ZipArchiveMode]::Update)
    try {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($apk, "$work\dex\classes.dex", 'classes.dex')
    } finally {
        $apk.Dispose()
    }
    Run "$sdk\zipalign.exe" @('-f','4',"$work\resources.apk","$work\aligned.apk")
    Run "$sdk\apksigner.bat" @('sign','--ks',$key,'--ks-key-alias',$Alias,'--ks-pass','env:ENDLESS_STORE_PASSWORD','--v4-signing-enabled','false','--out',"$work\signed.apk","$work\aligned.apk")
    Run "$sdk\apksigner.bat" @('verify','--verbose','--print-certs',"$work\signed.apk")
    Copy-Item -LiteralPath "$work\signed.apk" -Destination $outputPath
    Get-FileHash -LiteralPath $outputPath -Algorithm SHA256
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force
}
