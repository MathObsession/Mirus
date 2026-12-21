"""Download immutable, public C1 Bloom scoring artifacts during image build."""

from __future__ import annotations

import json
import os
import subprocess
import tarfile
from pathlib import Path

from huggingface_hub import hf_hub_download, snapshot_download


ROOT = Path("/opt/mirus")
SOURCE = ROOT / "source"
MODELS = ROOT / "models"
DATA = ROOT / "data"
MODEL_REPO = "alejandrohdez/alien-models"
MODEL_REVISION = "a2017dfad0cccbd69b93580d242022d2170ff614"
DATA_REPO = "alejandrohdez/alien-data"
DATA_REVISION = "7a285c63365966fc5c18f2df42fc8eb0bd29f37d"
SOURCE_REPO = "https://github.com/alejandrohdez00/alien-space-of-science.git"
SOURCE_REVISION = "9007d03167cdc0cd4963f1a649b2f7e3f290b6a1"


def main() -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    token = os.environ.get("HF_TOKEN") or None
    subprocess.run(
        ["git", "clone", "--filter=blob:none", SOURCE_REPO, str(SOURCE)],
        check=True,
    )
    subprocess.run(["git", "-C", str(SOURCE), "checkout", "--detach", SOURCE_REVISION], check=True)
    snapshot_download(
        repo_id=MODEL_REPO,
        repo_type="model",
        revision=MODEL_REVISION,
        allow_patterns=["coherence_model/*", "availability_model/*"],
        local_dir=MODELS,
        token=token,
    )
    DATA.mkdir(parents=True, exist_ok=True)
    archive = hf_hub_download(
        repo_id=DATA_REPO,
        repo_type="dataset",
        filename="papers.tar.gz",
        revision=DATA_REVISION,
        token=token,
        local_dir=DATA / "downloads",
    )
    with tarfile.open(archive, "r:gz") as tar:
        member = next((item for item in tar.getmembers() if item.name.rstrip("/") == "papers/clusters_80.json"), None)
        if member is None or not member.isfile():
            raise RuntimeError("The frozen vocabulary file is missing from the released dataset.")
        extracted = tar.extractfile(member)
        if extracted is None:
            raise RuntimeError("Could not read the frozen vocabulary file.")
        clusters = json.loads(extracted.read())
    if len(clusters.get("clusters", {})) != 273:
        raise RuntimeError("The released vocabulary does not contain 273 clusters.")
    (DATA / "clusters_80.json").write_text(json.dumps(clusters, separators=(",", ":")), encoding="utf-8")
    (ROOT / "assets.lock").write_text(
        f"source={SOURCE_REVISION}\nmodel={MODEL_REVISION}\ndata={DATA_REVISION}\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
