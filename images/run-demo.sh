#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT_PATH="$REPO_ROOT/src/index.ts"

DEMO_DIR="$(mktemp -d /tmp/pi-planner-executor-demo.XXXXXX)"
AGENT_DIR="$(mktemp -d /tmp/pi-planner-executor-agent.XXXXXX)"

cleanup() {
  rm -rf "$DEMO_DIR" "$AGENT_DIR"
}
trap cleanup EXIT

if [ -f "${HOME}/.pi/agent/auth.json" ]; then
  ln -s "${HOME}/.pi/agent/auth.json" "$AGENT_DIR/auth.json"
fi
cat << 'EOF' > "$AGENT_DIR/settings.json"
{
  "quietStartup": true,
  "theme": "dark"
}
EOF

cat << 'EOF' > "$DEMO_DIR/math.js"
export function add(a, b) {
  return a - b
}
EOF

git -C "$DEMO_DIR" init -q
git -C "$DEMO_DIR" config user.name "demo"
git -C "$DEMO_DIR" config user.email "demo@example.com"
git -C "$DEMO_DIR" add math.js
git -C "$DEMO_DIR" commit -q -m "init"

cd "$DEMO_DIR"
PI_CODING_AGENT_DIR="$AGENT_DIR" \
  exec pi \
    --tui-mode fullscreen \
    --no-session \
    --no-extensions \
    --no-mcp \
    --no-skills \
    --no-context-files \
    --model openai-codex/gpt-6.2-sol \
    --thinking low \
    -e "$EXT_PATH"
