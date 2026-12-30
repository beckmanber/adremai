#!/bin/zsh
# Render final de um vídeo longo narrado: versão limpa e versão legendada em 4K, áudio masterizado para -14 LUFS
# (padrão do YouTube), mais as capas. Uso: zsh videos/scripts/youtube-review/render-long.sh <Composição> <nome-da-capa>
# Ex.: zsh videos/scripts/youtube-review/render-long.sh YoutubeApresentacao apresentacao
set -e
COMP=${1:?composição}; NAME=${2:?nome}
cd "${0:A:h}/../../.."
npm run video:bundle > /dev/null 2>&1
for v in limpo legendado; do
  props='{"captions":false,"withAudio":true}'; [[ $v == legendado ]] && props='{"captions":true,"withAudio":true}'
  npx remotion render videos/src/index.ts $COMP videos/out/review/$NAME-$v-raw.mp4 --public-dir=videos/public --scale=2 --codec=h264 --crf=14 --audio-bitrate=320k --props=$props --log=error
  ffmpeg -v error -y -i videos/out/review/$NAME-$v-raw.mp4 -c:v copy -af "loudnorm=I=-14:TP=-1.5:LRA=11" -ar 48000 -c:a aac -b:a 320k videos/out/youtube-$NAME-$v-4k.mp4
  rm -f videos/out/review/$NAME-$v-raw.mp4
  echo "ok $v"
done
node videos/scripts/render-youtube-thumbs.mjs $NAME > /dev/null && echo "ok capas"
