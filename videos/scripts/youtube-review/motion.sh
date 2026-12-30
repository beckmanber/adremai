#!/bin/zsh
# motion.sh <video.mp4>: diferença média entre quadros por segundo (≈0 = quadro parado).
ffmpeg -v error -i $1 -vf "scale=320:-1,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-" -an -f null - 2>/dev/null | awk '/pts_time/{split($0,a,"pts_time:"); t=a[2]+0} /YAVG/{split($0,b,"="); v=b[2]+0; s=int(t); sum[s]+=v; n[s]++} END{for(i=0;i<=900;i++) if(n[i]) {m=sum[i]/n[i]; printf "%d:%.2f%s ", i, m, (m<0.08?"!":"")}; print ""}'
