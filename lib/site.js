// The site's own address. Links inside a coin are saved for good when it launches, so this never
// changes with a restart, a setting or which address someone came in on.
const { env } = process;
export const HOME = 'https://tryslopless.fun';
export const site = () => (env.NODE_ENV === 'test' ? env.PUBLIC_URL : HOME);
// Old addresses send people to the new one. Coins' pictures and details stay where they were saved.
export const forward = (host, url) => (host !== new URL(HOME).hostname && /^(www\.)?(pumpscreener\.app|tryslopless\.fun)$|\.onrender\.com$/.test(host) ? HOME + (url.startsWith('/') && !url.startsWith('//') ? url : '/') : null);
