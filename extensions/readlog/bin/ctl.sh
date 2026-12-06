#!/bin/sh
# ReadLog 管理脚本：install | start | stop | restart | open | sync | status | diag | uninstall
BIN="$(cd "$(dirname "$0")" && pwd)"
. "$BIN/common.sh"
RUN="$RL_HOME/bin"

running() {
  pid=$(cat "$RL_HOME/daemon.pid" 2>/dev/null)
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

do_start() {
  running && return 0
  if [ -f /etc/upstart/readlog.conf ] && command -v start >/dev/null 2>&1; then
    start readlog >/dev/null 2>&1
  fi
  sleep 1
  running || { nohup sh "$RUN/daemon.sh" >/dev/null 2>&1 & }
}

do_stop() {
  if [ -f /etc/upstart/readlog.conf ] && command -v stop >/dev/null 2>&1; then
    stop readlog >/dev/null 2>&1
  fi
  running && kill "$(cat "$RL_HOME/daemon.pid")" 2>/dev/null
  sleep 1
}

do_install() {
  # 1. 脚本复制到运行目录
  cp -f "$RL_EXT"/bin/*.sh "$RUN/"
  # 2. 界面装进 Mesquite 应用目录并注册
  mkdir -p "$RL_APP_DIR"
  cp -f "$RL_EXT"/app/* "$RL_APP_DIR/"
  sqlite3 /var/local/appreg.db <<SQL
INSERT OR IGNORE INTO interfaces(interface) VALUES('application');
INSERT OR IGNORE INTO handlerIds(handlerId) VALUES('$RL_APP_ID');
INSERT OR REPLACE INTO properties(handlerId,name,value) VALUES('$RL_APP_ID','lipcId','$RL_APP_ID');
INSERT OR REPLACE INTO properties(handlerId,name,value) VALUES('$RL_APP_ID','command','/usr/bin/mesquite -l $RL_APP_ID -c file://$RL_APP_DIR/');
INSERT OR REPLACE INTO properties(handlerId,name,value) VALUES('$RL_APP_ID','supportedOrientation','U');
SQL
  # 3. 开机自启（需要临时把系统分区挂成可写）
  if [ -d /etc/upstart ] && ! cmp -s "$RL_EXT/upstart/readlog.conf" /etc/upstart/readlog.conf; then
    mntroot rw >/dev/null 2>&1
    cp -f "$RL_EXT/upstart/readlog.conf" /etc/upstart/readlog.conf
    mntroot ro >/dev/null 2>&1
  fi
  echo 1 > "$RL_HOME/installed"
  cp -f "$RL_EXT/VERSION" "$RL_HOME/version" 2>/dev/null
  log "installed"
}

case "$1" in
  install)
    do_stop; do_install; do_start
    notify "ReadLog installed, tracking started" ;;
  start)
    [ -f "$RL_HOME/installed" ] || do_install
    do_start; notify "ReadLog: tracking on" ;;
  stop)
    do_stop; notify "ReadLog: tracking off" ;;
  restart)
    do_stop; cp -f "$RL_EXT"/bin/*.sh "$RUN/"; do_start; notify "ReadLog: restarted" ;;
  open)
    # 首次使用、或者复制了新版本进来（VERSION 变了）：自动安装/更新
    if [ ! -f "$RL_HOME/installed" ] || ! cmp -s "$RL_EXT/VERSION" "$RL_HOME/version"; then
      do_stop; do_install
    fi
    # 配置改过：重启后台记录，让新配置立刻生效（不需要 KUAL）
    if running && [ -r "$RL_HOME/config.txt" ] && [ "$(cksum < "$RL_HOME/config.txt")" != "$(cat "$RL_HOME/config.sum" 2>/dev/null)" ]; then
      log "config changed, restarting"; do_stop
    fi
    running || do_start
    sh "$RUN/build.sh"
    # 把记录备份一份到 USB 可见的位置，连电脑就能拷走
    mkdir -p "$RL_EXT/backup" && cp -f "$RL_HOME"/data/sessions_*.tsv "$RL_EXT/backup/" 2>/dev/null
    # 关掉留在后台的旧界面，保证每次打开都是最新数据和最新版本
    for pid in $(ps 2>/dev/null | grep "[m]esquite -l $RL_APP_ID" | awk '{print $1}'); do kill "$pid" 2>/dev/null; done
    sleep 1
    lipc-set-prop com.lab126.appmgrd start "app://$RL_APP_ID"
    # 没有 KUAL 也能用：每次打开时，后台顺便同步一次、并刷新诊断信息
    ( [ -n "$WEBDAV_URL" ] && sh "$RUN/sync.sh" quiet; sh "$0" diag now nowait ) >/dev/null 2>&1 &
    ;;
  sync)
    sh "$RUN/sync.sh" ;;
  status)
    n=$(cat "$LOCAL_FILE" 2>/dev/null | wc -l)
    if running; then s=on; else s=off; fi
    notify "ReadLog $DEVICE_NAME: $s, $n sessions" ;;
  diag)
    # KUAL 本身会让你离开书本，所以先等 45 秒：点完后请立刻打开一本书
    if [ "$2" != now ]; then
      notify "ReadLog: open a book now, diag in 45s"
      nohup sh "$0" diag now >/dev/null 2>&1 &
      exit 0
    fi
    [ "$3" = nowait ] || sleep 45
    f="$RL_EXT/diag.txt"
    {
      echo "== ReadLog diag $(date) =="
      echo "device: $DEVICE_NAME"
      echo "running: $(running && echo yes || echo no)"
      echo "powerd state: $(lget com.lab126.powerd state)"
      echo "activeApp: $(lget com.lab126.appmgrd activeApp)"
      echo "apps seen: $(cat "$RL_HOME/apps_seen" 2>/dev/null | tr '\n' ' ')"
      echo "version: $(cat "$RL_HOME/version" 2>/dev/null)"
      echo "wifi: $(lget com.lab126.wifid cmState)"
      echo "current_book: $(current_book)"
      echo "font detected: $(cat "$RL_HOME/font_detected" 2>/dev/null)"
      echo "font prefs: $(grep -rhiE 'font' /var/local/java/prefs /mnt/us/system/com.amazon.ebook.booklet.reader 2>/dev/null | head -n 8 | tr '\n' ' ')"
      command -v fc-list >/dev/null && echo "fonts: $(fc-list : family 2>/dev/null | sort -u | tr '\n' ';')"
      echo "sqlite3: $(sqlite3 -version 2>&1 | head -1)"
      echo "curl: $(curl --version 2>&1 | head -1)"
      echo "sessions: $(cat "$LOCAL_FILE" 2>/dev/null | wc -l)"
      echo "remote files: $(ls "$RL_HOME/remote" 2>/dev/null | tr '\n' ' ')"
      echo "== last log =="
      tail -n 30 "$RL_HOME/readlog.log" 2>/dev/null
    } > "$f" 2>&1
    [ "$3" = nowait ] || notify "ReadLog: wrote extensions/readlog/diag.txt" ;;
  uninstall)
    mkdir -p "$RL_EXT/backup" && cp -f "$RL_HOME"/data/sessions_*.tsv "$RL_EXT/backup/" 2>/dev/null
    do_stop
    if [ -f /etc/upstart/readlog.conf ]; then
      mntroot rw >/dev/null 2>&1; rm -f /etc/upstart/readlog.conf; mntroot ro >/dev/null 2>&1
    fi
    sqlite3 /var/local/appreg.db "DELETE FROM properties WHERE handlerId='$RL_APP_ID'; DELETE FROM handlerIds WHERE handlerId='$RL_APP_ID';"
    rm -rf "$RL_APP_DIR" "$RUN" "$RL_HOME/installed"
    notify "ReadLog removed, records in extensions/readlog/backup" ;;
  *)
    echo "usage: $0 install|start|stop|restart|open|sync|status|diag|uninstall" ;;
esac
