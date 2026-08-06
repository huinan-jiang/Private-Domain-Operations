#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PLIST_NAME="com.zebra.private-push.check.plist"
TEMPLATE="$SCRIPT_DIR/com.zebra.private-push.check.example.plist"
TARGET="$HOME/Library/LaunchAgents/$PLIST_NAME"

mkdir -p "$PROJECT_DIR/logs"
mkdir -p "$HOME/Library/LaunchAgents"

cp "$TEMPLATE" "$TARGET"
plutil -lint "$TARGET" >/dev/null

launchctl unload "$TARGET" >/dev/null 2>&1 || true
launchctl load "$TARGET"

echo "已安装并加载: $TARGET"
echo "巡检策略: 每天 10:00，未来 7 天，通知，并自动同步缺失 taskId。"
echo ""
echo "查看任务:"
echo "  launchctl list | grep com.zebra.private-push.check"
echo ""
echo "手动触发:"
echo "  launchctl start com.zebra.private-push.check"
echo ""
echo "查看日志:"
echo "  tail -f \"$PROJECT_DIR/logs/campaign-check.out.log\""
echo "  tail -f \"$PROJECT_DIR/logs/campaign-check.err.log\""
