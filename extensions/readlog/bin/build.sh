#!/bin/sh
# 把本机 + 其他设备的记录合并成界面读取的 data.js
BIN="$(cd "$(dirname "$0")" && pwd)"
. "$BIN/common.sh"

mkdir -p "$RL_APP_DIR" 2>/dev/null
out="$RL_APP_DIR/data.js"
tmp="$RL_TMP/data.js"
last_sync=$(cat "$RL_HOME/last_sync" 2>/dev/null)
tz="${TZ_OFFSET:-$(date +%z)}"

# 时长分档：只保留数字，按从小到大
levels=$(echo "$LEVELS" | tr -cs '0-9' ' ' | tr ' ' '\n' | grep -v '^$' | sort -n | tr '\n' ',' | sed 's/,$//')
[ -z "$levels" ] && levels="30,60,90,120"
rows=$(printf '%s' "$ROWS_PER_PAGE" | tr -cd 0-9); [ -z "$rows" ] && rows=0

# ---- 字体：FONT=auto 时尽量读取阅读器当前字体 ----
font=""; font_url=""
if [ -n "$FONT" ] && [ "$FONT" != "auto" ]; then
  font="$FONT"
else
  font=$(grep -rhiE -m1 '"?font_?family"?[[:space:]]*[=:]' \
           /var/local/java/prefs /mnt/us/system/com.amazon.ebook.booklet.reader 2>/dev/null \
         | head -n 1 | sed -r 's/.*[=:][[:space:]]*"?([^",}]*)"?.*/\1/' | tr -d '\r')
fi
case "$font" in
  /*) font_url="file://$font"; font="RLUserFont" ;;          # 直接给了字体文件路径
  "") ;;
  *)  # 用户自己放进 /mnt/us/fonts 的字体：按文件名找对应文件
      key=$(echo "$font" | tr -d ' ' | tr 'A-Z' 'a-z')
      for f in /mnt/us/fonts/*.ttf /mnt/us/fonts/*.otf /mnt/us/fonts/*.TTF /mnt/us/fonts/*.OTF; do
        [ -f "$f" ] || continue
        n=$(basename "$f" | tr -d ' ' | tr 'A-Z' 'a-z')
        case "$n" in *"$key"*) font_url="file://$f"; break ;; esac
      done ;;
esac
font=$(printf '%s' "$font" | tr -d '"\\')
echo "$font $font_url" > "$RL_HOME/font_detected"

{
  # 后台记录状态，显示在界面底部
pid=$(cat "$RL_HOME/daemon.pid" 2>/dev/null)
if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then running=1; else running=0; fi
nlocal=$(cat "$LOCAL_FILE" 2>/dev/null | wc -l | tr -cd 0-9)
ver=$(cat "$RL_EXT/VERSION" "$RL_HOME/version" 2>/dev/null | head -n 1 | tr -cd '0-9.')
  printf 'var RL_DATA={running:%s,nlocal:%s,ver:"%s",me:"%s",tz:"%s",built:%s,synced:%s,levels:[%s],rows:%s,font:"%s",fontUrl:"%s",s:[\n' \
    "$running" "${nlocal:-0}" "$ver" "$DEVICE_NAME" "$tz" "$(date +%s)" "${last_sync:-0}" "$levels" "$rows" "$font" "$font_url"
  # 正在进行、还没写入文件的那一段也一起显示（格式：开始 结束 key 结束进度 开始进度 书名）
  pending=""
  if [ -s "$RL_TMP/current" ]; then
    IFS="$TAB" read -r cs ce ck cp csp ct < "$RL_TMP/current"
    [ -n "$ce" ] && pending=$(printf '%s\t%s\t%s\t%s\t%s\t%s\t%s' "$cs" "$ce" "$DEVICE_NAME" "$ck" "$cp" "$ct" "$csp")
  fi
  { cat "$RL_HOME"/data/sessions_*.tsv "$RL_HOME"/remote/sessions_*.tsv 2>/dev/null; [ -n "$pending" ] && echo "$pending"; } | tr -d '\r' | awk -F'\t' '
    function esc(x) { gsub(/\\/, "/", x); gsub(/"/, "”", x); return x }
    NF >= 6 && $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ && $2 > $1 {
      id = $1 "|" $3
      if (seen[id]++) next
      sp = ($7 ~ /^[0-9.]+$/) ? $7 + 0 : -1
      printf "%s[%s,%s,\"%s\",\"%s\",%s,\"%s\",%s]\n", (n++ ? "," : ""), $1, $2, esc($3), esc($4), ($5 + 0), esc($6), sp
    }'
  printf ']};\n'
} > "$tmp" && mv -f "$tmp" "$out"
