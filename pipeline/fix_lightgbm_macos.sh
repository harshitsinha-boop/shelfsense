#!/usr/bin/env bash
# macOS without Homebrew: LightGBM needs libomp. scikit-learn ships a copy, so reuse it.
# Safe to re-run. Only touches .venv. Not needed on Linux or if `brew install libomp` was run.
set -euo pipefail
cd "$(dirname "$0")/.."
SP=$(.venv/bin/python -c "import sysconfig;print(sysconfig.get_paths()['purelib'])")
LIB="$SP/lightgbm/lib/lib_lightgbm.dylib"
[ -f "$LIB" ] || { echo "lightgbm not installed in .venv"; exit 1; }
cp "$SP/sklearn/.dylibs/libomp.dylib" "$SP/lightgbm/lib/libomp.dylib"
otool -l "$LIB" | grep -q "@loader_path" || install_name_tool -add_rpath @loader_path "$LIB"
codesign --force -s - "$SP/lightgbm/lib/libomp.dylib" "$LIB" 2>/dev/null || true
.venv/bin/python -c "import lightgbm; print('lightgbm', lightgbm.__version__, 'OK')"
