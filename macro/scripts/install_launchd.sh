#!/usr/bin/env bash
# Install a macOS LaunchAgent that runs `market-heatmap update` on weekdays after the
# U.S. close. launchd uses the Mac's LOCAL time zone: the default 18:45 assumes the
# Mac is on U.S. Eastern time. Pass another HH MM if it is not (e.g. "15 45" on Pacific).
#
#   scripts/install_launchd.sh            # 18:45 local, Mon-Fri
#   scripts/install_launchd.sh 15 45      # 15:45 local (= 18:45 ET on a Pacific-time Mac)
#   scripts/install_launchd.sh --uninstall
#
# If the Mac is asleep at that time, launchd runs the job when it next wakes.
set -euo pipefail

LABEL="com.market-heatmap.update"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
PROJECT="$(cd "$(dirname "$0")/.." && pwd)"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Removed $LABEL"
  exit 0
fi

HOUR="${1:-18}"
MINUTE="${2:-45}"
BIN="$PROJECT/.venv/bin/market-heatmap"
[[ -x "$BIN" ]] || { echo "Missing $BIN - run: python3.11 -m venv .venv && .venv/bin/pip install -e '.[dev]'"; exit 1; }
mkdir -p "$PROJECT/logs" "$HOME/Library/LaunchAgents"

{
  echo '<?xml version="1.0" encoding="UTF-8"?>'
  echo '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
  echo '<plist version="1.0"><dict>'
  echo "  <key>Label</key><string>$LABEL</string>"
  echo "  <key>ProgramArguments</key><array><string>$BIN</string><string>update</string></array>"
  echo "  <key>WorkingDirectory</key><string>$PROJECT</string>"
  echo "  <key>StandardOutPath</key><string>$PROJECT/logs/launchd.out.log</string>"
  echo "  <key>StandardErrorPath</key><string>$PROJECT/logs/launchd.err.log</string>"
  echo "  <key>StartCalendarInterval</key><array>"
  for wd in 1 2 3 4 5; do
    echo "    <dict><key>Weekday</key><integer>$wd</integer><key>Hour</key><integer>$HOUR</integer><key>Minute</key><integer>$MINUTE</integer></dict>"
  done
  echo "  </array>"
  echo '</dict></plist>'
} > "$PLIST"

launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL: weekdays at $HOUR:$(printf %02d "$MINUTE") local time -> $BIN update"
echo "Logs: $PROJECT/logs/launchd.*.log   Run now: launchctl kickstart gui/$(id -u)/$LABEL"
