// The social links a coin can have. Shared by the browser and the server, so what the form
// accepts, what gets saved and what the coin's page shows always match.
import { xLink } from './xlink.js';

// Turns a pasted link into its path, if it's on one of these sites.
const on = (v, hosts) => { const m = /^(?:https?:\/\/)?(?:www\.|m\.)?([a-z.]+)\/([^\s#]*)/i.exec(v); return m && hosts.includes(m[1].toLowerCase()) ? { host: m[1].toLowerCase(), path: m[2].split('?')[0].replace(/\/+$/, ''), query: new URLSearchParams(m[2].split('?')[1] || '') } : null; };
const hit = (re, s) => re.exec(s)?.[1];
const made = (url, label) => ({ url, label });

export const LINKS = {
  twitter: { name: 'X', hint: '@handle or post link', help: 'a handle like @name or a link to a post', read: xLink },
  telegram: {
    name: 'Telegram', hint: '@group or t.me link', help: 'a name like @group or a t.me link',
    read(v) {
      const name = hit(/^@?([a-z]\w{3,31})$/i, v); if (name) return made(`https://t.me/${name}`, `@${name}`);
      const l = on(v, ['t.me', 'telegram.me']), room = l && hit(/^([a-z]\w{3,31})(?:\/\d+)?$/i, l.path), invite = l && (hit(/^\+([\w-]{8,40})$/, l.path) || hit(/^joinchat\/([\w-]{8,40})$/, l.path));
      return room ? made(`https://t.me/${room}`, `@${room}`) : invite ? made(`https://t.me/+${invite}`, 'Telegram invite') : null;
    },
  },
  tiktok: {
    name: 'TikTok', hint: '@name or video link', help: 'a name like @name or a TikTok link',
    read(v) {
      const name = hit(/^@?([\w.]{2,24})$/, v); if (name && !/\.com$/i.test(name)) return made(`https://www.tiktok.com/@${name}`, `@${name}`);
      const short = on(v, ['vm.tiktok.com', 'vt.tiktok.com']); if (short) return /^\w{5,20}$/.test(short.path) ? made(`https://${short.host}/${short.path}`, 'TikTok video') : null;
      const m = /^@([\w.]{2,24})(?:\/(?:video|photo)\/(\d{5,25}))?$/.exec(on(v, ['tiktok.com'])?.path || '');
      return !m ? null : m[2] ? made(`https://www.tiktok.com/@${m[1]}/video/${m[2]}`, `Video by @${m[1]}`) : made(`https://www.tiktok.com/@${m[1]}`, `@${m[1]}`);
    },
  },
  instagram: {
    name: 'Instagram', hint: '@name or post link', help: 'a name like @name or an Instagram link',
    read(v) {
      const name = hit(/^@?([\w.]{1,30})$/, v); if (name && !/\.com$/i.test(name)) return made(`https://www.instagram.com/${name}/`, `@${name}`);
      const p = on(v, ['instagram.com'])?.path; if (!p) return null;
      const post = /^(?:[\w.]+\/)?(p|reel)\/([\w-]{5,40})$/.exec(p); if (post) return made(`https://www.instagram.com/${post[1]}/${post[2]}/`, post[1] === 'p' ? 'Instagram post' : 'Instagram reel');
      const who = hit(/^([\w.]{1,30})$/, p); return who && !['p', 'reel', 'explore', 'accounts', 'direct', 'stories'].includes(who) ? made(`https://www.instagram.com/${who}/`, `@${who}`) : null;
    },
  },
  youtube: {
    name: 'YouTube', hint: '@channel or video link', help: 'a channel like @name or a YouTube link',
    read(v) {
      const name = hit(/^@?([\w.-]{3,30})$/, v); if (name && !/\.(com|be)$/i.test(name)) return made(`https://www.youtube.com/@${name}`, `@${name}`);
      const l = on(v, ['youtube.com', 'youtu.be']); if (!l) return null;
      const id = l.host === 'youtu.be' ? hit(/^([\w-]{11})$/, l.path) : l.path === 'watch' ? hit(/^([\w-]{11})$/, l.query.get('v') || '') : hit(/^(?:shorts|live)\/([\w-]{11})$/, l.path);
      if (id) return made(`https://www.youtube.com/watch?v=${id}`, 'YouTube video');
      const who = hit(/^@([\w.-]{3,30})$/, l.path), channel = hit(/^channel\/(UC[\w-]{22})$/, l.path);
      return who ? made(`https://www.youtube.com/@${who}`, `@${who}`) : channel ? made(`https://www.youtube.com/channel/${channel}`, 'YouTube channel') : null;
    },
  },
  discord: {
    name: 'Discord', hint: 'discord.gg invite', help: 'a discord.gg invite link',
    read(v) { const l = on(v, ['discord.gg', 'discord.com']), code = l && (l.host === 'discord.gg' ? hit(/^([\w-]{2,40})$/, l.path) : hit(/^invite\/([\w-]{2,40})$/, l.path)); return code ? made(`https://discord.gg/${code}`, 'Discord invite') : null; },
  },
  reddit: {
    name: 'Reddit', hint: 'r/community or link', help: 'a community like r/name or a Reddit link',
    read(v) { const m = /^\/?(r|u|user)\/([\w-]{2,30})(?:\/comments\/(\w{4,12})(?:\/.*)?)?$/i.exec(on(v, ['reddit.com', 'old.reddit.com'])?.path || v); return !m ? null : m[3] ? made(`https://www.reddit.com/r/${m[2]}/comments/${m[3]}/`, `Post in r/${m[2]}`) : /^r$/i.test(m[1]) ? made(`https://www.reddit.com/r/${m[2]}/`, `r/${m[2]}`) : made(`https://www.reddit.com/user/${m[2]}/`, `u/${m[2]}`); },
  },
};
export const SOCIAL = Object.keys(LINKS);
export const readLink = (kind, input) => { const v = String(input ?? '').trim(); return v && v.length <= 300 ? LINKS[kind].read(v) : null; };
export const wrongLink = (kind) => `For ${LINKS[kind].name}, use ${LINKS[kind].help}.`;
