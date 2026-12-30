// Games of our own. They run in the same locked box as everyone else's apps.
import fs from 'node:fs';
import * as apps from './apps.js';

const load = (n) => apps.wrap(fs.readFileSync(new URL(`../games/${n}.html`, import.meta.url), 'utf8'));
export const GAMES = { trashy: { title: 'Trashy', html: load('trashy') } };
export const game = (id) => (Object.hasOwn(GAMES, id || '') ? GAMES[id] : null);
