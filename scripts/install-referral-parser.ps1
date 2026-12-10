$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'ScribeFlow\referral-parser'
$target = Join-Path $root 'qwen1.5b-b12534'
$model = 'qwen2.5-1.5b-instruct-q4_k_m.gguf'
if ((Test-Path (Join-Path $target $model)) -and (Test-Path (Join-Path $target 'llama-completion.exe'))) {
    Write-Host 'Local Smart Referral is installed.'
    return
}
New-Item -ItemType Directory -Path $root -Force | Out-Null
$stage = New-Item -ItemType Directory -Path (Join-Path $root ([guid]::NewGuid().ToString()))
function Get-VerifiedDownload($url, $destination, $sha) {
    & curl.exe --fail --location --retry 3 --silent --show-error --output $destination $url
    if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $destination).Hash -ne $sha) {
        throw 'Smart Referral download or checksum verification failed.'
    }
}
try {
    Write-Host 'Downloading the local inference runtime and 1.1 GB language model...'
    $archive = Join-Path $stage.FullName 'runtime.zip'
    Get-VerifiedDownload 'https://github.com/ggml-org/llama.cpp/releases/download/b12534/llama-b12534-bin-win-cpu-x64.zip' $archive '0a38f58b15d4b460c3bcb23ece3278e21f14d59692fe9d25cf067abb8d501625'
    Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $stage.FullName 'runtime')
    $exe = Get-ChildItem -LiteralPath (Join-Path $stage.FullName 'runtime') -Filter 'llama-completion.exe' -Recurse | Select-Object -First 1
    if (!$exe) { throw 'Local inference runtime missing from archive.' }
    Get-VerifiedDownload "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/$model" (Join-Path $exe.DirectoryName $model) '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
    [IO.Directory]::Move($exe.DirectoryName, $target)
    Write-Host 'Smart Referral is ready in ScribeFlow.'
} finally {
    if ($stage.Parent.FullName -eq [IO.Path]::GetFullPath($root) -and $stage.Name -match '^[a-f0-9-]{36}$') {
        Remove-Item -LiteralPath $stage.FullName -Recurse -Force
    }
}
