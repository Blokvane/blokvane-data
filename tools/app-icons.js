#!/usr/bin/env node
// Draws Blokvane's icons, all with the one Boo (the Android app icon's Boo: round top, straight sides, three round
// feet, two eyes with a small shine), each with its own colour and word:
//   Remote blue "REMOTE", Games green "GAMES", Ad Block coral "AD" (also the extension's and the website's icon),
//   the TV page purple "TV", the Boo Who? game icon, Boo in sunglasses for the Blokvane Pro card, and KeyVane yellow with its key.
// It writes them into tools/icons-out/ ; from there they are copied to go/, tv/, play/icons/ and, in the app
// repository, to the extension, the website and the phone app.
//   node tools/app-icons.js            needs the "playwright" package (a browser draws the pictures)
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const DATA = path.join(__dirname, '..'), OUT = path.join(__dirname, 'icons-out');
const FONT = 'data:font/woff2;base64,' + fs.readFileSync(path.join(DATA, 'play', 'fonts', 'imp-nunito-latin.woff2')).toString('base64');
// Boo in the 512 square of the Android icon (phone-app/tool/make_icons.py)
const BODY = '<path d="M133 224A123 123 0 0 1 379 224V369.5A41 41 0 0 1 297 369.5A41 41 0 0 1 215 369.5A41 41 0 0 1 133 369.5Z" fill="#fff"/>';
const EYES = '<ellipse cx="211.5" cy="213.5" rx="18" ry="24" fill="#2d1b40"/><ellipse cx="299.5" cy="213.5" rx="18" ry="24" fill="#2d1b40"/><circle cx="217.5" cy="203" r="5.5" fill="#fff"/><circle cx="305.5" cy="203" r="5.5" fill="#fff"/>';
const boo = (dx, dy, s) => `<g transform="translate(${256 + dx} ${256 + dy}) scale(${s}) translate(-256 -256)"><g filter="url(#sh)">${BODY}</g>${EYES}</g>`;
const LOOKS = { remote: ['#5cbcff', '#2c6cf0', 'REMOTE'], games: ['#3bdc99', '#12ad70', 'GAMES'], ads: ['#ff9463', '#ff6263', 'AD'], tv: ['#9f54ed', '#8754ed', 'TV'], keyvane: ['#ffd451', '#ffa726', 'KEYVANE'] };
// KeyVane's key (the one its button has everywhere): a round bow, a shaft and two teeth. It stands
// after the word, in the word's yellow and at the letters' size, like one more letter; Boo stays in the middle.
const KEY = '<g transform="translate(357 404) scale(2.7)" fill="none" stroke="#ffd451" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5M19 4l1.5 1.5"/></g>';
function inner(look) {
  const w = LOOKS[look][2];
  if (w === 'AD') return boo(-56, 0, 1.08) + `<rect x="318" y="226" width="150" height="96" rx="20" fill="#1a083b"/><text x="393" y="297" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="68" fill="#ffd451" letter-spacing="1">AD</text>`;
  // (the TV tag is behind Boo, its word clear of him)
  if (w === 'TV') return `<rect x="296" y="226" width="178" height="96" rx="20" fill="#1a083b"/><text x="412" y="297" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="68" fill="#ffd451" letter-spacing="1">TV</text>` + boo(-56, 0, 1.08);
  // (Boo in the middle of the icon, the app's word in front of his feet)
  // (KeyVane: its name as it is written, the key after it, and Boo clear of the box)
  if (w === 'KEYVANE') return boo(0, 0, 0.8) + `<rect x="62" y="396" width="388" height="80" rx="20" fill="#28143c"/><text x="350" y="456" text-anchor="end" font-family="Nunito" font-weight="900" font-size="60" fill="#ffd451" letter-spacing="1">KeyVane</text>` + KEY;
  return boo(0, 0, 0.92) + `<rect x="${256 - (w.length * 26 + 32)}" y="392" width="${w.length * 52 + 64}" height="80" rx="20" fill="#28143c"/><text x="256" y="451" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="58" fill="#ffd451" letter-spacing="2">${w}</text>`;
}
const DEFS = (a, b) => `<defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="7" stdDeviation="8" flood-color="#000" flood-opacity=".16"/></filter></defs>`;
// round: round corners, clear outside; k: how much of the square the picture fills; pad: a clear edge around the square
function icon(look, round, k, pad) {
  const [a, b] = LOOKS[look];
  const sq = `<rect width="512" height="512" rx="${round ? 114 : 0}" fill="url(#g)"/><g transform="translate(256 256) scale(${k}) translate(-256 -256)">${inner(look)}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${DEFS(a, b)}<g transform="translate(256 256) scale(${1 - 2 * (pad || 0)}) translate(-256 -256)">${sq}</g></svg>`;
}
function boowho() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${DEFS('#8a63f2', '#b79bff')}<rect width="512" height="512" rx="114" fill="url(#g)"/>` +
    `<rect x="6" y="6" width="500" height="500" rx="108" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="8"/>` + boo(-34, 22, 1.08) +
    `<circle cx="398" cy="132" r="62" fill="#241a3d"/><circle cx="398" cy="132" r="48" fill="#ffd451"/><text x="398" y="163" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="88" fill="#241a3d">?</text></svg>`;
}
// Boo in sunglasses (the Blokvane Pro card): the same body, with the glasses, the smile and the two hands
const COOL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 60 392 392"><defs><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="7" stdDeviation="8" flood-color="#000" flood-opacity=".22"/></filter></defs><g filter="url(#sh)">` +
  `<ellipse cx="124" cy="300" rx="24" ry="34" fill="#fff" transform="rotate(18 124 300)"/><ellipse cx="388" cy="300" rx="24" ry="34" fill="#fff" transform="rotate(-18 388 300)"/>${BODY}</g>` +
  `<path d="M176 190h160a8 8 0 0 1 8 8v14c0 22-16 38-36 38h-12c-16 0-28-10-32-24l-3-10h-10l-3 10c-4 14-16 24-32 24h-12c-20 0-36-16-36-38v-14a8 8 0 0 1 8-8z" fill="#1c1430"/>` +
  `<path d="M190 202h34M276 202h34" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".85"/><path d="M236 276q20 16 40 0" fill="none" stroke="#2d1b40" stroke-width="9" stroke-linecap="round"/></svg>`;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'cool.svg'), COOL);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
  const draw = async (name, svg, size, clear) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>@font-face{font-family:Nunito;font-weight:900;src:url("${FONT}")}html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    await page.evaluate(() => document.fonts.load('900 60px Nunito').then(() => document.fonts.ready));
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, name), omitBackground: clear, clip: { x: 0, y: 0, width: size, height: size } });
  };
  for (const look of ['remote', 'games', 'ads']) {
    await draw(look + '-192.png', icon(look, true, 1), 192, true);
    await draw(look + '-512.png', icon(look, true, 1), 512, true);
    await draw(look + '-maskable-512.png', icon(look, false, 0.78), 512, false);
    await draw(look + '-apple-180.png', icon(look, false, 0.9), 180, false);
  }
  for (const n of [128, 48, 32, 16]) await draw('ext-' + n + '.png', icon('ads', true, 1, n === 128 ? 0.016 : 0), n, true);
  for (const n of [512, 192, 128, 48, 32]) await draw('keyvane-' + n + '.png', icon('keyvane', true, 1), n, true);
  await draw('tv-128.png', icon('tv', true, 1), 128, true);
  await draw('tv-192.png', icon('tv', true, 1), 192, true);
  await draw('boowho-256.png', boowho(), 256, true);
  await draw('cool-360.png', COOL, 360, true);
  await browser.close();
  console.log('done');
})();
