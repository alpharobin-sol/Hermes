#!/bin/sh
# Bundles both pages to plain files that open from disk. Needs esbuild and three: ESBUILD=<bin> NODE_PATH=<node_modules> sh build.sh
set -e; cd "$(dirname "$0")"
for p in the-race:race amphora:amphora; do d=${p%%:*}; n=${p##*:}
  [ -f $d/$n.mjs ] || continue
  "$ESBUILD" $d/$n.mjs --bundle --minify --format=iife --target=es2022 --supported:top-level-await=true --outfile=$d/$n.js --log-level=warning 2>/dev/null || "$ESBUILD" $d/$n.mjs --bundle --minify --format=esm --target=es2022 --outfile=$d/$n.js --log-level=warning
  python3 -I - "$d" <<'P'
import re,sys
d=sys.argv[1]; w=open('../../frontend/public/brand/hermes-wordmark-dark.svg').read()
w=re.sub(r'<title>.*?</title>','',w); w=re.sub(r'fill="#(?!1AB5B7)[0-9a-fA-F]+"','fill="currentColor"',w)
js=[f for f in __import__('os').listdir(d) if f.endswith('.js')][0]
h=open(f'{d}/index.src.html').read().replace('WORDMARK',w)
h=h.replace(f'<script type="module" src="{js}"></script>','<script type="module">'+open(f'{d}/{js}').read().replace('</script','<\\/script')+'</script>')
import base64
css=re.sub(r'url\(\.\./\.\./\.\./(frontend[^)]+)\)',lambda m:'url(data:font/ttf;base64,'+base64.b64encode(open('../../'+m[1],'rb').read()).decode()+')',open('lib/base.css').read())
h=h.replace('<link rel="stylesheet" href="../lib/base.css">','<style>'+css+'</style>')
open(f'{d}/index.html','w').write(h); __import__('os').remove(f'{d}/{js}')
P
done
