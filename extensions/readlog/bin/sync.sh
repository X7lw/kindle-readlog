#!/bin/sh
# WebDAV 同步：上传本机文件 sessions_<设备>.tsv，下载其他设备的文件。
# 每台设备只写自己的文件，所以不会互相覆盖。
BIN="$(cd "$(dirname "$0")" && pwd)"
. "$BIN/common.sh"
QUIET="$1"

say() { [ "$QUIET" = quiet ] && log "$*" || { log "$*"; notify "$*"; }; }

if [ -z "$WEBDAV_URL" ]; then
  say "ReadLog: WEBDAV_URL not set in config.txt"; exit 1
fi
case "$WEBDAV_URL" in */) ;; *) WEBDAV_URL="$WEBDAV_URL/" ;; esac

# 简单的锁，防止守护进程和手动同步撞车
LOCK="$RL_TMP/sync.lock"
mkdir "$LOCK" 2>/dev/null || { log "sync: busy"; exit 1; }
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

dav() {
  if [ "$WEBDAV_INSECURE" = 1 ]; then set -- -k "$@"; fi
  curl -s -f -L --connect-timeout 10 --max-time 60 -u "$WEBDAV_USER:$WEBDAV_PASS" "$@"
}

dav -X MKCOL "$WEBDAV_URL" >/dev/null 2>&1   # 目录已存在会返回 405，忽略

if [ -s "$LOCAL_FILE" ]; then
  if ! dav -T "$LOCAL_FILE" "${WEBDAV_URL}sessions_${DEVICE_NAME}.tsv" >/dev/null; then
    say "ReadLog: upload failed (check URL/password)"; exit 1
  fi
fi

list=$(dav -X PROPFIND -H "Depth: 1" "$WEBDAV_URL" | grep -o 'sessions_[A-Za-z0-9_-]*\.tsv' | sort -u)
n=0
for f in $list; do
  [ "$f" = "sessions_${DEVICE_NAME}.tsv" ] && continue
  if dav -o "$RL_TMP/$f" "${WEBDAV_URL}$f"; then
    mv -f "$RL_TMP/$f" "$RL_HOME/remote/$f"; n=$((n + 1))
  fi
done

date +%s > "$RL_HOME/last_sync"
sh "$BIN/build.sh"
say "ReadLog: synced, $n other device(s)"
exit 0
