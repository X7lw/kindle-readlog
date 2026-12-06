#!/bin/sh
# ReadLog 记录守护进程：每 TICK 秒采样一次，屏幕亮着且在阅读器里就记到当前这本书上。
# 记录格式（每行一段阅读，TAB 分隔）：开始 结束 设备 书key 结束进度% 书名 开始进度%

BIN="$(cd "$(dirname "$0")" && pwd)"
. "$BIN/common.sh"

CUR="$RL_TMP/current"      # 进行中的片段放在内存盘，减少闪存写入
echo $$ > "$RL_HOME/daemon.pid"
dirty=0

flush() {
  [ -s "$CUR" ] || return 0
  # 变量名加 f 前缀，避免覆盖主循环里的 k/p/t
  IFS="$TAB" read -r fs fe fk fp fsp ft < "$CUR"
  if [ -n "$fe" ] && [ $((fe - fs)) -ge "$MIN_SESSION" ]; then
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$fs" "$fe" "$DEVICE_NAME" "$fk" "$fp" "$ft" "$fsp" >> "$LOCAL_FILE"
    log "session $((fe - fs))s  $ft"
    dirty=1
  fi
  rm -f "$CUR"
}

on_exit() { flush; sh "$BIN/build.sh"; rm -f "$RL_HOME/daemon.pid"; exit 0; }
trap on_exit TERM INT HUP

log "daemon start ($DEVICE_NAME)"
# 记下启动时用的配置，打开“阅读统计”时据此判断配置是否改过（改过就重启本程序）
cksum < "$RL_HOME/config.txt" > "$RL_HOME/config.sum" 2>/dev/null
flush
sh "$BIN/build.sh"
last_sync=0

while :; do
  now=$(date +%s)
  book=""
  if [ "$(lget com.lab126.powerd state)" = "active" ]; then
    app=$(lget com.lab126.appmgrd activeApp)
    if [ -n "$app" ] && ! grep -qxF "$app" "$RL_HOME/apps_seen" 2>/dev/null; then
      echo "$app" >> "$RL_HOME/apps_seen"; log "app seen: $app"
    fi
    case "$app" in
      *"$READER_PATTERN"*) book=$(current_book) ;;
    esac
  fi

  if [ -n "$book" ]; then
    k=${book%%"$TAB"*}; rest=${book#*"$TAB"}
    p=${rest%%"$TAB"*}; t=${rest#*"$TAB"}
    started=$now; startp=$p
    if [ -s "$CUR" ]; then
      IFS="$TAB" read -r cs ce ck cp csp ct < "$CUR"
      if [ "$ck" = "$k" ] && [ $((now - ce)) -le "$GAP" ]; then
        started=$cs; startp=$csp
      else
        flush
      fi
    fi
    printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$started" "$now" "$k" "$p" "$startp" "$t" > "$CUR.tmp" && mv "$CUR.tmp" "$CUR"
  elif [ -s "$CUR" ]; then
    IFS="$TAB" read -r cs ce ck cp csp ct < "$CUR"
    [ $((now - ce)) -gt "$GAP" ] && flush
  fi

  if [ "$dirty" = 1 ]; then
    sh "$BIN/build.sh"
    dirty=0
    last_sync=0     # 有新记录：联网时尽快推上去
  fi

  if [ -n "$WEBDAV_URL" ] && [ $((now - last_sync)) -ge "$SYNC_INTERVAL" ] && wifi_up; then
    sh "$BIN/sync.sh" quiet && last_sync=$now || last_sync=$((now - SYNC_INTERVAL + 300))
  fi

  sleep "$TICK" &
  wait $!
done
