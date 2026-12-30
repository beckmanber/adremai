#!/bin/zsh
# music-shape.sh <arquivo.mp3>: volume geral/grave por segundo (para achar pausa, drop e fade).
f=$1; d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 $f); echo "duração $d"
for s in $(seq 0 1 ${d%.*}); do v=$(ffmpeg -hide_banner -ss $s -t 1 -i $f -af volumedetect -f null /dev/null 2>&1 | grep mean_volume | awk '{print $5}'); l=$(ffmpeg -hide_banner -ss $s -t 1 -i $f -af "lowpass=f=120,volumedetect" -f null /dev/null 2>&1 | grep mean_volume | awk '{print $5}'); printf "%s:%s/%s " $s ${v%.*} ${l%.*}; done; echo
