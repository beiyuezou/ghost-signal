// R16.2: initial download (gzip) must stay under 2.5 MB. Fonts outside the latin subsets
// (including the CJK fallback chunks) are fetched on demand via unicode-range and excluded.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const dir = 'dist/assets';
let total = gzipSync(readFileSync('dist/index.html')).length;
const rows = [];
for (const f of readdirSync(dir)) {
  const initial = /\.(js|css)$/.test(f) || (/^(vt323|ibm-plex-mono)-latin-(400|600)-normal.*\.woff2$/.test(f));
  if (!initial) continue;
  const gz = gzipSync(readFileSync(join(dir, f))).length;
  total += gz;
  rows.push([f, gz]);
}
rows.sort((a, b) => b[1] - a[1]);
for (const [f, gz] of rows.slice(0, 8)) console.log(`${(gz / 1024).toFixed(1).padStart(8)} KB  ${f}`);
console.log(`initial gzip total: ${(total / 1024 / 1024).toFixed(2)} MB (limit 2.50 MB)`);
if (total > 2.5 * 1024 * 1024) process.exit(1);
