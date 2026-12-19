param(
  [string]$PromptModel = $env:MODEL_PROMPT_CHAT_PATH,
  [string]$CodeModel = $env:MODEL_CODE_9B_PATH,
  [string]$LlamaServer = $env:LLAMA_SERVER_BIN,
  [string]$Python = ".\.venv\Scripts\python.exe"
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $LlamaServer) { $LlamaServer = "llama-server.exe" }
if (-not (Test-Path $PromptModel)) { throw "Set MODEL_PROMPT_CHAT_PATH to a local 2B–3B GGUF file." }
if (-not (Test-Path $Python)) { throw "Create the inference-server virtual environment and install requirements.txt first." }

$env:MODEL_CODE_9B_PATH = $CodeModel
$env:LLAMA_SERVER_BIN = $LlamaServer
$env:C1_BLOOM_MODELS_DIR = Join-Path $Root ".model-cache"
$env:C1_BLOOM_CLUSTERS_PATH = Join-Path $Root ".data-cache\papers\clusters_80.json"
$env:C1_BLOOM_CALIBRATION_PATH = Join-Path $Root "artifacts\c1_bloom_calibration.json"
$env:PROMPT_CHAT_URL = "http://127.0.0.1:10000/v1/chat/completions"

# Keep the Dell awake while it serves the local models.
powercfg /change standby-timeout-ac 0 | Out-Null
powercfg /change hibernate-timeout-ac 0 | Out-Null

$PromptLayers = if ($env:PROMPT_CHAT_GPU_LAYERS) { $env:PROMPT_CHAT_GPU_LAYERS } else { "24" }
$PromptWatchdog = Start-Job -ArgumentList $LlamaServer, $PromptModel, $PromptLayers, $Root -ScriptBlock {
  param($Server, $Model, $Layers, $WorkingDirectory)
  Set-Location $WorkingDirectory
  $ServerArgs = @("--model", $Model, "--host", "127.0.0.1", "--port", "10000", "--parallel", "4", "--ctx-size", "8192", "-ngl", $Layers)
  while ($true) {
    & $Server @ServerArgs
    Start-Sleep -Seconds 3
  }
}
Write-Host "Prompt/chat model started on loopback port 10000."
Write-Host "The 9B model is started for one gated request at a time and stopped after each request."
Write-Host "Start the gateway with: $Python -m uvicorn main:app --host 127.0.0.1 --port 8000"
Write-Host "Configure C1_BLOOM_API_SECRET before exposing this gateway through Funnel."

try {
  & $Python -m uvicorn main:app --app-dir (Join-Path $PSScriptRoot ".") --host 127.0.0.1 --port 8000 --workers 1
} finally {
  Stop-Job $PromptWatchdog -ErrorAction SilentlyContinue
  Remove-Job $PromptWatchdog -Force -ErrorAction SilentlyContinue
}
