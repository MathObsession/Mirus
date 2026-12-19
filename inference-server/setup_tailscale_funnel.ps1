param([int]$Port = 8000)

$ErrorActionPreference = "Stop"
$Tailscale = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $Tailscale) { throw "Install Tailscale and sign in before setting up Funnel." }
$Secret = $env:C1_BLOOM_API_SECRET
if (-not $Secret) { throw "Set C1_BLOOM_API_SECRET before making the local gateway reachable." }

powercfg /change standby-timeout-ac 0 | Out-Null
powercfg /change hibernate-timeout-ac 0 | Out-Null
tailscale funnel --bg --https=443 --yes "http://127.0.0.1:$Port"
tailscale funnel status
