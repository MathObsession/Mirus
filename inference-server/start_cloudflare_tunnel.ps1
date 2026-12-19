param(
  [ValidateRange(1024, 65535)][int]$Port = 8000,
  [string]$Root = 'C:\Server\Mirus',
  [string]$TokenFile = $env:MIRUS_TUNNEL_TOKEN_FILE
)

$ErrorActionPreference = 'Stop'
if (-not ([IO.Path]::GetFullPath($Root)).StartsWith('C:\Server\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Keep the tunnel executable, configuration, and logs inside C:\Server.'
}
$Cloudflared = Join-Path $Root 'tools\cloudflared.exe'
$Logs = Join-Path $Root 'logs'
New-Item -ItemType Directory -Force -Path $Logs | Out-Null
if (-not (Test-Path $Cloudflared)) { throw 'Install the portable cloudflared.exe in C:\Server\Mirus\tools first.' }

# Verify that the public origin requires the application secret before opening it.
$Protected = $false
for ($Attempt = 0; $Attempt -lt 30; $Attempt++) {
  try { Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 | Out-Null; break }
  catch {
    if ($_.Exception.Response) { $Protected = [int]$_.Exception.Response.StatusCode -eq 401; break }
    Start-Sleep -Seconds 2
  }
}
if (-not $Protected) { throw 'The gateway must be running on loopback and reject unsigned requests with HTTP 401.' }

$TunnelArgs = @('tunnel', '--no-autoupdate', '--protocol', 'http2', '--metrics', '127.0.0.1:20100', '--logfile', (Join-Path $Logs 'cloudflared.log'))
if ($TokenFile) {
  if (-not ([IO.Path]::GetFullPath($TokenFile)).StartsWith('C:\Server\', [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $TokenFile)) {
    throw 'The named tunnel token file must exist inside C:\Server.'
  }
  $TunnelArgs += @('run', '--token-file', $TokenFile)
} else {
  # Quick Tunnel URLs change after restarts and do not support SSE.
  # Configure a named tunnel and stable hostname before relying on production uptime.
  $TunnelArgs += @('--url', "http://127.0.0.1:$Port")
}

while ($true) {
  & $Cloudflared @TunnelArgs
  Start-Sleep -Seconds 10
}
