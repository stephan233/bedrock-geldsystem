#!/bin/bash
# Baut dist/Geldsystem.mcaddon und die Anleitung als PDF (macOS mit Google Chrome).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist && rm -f dist/Geldsystem.mcaddon
zip -qr dist/Geldsystem.mcaddon Geld_BP Geld_RP -x "*.DS_Store"
python3 anleitung/bauen.py pdf >/dev/null
echo "Geldsystem gebaut"
