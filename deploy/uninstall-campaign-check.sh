#!/usr/bin/env bash
set -euo pipefail

PLIST_NAME="com.zebra.private-push.check.plist"
TARGET="$HOME/Library/LaunchAgents/$PLIST_NAME"

launchctl unload "$TARGET" >/dev/null 2>&1 || true
rm -f "$TARGET"

echo "已卸载: $TARGET"
