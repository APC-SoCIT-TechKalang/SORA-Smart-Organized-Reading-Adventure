const fs = require('node:fs');
const path = require('node:path');

const base = process.env.AUDIT_URL || 'http://127.0.0.1:5173/';
const sizes = (process.env.AUDIT_SIZES || '320x844,360x800,375x812,390x844,393x852,412x915,430x932,480x854,600x960,768x1024,820x1180,1024x768,1280x800,1440x900,1920x1080,2560x1440,844x390,1024x768').split(',').map(value => {
  const [width, height] = value.split('x').map(Number);
  if (!width || !height) throw new Error(`Invalid size: ${value}`);
  return { width, height };
});
const routes = (process.env.AUDIT_ROUTES || '/,/kiosk').split(',').map(value => value.trim()).filter(Boolean);
const endpoint = process.env.CDP_URL || 'http://127.0.0.1:9229';
const capture = process.env.AUDIT_SCREENSHOTS === '1';
const output = path.resolve(__dirname, '../../../artifacts/responsive-audit');

async function main() {
  const targets = await fetch(`${endpoint}/json` ).then((response) => response.json());
  const target = targets.find((item) => item.type === 'page');
  if (!target) throw new Error('No Chrome page found');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id;
    pending.set(next, { resolve, reject });
    socket.send(JSON.stringify({ id: next, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  if (capture) fs.mkdirSync(output, { recursive: true });
  for (const route of routes) for (const { width, height } of sizes) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await send('Page.navigate', { url: new URL(route, base).href });
    await new Promise((resolve) => setTimeout(resolve, 1700));
    const expression = `(() => ({ url: location.href, viewport: innerWidth, scroll: document.documentElement.scrollWidth, bodyScroll: document.body.scrollWidth, offenders: [...document.querySelectorAll('body *')].filter(el => {const r=el.getBoundingClientRect(); const s=getComputedStyle(el); return s.position !== 'fixed' && s.position !== 'absolute' && r.width > 0 && (r.right > innerWidth + 2 || r.left < -2)}).slice(0,18).map(el => ({tag:el.tagName,class:typeof el.className==='string'?el.className.slice(0,90):'',left:Math.round(el.getBoundingClientRect().left),right:Math.round(el.getBoundingClientRect().right)})) }))()`;
    const result = await send('Runtime.evaluate', { expression, returnByValue: true });
    const row = { route, width, height, ...result.result.value };
    process.stdout.write(JSON.stringify(row) + '\n');
    if (row.scroll > row.viewport + 2) process.exitCode = 1;
    if (capture) {
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, `reader-${route.replace(/[^a-z0-9]/gi, '-') || 'home'}-${width}x${height}.png`), Buffer.from(shot.data, 'base64'));
    }
  }
  socket.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
