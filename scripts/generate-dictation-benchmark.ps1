[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$OutputDirectory, [switch]$VocabularyCases)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$phrases = @(
    @{ id='pressure'; text='Continue C P A P at five over fifteen centimeters of water. Residual A H I is two point five.'; expected='Continue CPAP at 5/15 centimeters of water residual AHI is 2.5'; critical=@('5/15','2.5') },
    @{ id='bilevel'; text='Change BiPAP to sixteen over eight. The patient denies shortness of breath and chest pain.'; expected='Change BiPAP to 16/8 the patient denies shortness of breath and chest pain'; critical=@('16/8','denies') },
    @{ id='dose'; text='Take two point five milligrams nightly. Do not increase to twenty five milligrams.'; expected='Take 2.5 milligrams nightly do not increase to 25 milligrams'; critical=@('2.5','25','not') },
    @{ id='sleep'; text='Obstructive sleep apnea with excessive daytime sleepiness. Continue modafinil and review the polysomnography results.'; expected='Obstructive sleep apnea with excessive daytime sleepiness continue modafinil and review the polysomnography results'; critical=@('modafinil','polysomnography') },
    @{ id='metrics'; text='Usage greater than four hours is ninety three percent. Mask leak is twelve point six liters per minute.'; expected='Usage greater than 4 hours is 93 percent mask leak is 12.6 liters per minute'; critical=@('93','12.6') },
    @{ id='commands'; text='Assessment colon new line sleep apnea period new paragraph continue therapy comma follow up in six weeks period'; expected="Assessment:`nSleep apnea.`n`nContinue therapy, follow up in 6 weeks."; critical=@('6') }
)
if ($VocabularyCases) {
    $phrases += @(
        @{ id='armodafinil'; text='The patient takes armodafinil in the morning.'; expected='The patient takes armodafinil in the morning'; critical=@('armodafinil') },
        @{ id='solriamfetol'; text='The patient stopped solriamfetol because of side effects.'; expected='The patient stopped solriamfetol because of side effects'; critical=@('solriamfetol','stopped') },
        @{ id='pitolisant'; text='Discuss pitolisant at the next appointment.'; expected='Discuss pitolisant at the next appointment'; critical=@('pitolisant') },
        @{ id='oxybate'; text='The patient is not taking sodium oxybate.'; expected='The patient is not taking sodium oxybate'; critical=@('sodium','oxybate','not') },
        @{ id='negative'; text='The patient denies chest pain. Continue the current therapy and follow up next month.'; expected='The patient denies chest pain continue the current therapy and follow up next month'; critical=@('denies') }
    )
}
$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = @($speaker.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'en-US' } | Select-Object -First 2)
$manifest = @()
try {
    foreach ($voice in $voices) {
        $speaker.SelectVoice($voice.VoiceInfo.Name)
        $speaker.Rate = 0
        foreach ($phrase in $phrases) {
            $id = ($voice.VoiceInfo.Name -replace '[^A-Za-z0-9]','') + '-' + $phrase.id
            $path = Join-Path $OutputDirectory ($id + '.wav')
            $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
            $speaker.SetOutputToWaveFile($path,$format)
            $speaker.Speak($phrase.text)
            $speaker.SetOutputToNull()
            $manifest += @{ id=$id; voice=$voice.VoiceInfo.Name; file=($id + '.wav'); spoken=$phrase.text; expected=$phrase.expected; critical=$phrase.critical }
        }
    }
} finally { $speaker.Dispose() }
$manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'manifest.json') -Encoding UTF8
Write-Output "Generated $($manifest.Count) synthetic clips."
