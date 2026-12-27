// Films film2.html. Usage: node render.mjs <first bar> <last bar> <out.mp4>
import { createRequire } from 'node:module'; import { spawn, execSync } from 'node:child_process'; import fs from 'node:fs';
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const [a, b, out] = process.argv.slice(2), FPS = 60, BAR = 1.875, A = Math.ceil(a * BAR * FPS - 1e-9), B = Math.ceil(b * BAR * FPS - 1e-9);
const br = await pw.chromium.launch({ args: ['--allow-file-access-from-files'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
const p = await br.newPage({ viewport: { width: 1920, height: 1080 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('file://' + process.cwd() + '/film2.html'); await p.evaluate('ready'); const c = await p.context().newCDPSession(p);
const ff = spawn('ffmpeg', `-v error -y -f image2pipe -framerate ${FPS} -c:v mjpeg -i - -vf scale=in_range=full:out_range=tv,format=yuv420p -c:v libx264 -crf 17 -preset veryfast -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 ${out}.tmp.mp4`.split(' '), { stdio: ['pipe', 'inherit', 'inherit'] });
for (let i = A; i < B; i++) { await p.evaluate(`seek(${i / FPS + 1e-6})`); const { data } = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 }); if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r)); if (i % 60 === 0) console.log(out, i - A, '/', B - A); }
ff.stdin.end(); await new Promise((r) => ff.on('close', r)); fs.renameSync(`${out}.tmp.mp4`, out); await br.close(); console.log('done', out);
