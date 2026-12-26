#!/usr/bin/env bash
# Provision mirus-model on the VM (run as the VM admin user, from ~/mirus-model).
set -euo pipefail
cd "$(dirname "$0")"

sudo apt-get update -qq
sudo apt-get install -y -qq python3-venv python3-pip ca-certificates >/dev/null

# B2ats_v2 has limited RAM; a 16 GB swap file absorbs the model plus
# sandbox sessions without OOM-killing (swap is slow, but preferable to death).
if ! sudo swapon --show | grep -q '/swapfile'; then
  sudo fallocate -l 16G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

if [ ! -d venv ]; then
  python3 -m venv venv
fi
./venv/bin/pip install -q --upgrade pip
# CPU-only torch wheel (avoids multi-GB CUDA deps)
./venv/bin/pip install -q torch --index-url https://download.pytorch.org/whl/cpu
./venv/bin/pip install -q -r requirements.txt

if ! command -v ngrok >/dev/null; then
  curl -fsSL -o /tmp/ngrok.tgz https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz
  sudo tar xzf /tmp/ngrok.tgz -C /usr/local/bin ngrok
  sudo chmod +x /usr/local/bin/ngrok
fi
# The ngrok authtoken config must already exist at ~/.config/ngrok/ngrok.yml
# for the VM user (never commit it). Without --url the agent uses the
# account's persistent dev domain.

if ! command -v opencode >/dev/null; then
  curl -fsSL -o /tmp/opencode.tgz https://github.com/anomalyco/opencode/releases/latest/download/opencode-linux-x64.tar.gz
  sudo tar xzf /tmp/opencode.tgz -C /usr/local/bin opencode
  sudo chmod +x /usr/local/bin/opencode
fi
mkdir -p ~/.config/opencode ~/mirus-sessions
cp -f opencode.json ~/.config/opencode/opencode.json
# MIRUS_ROUTER_API_KEY must be present in service.env (never commit it).

if ! command -v node >/dev/null; then
  curl -fsSL -o /tmp/node.tar.xz https://nodejs.org/dist/v20.19.0/node-v20.19.0-linux-x64.tar.xz
  sudo tar xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
fi

if ! command -v ollama >/dev/null; then
  curl -fsSL https://ollama.com/install.sh | sh
fi
# No local draft model ships on the VM (cloud/BYOK only).

sudo apt-get install -y -qq bubblewrap >/dev/null
# Preview/GUI support: headless X server + screenshot tool + Python GUI libs.
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq xvfb ffmpeg python3-tk python3-pygame python3-matplotlib >/dev/null || true

if [ ! -d /opt/opencode-sandbox-template/packages ]; then
  sudo mkdir -p /opt/opencode-sandbox-template
  curl -fsSL -o /tmp/opencode-template.tar.gz https://huggingface.co/MathObsession/coral-bloom-1/resolve/main/azure-vm/opencode-template.tar.gz
  sudo tar xzf /tmp/opencode-template.tar.gz -C /opt/opencode-sandbox-template
fi
# The 259MB binary is not shipped in the tarball (it is gitignored in the
# template repo too); reuse the release binary installed above, or fetch it.
if [ ! -x /opt/opencode-sandbox-template/bin/opencode ]; then
  sudo mkdir -p /opt/opencode-sandbox-template/bin
  if [ -x /usr/local/bin/opencode ]; then
    sudo cp /usr/local/bin/opencode /opt/opencode-sandbox-template/bin/opencode
  else
    curl -fsSL -o /tmp/opencode.tgz https://github.com/anomalyco/opencode/releases/latest/download/opencode-linux-x64.tar.gz
    sudo tar xzf /tmp/opencode.tgz -C /opt/opencode-sandbox-template/bin
  fi
  sudo chmod +x /opt/opencode-sandbox-template/bin/opencode
fi
# Language runtimes the sandbox agent and preview checks rely on.
command -v cargo >/dev/null || sudo apt-get install -y -qq cargo >/dev/null || true

sudo cp mirus-model.service /etc/systemd/system/mirus-model.service
sudo cp mirus-ngrok.service /etc/systemd/system/mirus-ngrok.service
sudo systemctl daemon-reload
sudo systemctl disable mirus-tunnel.service 2>/dev/null || true
sudo systemctl enable --now mirus-model.service mirus-ngrok.service
sleep 5
sudo systemctl --no-pager --lines=5 status mirus-model.service || true
curl -s http://127.0.0.1:8000/health || true
echo
echo "setup complete"
