"""
Fails if any secret value from the local config files appears in files git would publish.
Prints only variable names and file paths, never values.
  python scripts/scan-secrets.py           # scan all tracked + staged files
"""
import re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES = [ROOT / "web/.env.local", ROOT / "family-app/.env.local", ROOT / "ThandaGrid_main/mobile/.env.local"]
FIRMWARE = ROOT / "firmware/ThandaPuck/secrets.h"
# values that are not secret (addresses, usernames, switches) are skipped
PUBLIC = re.compile(r"(_URL|_HOST|_PORT|USERNAME|_USER|USE_MOCK|DEVICE_ID|MODEL|ENABLED|_BASE|REPO|VIDEO|ORIGINS|PROJECT_ID|AUTH_DOMAIN|STORAGE_BUCKET|SSID)$")

secrets = {}
for f in SOURCES:
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            m = re.match(r"\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$", line)
            if m and not PUBLIC.search(m.group(1)):
                v = m.group(2).strip().strip('"').strip("'")
                if len(v) >= 8:
                    secrets[f"{f.parent.name}/{f.name}:{m.group(1)}"] = v
if FIRMWARE.exists():
    for m in re.finditer(r'#define\s+([A-Z0-9_]+)\s+"([^"]*)"', FIRMWARE.read_text(encoding="utf-8")):
        if not PUBLIC.search(m.group(1)) and len(m.group(2)) >= 8 and m.group(2) not in ("device-password", "your-wifi-password", "same-value-as-TELEMETRY_SECRET"):
            secrets[f"secrets.h:{m.group(1)}"] = m.group(2)

files = subprocess.run(["git", "ls-files", "--cached"], cwd=ROOT, capture_output=True, text=True).stdout.splitlines()
hits = []
for rel in files:
    p = ROOT / rel
    if not p.is_file() or p.stat().st_size > 20_000_000:
        continue
    try:
        text = p.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        continue
    for name, value in secrets.items():
        if value in text:
            hits.append((rel, name))

print(f"checked {len(files)} files against {len(secrets)} secret values")
for rel, name in hits:
    print(f"  SECRET FOUND: value of {name} in {rel}")
sys.exit(1 if hits else 0)
