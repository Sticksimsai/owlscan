// The page shell, with a title and picture for link previews on X and elsewhere.
import fs from 'node:fs';
import * as market from './market.js';
import * as registry from './registry.js';
import { esc } from './text.js';

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const site = () => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
export function page(path) {
  const mint = path.match(/^\/token\/(\w+)$/)?.[1], t = mint && market.get(mint), p = t && registry.profile(mint);
  const title = t ? `${t.name} ($${t.symbol}) | PumpScreener` : 'PumpScreener', text = t ? p?.description || `${t.symbol} launched on PumpScreener, where a launch costs $100.` : '$100 to launch a coin keeps the slop out. The treasury pays back people who lose.';
  const wide = t ? p?.banner : `${site()}/film.jpg`, image = wide || p?.logo;
  const tag = (k, v, a = 'property') => (v ? `<meta ${a}="${k}" content="${esc(v)}">` : '');
  return html.replace('<!--share-->', () => [tag('og:site_name', 'PumpScreener'), tag('og:type', 'website'), tag('og:url', site() && site() + path), tag('og:title', title), tag('og:description', text), tag('og:image', image), tag('twitter:card', wide ? 'summary_large_image' : 'summary', 'name'), tag('twitter:site', '@PumpScreenerApp', 'name')].join(''));
}
