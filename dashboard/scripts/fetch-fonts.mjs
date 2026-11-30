// Downloads the two typefaces into public/fonts/ (gitignored, so the repo never redistributes them).
import { mkdir, writeFile } from 'node:fs/promises';

const SOURCES = [
  { family: 'general-sans', css: 'https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600' },
  { family: 'geist-mono', css: 'https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400' },
];
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const out = new URL('../public/fonts/', import.meta.url);

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res;
}

await mkdir(out, { recursive: true });
for (const { family, css } of SOURCES) {
  const text = await (await get(css)).text();
  // Later blocks win, which keeps Google's basic Latin subset (listed last).
  const files = new Map();
  for (const [block] of text.matchAll(/@font-face\s*{[^}]*}/g)) {
    const weight = block.match(/font-weight:\s*(\d+)/)?.[1];
    const url = block.match(/url\(['"]?([^'")]+\.woff2)['"]?\)/)?.[1];
    if (weight && url) files.set(weight, new URL(url, css).href);
  }
  if (files.size === 0) throw new Error(`no woff2 files listed for ${family}`);
  for (const [weight, url] of files) {
    const name = `${family}-${weight}.woff2`;
    await writeFile(new URL(name, out), Buffer.from(await (await get(url)).arrayBuffer()));
    console.log(`saved public/fonts/${name}`);
  }
}
