#!/bin/sh
# Name: 卸载阅读统计
# Author: ReadLog
# 需要卸载时才把本文件放进 documents，点开即卸载（阅读记录会保留在 extensions/readlog/backup）。
# 卸载后可以删掉 documents 里的 ReadLog.sh、本文件，以及 extensions/readlog 文件夹。
/bin/sh /mnt/us/extensions/readlog/bin/ctl.sh uninstall
