$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $PSScriptRoot ('.release-' + [Guid]::NewGuid())
$archive = Join-Path $PSScriptRoot ('medi-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.tar.gz')
$previousApiUrl = $env:VITE_API_URL

if (Test-Path -LiteralPath $archive) {
    throw "Release already exists at $archive."
}

New-Item -ItemType Directory -Path $stage | Out-Null
try {
    # Each hosted web app sends API and Socket.IO requests to its own origin.
    $env:VITE_API_URL = ''
    foreach ($app in 'frontend', 'dashboard') {
        $appPath = Join-Path $root $app
        $output = Join-Path $stage $app
        npm --prefix $appPath run build -- --outDir $output
        if ($LASTEXITCODE -ne 0) { throw "Could not build $app." }
    }

    $backendSource = Join-Path $root 'backend'
    $backendOutput = Join-Path $stage 'backend'
    $deployOutput = Join-Path $stage 'deploy'
    New-Item -ItemType Directory -Path $backendOutput, $deployOutput | Out-Null
    $backendFiles = @(
        'app.js', 'server.js', 'consultationSockets.js', 'package.json', 'package-lock.json',
        'controller', 'database', 'middlewares', 'models', 'router', 'scripts', 'utils'
    )
    foreach ($file in $backendFiles) {
        Copy-Item -LiteralPath (Join-Path $backendSource $file) -Destination $backendOutput -Recurse
    }
    foreach ($file in 'medi.service', 'medi.env.example', 'nginx', 'README.md') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $deployOutput -Recurse
    }

    tar -czf $archive -C $stage .
    if ($LASTEXITCODE -ne 0) { throw "Could not write the release archive." }
    Write-Output "Release created at $archive"
} finally {
    $env:VITE_API_URL = $previousApiUrl
    $actualStage = (Resolve-Path -LiteralPath $stage).Path
    if ($actualStage -ne $stage) { throw "Unexpected staging directory at $actualStage." }
    Remove-Item -LiteralPath $actualStage -Recurse -Force
}
