#!/bin/zsh
cd $1 && ffmpeg -v error -y -pattern_type glob -i 'f*.png' -vf "scale=640:-1,tile=${3:-3}x4" -frames:v 1 $2
