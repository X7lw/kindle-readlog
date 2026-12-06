# ReadLog 公共变量与函数（被其他脚本 source）
# 路径都可用环境变量覆盖，方便在电脑上测试。

RL_EXT="${RL_EXT:-/mnt/us/extensions/readlog}"     # 用户可见的安装目录（KUAL 扩展）
RL_HOME="${RL_HOME:-/var/local/readlog}"           # 运行目录（不受 USB/MTP 影响）
RL_APP_ID="com.readlog.gantt"
RL_APP_DIR="${RL_APP_DIR:-/var/local/mesquite/readlog}"
CC_DB="${CC_DB:-/var/local/cc.db}"
RL_TMP="${RL_TMP:-/tmp/readlog}"
TAB="$(printf '\t')"

mkdir -p "$RL_HOME/data" "$RL_HOME/remote" "$RL_HOME/bin" "$RL_TMP" 2>/dev/null

# ---- 默认配置 ----
TICK=30                # 采样间隔（秒）
GAP=120                # 同一本书两次采样间隔超过这个秒数，就算新的一段
MIN_SESSION=60         # 短于这个秒数的片段不记录
READER_PATTERN="reader"  # activeApp 包含这个字符串即视为“正在阅读”
SYNC_INTERVAL=3600     # 自动同步最小间隔（秒）
WEBDAV_URL=""
WEBDAV_USER=""
WEBDAV_PASS=""
WEBDAV_INSECURE=0
DEVICE_NAME=""
TZ_OFFSET=""           # 例如 +0800；留空用系统时区
LEVELS="30 60 90 120"  # 色块分档（分钟）
FONT="auto"            # auto=跟随阅读器字体；也可填字体名或 .ttf 路径
ROWS_PER_PAGE=0        # 每页几本书，0=按屏幕自动

# 配置优先读 USB 区的，读不到再用运行目录里的副本
if [ -r "$RL_EXT/config.txt" ]; then
  cp -f "$RL_EXT/config.txt" "$RL_HOME/config.txt" 2>/dev/null
fi
# 去掉 Windows 记事本可能带来的 \r
if [ -r "$RL_HOME/config.txt" ]; then
  # 去掉 \r，并把 Mac“文本编辑”自动换成的弯引号 “ ” ‘ ’ 改回直引号
  tr -d '\r' < "$RL_HOME/config.txt" | sed -e 's/“/"/g' -e 's/”/"/g' -e "s/‘/'/g" -e "s/’/'/g" > "$RL_TMP/config.sh" && . "$RL_TMP/config.sh"
fi

# ---- 设备名 ----
if [ -z "$DEVICE_NAME" ]; then
  if [ -s "$RL_HOME/device" ]; then
    DEVICE_NAME=$(cat "$RL_HOME/device")
  else
    sn=$(cat /proc/usid 2>/dev/null | tr -cd 'A-Za-z0-9' | tail -c 4)
    [ -z "$sn" ] && sn=$(date +%s | tail -c 5)
    DEVICE_NAME="kindle-$sn"
    echo "$DEVICE_NAME" > "$RL_HOME/device"
  fi
fi
DEVICE_NAME=$(printf '%s' "$DEVICE_NAME" | tr -cd 'A-Za-z0-9_-')
LOCAL_FILE="$RL_HOME/data/sessions_${DEVICE_NAME}.tsv"

log() {
  echo "$(date '+%m-%d %H:%M:%S') $*" >> "$RL_HOME/readlog.log"
  # 日志超过 64KB 就截掉前半
  if [ "$(wc -c < "$RL_HOME/readlog.log")" -gt 65536 ]; then
    tail -c 32768 "$RL_HOME/readlog.log" > "$RL_TMP/log" && mv "$RL_TMP/log" "$RL_HOME/readlog.log"
  fi
}

# 屏幕底部提示（只用 ASCII，eips/fbink 默认字体不含中文）
notify() {
  if command -v fbink >/dev/null 2>&1; then
    fbink -qpmh -y -6 "$*" >/dev/null 2>&1
  elif command -v eips >/dev/null 2>&1; then
    eips 2 38 "$(printf '%-44s' "$*")" >/dev/null 2>&1
  fi
  echo "$*"
}

lget() { lipc-get-prop "$1" "$2" 2>/dev/null; }

# 输出当前最近打开的书：key<TAB>进度<TAB>书名
current_book() {
  sqlite3 "$CC_DB" 2>/dev/null <<'SQL'
.timeout 3000
SELECT COALESCE(NULLIF(p_cdeKey,''), p_uuid) || char(9) ||
       ROUND(COALESCE(p_percentFinished,0),1) || char(9) ||
       replace(replace(replace(replace(COALESCE(p_titles_0_nominal,'?'),
         char(9),' '), char(10),' '), char(13),' '), '"', '”')
FROM Entries
WHERE p_type LIKE 'Entry:Item%' AND p_location IS NOT NULL AND p_lastAccess IS NOT NULL
ORDER BY p_lastAccess DESC LIMIT 1;
SQL
}

wifi_up() {
  case "$(lget com.lab126.wifid cmState)" in
    CONNECTED*) return 0 ;;
  esac
  return 1
}
