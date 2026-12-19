param([string]$Root = 'C:\Server\Mirus')

$ErrorActionPreference = 'Stop'
if (-not ([IO.Path]::GetFullPath($Root)).StartsWith('C:\Server\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Use a working directory inside C:\Server.' }
Set-Location $Root
$ModelDirectory = Join-Path $Root 'models'
$Logs = Join-Path $Root 'logs'
New-Item -ItemType Directory -Force -Path $ModelDirectory, $Logs | Out-Null
$Model = Join-Path $ModelDirectory 'qwen2.5-3b-instruct-q4_k_m.gguf'
$Url = 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf'
if (-not (Test-Path $Model)) {
  & curl.exe --fail --location --retry 3 --silent --show-error $Url --output "$Model.part"
  if ($LASTEXITCODE -ne 0) { throw 'Model download failed. The existing Mac and Host Pool paths remain available.' }
  Move-Item "$Model.part" $Model
}
$Server = (Get-Command llama-server.exe -ErrorAction Stop).Source
# CPU inference avoids exhausting the older GPU. Four slots share an 8192-token context.
while ($true) {
  $ServerArgs = @('--model', ('"' + $Model + '"'), '--alias', 'mirus-prompt-chat', '--host', '127.0.0.1', '--port', '10000', '--parallel', '4', '--ctx-size', '8192', '-ngl', '0')
  Start-Process -FilePath $Server -ArgumentList $ServerArgs -NoNewWindow -Wait -RedirectStandardOutput (Join-Path $Logs 'prompt-model.out.log') -RedirectStandardError (Join-Path $Logs 'prompt-model.err.log')
  Start-Sleep -Seconds 10
}
