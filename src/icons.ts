// The simulation's existing symbols select tiles in icons/village.webp, which
// art/build_icons.py renders from small models and tools/icons.py packs in this order.
// New pictures go to the end: the others keep their places.
// Both the interface and the world markers use the same artwork.
/** Under the site's base path; src/styles.css names the same file. */
export const ICONS_FILE = 'icons/village.webp';
/** Tiles in the sheet, across and down. */
export const ICON_COLUMNS = 10;
export const ICON_ROWS = 12;

const tiles = [
  ['wheat', '🌾'],
  ['steel', '🔩'],
  ['corn', '🌽'],
  ['pumpkin', '🎃'],
  ['potato', '🥔'],
  ['brick', '🟥'],
  ['composite', '🧩'],
  ['windy', '🌬'],
  ['egg', '🥚'],
  ['wool', '🧶'],
  ['milk', '🥛'],
  ['berries', '🫐'],
  ['mushrooms', '🍄'],
  ['honey', '🍯'],
  ['fish', '🐟'],
  ['reef fish', '🐠🐡'],
  ['stone', '🪨🗿'],
  ['gems', '💎'],
  ['sound', '🔔'],
  ['basket', '🧺'],
  ['move', '↔'],
  ['wood', '🪵'],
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
  ['mist', '🌫'],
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
  ['orders', '📋'],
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
  ['path', '🧱🟫🟨🛤'],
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
  ['map', '🗺'],
  ['lantern', '🏮💡'],
  ['apple', '🍎'],
  ['barrel', '🛢🪣'],
  ['building', '🚧🪧'],
  ['soil', '🕳🪱'],
  ['sweep', '🧹'],
  ['fountain', '⛲'],
  ['glove', '👆✋🖱'],
  ['phone', '📱'],
  ['glass', '🪟'],
  ['pie', '🥧'],
  ['festival', '🎊'],
  ['seeds', '🌰'],
  ['sickle', '🥄'],
  ['settings', '🔧'],
  ['letter', '✉'],
  ['unknown', '❔'],
  ['bottle', '🍾'],
  ['trumpet', '🎺'],
  ['book', '📖'],
  ['compass', '🧭'],
  ['airship', '🎈'],
  ['paint', '🎨'],
] as const;

const indices = new Map<string, number>();
tiles.forEach(([, keys], index) => {
  for (const key of keys) indices.set(key, index);
});

export function iconIndex(symbol: string): number {
  return indices.get(String.fromCodePoint(symbol.codePointAt(0)!)) ?? indices.get('❔')!;
}

const symbols = /<[^>]+>|\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu;

export type IconName = typeof tiles[number][0];

const names = new Map<string, number>(tiles.map(([name], index) => [name, index]));

function tile(index: number): string {
  return `background-position:${(index % ICON_COLUMNS) * 100 / (ICON_COLUMNS - 1)}% ${Math.floor(index / ICON_COLUMNS) * 100 / (ICON_ROWS - 1)}%`;
}

/** A picture by its name, for menus: it is decoration there, and the button or fact it is in has the words. */
export function icon(name: IconName): string {
  return `<span class="art" aria-hidden="true" style="${tile(names.get(name)!)}"></span>`;
}

/**
 * The emblem of an age, 1 to 7. They have a sheet of their own (icons/emblems.webp), larger, which the phone fetches when
 * the first of them shows. Decoration: the name of the age stands beside it.
 */
export function emblem(age: number): string {
  return `<span class="art emblem" aria-hidden="true" style="background-position:${(Math.min(EMBLEMS, Math.max(1, age)) - 1) * 100 / (EMBLEMS - 1)}% 0"></span>`;
}
const EMBLEMS = 7;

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
