#!/bin/zsh
cd -- "${0:A:h}"
pulse_node="$(command -v node)"
if [[ -z "$pulse_node" ]] || ! "$pulse_node" -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major>22||(major===22&&minor>=13)?0:1)' 2>/dev/null; then
  pulse_node="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
fi
if [[ ! -x "$pulse_node" ]]; then
  print "Node.js 22.13 or later is needed. See README.md."
  read -k 1
  exit 1
fi
"$pulse_node" scripts/launch.mjs
