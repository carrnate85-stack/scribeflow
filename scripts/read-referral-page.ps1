param([int]$Width, [int]$Height)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Foundation, ContentType=WindowsRuntime]
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (!$engine) { throw "Windows OCR language unavailable" }
$pixels = New-Object byte[] ($Width * $Height)
$inputStream = [Console]::OpenStandardInput()
$offset = 0
while ($offset -lt $pixels.Length) {
    $read = $inputStream.Read($pixels, $offset, $pixels.Length - $offset)
    if (!$read) { throw "Incomplete page" }
    $offset += $read
}
$buffer = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($pixels)
$bitmap = [Windows.Graphics.Imaging.SoftwareBitmap]::CreateCopyFromBuffer($buffer, [Windows.Graphics.Imaging.BitmapPixelFormat]::Gray8, $Width, $Height)
try {
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $task = $asTask.MakeGenericMethod([Windows.Media.Ocr.OcrResult]).Invoke($null, @($engine.RecognizeAsync($bitmap)))
    $result = $task.GetAwaiter().GetResult()
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
    foreach ($line in $result.Lines) { [Console]::WriteLine($line.Text) }
} finally {
    $bitmap.Dispose()
    [Array]::Clear($pixels, 0, $pixels.Length)
}
