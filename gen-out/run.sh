#!/bin/bash
cd "$(dirname "$0")/.."
while read id mode w h t m s it; do
  echo "npx vite-node scripts/gen.ts $mode $w $h $t $m $s $it > gen-out/$id.txt 2>&1"
done < gen-out/jobs.txt | xargs -P 11 -I{} bash -c "{}"
echo ALLDONE
