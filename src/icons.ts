// The simulation's existing symbols select tiles in icons/village.webp, which
// art/build_icons.py renders in this order from small models.
// Both the interface and the world markers use the same artwork.
/** Under the site's base path; src/styles.css names the same file. */
export const ICONS_FILE = 'icons/village.webp';

const tiles = [
  ['wheat', '🌾'],
  ['carrot', '🥕'],
  ['corn', '🌽'],
  ['pumpkin', '🎃'],
  ['potato', '🥔'],
  ['strawberry', '🍓'],
  ['cabbage', '🥬'],
  ['sunflower', '🌻'],
  ['egg', '🥚'],
  ['wool', '🧶'],
  ['milk', '🥛'],
  ['berries', '🫐'],
  ['mushrooms', '🍄'],
  ['honey', '🍯'],
  ['fish', '🐟'],
  ['reef fish', '🐠🐡'],
  // Brick and glass, and steel and composite, share the pictures of stone and wood until they have their own.
  ['stone', '🪨🗿🧱🪟'],
  ['gems', '💎'],
  ['duck eggs', '🪺'],
  ['basket', '🧺'],
  ['flour', '🫓'],
  ['wood', '🪵🔩🧩'],
  ['planks', '🪚'],
  ['star', '⭐🌟✨🎉🎀'],
  ['coins', '🪙'],
  ['food', '🍞🥖'],
  ['crate', '📦'],
  ['happy', '😊😄'],
  ['content', '🙂'],
  ['neutral', '😐'],
  ['sad', '🙁😢'],
  ['angry', '😠'],
  ['villagers', '👥🧑👋🏊'],
  ['spring', '🌸🌷🌹💐'],
  ['summer', '🌞'],
  ['autumn', '🍂'],
  ['winter', '❄'],
  ['sunshine', '☀🌄🌅'],
  ['night', '🌙💤'],
  ['cloud', '☁'],
  ['cloudy', '⛅'],
  ['drizzle', '🌦'],
  ['rain', '🌧'],
  ['storm', '⛈'],
  ['snow', '🌨'],
  ['mist', '🌫🌬'],
  ['lightning', '⚡'],
  ['water', '💧'],
  ['waves', '🌊🏞'],
  ['automation', '⚙🛞🎡'],
  ['check', '✅'],
  ['locked', '🔒'],
  ['upgrade', '⬆📈'],
  ['decline', '📉'],
  ['time', '⏱🕒🕛🕰'],
  ['speed', '⏩'],
  ['orders', '📋📖'],
  ['goal', '🎯'],
  ['merchant', '🧳'],
  ['market cart', '🛒'],
  ['caravan', '🐫'],
  ['hammer', '🔨🛠'],
  ['pickaxe', '⛏'],
  ['axe', '🪓'],
  ['seedling', '🌱🌿🪴'],
  ['tree', '🌳'],
  ['pine', '🌲'],
  ['path', '🟫🟨🛤'],
  ['bench', '🪑'],
  ['home', '🏡🏠🛖🚪🍺'],
  ['village', '🏘🏫⛪'],
  ['town hall', '🏛🏙'],
  ['market', '🏬🎪'],
  ['chicken', '🐔'],
  ['duck', '🦆'],
  ['bluebird', '🐦'],
  ['cow', '🐄'],
  ['sheep', '🐑'],
  ['pets', '🐱🐶'],
  ['boat', '🚣🛶🌉'],
  ['fishing', '🎣🎏'],
  ['mountains', '⛰'],
  ['map', '🗺🧭'],
  ['lantern', '🏮💡'],
  ['apple', '🍎'],
  ['barrel', '🛢🪣'],
  ['building', '🚧🪧'],
  ['soil', '🕳🪱'],
  ['sweep', '🧹'],
  ['fountain', '⛲'],
  ['glove', '👆✋🖱'],
  ['phone', '📱'],
  ['paint', '🎨'],
  ['pie', '🥧'],
  ['festival', '🎺'],
  ['seeds', '🌰'],
  ['sickle', '🥄'],
  ['settings', '🔧'],
  ['letter', '✉'],
  ['unknown', '❔'],
] as const;

const indices = new Map<string, number>();
tiles.forEach(([, keys], index) => {
  for (const key of keys) indices.set(key, index);
});

export function iconIndex(symbol: string): number {
  return indices.get(String.fromCodePoint(symbol.codePointAt(0)!)) ?? tiles.length - 1;
}

const symbols = /<[^>]+>|\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu;

export type IconName = typeof tiles[number][0];

const names = new Map<string, number>(tiles.map(([name], index) => [name, index]));

function tile(index: number): string {
  return `background-position:${(index % 10) * 100 / 9}% ${Math.floor(index / 10) * 100 / 9}%`;
}

/** A picture by its name, for menus: it is decoration there, and the button or fact it is in has the words. */
export function icon(name: IconName): string {
  return `<span class="art" aria-hidden="true" style="${tile(names.get(name)!)}"></span>`;
}

/** The name of the picture the rules' own symbol for something stands for. */
export function iconName(symbol: string): IconName {
  return tiles[iconIndex(symbol)]![0];
}

/** Use only on trusted HUD markup. Leave attributes and player text alone. */
export function withIcons(html: string): string {
  return html.replace(symbols, (symbol) => {
    if (symbol.startsWith('<') || !indices.has(String.fromCodePoint(symbol.codePointAt(0)!))) return symbol;
    const index = iconIndex(symbol);
    return `<span class="art" role="img" aria-label="${tiles[index]![0]}" style="${tile(index)}"></span>`;
  });
}
