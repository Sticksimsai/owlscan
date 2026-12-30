// The page shell, with a title and picture for link previews on X and elsewhere.
import fs from 'node:fs';
import * as market from './market.js';
import * as registry from './registry.js';
import { esc } from './text.js';
import { site } from './site.js';
import * as build from './build.js';

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
export function page(path) {
  const mint = path.match(/^\/(?:token|app)\/(\w+)$/)?.[1], live = path.startsWith('/app/') && mint && build.app(mint), t = mint && market.get(mint), p = t && registry.profile(mint);
  const title = path === '/play/trashy' ? 'Play Trashy' : path === '/pulse' ? 'Pulse | Slopless' : path === '/studio' ? 'Studio | Slopless' : t && live ? `${live.title} by $${t.symbol} | Slopless` : t ? `${t.name} ($${t.symbol}) | Slopless` : 'Slopless', text = path === '/play/trashy' ? 'Bin the slop. Let the good coins land. Free to play in your browser.' : path === '/pulse' ? 'Every coin on Slopless, live: new, nearly graduated and graduated. Each one cost $100 to launch.' : path === '/studio' ? 'Describe an app, watch AI build it, then launch a coin with a working product behind it.' : t ? p?.description || `${t.symbol} launched on Slopless, where a launch costs $100.` : '$100 to launch a coin keeps the slop out. The treasury pays back people who lose.';
  const wide = t ? p?.banner : `${site()}/${path === '/play/trashy' ? 'trashy-banner.png' : 'film.jpg'}`, image = wide || p?.logo;
  const tag = (k, v, a = 'property') => (v ? `<meta ${a}="${k}" content="${esc(v)}">` : '');
  return html.replace('<!--share-->', () => [tag('og:site_name', 'Slopless'), tag('og:type', 'website'), tag('og:url', site() && site() + path), tag('og:title', title), tag('og:description', text), tag('og:image', image), tag('twitter:card', wide ? 'summary_large_image' : 'summary', 'name'), tag('twitter:site', '@SloplessFun', 'name')].join(''));
}
