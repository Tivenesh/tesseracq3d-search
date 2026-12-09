#!/usr/bin/env bash
# Usage: scripts/lh.sh <url> <label>   (Lighthouse desktop + mobile, JSON in ../.evidence/lh)
export CHROME_PATH='C:\PROGRA~1\Google\Chrome\Application\chrome.exe'
URL=$1; L=$2
for f in desktop mobile; do
  if [ $f = desktop ]; then P="--preset=desktop"; else P=""; fi
  npx.cmd -y lighthouse "$URL" $P --only-categories=performance,accessibility,best-practices,seo --chrome-flags="--headless=new" --output=json --output-path="../.evidence/lh/$L-$f.json" --quiet
done
for f in desktop mobile; do node -e 'const r=require("../.evidence/lh/'$L'-'$f'.json");const c=r.categories,a=r.audits;console.log("'$L' '$f'",Object.fromEntries(Object.entries(c).map(([k,v])=>[k,Math.round(v.score*100)])),"LCP",a["largest-contentful-paint"].displayValue,"FCP",a["first-contentful-paint"].displayValue,"TBT",a["total-blocking-time"].displayValue,"CLS",a["cumulative-layout-shift"].displayValue)'; done
