// Static game data: map size, buildings, crops, levels. No logic lives here.

export const MAP_W = 96;
export const MAP_H = 96;
/**
 * The size of the map before it grew to MAP_W × MAP_H. Saves that do not say
 * which map they were made on were made on this one; they are moved onto the
 * bigger map with the town hall at its centre.
 */
export const ORIGINAL_MAP_SIZE = 48;
/**
 * The size of the map before the outer regions were added around it. The
 * valley inside the ring grows wild exactly as this map did, so a new village
 * starts in the same valley as before.
 */
export const VALLEY_MAP_SIZE = 72;

/** Fixed simulation step in seconds. Rendering interpolates between steps. */
export const TICK = 0.1;
export const MAX_SPEED = 60;

export const START_COINS = 400;
export const START_FOOD = 80;

// ---- Resources ------------------------------------------------------------------

/** What the village keeps in store, up to the one limit they share (`GameState.storage`). */
export type Stored = 'food' | 'wood' | 'stone';
/** Everything there is to have. Coins have no limit. */
export type Resource = 'coins' | Stored;
export const STORES: readonly Stored[] = ['food', 'wood', 'stone'];
export const RESOURCES: readonly Resource[] = ['coins', ...STORES];
/** What building and improving can cost besides coins: at most one of them each. */
export const MATERIALS = ['wood', 'stone'] as const;
export type Material = (typeof MATERIALS)[number];

export interface ResourceDef {
  kind: Resource;
  name: string;
  emoji: string;
  /** In plain words, for the interface: where it comes from, and what the village needs it for. */
  from: string;
  use: string;
}

/**
 * The one table of where each resource comes from and what it is for. Read it
 * through `resourceInfo` (eras.ts): the two materials can change with the era.
 */
export const RESOURCE_INFO: Record<Resource, ResourceDef> = {
  coins: {
    kind: 'coins', name: 'Coins', emoji: '🪙',
    from: 'Taxes, wishes and goals. Sheep, the weaver and the mine bring coins too.',
    use: 'Pays for seeds, land, buildings and upgrades.',
  },
  food: {
    kind: 'food', name: 'Food', emoji: '🍞',
    from: 'Fields, hens, ducks, cows, fish, berries and foragers.',
    use: 'Villagers eat it. Well-fed villages are happy and grow.',
  },
  wood: {
    kind: 'wood', name: 'Wood', emoji: '🪵',
    from: "The Woodcutter's Lodge. Clearing wild trees gives a little.",
    use: 'Builds everything in a hamlet. Later: farms, workplaces and stores.',
  },
  stone: {
    kind: 'stone', name: 'Stone', emoji: '🪨',
    from: 'The Stone Yard and the Quarry. Clearing rocks gives a little.',
    use: 'Builds homes, services and the town hall, from the Town on.',
  },
};

/** What one unit is worth in coins: wishes, caravans and the merchant reckon with it. */
export const VALUE: Record<Stored, number> = { food: 0.5, wood: 3, stone: 8 };

/**
 * The most food, wood and stone a village can keep, each, before its town hall
 * and barns add to it. No single batch is ever bigger than this, so whatever
 * waits for room gets in once some is used.
 */
export const BASE_STORAGE = 400;

/** One villager eats one food every this many seconds. */
export const EAT_SECONDS = 30;
/** Coins per villager per second at 100% happiness multiplier 1. */
export const TAX_RATE = 0.04;
/**
 * Share of its happiness a home keeps when the food store is empty. Food is
 * also one of the five needs, so hunger counts twice: nobody moves into a
 * hungry village.
 */
export const HUNGRY_HAPPINESS = 0.5;
/**
 * While the coins and all that is in store are together worth fewer coins than
 * this (see VALUE), the town hall pays a small allowance (coins per second), so
 * a player who spends everything can always afford a field and seeds again.
 */
export const ALLOWANCE_BELOW = 80;
export const ALLOWANCE_RATE = 0.2;
/** Share of all that was paid, improvements too, that clearing a finished building gives back. An unfinished one gives back everything. */
export const REFUND = 0.5;
/** A building that begins with the level of one age, and has one more for each age after it: `mine`, `mine_5`, `mine_6`, `mine_7`. */
type Levels<First extends string, Later extends number> = First | `${First}_${Later}`;
/** What only a season's festival gives (see FESTIVALS): never for sale. */
export type FestivalKind =
  | 'festival_kites' | 'festival_chimes' | 'festival_blossom_wheel'
  | 'festival_sun_catcher' | 'festival_whale' | 'festival_firefly_jar'
  | 'festival_straw_giant' | 'festival_harvest_crown' | 'festival_leaf_owl'
  | 'festival_ice_garden' | 'festival_lantern_tower' | 'festival_snow_bear';

export type BuildingKind =
  // What has levels, by the age its first level belongs to (`from` in BUILDING_ROWS).
  | Levels<
    'townhall' | 'cottage' | 'field' | 'barn' | 'coop' | 'sheep_pen' | 'cow_pen' | 'well' | 'market' | 'school' | 'woodcutter_lodge', 2 | 3 | 4 | 5 | 6 | 7>
  | Levels<
    'tavern' | 'workshop' | 'bakery' | 'sawmill' | 'stonecutter_yard' | 'forager_hut' | 'fishing_dock' | 'fish_pond' | 'duck_house' | 'basket_weaver',
    3 | 4 | 5 | 6 | 7>
  | Levels<'windmill' | 'clock_tower' | 'quarry' | 'water_mill' | 'boathouse', 4 | 5 | 6 | 7>
  | Levels<'mine' | 'caravan_stop', 5 | 6 | 7>
  // The rest is as it is built.
  | 'road' | 'construction_site' | 'fountain' | 'garden'
  | 'tree_oak' | 'tree_pine' | 'tree_birch' | 'tree_apple' | 'bush' | 'hedge' | 'flowerbed'
  | 'bench' | 'lamp' | 'statue' | 'scarecrow' | 'haystack' | 'rock' | 'outcrop' | 'bandstand' | 'chapel'
  | 'fence' | 'stone_wall' | 'cart' | 'pumpkin_patch_decor' | 'well_bucket'
  | 'barrel_stack' | 'crate_stack' | 'lantern_post' | 'flower_arch' | 'bridge' | 'jetty'
  | 'rose_bush' | 'topiary' | 'bird_bath' | 'sundial' | 'picnic_blanket' | 'maypole' | 'pie_stall' | 'festival_tent'
  | 'bunting' | 'lantern_string' | 'berry_bush' | 'beehive'
  // What thankful villagers give (see REQUEST_GIFTS): never for sale.
  | 'sunflowers' | 'flower_stump' | 'harvest_crate' | 'paper_lantern'
  // The two Great Works that stand in the valley (see GREAT_WORKS): never for sale.
  | 'tower_of_light' | 'sky_lift'
  | FestivalKind
  // Canal tool (marked route dug by villagers into water; see src/sim/state.ts).
  | 'canal';

/**
 * A tab of the build menu. `services` is the Town tab (the id is older than
 * the name). See CATEGORIES for their order, names and icons.
 */
export type Category =
  | 'homes' | 'farm' | 'services' | 'animals' | 'storage' | 'crafts'
  | 'paths' | 'decor' | 'water' | 'wilds';

/**
 * The land of the map. The valley is the middle; the outer ring, `RING` tiles
 * deep, holds four regions, one along each edge, each with its own ground and
 * its own buildings. Corners are split along the diagonal between the two
 * edges that meet there.
 */
export type Region = 'valley' | 'hills' | 'river' | 'forest' | 'road';
/** Tiles from the map's edge that belong to a region: one plot deep. */
export const RING = 12;

export const REGION_INFO: Record<Exclude<Region, 'valley'>, { name: string; emoji: string; desc: string }> = {
  hills: { name: 'Northern Hills', emoji: '⛰️', desc: 'Stony hills: quarry stone here, and later dig a mine whose gems fill the purse.' },
  river: { name: 'Eastern River', emoji: '🏞️', desc: 'A river runs through it: build fishing docks on its banks.' },
  forest: { name: 'Southern Forest', emoji: '🌲', desc: 'Deep woods full of berries and mushrooms: foragers bring food from here.' },
  road: { name: 'Western Road', emoji: '🛤️', desc: 'The road to the next town: caravans stop here with big orders.' },
};

export type AnimalKind = 'chicken' | 'sheep' | 'cow';

/**
 * What a pen of animals or a workplace makes: one resource. One batch at a
 * time; it waits to be collected, and for room in the store.
 */
export interface ProduceDef {
  /** The animals that live in a pen; none for a workplace. */
  animal?: AnimalKind;
  /** How many animals live in the pen (0 for a workplace). */
  count: number;
  /** Plural, as in "Eggs are ready". */
  name: string;
  emoji: string;
  /** Seconds from the start of a batch until it can be collected. */
  seconds: number;
  /** The resource a batch gives, and how much of it. */
  gives: Resource;
  amount: number;
  xp: number;
  /** What the seasons, the weather and the hour do to its pace (see PRODUCE_BOOSTS); none for work that never varies. */
  boost?: BoostKind;
}

/** What a helper helps: every field, animal pen, woodcutter or stonecutter, or the taxes of every home. */
export type Helped = 'fields' | 'pens' | 'wood' | 'stone' | 'taxes';

/**
 * A building that makes nothing itself: what it helps gives this much more
 * (0.5 = 50%). Helpers of the whole village add up, to MAX_HELP; of those with
 * a `radius` the best one near a building counts.
 */
export interface HelpDef {
  what: Helped;
  bonus: number;
  /** Only what stands within this many tiles. */
  radius?: number;
}
/** The materials are called what they are called in the village's era. */
export const HELPED_NAMES: Record<Exclude<Helped, 'wood' | 'stone'>, string> = {
  fields: 'food from fields', pens: 'from animal pens', taxes: 'taxes',
};
/** The most all helpers together add to anything. */
export const MAX_HELP = 1.5;

export interface BuildingDef {
  kind: BuildingKind;
  name: string;
  desc: string;
  emoji: string;
  w: number;
  h: number;
  /** Coins it takes to build it as it is. A building of a higher level costs all its levels together. */
  cost: number;
  /** Player level needed to build it. */
  level: number;
  /** Build-menu tab, or null when the player cannot build it. */
  category: Category | null;
  xp: number;
  housing?: number;
  /** How much more its villagers pay in taxes (0.1 = 10%): a home of a better level is worth more. */
  rent?: number;
  /** How much more every harvest of this field gives (0.1 = 10%). */
  crops?: number;
  /** What this building can be improved into, in place: the level of the next age. */
  upgradeTo?: BuildingKind;
  /**
   * What improving the level before into this one costs: coins, and at most one
   * material. Step by step costs the coins of a new one (`cost`) and never more of a material.
   */
  improve?: Readonly<Record<'coins' | Material, number>>;
  jobs?: number;
  /** Adds this much to the one limit food, wood and stone share. */
  storage?: number;
  /** What it does for other buildings. */
  helps?: HelpDef;
  waterRadius?: number;
  marketRadius?: number;
  /** Beauty points given to every home within `beautyRadius`. */
  beauty?: number;
  beautyRadius?: number;
  /** Can be placed repeatedly by dragging a finger. */
  paint?: boolean;
  /** Villagers can walk across it. */
  walkable?: boolean;
  removable?: boolean;
  /** Drawn as part of the ground instead of as a model. */
  flat?: boolean;
  /** Animals live here and make something to collect. */
  produce?: ProduceDef;
  /**
   * The only things that stand on water. Both run three tiles along y. A
   * bridge's middle tile is water and each end reaches land: the end tile is
   * dry ground, or the tile past it is dry ground or another bridge or jetty.
   * A jetty has one end tile on dry ground and the other two on water.
   */
  onWater?: 'bridge' | 'jetty';
  /** Only built where every tile it covers lies in this region. */
  region?: Exclude<Region, 'valley'>;
  /** Besides its region, it may stand anywhere by the sea in a village made by it (see `harbourOpen` in shore.ts). */
  harbour?: boolean;
  /** Must stand beside this: open water (a river bank) or a path. */
  beside?: 'water' | 'road';
  /** Somewhere to fish from: fish within FISH_REACH tiles of it can be caught (see src/sim/water.ts). */
  fishing?: boolean;
  /**
   * Leisure on the water for homes within `leisureRadius`: swimming off it on
   * warm clear days, or boats out on fair ones (see src/sim/water.ts).
   */
  leisure?: 'swim' | 'boat';
  leisureRadius?: number;
  /** Paid from the store when building it as it is, besides coins: one of the two at most. */
  wood?: number;
  stone?: number;
  /** Timed projects use the 2×2 construction site until finished. */
  buildSeconds?: number;
  /**
   * Settlement era (index into ERAS) the village must have reached to build
   * it or, for a kind something improves into, to improve into it.
   */
  era?: number;
  // Small niches, so no decoration is merely a cheaper or dearer copy of another.
  /** A present from a villager (see REQUEST_GIFTS): in no menu and not for sale, and nothing comes back for clearing it. */
  gift?: true;
  /** Comfort it adds after dark, on top of `beauty`, to homes within `beautyRadius`: a light. */
  light?: number;
  /** Comfort it adds while it rains, on top of `beauty`, to homes within `beautyRadius`: shelter from the weather. */
  shelter?: number;
  /** Comfort it adds, on top of `beauty`, when it stands beside a path. */
  pathBeauty?: number;
  /**
   * Comfort a home gets when this touches its side: a path to the door. Each
   * home counts the best one beside it, once.
   */
  doorstep?: number;
}

export const TREE_REGROW_SECONDS = 10 * 60;
/** What clearing a wild tree, rock or crag gives. It always goes into the store, full or not. */
export const TREE_WOOD = 2;
export const ROCK_STONE = 3;
export const OUTCROP_STONE = 8;

/** How many ages there are, and so the highest level of a building. */
export const AGES = 7;

/**
 * The pace of the whole game: one number for each age, the first for level 1.
 * What it costs to improve a building of `size` 1 (a home) into the level of
 * that age: coins, and how much of its material; and the experience it gives.
 * What a level gives stands in its row.
 */
export const IMPROVE_COINS: readonly number[] = [0, 375, 950, 3450, 5000, 13800, 22000];
export const IMPROVE_MATERIAL: readonly number[] = [0, 9, 23, 105, 235, 325, 470];
export const IMPROVE_XP: readonly number[] = [0, 20, 40, 70, 110, 160, 220];

/** A value of a building: the same at every level, or a list with one for each (null where a level has none). */
type ByLevel<T> = T | readonly (T | null)[];
type Columns<T> = { [K in keyof T]: ByLevel<T[K]> };
/** A building with all its levels. `category` is the tab the first level is built from; the others are never in the menu. */
type BuildingRow = Columns<Omit<BuildingDef, 'kind' | 'upgradeTo' | 'improve' | 'category' | 'produce' | 'helps'>> & {
  category: Category | null; produce?: Columns<ProduceDef>; helps?: Columns<HelpDef>;
  /** The age its first level belongs to (1 when left out). Its list of names has one for each age from there on. */
  from?: number;
  /** How big an improvement of it is, next to one of a home: IMPROVE_COINS and the others are multiplied by it. */
  size?: number;
  /** What it is improved with from the Town on: wood for what works and stores, stone for homes, services and the hall. Before, all takes wood. */
  of?: Material;
};
/** A kind as it is first built; the higher levels are called `<kind>_2` and so on, by their age. */
export type FirstKind = Exclude<BuildingKind, `${string}_${2 | 3 | 4 | 5 | 6 | 7}`>;

/**
 * Every building, one row each. The level of a building is the age it belongs
 * to: each age opens one, and a building of that level looks like that age. A
 * row names what the first level costs, needs and opens with. Later levels open
 * with their age, and cost what the tables above and `size` say, unless the row
 * has a list for it (the town hall).
 */
const BUILDING_ROWS: Record<FirstKind, BuildingRow> = {
  // The town hall is improved once for each settlement era (see ERAS): each
  // tier gives more work, comfort and storage, and is raised only once the
  // village meets the next era's needs. By then nothing else is left to buy, so
  // it is cheap: a dear hall is nothing but waiting (see IMPROVE_COINS for the pace).
  townhall: {
    name: ['Town Hall', 'Clock Hall', 'Grand Hall', 'Guildhall', 'City Hall', 'Garden Hall', 'Sky Hall'], emoji: '🏛️', w: 3, h: 3,
    category: null, of: 'stone', level: [99, 4, 6, 8, 10, 13, 16], cost: [0, 1500, 4500, 10000, 25000, 49000, 94000],
    wood: [null, 40, null, null, null, null, null], stone: [null, null, 120, 600, 1800, 2800, 3800], xp: [0, 60, 150, 250, 400, 600, 900],
    jobs: [4, 6, 8, 10, 12, 14, 16], beauty: [3, 5, 7, 9, 11, 13, 15], beautyRadius: [7, 9, 11, 13, 15, 17, 19], removable: false,
    storage: [null, 200, 500, 1000, 2000, 3200, 4800],
    desc: [
      'The heart of your hamlet. Everybody meets here.',
      'A timber hall with a bell on its roof: the hall of a village.',
      'Stone walls, a slate roof and a clock tower: the hall of a town.',
      'Brick gables and a tall spire: the hall of a steam town.',
      'White walls and a dome of glass: the hall of an electric city.',
      'A tower of glass with green terraces: the hall of a green city.',
      'A tower held in rings of light: the hall of a sky city.',
    ],
  },
  cottage: {
    name: ['Cottage', 'Timber House', 'Stone House', 'Town House', 'Manor', 'Garden House', 'Sky House'], emoji: '🏡', w: 2, h: 2,
    category: 'homes', level: 1, cost: 120, xp: 10, size: 1, of: 'stone',
    housing: [4, 6, 9, 10, 11, 12, 13], rent: [0, 0.1, 0.2, 0.35, 0.5, 0.7, 1],
    desc: [
      'A straw hut for a family. They move in when the home is a happy one.',
      'A log house with a porch and a chimney.',
      'Stone walls and a slate roof. There is room for more.',
      'A tall brick house with stepped gables.',
      'White walls, a round tower and electric light.',
      'Glass walls, a garden and sun panels on the roof.',
      'A shell of light with a garden under a dome.',
    ],
  },
  field: {
    name: ['Field', 'Ploughed Field', 'Watered Field', 'Steam Field', 'Tractor Field', 'Greenhouse', 'Drone Field'], emoji: '🟫', w: 2, h: 2,
    category: 'farm', level: 1, cost: 30, xp: 3, size: 0.25, of: 'wood', jobs: 1, paint: true,
    crops: [0, 0.1, 0.2, 0.35, 0.5, 0.75, 1],
    desc: [
      'Plant crops here and harvest them for food.',
      'The plough turns the earth: each harvest is bigger.',
      'Water runs in a stone channel along the rows.',
      'Pipes warm the earth, and steam does the hard work.',
      'Tractors and lamps: work goes on after dark.',
      'A roof of glass keeps the crops warm.',
      'A small drone looks after each plant.',
    ],
  },
  barn: {
    name: ['Barn', 'Big Barn', 'Stone Store', 'Depot', 'Cold Store', 'Green Store', 'Sky Store'], emoji: '🛖', w: 2, h: 2,
    category: 'storage', level: 3, cost: 300, wood: 20, xp: 25, size: 3, of: 'wood',
    jobs: [2, 3, 5, 8, 12, 14, 16], storage: [200, 500, 1000, 1800, 3000, 4500, 6500],
    desc: [
      'A store on legs, safe from mice: room for more food, wood and stone.',
      'A broad log barn with a hay loft.',
      'A long stone hall with a hoist tower.',
      'A brick warehouse with iron silos. Wagons roll in on rails.',
      'White silos keep the harvest cold and fresh.',
      'A glass silo, tall racks and sun panels.',
      'Bowls of goods float around a stem of light.',
    ],
  },
  windmill: {
    from: 3, name: ['Windmill', 'Wind Pump', 'Wind Engine', 'Wind Turbines', 'Ring Turbine'], emoji: '🌬️', w: 2, h: 2,
    category: 'farm', level: 4, cost: 500, wood: 30, xp: 40, size: 2, of: 'wood', jobs: [3, 4, 5, 6, 7],
    helps: { what: 'fields', bonus: [0.25, 0.3, 0.35, 0.4, 0.5] },
    desc: [
      'Grinds the grain: every field gives more food.',
      'An iron wheel pumps water to every field.',
      'Copper blades drive the pumps and make light.',
      'Two slim turbines over a wheat garden.',
      'Blades of light turn inside a white shell.',
    ],
  },
  coop: {
    name: ['Chicken Coop', 'Hen House', 'Hen Tower', 'Brick Coop', 'Egg House', 'Garden Coop', 'Egg Nest'], emoji: '🐔', w: 2, h: 2,
    category: 'animals', level: 2, cost: 160, xp: 18, size: 1, of: 'wood', jobs: [2, 3, 4, 5, 6, 7, 8],
    produce: {
      animal: 'chicken', count: [3, 5, 5, 5, 5, 5, 5], name: 'Eggs', emoji: '🥚', seconds: 90, gives: 'food',
      amount: [24, 40, 56, 75, 98, 125, 160], xp: [4, 6, 7, 8, 9, 10, 12], boost: 'eggs',
    },
    desc: [
      'A few hens who lay eggs: food. Tap the coop when they are ready.',
      'A log house with room for more hens. Bigger batches of eggs.',
      'A round stone tower where the hens nest.',
      'A brick house with warm nests.',
      'Bright nests, floor over floor.',
      'Hens under a roof of green.',
      'Soft nests that glow at night.',
    ],
  },
  sheep_pen: {
    name: ['Sheep Pen', 'Log Fold', 'Stone Fold', 'Wool Shed', 'Shearing Hall', 'Green Fold', 'Cloud Fold'], emoji: '🐑', w: 3, h: 3,
    category: 'animals', level: 4, cost: 360, wood: 20, xp: 35, size: 1.2, of: 'wood', jobs: [3, 4, 5, 6, 7, 8, 9],
    produce: { animal: 'sheep', count: 3, name: 'Wool', emoji: '🧶', seconds: 300, gives: 'coins', amount: [90, 150, 240, 380, 560, 800, 1150], xp: [12, 14, 16, 18, 20, 23, 26], boost: 'wool' },
    desc: [
      'Sheep whose wool is sold for coins as it is shorn.',
      'Warm log stalls: thicker wool.',
      'Two stone sheds and a round wool store.',
      'Steam shears: the wool is off in a moment.',
      'A bright hall for shearing and packing.',
      'A meadow grows on the roof.',
      'The softest wool there is.',
    ],
  },
  cow_pen: {
    name: ['Cow Pen', 'Log Byre', 'Stone Byre', 'Steam Dairy', 'Electric Dairy', 'Garden Dairy', 'Sky Dairy'], emoji: '🐄', w: 3, h: 3,
    category: 'animals', level: 6, cost: 550, wood: 30, xp: 55, size: 1.5, of: 'wood', jobs: [4, 5, 6, 7, 8, 9, 10],
    produce: { animal: 'cow', count: 2, name: 'Milk', emoji: '🥛', seconds: 240, gives: 'food', amount: [110, 150, 200, 260, 330, 420, 530], xp: [14, 16, 18, 21, 24, 27, 30], boost: 'milk' },
    desc: [
      'Cows give milk: plenty of food in one go.',
      'A log byre with a rack full of hay.',
      'Two stone byres and an airy tower.',
      'A shining copper vat parts milk from cream.',
      'Milk runs through glass pipes into bottles.',
      'Cows graze between trees and clean glass halls.',
      'Milk fresh from the clouds.',
    ],
  },
  well: {
    name: ['Well', 'Well House', 'Stone Fountain', 'Iron Pump', 'Water Tower', 'Rain Garden', 'Water Ring'], emoji: '💧', w: 1, h: 1,
    category: 'homes', level: 1, cost: 80, xp: 8, size: 0.5, of: 'stone',
    waterRadius: [6, 9, 10, 11, 12, 13, 14],
    desc: [
      'Fresh water for every home nearby.',
      'A log well under a roof. Its water reaches further.',
      'Two stone bowls with clear water.',
      'A tall iron pump over a brick trough.',
      'A white tower sends water down the street.',
      'A white flower catches the rain and keeps it.',
      'Water falls out of a ring that floats.',
    ],
  },
  road: {
    name: 'Path', emoji: '🟨', w: 1, h: 1, category: 'paths', level: 1, cost: 4, xp: 0, paint: true, walkable: true,
    flat: true, doorstep: 1,
    desc: 'Villagers walk faster on paths, and a home with a path to its door is a little cosier.',
  },
  market: {
    name: ['Market', 'Covered Market', 'Market House', 'Market Hall', 'Department Store', 'Food Hall', 'Sky Bazaar'], emoji: '🛒', w: 2, h: 2,
    category: 'services', level: 2, cost: 250, xp: 20, size: 1.5, of: 'stone',
    jobs: [3, 5, 6, 7, 8, 9, 10], marketRadius: [8, 11, 12, 13, 14, 15, 16],
    desc: [
      'Shopping for the homes nearby.',
      'Three stalls under peaked cloths.',
      'A stone house on open arches.',
      'Iron and glass over red brick.',
      'A great round corner with a hundred lamps.',
      'Fresh food under one long green roof.',
      'Three shops float over a pool.',
    ],
  },
  tavern: {
    from: 2, name: ['Tavern', 'Inn', 'Music Hall', 'Garden Cafe', 'Roof Bar', 'Sky Lounge'], emoji: '🍺', w: 2, h: 2,
    category: 'services', level: 5, cost: 600, wood: 30, xp: 45, size: 1.5, of: 'stone',
    jobs: [3, 4, 5, 6, 7, 8], beauty: [6, 8, 9, 10, 11, 12], beautyRadius: [8, 10, 11, 12, 13, 14],
    desc: [
      'A cheerful evening spot in a giant barrel.',
      'Rooms upstairs and tables outside.',
      'Songs every night behind a great round window.',
      'Tables under parasols and strings of lamps.',
      'An open deck over the roofs of the city.',
      'The best view of the stars.',
    ],
  },
  tree_oak: {
    name: 'Oak Tree', emoji: '🌳', w: 1, h: 1, category: 'decor', level: 1, cost: 15, xp: 1, beauty: 1, beautyRadius: 3,
    paint: true,
    desc: 'A little shade makes nearby homes nicer.',
  },
  bush: {
    name: 'Flowering Bush', emoji: '🌸', w: 1, h: 1, category: 'decor', level: 1, cost: 12, xp: 1, beauty: 1,
    beautyRadius: 2, paint: true,
    desc: 'Small and cheap. Brightens the homes right beside it.',
  },
  tree_birch: {
    name: 'Birch Tree', emoji: '🌳', w: 1, h: 1, category: 'decor', level: 2, cost: 15, xp: 1, beauty: 1, beautyRadius: 3,
    paint: true, pathBeauty: 1,
    desc: 'Slim and pale, and twice as pretty beside a path.',
  },
  bench: {
    name: 'Bench', emoji: '🪑', w: 1, h: 1, category: 'decor', level: 2, cost: 30, xp: 2, beauty: 2, beautyRadius: 3,
    desc: 'Somewhere to sit. Villagers like to stop here.',
  },
  scarecrow: {
    name: 'Scarecrow', emoji: '🧑‍🌾', w: 1, h: 1, category: 'decor', level: 2, cost: 30, xp: 2, beauty: 2, beautyRadius: 3,
    desc: 'A friendly face among the fields.',
  },
  hedge: {
    name: 'Hedge', emoji: '🌿', w: 1, h: 1, category: 'decor', level: 3, cost: 10, xp: 1, beauty: 1, beautyRadius: 2,
    paint: true,
    desc: 'Drag to grow a tidy green wall.',
  },
  haystack: {
    name: 'Haystack', emoji: '🌾', w: 1, h: 1, category: 'animals', level: 3, cost: 15, xp: 1, beauty: 1, beautyRadius: 3,
    helps: { what: 'pens', bonus: 0.2, radius: 3 },
    desc: 'Golden bales of fodder: animal pens within 3 tiles give 20% more.',
  },
  lamp: {
    name: 'Lamp Post', emoji: '💡', w: 1, h: 1, category: 'paths', level: 3, cost: 45, xp: 2, beauty: 2, beautyRadius: 4,
    light: 2,
    desc: 'A warm light that reaches a little further than flowers do, and cheers homes more after dark.',
  },
  tree_apple: {
    name: 'Apple Tree', emoji: '🍎', w: 1, h: 1, category: 'decor', level: 4, cost: 45, xp: 2, beauty: 3, beautyRadius: 3,
    paint: true,
    desc: 'Heavy with red apples.',
  },
  statue: {
    name: 'Statue', emoji: '🗿', w: 1, h: 1, category: 'decor', level: 7, era: 4, cost: 320, xp: 35, beauty: 7,
    beautyRadius: 7,
    desc: 'The founders in bronze, raised when the village becomes a city. The biggest comfort boost there is.',
  },
  flowerbed: {
    name: 'Flower Bed', emoji: '🌷', w: 1, h: 1, category: 'decor', level: 2, cost: 30, xp: 2, beauty: 2, beautyRadius: 3,
    paint: true,
    desc: 'Bright flowers. Good comfort for the price.',
  },
  tree_pine: {
    name: 'Pine Tree', emoji: '🌲', w: 1, h: 1, category: 'decor', level: 3, cost: 15, xp: 1, beauty: 1, beautyRadius: 3,
    paint: true, shelter: 2,
    desc: 'Evergreen and tidy. Homes sheltered by pines stay cosy when it rains.',
  },
  garden: {
    name: 'Garden', emoji: '🪴', w: 2, h: 2, category: 'decor', level: 4, cost: 200, xp: 18, beauty: 6, beautyRadius: 5,
    desc: 'A small park. Strong comfort boost within 5 tiles.',
  },
  fountain: {
    name: 'Fountain', emoji: '⛲', w: 1, h: 1, category: 'decor', level: 5, cost: 240, xp: 30, beauty: 6, beautyRadius: 6,
    desc: 'The pride of the village square.',
  },
  workshop: {
    from: 2, name: ['Workshop', 'Smithy', 'Steam Hammer', 'Electric Workshop', 'Makers’ Yard', 'Robot Workshop'], emoji: '🔨', w: 2, h: 2,
    category: 'crafts', level: 3, cost: 360, wood: 10, buildSeconds: 60, xp: 45, size: 1.5, of: 'wood',
    jobs: [4, 7, 14, 16, 18, 20],
    desc: [
      'Benches, tools and sawdust: work for villagers.',
      'A great fire under a stone chimney.',
      'A steam hammer on iron legs. Many can work here.',
      'Bright halls under a copper dome.',
      'A printer builds small houses out of thin air.',
      'Quiet robot arms do the heavy work.',
    ],
  },
  bakery: {
    from: 2, name: ['Bakery', 'Bakehouse', 'Steam Bakery', 'Cake House', 'Garden Bakery', 'Golden Loaf'], emoji: '🥖', w: 2, h: 2,
    category: 'crafts', level: 4, cost: 480, wood: 20, buildSeconds: 90, xp: 50, size: 1.5, of: 'wood',
    jobs: [6, 9, 10, 11, 12, 13], helps: { what: 'taxes', bonus: [0.1, 0.15, 0.2, 0.25, 0.3, 0.35] },
    desc: [
      'Warm bread for every home, which pays more taxes.',
      'A second oven under one tall roof.',
      'Steam turns the dough. The oven is never cold.',
      'Three white floors of cakes and light.',
      'Wheat grows on the roof, bread bakes below.',
      'A house like a loaf. Everybody knows its smell.',
    ],
  },
  // The school has a level for each age: each teaches the technologies of its age (see TECHS).
  school: {
    name: ['School', 'Village School', 'Grammar School', 'Academy', 'Institute', 'Laboratory', 'Research Spire'], emoji: '🏫', w: 3, h: 3,
    category: 'services', level: 2, cost: 150, xp: 20, size: 3, of: 'stone',
    jobs: [2, 6, 9, 12, 15, 18, 21], beauty: [2, 6, 7, 8, 9, 10, 11], beautyRadius: [6, 9, 10, 11, 12, 13, 14],
    desc: [
      'A teacher and a fire to sit around. Research new skills here.',
      'Lessons and a bell: teaches the skills of a village.',
      'Stone walls and a library: teaches the skills of a town.',
      'A telescope and a workshop: teaches the skills of a steam town.',
      'Bright halls and a radio mast: teaches the skills of an electric city.',
      'Glass halls and a dish that listens: teaches the skills of a green city.',
      'Two white wings open to the sky: teaches the skills of a sky city.',
    ],
  },
  bandstand: {
    name: 'Bandstand', emoji: '🎺', w: 2, h: 2, category: 'decor', level: 5, era: 1, cost: 550, xp: 80, beauty: 8,
    beautyRadius: 8,
    desc: 'Music on summer evenings. A big comfort boost within 8 tiles.',
  },
  chapel: {
    name: 'Chapel', emoji: '⛪', w: 2, h: 3, category: 'decor', level: 6, era: 1, cost: 800, xp: 110, beauty: 9,
    beautyRadius: 9,
    desc: 'A quiet place with a bell tower. Comfort for homes within 9 tiles.',
  },
  clock_tower: {
    from: 3, name: ['Clock Tower', 'Iron Clock Tower', 'Golden Clock', 'Garden Clock', 'Tower of Light'], emoji: '🕰️', w: 2, h: 2,
    category: 'services', level: 7, era: 2, cost: 2400, stone: 80, buildSeconds: 180, xp: 140, size: 1.5, of: 'stone',
    beauty: [10, 12, 14, 16, 18], beautyRadius: [12, 13, 14, 15, 16],
    desc: [
      'Seen from every corner of the valley. Comfort for homes far around.',
      'Open iron works: watch the great gears turn.',
      'A golden clock with a dial to every street.',
      'Leaves climb up its white frame.',
      'A ring of hours between two white wings.',
    ],
  },
  fence: {
    name: 'Fence', emoji: '🪵', w: 1, h: 1, category: 'paths', level: 2, cost: 10, xp: 1, beauty: 1, beautyRadius: 2,
    paint: true,
    desc: 'Drag to run a wooden fence along a field or a path.',
  },
  stone_wall: {
    name: 'Stone Wall', emoji: '🧱', w: 1, h: 1, category: 'paths', level: 4, cost: 20, xp: 1, beauty: 2, beautyRadius: 2,
    paint: true,
    desc: 'Drag to build a low wall of old stones.',
  },
  well_bucket: {
    name: 'Water Bucket', emoji: '🪣', w: 1, h: 1, category: 'decor', level: 2, cost: 10, xp: 1, beauty: 1, beautyRadius: 2,
    desc: 'A full bucket left by the path.',
  },
  cart: {
    name: 'Hand Cart', emoji: '🛞', w: 1, h: 1, category: 'decor', level: 3, cost: 30, xp: 2, beauty: 2, beautyRadius: 3,
    desc: 'A little wooden cart, waiting for the next load.',
  },
  pumpkin_patch_decor: {
    name: 'Pumpkin Pile', emoji: '🎃', w: 1, h: 1, category: 'decor', level: 5, cost: 25, xp: 2, beauty: 2, beautyRadius: 3,
    desc: 'Pumpkins piled on a crate. Cheerful in autumn and all year.',
  },
  barrel_stack: {
    name: 'Barrels', emoji: '🛢️', w: 1, h: 1, category: 'storage', level: 2, cost: 20, xp: 1, beauty: 1, beautyRadius: 2,
    storage: 25,
    desc: 'A few barrels stacked by a door: room for 25 more of food, wood and stone.',
  },
  crate_stack: {
    name: 'Crates', emoji: '📦', w: 1, h: 1, category: 'storage', level: 2, cost: 20, xp: 1, beauty: 1, beautyRadius: 2,
    storage: 25,
    desc: 'Wooden crates, packed and waiting: room for 25 more of food, wood and stone.',
  },
  lantern_post: {
    name: 'Lantern Post', emoji: '🏮', w: 1, h: 1, category: 'paths', level: 3, cost: 35, xp: 2, beauty: 2, beautyRadius: 3,
    light: 3,
    desc: 'A lantern on a short post to light the way home: much cosier after dark.',
  },
  flower_arch: {
    name: 'Flower Arch', emoji: '💐', w: 1, h: 1, category: 'paths', level: 4, cost: 60, xp: 3, beauty: 3, beautyRadius: 3,
    walkable: true, doorstep: 2,
    desc: 'An arch of climbing roses to walk through. Over the way to a door, it makes that home cosier still.',
  },
  bridge: {
    name: 'Footbridge', emoji: '🌉', w: 1, h: 3, category: 'water', level: 4, cost: 120, xp: 10, beauty: 2, beautyRadius: 3,
    walkable: true, onWater: 'bridge', fishing: true,
    desc: 'An arched bridge across the pond. Each end must reach the shore or a jetty.',
  },
  jetty: {
    name: 'Jetty', emoji: '🛶', w: 1, h: 3, category: 'water', level: 2, cost: 30, xp: 5, beauty: 2, beautyRadius: 3,
    walkable: true, onWater: 'jetty', fishing: true, leisure: 'swim', leisureRadius: 8,
    desc: 'Planks out over the water: fish from the end, and villagers nearby swim off it on warm clear days.',
  },
  // Garden pieces and festival decorations (art round nine). Each has its own
  // place among the others: none gives as much comfort for its price, as far
  // and as densely as an older one, so none makes another pointless.
  picnic_blanket: {
    name: 'Picnic Blanket', emoji: '🧺', w: 1, h: 1, category: 'decor', level: 2, cost: 25, xp: 2, beauty: 2,
    beautyRadius: 2,
    desc: 'A checked blanket and a basket on the grass.',
  },
  rose_bush: {
    name: 'Rose Bush', emoji: '🌹', w: 1, h: 1, category: 'decor', level: 4, cost: 28, xp: 2, beauty: 2, beautyRadius: 3,
    paint: true,
    desc: 'A round bush full of roses. Drag to plant a row.',
  },
  bird_bath: {
    name: 'Bird Bath', emoji: '🐦', w: 1, h: 1, category: 'decor', level: 4, cost: 40, xp: 3, beauty: 2, beautyRadius: 4,
    desc: 'A stone basin where the sparrows splash.',
  },
  bunting: {
    name: 'Bunting', emoji: '🎏', w: 1, h: 1, category: 'decor', level: 4, cost: 12, xp: 1, beauty: 1, beautyRadius: 3,
    paint: true,
    desc: 'Drag to string flags from post to post. The rows join at the corners.',
  },
  topiary: {
    name: 'Topiary', emoji: '🌲', w: 1, h: 1, category: 'decor', level: 5, cost: 60, xp: 4, beauty: 3, beautyRadius: 4,
    desc: 'A yew clipped into neat round tiers.',
  },
  sundial: {
    name: 'Sundial', emoji: '🕛', w: 1, h: 1, category: 'decor', level: 5, cost: 70, xp: 5, beauty: 3, beautyRadius: 5,
    desc: 'Tells the time when the sun is out. Comfort reaches 5 tiles.',
  },
  lantern_string: {
    name: 'Lantern String', emoji: '🏮', w: 1, h: 1, category: 'paths', level: 5, cost: 30, xp: 2, beauty: 2,
    beautyRadius: 4, paint: true, light: 1,
    desc: 'Drag to hang paper lanterns from post to post. They glow after dark.',
  },
  pie_stall: {
    name: 'Pie Stall', emoji: '🥧', w: 1, h: 1, category: 'decor', level: 5, cost: 90, xp: 6, beauty: 4, beautyRadius: 4,
    desc: 'Warm pies under a striped awning.',
  },
  maypole: {
    name: 'Maypole', emoji: '🎀', w: 1, h: 1, category: 'decor', level: 6, cost: 150, xp: 15, beauty: 5, beautyRadius: 6,
    desc: 'Ribbons to dance around. Comfort for homes within 6 tiles.',
  },
  festival_tent: {
    name: 'Festival Tent', emoji: '🎪', w: 2, h: 2, category: 'decor', level: 6, era: 3, cost: 400, xp: 45, beauty: 7,
    beautyRadius: 7,
    desc: 'A striped tent for the summer fair. Comfort for homes within 7 tiles.',
  },
  // Presents (see REQUEST_GIFTS). A villager puts one beside their home.
  sunflowers: {
    name: 'Sunflowers', emoji: '🌷', w: 1, h: 1, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 3, beautyRadius: 4,
    desc: 'Grown by a thankful villager. Nobody sells these.',
  },
  flower_stump: {
    name: 'Flower Stump', emoji: '🌹', w: 1, h: 1, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 3, beautyRadius: 4,
    desc: 'An old stump with roses around it, from a thankful villager. Nobody sells these.',
  },
  harvest_crate: {
    name: 'Harvest Crates', emoji: '🥚', w: 1, h: 1, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 3, beautyRadius: 4,
    desc: 'The best of the farm, set out by a thankful villager. Nobody sells these.',
  },
  paper_lantern: {
    name: 'Paper Lantern', emoji: '🏮', w: 1, h: 1, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 2, beautyRadius: 4, light: 3,
    desc: 'Folded by a thankful villager. It glows after dark. Nobody sells these.',
  },
  // What the season's festivals leave behind (see FESTIVALS), one of each: they can be put up, moved and put away for nothing.
  festival_kites: {
    name: 'Kite Mast', emoji: '🌸', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'A flock of paper kites on one tall pole, all pulling the same way. Only the festival has it.',
  },
  festival_chimes: {
    name: 'Rain Chimes', emoji: '💧', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'Copper cups and blue glass that ring in the wind and the rain. Only the festival has it.',
  },
  festival_blossom_wheel: {
    name: 'Blossom Wheel', emoji: '🌸', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'As high as a house and thick with flowers. It turns all day. Only the festival has it.',
  },
  festival_sun_catcher: {
    name: 'Sun Catcher', emoji: '🌞', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'A sun of coloured glass that keeps the light for the night. Only the festival has it.',
  },
  festival_whale: {
    name: 'Driftwood Whale', emoji: '🌊', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'Washed-up planks with lamps inside, long and low. Only the festival has it.',
  },
  festival_firefly_jar: {
    name: 'Firefly Jar', emoji: '🏮', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'A summer meadow in a jar as big as a hut. Only the festival has it.',
  },
  festival_straw_giant: {
    name: 'Straw Giant', emoji: '🌾', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'He sits on the last bales of the harvest and waves. Only the festival has it.',
  },
  festival_harvest_crown: {
    name: 'Harvest Crown', emoji: '🌾', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'A wreath of ripe ears and berries, hung from three tall poles. Only the festival has it.',
  },
  festival_leaf_owl: {
    name: 'Leaf Owl', emoji: '🍂', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'Feathers of red and gold leaves, and eyes that see in the dark. Only the festival has it.',
  },
  festival_ice_garden: {
    name: 'Ice Lantern Garden', emoji: '❄️', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'Crystals that shine from within, and a flame in every dome of snow. Only the festival has it.',
  },
  festival_lantern_tower: {
    name: 'Lantern Tower', emoji: '🏮', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'Drums of paper wind up a mast for the longest night. Only the festival has it.',
  },
  festival_snow_bear: {
    name: 'Snow Bear', emoji: '❄️', w: 2, h: 2, cost: 0, level: 1, gift: true,
    category: null, xp: 0, beauty: 6, beautyRadius: 7, light: 2,
    desc: 'Too sleepy to go home, it keeps a lamp of ice for the others. Only the festival has it.',
  },
  // The place of a Great Work (see GREAT_WORKS): it costs nothing, there is one of each, and it can be moved like anything else.
  tower_of_light: {
    name: 'Tower of Light', emoji: '🌟', w: 3, h: 3, cost: 0, level: 1, era: 4, gift: true, category: null, xp: 0,
    desc: 'A Great Work in eight steps. Goods from your stores build it.',
  },
  sky_lift: {
    name: 'Sky Lift', emoji: '☁️', w: 3, h: 3, cost: 0, level: 1, era: 6, gift: true, category: null, xp: 0,
    desc: 'A Great Work in eight steps. Goods from your stores build it.',
  },
  rock: {
    name: 'Rocks', emoji: '🪨', w: 1, h: 1, category: null, level: 99, cost: 10, xp: 0,
    desc: 'Old boulders. Clear them to make room.',
  },
  // The outer regions. Each workplace makes a batch, collected like a pen's;
  // each is built only in its region (see `region`, `beside`).
  berry_bush: {
    name: 'Berry Bush', emoji: '🫐', w: 1, h: 1, category: 'wilds', level: 3, cost: 40, xp: 2, region: 'forest',
    paint: true,
    produce: { count: 0, name: 'Berries', emoji: '🫐', seconds: 150, gives: 'food', amount: 18, xp: 2, boost: 'berries' },
    desc: 'Brambles heavy with berries: food for the picking. They grow wild in the forest too: buy the land and pick them.',
  },
  forager_hut: {
    from: 2, name: ["Forager's Hut", 'Mushroom Cottage', 'Mushroom House', 'Mushroom Cellar', 'Mushroom Tower', 'Glowcap House'], emoji: '🍄', w: 2, h: 2,
    category: 'wilds', level: 3, cost: 260, wood: 15, xp: 25, size: 1, of: 'wood', jobs: [2, 3, 4, 5, 6, 7], region: 'forest',
    produce: { count: 0, name: 'Mushrooms', emoji: '🍄', seconds: 180, gives: 'food', amount: [50, 80, 115, 160, 215, 290], xp: [6, 8, 10, 12, 14, 16], boost: 'mushrooms' },
    desc: [
      'Foragers bring mushrooms out of the forest: food without a field.',
      'A round stone house with a roof like a mushroom.',
      'Mushrooms grow in the warm steam of a glass house.',
      'Three warm cellars, a lamp over each door.',
      'Shelf over shelf of mushrooms, with a tree on top.',
      'Three great caps that glow after dark.',
    ],
  },
  beehive: {
    name: 'Beehive', emoji: '🍯', w: 1, h: 1, category: 'animals', level: 5, era: 1, cost: 150, xp: 10,
    helps: { what: 'fields', bonus: 0.25, radius: 4 },
    desc: 'Bees for the blossom: fields within 4 tiles give 25% more food. One hive is enough for a field.',
  },
  fishing_dock: {
    from: 2, name: ['Fishing Dock', 'Stone Quay', 'Steam Dock', 'Electric Dock', 'Green Dock', 'Sky Dock'], emoji: '🐟', w: 2, h: 2,
    category: 'water', level: 4, cost: 420, wood: 25, xp: 35, size: 1.2, of: 'wood', jobs: [3, 4, 5, 6, 7, 8],
    region: 'river', harbour: true, beside: 'water', fishing: true,
    produce: { count: 0, name: 'Fish', emoji: '🐟', seconds: 240, gives: 'food', amount: [80, 125, 180, 250, 340, 450], xp: [10, 12, 14, 16, 19, 22], boost: 'fish' },
    desc: [
      'Nets and a landing stage on the bank: plenty of food, and new kinds for the fish book.',
      'A stone quay with room for bigger nets.',
      'An iron crane lifts the catch. It is smoked next door.',
      'Lamps, scales and a cold room for the catch.',
      'Quiet boats that take only what grows back.',
      'The nets float down and come up full.',
    ],
  },
  quarry: {
    from: 3, name: ['Quarry', 'Steam Quarry', 'Bucket Quarry', 'Green Quarry', 'Ray Quarry'], emoji: '⛏️', w: 2, h: 2,
    category: 'wilds', level: 5, cost: 1600, wood: 60, xp: 50, size: 1.5, of: 'wood', jobs: [4, 6, 8, 10, 12], region: 'hills',
    produce: { count: 0, name: ['Stone', 'Brick', 'Brick', 'Glass', 'Glass'], emoji: ['🪨', '🟥', '🟥', '🪟', '🪟'], seconds: 120, gives: 'stone', amount: [12, 20, 28, 38, 50], xp: [10, 12, 14, 16, 18] },
    desc: [
      'Cut stone from the hills, more at a time than the yard in the valley.',
      'A steam shovel digs red clay for bricks.',
      'A wheel of buckets digs day and night.',
      'White sand for glass, and trees where the digging is done.',
      'A ray of light cuts blocks from a rock that floats.',
    ],
  },
  mine: {
    from: 4, name: ['Mine', 'Electric Mine', 'Clean Mine', 'Light Well'], emoji: '💎', w: 2, h: 2,
    category: 'wilds', level: 8, era: 3, cost: 6000, stone: 200, xp: 120, size: 2, of: 'wood', jobs: [6, 8, 10, 12], region: 'hills',
    produce: { count: 0, name: 'Gems', emoji: '💎', seconds: 600, gives: 'coins', amount: [1500, 2200, 3200, 4600], xp: [30, 35, 40, 45] },
    desc: [
      'A shaft deep into the hills. Its gems are sold for coins as they come up.',
      'A small train brings the gems to the lift.',
      'A lift of glass, and a green hill around it.',
      'Gems rise out of the deep in a shaft of light.',
    ],
  },
  caravan_stop: {
    from: 4, name: ['Caravan Stop', 'Bus Stop', 'Green Bus Stop', 'Landing Pad'], emoji: '🐫', w: 2, h: 2,
    category: 'services', level: 6, era: 3, cost: 4000, stone: 150, xp: 80, size: 1.5, of: 'stone', jobs: [3, 5, 7, 9],
    region: 'road', beside: 'road',
    desc: [
      'A yard by the western road. Caravans from the next town stop here, each with one big order.',
      'A bus brings traders from far away.',
      'A quiet bus stops under a roof of sun panels.',
      'An air tram lands in a ring of light.',
    ],
  },
  // Life on the water. The ponds' trades open with the village (as the river
  // does); the boathouse and the water mill, bigger works, with the town.
  fish_pond: {
    from: 2, name: ['Fish Pond', 'Stone Pond', 'Brick Pond', 'Fountain Pond', 'Reed Pond', 'Glow Pond'], emoji: '🎏', w: 2, h: 2,
    category: 'animals', level: 4, era: 1, cost: 280, xp: 25, size: 0.8, of: 'wood', jobs: [1, 2, 2, 3, 3, 4],
    produce: { count: 0, name: 'Fish', emoji: '🐟', seconds: 300, gives: 'food', amount: [50, 85, 125, 175, 235, 320], xp: [6, 8, 10, 12, 14, 16], boost: 'fish' },
    desc: [
      'A dug pond stocked with carp. Net a few for the table when they have grown.',
      'Stone banks and a spring that never dries.',
      'A pump keeps the water fresh.',
      'A golden fish leaps over the lamps.',
      'Reeds clean the water. The fish are big.',
      'Fish swim in the air above the pond.',
    ],
  },
  duck_house: {
    from: 2, name: ['Duck House', 'Stone Duck House', 'Brick Duck House', 'Duck Villa', 'Duck Garden', 'Duck Dome'], emoji: '🦆', w: 1, h: 1,
    category: 'animals', level: 3, era: 1, cost: 140, xp: 14, size: 0.5, of: 'wood', beside: 'water',
    produce: { count: 0, name: 'Duck eggs', emoji: '🥚', seconds: 150, gives: 'food', amount: [28, 45, 65, 90, 120, 160], xp: [4, 5, 6, 7, 8, 9], boost: 'duck_eggs' },
    desc: [
      'A little house on the bank for the ducks. They leave big eggs: food, and more of it in the rain.',
      'A small stone tower with dry straw.',
      'A brick house with a warm floor.',
      'A white house with a view of the water.',
      'Ducks sleep under a green roof.',
      'The ducks like the glow.',
    ],
  },
  basket_weaver: {
    from: 2, name: ["Weaver's Hut", 'Weaving House', 'Weaving Shed', 'Fashion House', 'Basket Studio', 'Light Loom'], emoji: '🧺', w: 2, h: 2,
    category: 'crafts', level: 4, era: 1, cost: 320, xp: 30, size: 1.2, of: 'wood', jobs: [2, 3, 4, 5, 6, 7], beside: 'water',
    produce: { count: 0, name: 'Baskets', emoji: '🧺', seconds: 270, gives: 'coins', amount: [60, 110, 190, 300, 450, 680], xp: [7, 9, 11, 13, 15, 18] },
    desc: [
      'Reeds from the shallows become baskets, sold for coins. Must stand by water.',
      'Bright cloth hangs from its gallery.',
      'Steam looms weave all day.',
      'The newest clothes in lit windows.',
      'A house like a basket, with a garden under its handle.',
      'Threads of light, woven in the air.',
    ],
  },
  boathouse: {
    from: 3, name: ['Boathouse', 'Steam Boathouse', 'Boat Club', 'Cedar Boathouse', 'Float House'], emoji: '🚣', w: 2, h: 2,
    category: 'water', level: 5, era: 2, cost: 1100, xp: 40, size: 1.2, of: 'wood', jobs: [2, 3, 4, 5, 6], beauty: [6, 7, 8, 9, 10],
    beautyRadius: [7, 8, 9, 10, 11], beside: 'water', fishing: true, leisure: 'boat', leisureRadius: [10, 11, 12, 13, 14],
    desc: [
      'Rowing boats for fair days: homes nearby are happier when the boats are out. Fish from its slip.',
      'A small steam boat waits at the slip.',
      'White boats with bright lamps.',
      'Quiet boats under a cedar roof.',
      'Its boats float above the water.',
    ],
  },
  water_mill: {
    from: 3, name: ['Water Mill', 'Iron Mill', 'Power House', 'Garden Mill', 'Glass Mill'], emoji: '🎡', w: 2, h: 2,
    category: 'crafts', level: 5, era: 2, cost: 1600, stone: 50, xp: 60, size: 1.5, of: 'wood',
    jobs: [3, 4, 5, 6, 7], region: 'river', beside: 'water', helps: { what: 'stone', bonus: [0.5, 0.6, 0.7, 0.85, 1] },
    desc: [
      'The river drives its saws and hammers: stone yards and quarries give more.',
      'An iron wheel and a tall chimney.',
      'The river makes light for the whole city.',
      'A brook falls from step to step.',
      'A ribbon of water turns a wheel with no axle.',
    ],
  },
  canal: {
    name: 'Canal', emoji: '⛏️', w: 1, h: 1, category: 'water', level: 3, era: 1, cost: 25, xp: 2, paint: true, flat: true,
    desc: 'Mark a route from water for villagers to dig. Fields within 2 tiles grow 35% faster.',
  },
  woodcutter_lodge: {
    name: ["Woodcutter's Lodge", 'Timber Lodge', 'Log Flume', 'Steelworks', 'Rolling Mill', 'Beam Works', 'Beam Assembler'], emoji: '🪓', w: 2, h: 2,
    category: 'crafts', level: 3, cost: 90, xp: 8, size: 1.2, of: 'wood', jobs: [2, 4, 8, 10, 12, 14, 16],
    produce: {
      count: 0, name: ['Logs', 'Logs', 'Logs', 'Steel', 'Steel', 'Beams', 'Beams'], emoji: ['🪵', '🪵', '🪵', '🔩', '🔩', '🧩', '🧩'], seconds: 60, gives: 'wood',
      amount: [4, 8, 16, 22, 30, 40, 52], xp: [2, 2, 2, 3, 3, 4, 4],
    },
    desc: [
      'Cuts logs from its own woodlot. You can also clear wild trees for wood. They grow back on open ground.',
      'A second crew brings in twice as many logs.',
      'Water carries the logs down from a stone tower.',
      'Glowing steel for the frames of a new age.',
      'Electric rollers and a yellow crane.',
      'A robot arm makes light, strong beams.',
      'A drone holds each new beam in rays of light.',
    ],
  },
  stonecutter_yard: {
    from: 2, name: ['Stone Yard', 'Masonry Yard', 'Brickworks', 'Great Brickworks', 'Glassworks', 'Crystal Works'], emoji: '⛏️', w: 2, h: 2,
    category: 'crafts', level: 3, era: 1, cost: 100, xp: 8, size: 1.2, of: 'wood', jobs: [2, 4, 8, 10, 12, 14],
    produce: {
      count: 0, name: ['Stone', 'Stone', 'Brick', 'Brick', 'Glass', 'Glass'], emoji: ['🪨', '🪨', '🟥', '🟥', '🪟', '🪟'], seconds: 90, gives: 'stone',
      amount: [3, 6, 12, 18, 25, 33], xp: [2, 2, 3, 3, 4, 4],
    },
    desc: [
      'Cuts building stone here in the valley. Clearing wild rocks gives stone too.',
      'Masons cut and dress twice the stone.',
      'Two tall kilns burn bricks.',
      'A long belt feeds the kilns.',
      'A white oven that glows, and tall new sheets of glass.',
      'Glass grows in a white bowl.',
    ],
  },
  sawmill: {
    from: 2, name: ['Sawmill', 'Water Saw', 'Steam Saw', 'Electric Saw', 'Quiet Saw', 'Light Saw'], emoji: '🪚', w: 2, h: 2,
    category: 'crafts', level: 3, cost: 250, wood: 10, buildSeconds: 45, xp: 25, size: 1.5, of: 'wood',
    jobs: [3, 5, 9, 10, 11, 12], helps: { what: 'wood', bonus: [0.5, 0.75, 1, 1.1, 1.2, 1.35] },
    desc: [
      'Wastes less of every log: the lodge brings in more wood.',
      'Logs float in, and the current turns the saw.',
      'A great flywheel drives the blade.',
      'The blade shines like a rose window.',
      'You hardly hear it under its green hill.',
      'Its teeth are made of light. Nothing is wasted.',
    ],
  },
  construction_site: {
    name: 'Construction Site', emoji: '🚧', w: 2, h: 2, category: null, level: 99, cost: 0, xp: 0,
    desc: 'The builders are at work.',
  },
  outcrop: {
    name: 'Outcrop', emoji: '⛰️', w: 2, h: 2, category: null, level: 99, cost: 10, xp: 0,
    desc: 'A crag of old hill stone. Clear it to make room.',
  },
};

/** What a row says about one level (0 is the first). */
function atLevel<T extends object>(row: Columns<T>, level: number): T {
  const out: Record<string, unknown> = {};
  for (const [key, all] of Object.entries(row) as [string, unknown][]) {
    const value = Array.isArray(all) ? all[level] : all;
    if (value !== null && value !== undefined) out[key] = value;
  }
  return out as T;
}

/** The kind each building was first built as (`market_2` → `market`). Whatever looks for a kind by name looks through this, so every level counts. */
export const BASE_KIND = {} as Record<BuildingKind, BuildingKind>;
/** The level of each kind: the age it belongs to, from 1. What has no levels is 1. */
export const LEVEL_OF = {} as Record<BuildingKind, number>;

/** Every kind of building: each level of a row is a kind of its own, and improves into the next. */
export const BUILDINGS = ((): Record<BuildingKind, BuildingDef> => {
  const out = {} as Record<BuildingKind, BuildingDef>;
  for (const [first, row] of Object.entries(BUILDING_ROWS) as [FirstKind, BuildingRow][]) {
    const { category, produce, helps, from = 1, size = 0, of = 'wood', ...rest } = row;
    const levels = Array.isArray(row.name) ? row.name.length : 1;
    const kindAt = (i: number): BuildingKind => (i ? `${first}_${from + i}` : first) as BuildingKind;
    // The coins and materials all levels so far cost together.
    const paid = { coins: 0, wood: 0, stone: 0 };
    for (let i = 0; i < levels; i++) {
      const age = from + i;
      const def: BuildingDef = { ...atLevel(rest, i), kind: kindAt(i), category: i ? null : category };
      if (produce) def.produce = atLevel(produce, i);
      if (helps) def.helps = atLevel(helps, i);
      if (i + 1 < levels) def.upgradeTo = kindAt(i + 1);
      BASE_KIND[def.kind] = first;
      LEVEL_OF[def.kind] = age;
      out[def.kind] = def;
      if (i === 0) {
        paid.coins = def.cost;
        paid.wood = def.wood ?? 0;
        paid.stone = def.stone ?? 0;
        continue;
      }
      const material: Material = age === 2 ? 'wood' : of;
      const own = Array.isArray(row.cost);
      const step = { coins: own ? def.cost - paid.coins : Math.round(size * IMPROVE_COINS[age - 1]!), wood: 0, stone: 0 };
      step[material] = own ? def[material] ?? 0 : Math.round(size * IMPROVE_MATERIAL[age - 1]!);
      for (const what of ['coins', 'wood', 'stone'] as const) paid[what] += step[what];
      def.improve = step;
      // The hall itself opens the ages (see ERAS); everything else opens with them, at the level the hall was raised at.
      if (first !== 'townhall') {
        def.era = age - 1;
        def.level = Math.max(out[first].level, out[`townhall_${age}` as BuildingKind].level);
      }
      def.cost = paid.coins;
      // A new one of this level takes all of it in the material of the level.
      delete def.wood;
      delete def.stone;
      if (paid.wood + paid.stone > 0) def[material] = paid.wood + paid.stone;
      if (!own) def.xp = Math.round(size * IMPROVE_XP[age - 1]!);
    }
  }
  return out;
})();

/** The kind a village of `era` builds of a building: the level of its age. What is built late is not built old. */
export function builtAs(kind: BuildingKind, era: number): BuildingKind {
  let k = BASE_KIND[kind];
  for (let next = BUILDINGS[k].upgradeTo; next && (BUILDINGS[next].era ?? 0) <= era; next = BUILDINGS[k].upgradeTo) k = next;
  return k;
}

/** True when a building of `kind` is a `base`, as built or improved since. */
export function isKind(kind: BuildingKind, base: BuildingKind): boolean {
  return BASE_KIND[kind] === base;
}

/**
 * The tabs of the build menu, in the order they come to matter: what a new
 * village needs first, then the work that feeds it, then what makes it lovely,
 * then the water and the outer wilds. `what` says in a few words what is in
 * each, for a tab that is still closed.
 */
export const CATEGORIES: { id: Category; name: string; emoji: string; what: string }[] = [
  { id: 'homes', name: 'Homes', emoji: '🏡', what: 'cottages and wells' },
  { id: 'farm', name: 'Farm', emoji: '🌾', what: 'fields and what helps them grow' },
  { id: 'animals', name: 'Animals', emoji: '🐔', what: 'coops, pens, ponds and hives' },
  { id: 'storage', name: 'Storage', emoji: '📦', what: 'barns, barrels and crates' },
  { id: 'crafts', name: 'Crafts', emoji: '🔨', what: 'workshops, bakeries and mills' },
  { id: 'services', name: 'Town', emoji: '🏛️', what: 'markets, taverns, schools and trade' },
  { id: 'paths', name: 'Paths', emoji: '🛤️', what: 'paths, fences, walls and lamps' },
  { id: 'decor', name: 'Decor', emoji: '🪑', what: 'trees, flowers, landmarks and ornaments' },
  { id: 'water', name: 'Water', emoji: '🌊', what: 'jetties, bridges, canals and boathouses' },
  { id: 'wilds', name: 'Wilds', emoji: '⛏️', what: 'quarries, mines and foragers in the outer wilds' },
];

/**
 * What a building is for, which its roof shows by its colour: the tab of the
 * build menu it is built from, and the town hall on its own.
 */
export type Family = Category | 'hall';

/**
 * The colour (sRGB) of each family that has roofs, as the map shows it. The
 * roofs themselves have the same hues in every age: the art paints them
 * (`PAINT` in art/agekit.py), so a new family needs its tones there too. Homes
 * keep the calm roofs of their age, and have the City's terracotta here.
 * The colours stay apart by lightness as well as hue, for players who see red
 * and green alike (checked with simulated protanopia and deuteranopia: every
 * pair at least 12 CIEDE2000 apart by day).
 */
export const FAMILY_COLORS: Partial<Record<Family, number>> = {
  hall: 0x5e3a86, // royal plum, under the hall's gold
  homes: 0xd4784c, // terracotta
  farm: 0xe6b83e, // wheat gold
  services: 0x28724c, // deep green: markets, taverns and schools
  animals: 0xeaa4a8, // rose
  storage: 0x4a332b, // dark brown
  crafts: 0x3f74b8, // workshop blue
  water: 0x2f9ca4, // aqua
  wilds: 0x60666f, // slate grey
};

/** The family a building belongs to: its first kind's tab (every tier of a home is a home), or null for wild things. */
export function familyOf(kind: BuildingKind): Family | null {
  const base = BASE_KIND[kind];
  if (base === 'townhall') return 'hall';
  return BUILDINGS[base].category;
}

/** A family's name, as its tab names it. */
export function familyName(family: Family): string {
  return family === 'hall' ? 'Town hall' : CATEGORIES.find((c) => c.id === family)!.name;
}

export type CropKind = 'wheat' | 'potato' | 'corn' | 'pumpkin';

/** Every crop is food. They differ in how long they take, what the seed costs and how much they give. */
export interface CropDef {
  kind: CropKind;
  /** Plural, as in "Potatoes growing". */
  name: string;
  emoji: string;
  /** Seconds from planting to ripe. */
  growTime: number;
  cost: number;
  food: number;
  xp: number;
  level: number;
}

export const CROPS: Record<CropKind, CropDef> = {
  wheat: { kind: 'wheat', name: 'Wheat', emoji: '🌾', growTime: 30, cost: 4, food: 15, xp: 2, level: 1 },
  potato: { kind: 'potato', name: 'Potatoes', emoji: '🥔', growTime: 120, cost: 11, food: 45, xp: 6, level: 2 },
  corn: { kind: 'corn', name: 'Corn', emoji: '🌽', growTime: 300, cost: 15, food: 90, xp: 12, level: 3 },
  pumpkin: { kind: 'pumpkin', name: 'Pumpkins', emoji: '🎃', growTime: 1800, cost: 30, food: 200, xp: 30, level: 5 },
};

/** Seed cards, quickest crop first. */
export const CROP_ORDER: CropKind[] = ['wheat', 'potato', 'corn', 'pumpkin'];

/** What is suggested to a player whose fields stand ripe or empty for so many seconds before they grow again (see seeds.ts), the longest first. */
export const PATIENT_CROPS: readonly (readonly [seconds: number, crop: CropKind])[] = [[50, 'corn'], [25, 'potato']];
/** How much the last field counts in that time, and the most that one counts for. */
export const FIELD_REST_SHARE = 0.15;
export const FIELD_REST_MOST = 240;
/** From this share of a full store on food is plenty: a field may rest then, and it does not count. */
export const FOOD_PLENTY = 0.5;

/**
 * What has left the game, for the saves that still hold it (see save.ts).
 * Never remove an entry.
 * `OLD_GOODS`: the coins paid out for one of each, its full price then.
 * `OLD_PLANK_WOOD`: the wood each plank was made from.
 * `OLD_CROPS`: harvests used to give goods besides food. A growing crop has
 * its goods paid out as `coins` and stays for the food; one that is gone
 * becomes `now`, the next slower crop, so the field keeps the time it had left.
 */
export const OLD_GOODS: Readonly<Record<string, number>> = {
  wheat: 2, carrot: 6, potato: 6, strawberry: 12, corn: 14, cabbage: 16, sunflower: 21, pumpkin: 26,
  eggs: 4, wool: 28, milk: 15, berries: 5, mushrooms: 7, honey: 22, fish: 11, gems: 70,
  duck_eggs: 5, baskets: 17, flour: 16,
};
export const OLD_PLANK_WOOD = 2;
export const OLD_CROPS: Readonly<Record<string, { growTime: number; food: number; coins: number; now: CropKind }>> = {
  wheat: { growTime: 30, food: 10, coins: 8, now: 'wheat' },
  potato: { growTime: 120, food: 32, coins: 24, now: 'potato' },
  corn: { growTime: 300, food: 66, coins: 42, now: 'corn' },
  pumpkin: { growTime: 1800, food: 180, coins: 130, now: 'pumpkin' },
  carrot: { growTime: 90, food: 26, coins: 18, now: 'potato' },
  strawberry: { growTime: 240, food: 55, coins: 36, now: 'corn' },
  cabbage: { growTime: 600, food: 110, coins: 64, now: 'pumpkin' },
  sunflower: { growTime: 1200, food: 70, coins: 105, now: 'pumpkin' },
};
/**
 * The levels there were before there was one for each age, with `era`s they
 * opened in; what is not named had one. A building is renamed by them (the
 * second workshop there was is the second level of today, `workshop_3`), and
 * gets the level of the age it was drawn in, if that is higher.
 */
export const OLD_LEVELS: Readonly<Partial<Record<BuildingKind, readonly number[]>>> = {
  cottage: [0, 0, 1], well: [0, 0], coop: [0, 0], barn: [0, 1, 2, 3, 4], school: [0, 1, 2, 3, 4], market: [0, 1], tavern: [0, 2],
  workshop: [0, 1, 3], bakery: [0, 2], sawmill: [0, 1, 3], woodcutter_lodge: [0, 1, 3], stonecutter_yard: [1, 1, 3],
};
/** The last age there was then. */
export const OLD_AGES = 5;
/** Goals that are gone, and the one that comes in their place. */
export const OLD_GOALS: Readonly<Record<string, string>> = {
  ready_homes_0: 'village', ready_farm_0: 'village', ready_services_0: 'village',
  // The first improvement was asked for before the first hall, and waited there.
  upgrade: 'orders15', pop24: 'pop32', harvest60: 'harvest_season10',
};
/** The honey a hive was making. */
export const OLD_HIVE_COINS = 44;
/** The market cart, a perk that was bought. */
export const OLD_CART_COST = 3000;

// ---- Trading ------------------------------------------------------------------

/** A merchant's deal is worth about this much (see VALUE), and a caravan's order some times it: `BASE + PER_LEVEL × level`. */
export const ORDER_VALUE_BASE = 20;
export const ORDER_VALUE_PER_LEVEL = 24;
/** The level that counts for pay in the last age; in every other, no more than the level the next hall asks for does (see `payLevel`). */
export const LAST_PAY_LEVEL = 20;
/** Experience a caravan's order gives per coin that is worth, before CARAVAN_XP_SCALE. */
export const ORDER_XP_PER_VALUE = 0.08;
/** The merchant never takes more than this share of what the store holds. */
export const MERCHANT_MAX_SHARE = 0.6;
/**
 * The travelling merchant first comes between MERCHANT_FIRST_MIN and _MAX
 * after his visits are first planned, then every MIN to MAX seconds of game
 * time, and stays half an hour.
 */
export const MERCHANT_FIRST_MIN = 20 * 60;
export const MERCHANT_FIRST_MAX = 40 * 60;
export const MERCHANT_MIN_GAP = 60 * 60;
export const MERCHANT_MAX_GAP = 110 * 60;
export const MERCHANT_STAY = 30 * 60;
/**
 * He swaps one resource for another, in up to MERCHANT_DEALS equal deals a
 * visit. Each takes about an order's worth and gives back this share of its
 * value, so swapping to and fro only loses.
 */
export const MERCHANT_DEALS = 3;
export const MERCHANT_RATE = 0.8;

/**
 * Caravans, while the village has a caravan stop: the first comes this long
 * after the stop is built, then one every MIN to MAX seconds, and each waits
 * at the stop for CARAVAN_STAY with one big order.
 */
export const CARAVAN_FIRST = 5 * 60;
export const CARAVAN_MIN_GAP = 45 * 60;
export const CARAVAN_MAX_GAP = 75 * 60;
export const CARAVAN_STAY = 3 * 3600;
/** A caravan's order is worth this many times that… */
export const CARAVAN_VALUE = 3;
/** …pays between these multiples of that value… */
export const CARAVAN_PREMIUM_MIN = 2.2;
export const CARAVAN_PREMIUM_MAX = 2.6;
/** …and this many times ORDER_XP_PER_VALUE. */
export const CARAVAN_XP_SCALE = 1.5;
/** A caravan never asks for more than this share of what the store holds. */
export const CARAVAN_MAX_SHARE = 0.8;

// ---- What villagers wish for (see src/sim/requests.ts) --------------------------

/**
 * What a wish asks the player to do.
 * `bring`: hand over some of one resource, of what the store has `most` of, or of what a `lesson` of the school lately made more of.
 * `count`: do something this many times (`most` at most): a counter of `Stats`.
 * `place`: one more of these within REQUEST_NEAR tiles of the villager's home.
 * `path`: a path to their door. `need`: water or a market for their home.
 * `improve`: their own home, or another building the next town hall wants improved.
 * `assign`: give one more field a crop to keep.
 */
export type RequestAsk =
  | { do: 'bring'; what: Stored | 'most' | 'lesson' }
  | { do: 'count'; stat: 'caught' | 'harvested' | 'seasonal' | 'collected' | 'traded'; most: number }
  | { do: 'place'; kinds: readonly BuildingKind[] }
  | { do: 'path' }
  | { do: 'need'; need: 'water' | 'market' }
  | { do: 'improve'; what: 'home' | 'other' }
  | { do: 'assign' };

export interface RequestDef {
  /** What the villager says. {n}: how many. {what}: the resource or the building. {skill}: what the school taught. */
  text: string;
  emoji: string;
  ask: RequestAsk;
  /** Minutes of play it takes, about: the reward grows with it. */
  minutes: number;
  /** Only while the caravan, or the merchant, is here; or once after a home was improved, from the people who live there (see REQUEST_NEW_HOME_ERA). */
  during?: 'caravan' | 'merchant' | 'newHome';
  /** Comes up more often than others (1 when left out). */
  weight?: number;
}

export type RequestKind =
  | 'supper' | 'repairs' | 'doorstep' | 'parcel' | 'swap' | 'fish' | 'harvest' | 'season' | 'collect'
  | 'my_home' | 'old_walls' | 'seat' | 'light' | 'flowers' | 'tree' | 'path' | 'water' | 'shops' | 'lesson' | 'sowing'
  | 'new_seat' | 'new_light' | 'new_flowers' | 'new_tree';

/** Every kind of wish. A new one is one more row (and its id above). Never remove a row: saves name them. */
export const REQUESTS: Record<RequestKind, RequestDef> = {
  supper: { text: 'Please bring {n} {what} for our supper.', emoji: '🍞', ask: { do: 'bring', what: 'food' }, minutes: 1 },
  repairs: { text: 'I need {n} {what} for repairs.', emoji: '🪵', ask: { do: 'bring', what: 'wood' }, minutes: 2 },
  doorstep: { text: 'I need {n} {what} for my doorstep.', emoji: '🪨', ask: { do: 'bring', what: 'stone' }, minutes: 2 },
  parcel: { text: 'Please send {n} {what} with the caravan.', emoji: '🐫', ask: { do: 'bring', what: 'most' }, minutes: 2, during: 'caravan', weight: 4 },
  swap: { text: 'Please trade with the merchant for us.', emoji: '🧳', ask: { do: 'count', stat: 'traded', most: 1 }, minutes: 1, during: 'merchant', weight: 3 },
  fish: { text: 'Please catch {n} fish for me.', emoji: '🐟', ask: { do: 'count', stat: 'caught', most: 2 }, minutes: 3 },
  harvest: { text: 'Please bring in {n} crops.', emoji: '🌾', ask: { do: 'count', stat: 'harvested', most: 6 }, minutes: 2 },
  season: { text: 'Please bring in {n} crops of this season.', emoji: '🍂', ask: { do: 'count', stat: 'seasonal', most: 3 }, minutes: 4 },
  collect: { text: 'Please collect what {n} buildings made.', emoji: '🧺', ask: { do: 'count', stat: 'collected', most: 3 }, minutes: 3 },
  my_home: { text: 'Please improve my home.', emoji: '🏡', ask: { do: 'improve', what: 'home' }, minutes: 5 },
  old_walls: { text: 'Please improve our {what}.', emoji: '🔨', ask: { do: 'improve', what: 'other' }, minutes: 5 },
  seat: { text: 'I want a place to sit near my home.', emoji: '🪑', ask: { do: 'place', kinds: ['bench', 'picnic_blanket'] }, minutes: 1 },
  light: { text: 'It is dark near my home. I want a lamp.', emoji: '💡', ask: { do: 'place', kinds: ['lantern_post', 'lamp', 'lantern_string'] }, minutes: 1 },
  flowers: { text: 'I want flowers near my home.', emoji: '🌷', ask: { do: 'place', kinds: ['flowerbed', 'rose_bush', 'garden', 'flower_arch'] }, minutes: 1 },
  tree: { text: 'I want a tree near my home.', emoji: '🌳', ask: { do: 'place', kinds: ['tree_oak', 'tree_birch', 'tree_pine', 'tree_apple'] }, minutes: 1 },
  path: { text: 'Please make a path to my door.', emoji: '🛤️', ask: { do: 'path' }, minutes: 1 },
  water: { text: 'My home has no water. Please dig a well.', emoji: '💧', ask: { do: 'need', need: 'water' }, minutes: 2, weight: 3 },
  shops: { text: 'I want a market near my home.', emoji: '🏬', ask: { do: 'need', need: 'market' }, minutes: 3, weight: 3 },
  lesson: { text: 'Show me the {skill}: bring {n} {what}.', emoji: '🏫', ask: { do: 'bring', what: 'lesson' }, minutes: 2, weight: 2 },
  sowing: { text: 'I want to see a field sow itself.', emoji: '🌱', ask: { do: 'assign' }, minutes: 1, weight: 3 },
  // The house-warming: one of these at a time, for a home that was just improved. The thanks is always a present.
  new_seat: { text: 'I want a place to sit by my new home.', emoji: '🪑', ask: { do: 'place', kinds: ['bench', 'picnic_blanket'] }, minutes: 1, during: 'newHome' },
  new_light: { text: 'I want a lamp by my new home.', emoji: '💡', ask: { do: 'place', kinds: ['lantern_post', 'lamp', 'lantern_string'] }, minutes: 1, during: 'newHome' },
  new_flowers: { text: 'I want flowers by my new home.', emoji: '🌷', ask: { do: 'place', kinds: ['flowerbed', 'rose_bush', 'garden', 'flower_arch'] }, minutes: 1, during: 'newHome' },
  new_tree: { text: 'I want a tree by my new home.', emoji: '🌳', ask: { do: 'place', kinds: ['tree_oak', 'tree_birch', 'tree_pine', 'tree_apple'] }, minutes: 1, during: 'newHome' },
};

/** Villagers with a wish at once, from `REQUEST_ALL_FROM` villagers on. A smaller village has one less, and never more than homes; the very first wish comes alone. */
export const REQUEST_SLOTS = 3;
export const REQUEST_ALL_FROM = 12;
/** What the first wish of a village asks for. */
export const REQUEST_WELCOME: RequestKind = 'supper';
/** Seconds after a wish is granted, or goes away, before another villager has one: about an hour's sixty at most, so that wishes stay small surprises. */
export const REQUEST_GAP = 220;
/** The first wishes of a village come quicker, while there is little else to do. */
export const REQUEST_GAP_FIRST = 60;
export const REQUEST_QUICK = 12;
/** A wish nobody grants goes away after this long. Nothing else happens. */
export const REQUEST_STAY = 10 * 60;
/** Only what the village can reach within this many minutes, at what comes in now, is wished for. */
export const REQUEST_REACH_MINUTES = 4;
/** No wish asks for more than this share of what the store holds. */
export const REQUEST_MAX_SHARE = 1 / 3;
/** What a villager asks to be brought is worth about this much: `BASE + PER_LEVEL × level`. */
/** The first wishes granted ask for no more food than one or two harvests of wheat give. */
export const REQUEST_FIRST = 3;
export const REQUEST_VALUE_BASE = 16;
export const REQUEST_VALUE_PER_LEVEL = 9;
/** A wish pays this many times what the goods it takes are worth (for something it asks to build, what clearing it again would lose)… */
export const REQUEST_PREMIUM = 1.5;
/** …and for each of its minutes `BASE + PER_LEVEL × level` coins. */
export const REQUEST_MINUTE_BASE = 2;
export const REQUEST_MINUTE_PER_LEVEL = 2.5;
/** Experience for each coin a wish pays. */
export const REQUEST_XP_PER_COIN = 0.05;
/** Every home is this much happier for a while after a wish is granted; more wishes make it last, up to a limit. */
export const REQUEST_HAPPINESS = 3;
export const REQUEST_GLAD_SECONDS = 5 * 60;
export const REQUEST_GLAD_MAX = 15 * 60;
/** No wish asks for an improvement that takes longer than this. */
export const REQUEST_IMPROVE_SECONDS = 5 * 60;
/** Within this many tiles of a home counts as near it. */
export const REQUEST_NEAR = 4;
/** A wish that brings the next town hall nearer is this much likelier. */
export const REQUEST_LEAN = 4;
/** The villager of every so many wishes granted puts a present beside their home, one of these in turn. */
export const REQUEST_GIFT_EVERY = 8;
export const REQUEST_GIFTS: readonly BuildingKind[] = ['sunflowers', 'paper_lantern', 'flower_stump', 'harvest_crate'];
/** From this era on (the Green City) somebody may wish for a thing by a home that was just improved: many homes are improved then, one after another. */
export const REQUEST_NEW_HOME_ERA = 5;

// ---- What ships ask and bring (see src/sim/ships.ts) ----------------------------

/**
 * What a ship at anchor wants.
 * `sell`: it buys some of what the store has `most` of, at a price that goes up and down.
 * `bring`: hand over some of one resource, or of what the store has `most` of.
 * `swap`: its load of what there is least of, for goods of the village.
 * `parts`: goods three times, another resource each time.
 * `race`: food for the rowers; the prize comes when the race is over.
 * `count`: do something this many times (`most` at most).
 * `sight`: show somebody a building (tap it). `find`: look at a place on the map (tap it).
 */
export type ShipAsk =
  | { do: 'sell' | 'swap' | 'parts' | 'race' | 'sight' | 'find' }
  | { do: 'bring'; what: Stored | 'most' }
  | { do: 'count'; stat: 'caught'; most: number };

/**
 * What a ship leaves behind, besides a little experience: coins, other goods,
 * much more experience, every home happier for a while, a small decoration the
 * player puts up, a rare fish for the fish book, or the running research,
 * the longest improvement done sooner, or goods for the landmark being restored. Few give
 * coins: stores fill up faster than purses do.
 */
export type ShipGift = 'coins' | 'goods' | 'xp' | 'glad' | 'decor' | 'fish' | 'research' | 'work' | 'landmark';

export interface ShipDef {
  /** The ship's own name, over what they say: a player knows an old friend by it. */
  name: string;
  /** What they say. {n}: how many. {what}: the resource. {gives}: the goods they give for it. {place}: the building or the landmark. {part}: which of the parts. */
  text: string;
  emoji: string;
  /** From this age on, 1 to 7. */
  age: number;
  ask: ShipAsk;
  gives: ShipGift;
  /** Only comes in a strong wind, or during a festival. */
  during?: 'wind' | 'festival';
  /** Comes more often than others (1 when left out). */
  weight?: number;
}

export type ShipKind =
  | 'trader' | 'bottle' | 'nets' | 'mast' | 'gardener' | 'cargo' | 'passenger' | 'guests' | 'fishmonger' | 'race' | 'players' | 'builders'
  | 'crate' | 'scholar' | 'big_order' | 'explorers' | 'painter' | 'sun_ship' | 'fallen_star' | 'sky_ship';

/** Every kind of ship. A new one is one more row (and its id above). Never remove a row: saves name them. */
export const SHIPS: Record<ShipKind, ShipDef> = {
  trader: { name: 'The Copper Penny', text: 'We buy {n} {what}. The price changes.', emoji: '🪙', age: 1, ask: { do: 'sell' }, gives: 'coins', weight: 2 },
  bottle: { name: 'A bottle at sea', text: 'A map in a bottle! Find the place.', emoji: '🍾', age: 1, ask: { do: 'find' }, gives: 'decor' },
  nets: { name: 'The Little Herring', text: 'Our net is torn. Please catch {n} fish.', emoji: '🐟', age: 1, ask: { do: 'count', stat: 'caught', most: 3 }, gives: 'xp' },
  mast: { name: 'The Old Oak', text: 'Our mast is broken. We need {n} {what}.', emoji: '🔨', age: 1, ask: { do: 'bring', what: 'wood' }, gives: 'xp' },
  gardener: { name: 'The Marigold', text: 'A present for you, for {n} {what}.', emoji: '🌷', age: 1, ask: { do: 'bring', what: 'most' }, gives: 'decor' },
  crate: { name: 'The Stone Barge', text: 'A crate for the {place}, for {n} {what}.', emoji: '📦', age: 1, ask: { do: 'bring', what: 'most' }, gives: 'landmark', weight: 2 },
  cargo: { name: 'The Big Barrel', text: 'Take our {gives} for {n} {what}.', emoji: '📦', age: 2, ask: { do: 'swap' }, gives: 'goods', weight: 2 },
  passenger: { name: 'The mail boat', text: 'I came to see your {place}. Where is it?', emoji: '🧳', age: 2, ask: { do: 'sight' }, gives: 'glad' },
  guests: { name: 'The lantern boat', text: 'Festival guests are hungry: {n} {what}.', emoji: '👥', age: 2, ask: { do: 'bring', what: 'food' }, gives: 'glad', during: 'festival', weight: 8 },
  fishmonger: { name: 'The Silver Fin', text: 'A rare fish for you, for {n} {what}.', emoji: '🎣', age: 2, ask: { do: 'bring', what: 'most' }, gives: 'fish' },
  race: { name: 'The Swift Oar', text: 'A race! Our rowers need {n} {what}.', emoji: '🚣', age: 3, ask: { do: 'race' }, gives: 'decor', during: 'wind', weight: 8 },
  players: { name: 'The music boat', text: 'We play music for {n} {what}.', emoji: '🎺', age: 3, ask: { do: 'bring', what: 'food' }, gives: 'glad' },
  scholar: { name: 'The book ship', text: 'I help your school, for {n} {what}.', emoji: '📖', age: 4, ask: { do: 'bring', what: 'most' }, gives: 'research', weight: 2 },
  big_order: { name: 'The Long Haul', text: 'We need {n} {what}. Part {part} of 3.', emoji: '📋', age: 5, ask: { do: 'parts' }, gives: 'xp', weight: 3 },
  explorers: { name: 'The ice ship', text: 'We sail far away. We need {n} {what}.', emoji: '🧭', age: 5, ask: { do: 'bring', what: 'stone' }, gives: 'xp' },
  builders: { name: 'The Iron Hammer', text: 'We help you build, for {n} {what}.', emoji: '🚧', age: 5, ask: { do: 'bring', what: 'most' }, gives: 'work', weight: 2 },
  painter: { name: 'The Paintbox', text: 'I want to paint your {place}. Where is it?', emoji: '🎨', age: 6, ask: { do: 'sight' }, gives: 'decor' },
  sun_ship: { name: 'The sun ship', text: 'We light up your village, for {n} {what}.', emoji: '☀️', age: 6, ask: { do: 'bring', what: 'most' }, gives: 'glad' },
  fallen_star: { name: 'The Stargazer', text: 'A star fell near here. Find it.', emoji: '🌟', age: 7, ask: { do: 'find' }, gives: 'xp' },
  sky_ship: { name: 'The Cloud Rider', text: 'Our sky ship has room for {n} {what}.', emoji: '🎈', age: 7, ask: { do: 'bring', what: 'most' }, gives: 'xp', weight: 2 },
};

/** Ships that want something at once, for each era (later ones keep to the last): one, and two from the fifth on. */
export const SHIPS_AT_ONCE: readonly number[] = [1, 1, 1, 1, 2];
/** The first one speaks to a new village after so many seconds of its play. */
export const SHIP_FIRST = 15 * 60;
/** From one ship to the next at the same place, and the least there is between them. */
export const SHIP_MIN_GAP = 6 * 60;
export const SHIP_MAX_GAP = 10 * 60;
export const SHIP_REST = 30;
/** One nobody helps stops asking after this long. Nothing else happens. A big order waits as long for every part. */
export const SHIP_STAY = 5 * 60;
/** What a ship that trades pays above the worth of the goods it takes, in coins, for each era (later ones keep to the last). */
export const SHIP_PAY: readonly number[] = [40, 120, 230, 400, 350, 480, 640];
/**
 * The goods any other ship asks for are worth about so many coins (see VALUE), for each era. Never a share of what is
 * there: the wood a slow village saves for its homes would go to sea.
 */
export const SHIP_WORTH: readonly number[] = [15, 50, 120, 250, 400, 600, 800];
/** None ever asks for more than this share of what the store holds. */
export const SHIP_MAX_SHARE = 1 / 3;
/** Experience every ship brings, for each era, and how many times as much from one that gives it as its thanks. */
export const SHIP_XP: readonly number[] = [4, 10, 20, 35, 45, 60, 80];
export const SHIP_XP_GIFT = 3;
/** Only what the village has within this many minutes, at what comes in now, is asked for. */
export const SHIP_REACH_MINUTES = 4;
/** A trader pays between these multiples of what the goods are worth, up and down once in SHIP_PRICE_CYCLE, in steps of SHIP_PRICE_STEP seconds. */
export const SHIP_PRICE_MIN = 1.4;
export const SHIP_PRICE_MAX = 2.4;
export const SHIP_PRICE_CYCLE = 100;
export const SHIP_PRICE_STEP = 10;
/** The parts of a big order. */
export const SHIP_PARTS = 3;
/** How long a race of boats takes. */
export const SHIP_RACE_SECONDS = 90;
/** With a fishing dock or a boathouse ships give this much more: coins, goods and experience. */
export const SHIP_DOCK_PAY = 0.15;
/** A scholar's help is worth this much research, and that of builders this much of the longest improvement. */
export const SHIP_RESEARCH_SECONDS = 2 * 60;
export const SHIP_WORK_SECONDS = 2 * 60;
/** A crate for a landmark holds this share of all the goods that the step being worked on takes. */
export const SHIP_CRATE_SHARE = 0.2;
/** What people come to see, besides what the festivals gave: any level of these. */
export const SIGHTS: readonly BuildingKind[] = ['windmill', 'water_mill', 'clock_tower', 'fountain', 'statue', 'school', 'tavern', 'beehive', 'boathouse', 'market'];
/** A place on a map from the sea lies this far from the town hall (tiles), and a tap this near finds it. */
export const SHIP_FIND_MIN = 7;
export const SHIP_FIND_MAX = 20;
export const SHIP_FIND_REACH = 1.5;

export const MAX_LEVEL = 50;
/** XP needed to reach each level; index 0 is level 1. From level 11 on, each level needs a thousand more than the one before. */
export const LEVEL_XP: readonly number[] = ((): number[] => {
  const xp = [0, 40, 150, 450, 800, 2400, 4500, 7500, 12000, 18000];
  for (let more = 6000; xp.length < MAX_LEVEL; more += 1000) xp.push(xp[xp.length - 1]! + more);
  return xp;
})();

/** Share of a home's happiness that each need is worth. Sums to 100. */
export const NEED_WEIGHTS = { food: 30, water: 20, jobs: 15, market: 15, beauty: 20 } as const;
export type NeedKind = keyof typeof NEED_WEIGHTS;
export const NEED_ORDER: NeedKind[] = ['food', 'water', 'jobs', 'market', 'beauty'];
export const NEED_INFO: Record<NeedKind, { name: string; emoji: string; hint: string }> = {
  food: { name: 'Food', emoji: '🍞', hint: 'Harvest crops to fill the food store.' },
  water: { name: 'Water', emoji: '💧', hint: 'Build a well within 6 tiles.' },
  jobs: { name: 'Work', emoji: '🔨', hint: 'Fields, markets and barns give work.' },
  market: { name: 'Shopping', emoji: '🛒', hint: 'Build a market within 8 tiles.' },
  beauty: { name: 'Comfort', emoji: '🌳', hint: 'Plant trees, flowers or a garden nearby.' },
};
/** Beauty points a home needs nearby for its comfort need to be fully met. */
export const BEAUTY_TARGET = 8;

export const MOVE_IN_HAPPINESS = 55;
export const LEAVE_HAPPINESS = 30;
/** Seconds a home stays that unhappy before a villager leaves. */
export const LEAVE_SECONDS = 25;

/**
 * Look-alike models a kind is drawn with, one picked per tile (see
 * src/sim/variants.ts). The kind's own model comes first. Kinds not listed
 * have only their own.
 */
export const MODEL_VARIANTS: Partial<Record<BuildingKind, readonly string[]>> = {
  tree_oak: ['tree_oak', 'tree_oak_2'],
  tree_pine: ['tree_pine', 'tree_pine_2'],
  tree_birch: ['tree_birch', 'tree_birch_2'],
  rock: ['rock', 'rock_2', 'rock_3'],
  berry_bush: ['berry_bush', 'berry_bush_2'],
  outcrop: ['outcrop', 'outcrop_2', 'outcrop_3'],
};

/** One piece of a stand-in: an existing model, moved (tiles from the centre), turned (quarter turns) and scaled. */
export interface StandInPart {
  model: string;
  x?: number;
  z?: number;
  turns?: number;
  scale?: number;
}

/**
 * Kinds that have no model of their own yet, drawn with pieces of existing
 * ones until the artist's model lands (see the art list for the next round).
 * A kind listed here shows its emoji, not a thumbnail, on its build card.
 * Remove its entry once art/models/<kind>.glb and art/thumbs/<kind>.png exist.
 */
export const STAND_INS: Partial<Record<BuildingKind, readonly StandInPart[]>> = {
  sunflowers: [{ model: 'sunflower_ripe', scale: 0.48 }],
  harvest_crate: [{ model: 'produce_crate_wheat', x: -0.2, z: -0.12, scale: 1.1 }, { model: 'produce_crate_eggs', x: 0.23, z: 0.12, scale: 1.1 }],
  paper_lantern: [{ model: 'floating_lantern', scale: 2.4 }],
};

/**
 * Boundaries drawn as runs that follow the row, and the corner piece of each.
 * The kind's own model is a straight length along x through the tile centre;
 * the renderer picks straight, turned or corner from the neighbours (see
 * src/render/boundaries.ts). Only the picture: the rules see one tile each.
 */
export const BOUNDARY_CORNERS: Partial<Record<BuildingKind, string | null>> = {
  fence: 'fence_corner',
  stone_wall: 'stone_wall_corner',
  // Strings hung between posts have no corner piece: where a row turns or
  // branches, the tile shows straights along both rows, crossing at its middle.
  bunting: null,
  lantern_string: null,
};

/**
 * Models with a hand-made distance version, `<model>_far`, drawn instead of
 * the model when the camera is zoomed far out. Models of wild things not
 * listed (or whose far model is missing) get a coarser copy made in code.
 */
export const FAR_MODELS: readonly string[] = [
  'tree_oak', 'tree_oak_2', 'tree_pine', 'tree_pine_2', 'tree_birch', 'tree_birch_2', 'tree_apple',
  'rock', 'rock_2', 'rock_3', 'bush',
  'berry_bush', 'berry_bush_2', 'outcrop', 'outcrop_2', 'outcrop_3',
];

/** Coats for the animals in a pen, picked per animal. The first is the usual one. */
export const ANIMAL_VARIANTS: Record<AnimalKind, readonly string[]> = {
  chicken: ['chicken', 'chicken_2'],
  sheep: ['sheep', 'sheep_2'],
  cow: ['cow', 'cow_2'],
};
/** Share of the animals in pens that wear the second coat. */
export const ANIMAL_VARIANT_SHARE = 1 / 3;

/**
 * Villager bodies (trousers, then a skirt; the cloth takes the villager's
 * colour) and heads, picked per villager. `#` stands for the age (see
 * `citizenModel`): everyone wears the clothes of the village's age, and most of
 * them (`AGE_HEAD_SHARE`) one of its hats, the first three heads. The first head goes with trousers, the second with a skirt.
 */
export const CITIZEN_BODIES: readonly string[] = ['citizen_body_a#', 'citizen_body_a#_2'];
export const CITIZEN_HEADS: readonly string[] = [
  'citizen_head_a#', 'citizen_head_a#_2', 'citizen_head_a#_3', 'citizen_head', 'citizen_head_2', 'citizen_head_elder',
];
export const AGE_HEADS = 3;
export const AGE_HEAD_SHARE = 0.7;
/** Children have a head of their own, untouched by job hats, on a grown-up's clothes made this much smaller. */
export const CITIZEN_CHILD_HEAD = 'citizen_head_child';
export const CHILD_SIZE = 0.68;
/** Share of the villagers living in homes who are children. Only the picture: they count as villagers. */
export const CHILD_SHARE = 0.25;

/** Trades a villager can dress for: the workplace nearest their home decides which. */
export type Trade = 'farmer' | 'baker' | 'crafter';
/** The head (with its hat) each trade wears instead of the usual one. */
export const CITIZEN_JOB_HEADS: Record<Trade, string> = {
  farmer: 'citizen_head_farmer',
  baker: 'citizen_head_baker',
  crafter: 'citizen_head_crafter',
};
/** Share of the villagers near a workplace who wear its hat. */
export const JOB_HEAD_SHARE = 0.3;
/** A workplace further than this many tiles from a home does not dress its villagers. */
export const JOB_HEAD_REACH = 10;

/** Share of homes with a dog or a cat, and which it is: dogs below `PET_DOG_SHARE` of those. */
export const PET_SHARE = 0.4;
export const PET_DOG_SHARE = 0.5;

/** Ducks on a pond: one for every this many tiles of open water, within these limits. */
export const DUCK_TILES = 10;
export const DUCKS_MIN = 2;
export const DUCKS_MAX = 4;
/** Share of the pond's tiles with lily pads, and of its shore with reeds. */
export const LILY_SHARE = 0.14;
export const REED_SHARE = 0.3;
/** On the river those shares are this much smaller: it flows, and its banks run long. */
export const RIVER_LIFE = 0.25;

/** Clothing colours for villagers (sRGB hex), eight for each of the seven ages: undyed and earthy, then dyed, then bright. */
export const CLOTH_COLORS: readonly (readonly number[])[] = [
  [0xc98a4b, 0xa9713f, 0x8e9a5b, 0xb5623f, 0xd0a85a, 0x9c7f5a, 0x7f8f6a, 0xc77f5c],
  [0xa4552e, 0x5e7f4c, 0x4e7f86, 0xc08a3a, 0x8a5a78, 0xb5714f, 0x6b8f7a, 0x9c4a45],
  [0xc0483e, 0x3f78b4, 0x5e9a50, 0xd8a63a, 0x7d67a8, 0xc9743a, 0x3f9490, 0xb45f86],
  [0x8c3b40, 0x3f5f8a, 0x4c7a5b, 0xb8743a, 0x7a5a8e, 0x9a5638, 0x3f7478, 0xa04f70],
  [0xf2a7a0, 0x8cc6e0, 0xa9d7b4, 0xf6d778, 0xc9b0e4, 0xf5b98a, 0x9adad2, 0xf3a9c6],
  [0xf2643d, 0x29a6b8, 0x6cbf4b, 0xf7c531, 0x9168d8, 0xf58f2c, 0x35b89a, 0xe65f9a],
  [0x45bfe0, 0x9a80ec, 0x5fcf95, 0xffc64a, 0xf58aa8, 0xff9a62, 0x3fc7ba, 0xdb86ea],
];
export const CLOTH_SHADES = 8;

// ---- Land -------------------------------------------------------------------

/**
 * The map is divided into square plots of land this many tiles a side. A new
 * village owns the 2×2 block of plots in the middle; the rest is wild land,
 * bought one plot at a time. Everything about plots is worked out from this
 * and the map size, so the map can grow without touching the rules.
 */
export const PLOT_SIZE = 12;
export const PLOTS_X = Math.floor(MAP_W / PLOT_SIZE);
export const PLOTS_Y = Math.floor(MAP_H / PLOT_SIZE);
export const PLOT_COUNT = PLOTS_X * PLOTS_Y;
/** A plot with fewer tiles of land than this lies out in the sea, and is not for sale. */
export const PLOT_MIN_LAND = 24;
/** Column and row of the corner (smallest x and y) of the 2×2 block of plots a new village owns. */
export const START_PLOT_X = Math.floor(PLOTS_X / 2) - 1;
export const START_PLOT_Y = Math.floor(PLOTS_Y / 2) - 1;

/**
 * The price of a plot depends only on how many have been bought before it
 * (`n`, from 0), never on which plot it is:
 * BASE + STEP·n + GROWTH·n², rounded to the nearest ROUND.
 */
export const LAND_PRICE_BASE = 500;
export const LAND_PRICE_STEP = 150;
export const LAND_PRICE_GROWTH = 10;
export const LAND_PRICE_ROUND = 50;
/** Level needed for the n-th purchase: FIRST + floor(n / PER_LEVEL), never above CAP. */
export const LAND_LEVEL_FIRST = 2;
export const LAND_PLOTS_PER_LEVEL = 4;
export const LAND_LEVEL_CAP = 10;
/** Share of a plot's price paid back as experience. */
export const LAND_XP_SHARE = 0.1;
/**
 * Plots of the outer ring (see `Region`) have prices of their own, and do not
 * count towards the valley's: the m-th ring plot bought (m from 0) costs
 * RING_BASE + RING_STEP·m, rounded to the nearest LAND_PRICE_ROUND, and needs
 * only level LAND_LEVEL_FIRST. Walking out to the regions should not use up
 * the coins a village needs to grow.
 */
export const RING_PRICE_BASE = 300;
export const RING_PRICE_STEP = 100;

// ---- Settlement eras ----------------------------------------------------------

/** What paths are laid with, one for each of the seven ages (src/render/paths.ts paints them). */
export const PATH_STYLES = ['earth', 'gravel', 'cobbles', 'setts', 'street', 'lane', 'light'] as const;
export type PathStyle = (typeof PATH_STYLES)[number];

export interface EraDef {
  name: string;
  emoji: string;
  /** The town hall of this era: the village is in the era its hall was raised to. */
  hall: BuildingKind;
  /** New residents stop moving in at this population. */
  population: number;
  /**
   * What the village needs before its hall can be raised to this era, besides
   * the hall's own level, coins and material: villagers, overall happiness (%),
   * this many homes and fields at least, and one of each building named here
   * or by an era before. And nothing may be left behind: every building has
   * every improvement the eras so far have opened (see `leftBehind` in eras.ts).
   */
  needs: { population: number; happiness: number; homes: number; fields: number; buildings: readonly BuildingKind[] };
  /** How long raising the hall to this era takes. Play time, like every time here; never above 30 minutes. */
  raiseSeconds: number;
  path: PathStyle;
  /** Outer regions whose land can be bought from this era on. */
  regions: readonly Exclude<Region, 'valley'>[];
  /** What the two materials are called and look like in this era, where they are no longer wood and stone. */
  materials?: Partial<Record<Material, ResourceDef>>;
  desc: string;
}

/** What wood and stone become in later ages: the stock stays the same number, and so does everything it pays for. */
const STEEL: ResourceDef = {
  kind: 'wood', name: 'Steel', emoji: '🔩',
  from: 'The Steelworks. Wild trees you clear are traded for a little steel.', use: 'Builds farms, workplaces and stores.',
};
const BRICK: ResourceDef = {
  kind: 'stone', name: 'Brick', emoji: '🟥',
  from: 'The Brickworks and the Quarry. Wild rocks you clear are traded for a few bricks.', use: 'Builds homes, services and the town hall.',
};
const COMPOSITE: ResourceDef = {
  kind: 'wood', name: 'Composite', emoji: '🧩',
  from: 'The Beam Works. Wild trees you clear are traded for a little composite.', use: 'Builds farms, workplaces and stores.',
};
const GLASS: ResourceDef = {
  kind: 'stone', name: 'Glass', emoji: '🪟',
  from: 'The Glassworks and the Quarry. Wild rocks you clear are traded for a little glass.', use: 'Builds homes, services and the town hall.',
};

/**
 * The seven ages, in order. A village is in era 0 (a hamlet) until it raises
 * its town hall; each era raises the most villagers it can house, gives more
 * storage (through the hall), opens the next level of every building
 * (`BuildingDef.era`), new buildings and outer regions, and changes how the
 * village is built and paved.
 */
export const ERAS: readonly EraDef[] = [
  {
    name: 'Hamlet', emoji: '🛖', hall: 'townhall', population: 32,
    needs: { population: 0, happiness: 0, homes: 0, fields: 0, buildings: [] }, raiseSeconds: 0, path: 'earth', regions: [],
    desc: 'A few straw huts and earth paths around the town hall.',
  },
  {
    name: 'Village', emoji: '🏡', hall: 'townhall_2', population: 80,
    needs: { population: 24, happiness: 65, homes: 6, fields: 6, buildings: ['well', 'market', 'coop', 'woodcutter_lodge', 'barn', 'school'] },
    raiseSeconds: 2 * 60, path: 'gravel', regions: ['forest', 'river'],
    desc: 'Log houses and ploughed fields. The forest and the river open. Every building can be improved. Open a stone yard, keep ducks or raise fish.',
  },
  {
    name: 'Town', emoji: '🏘️', hall: 'townhall_3', population: 150,
    needs: {
      population: 55, happiness: 70, homes: 10, fields: 8,
      buildings: ['stonecutter_yard', 'windmill', 'sawmill', 'workshop', 'bakery', 'tavern'],
    },
    raiseSeconds: 5 * 60, path: 'cobbles', regions: ['hills'],
    desc: 'Stone houses and cobbled streets. Opens the hills with their quarry, the clock tower, the boathouse and the water mill.',
  },
  {
    name: 'Steam Town', emoji: '⚙️', hall: 'townhall_4', population: 200,
    needs: { population: 100, happiness: 75, homes: 14, fields: 12, buildings: ['quarry', 'water_mill'] },
    raiseSeconds: 10 * 60, path: 'setts', regions: ['road'], materials: { wood: STEEL, stone: BRICK },
    desc: 'Brick, steam and gas light. You build with steel and brick now. Opens the western road and its caravans, the mine and the festival tent.',
  },
  {
    name: 'Electric City', emoji: '🏙️', hall: 'townhall_5', population: 240,
    needs: { population: 150, happiness: 80, homes: 17, fields: 15, buildings: ['clock_tower', 'caravan_stop', 'mine'] },
    raiseSeconds: 15 * 60, path: 'street', regions: [], materials: { wood: STEEL, stone: BRICK },
    desc: 'Electric light, trams and smooth streets. Opens the founders\' statue.',
  },
  {
    name: 'Green City', emoji: '🌿', hall: 'townhall_6', population: 280,
    needs: { population: 195, happiness: 82, homes: 20, fields: 18, buildings: ['fishing_dock', 'boathouse'] },
    raiseSeconds: 20 * 60, path: 'lane', regions: [], materials: { wood: COMPOSITE, stone: GLASS },
    desc: 'Sun, wind and gardens on every roof. You build with composite and glass now.',
  },
  {
    name: 'Sky City', emoji: '☁️', hall: 'townhall_7', population: 320,
    needs: { population: 235, happiness: 85, homes: 22, fields: 20, buildings: [] },
    raiseSeconds: 30 * 60, path: 'light', regions: [], materials: { wood: COMPOSITE, stone: GLASS },
    desc: 'White shells, rings of light and trams that float. The city of the future.',
  },
];

/**
 * After the last age the town hall earns stars, one after another: each is a
 * goal (see quests.ts), and stays for good. `need`: how much of what it asks
 * for (`best`: the share of all buildings and key skills that are up to date).
 */
export interface StarDef {
  id: `star_${string}`;
  text: string;
  ask: 'best' | 'fish' | 'wishes' | 'level';
  need: number;
  reward: number;
}
export const STARS: readonly StarDef[] = [
  { id: 'star_best', text: 'Bring everything in the Sky City up to date', ask: 'best', need: 1, reward: 50000 },
  { id: 'star_level30', text: 'Reach level 30', ask: 'level', need: 30, reward: 60000 },
  { id: 'star_fish', text: 'Fill the whole fish book', ask: 'fish', need: 14, reward: 70000 },
  { id: 'star_wishes', text: 'Grant 2,500 wishes', ask: 'wishes', need: 2500, reward: 80000 },
  { id: 'star_level50', text: 'Reach level 50', ask: 'level', need: MAX_LEVEL, reward: 100000 },
];
/** How much more the villagers pay for each star. */
export const STAR_TAXES = 0.05;

/**
 * The player can lend the builders a hand wherever something is built or
 * improved: a tap takes HAND_SECONDS off the work, once in HAND_GAP seconds
 * for each site, so a third of it at most. There is always a site or two in
 * the later ages, when little else is left to do by hand.
 */
export const HAND_SECONDS = 10;
export const HAND_GAP = 30;

/** How long improving a building takes, by the level it is raised to: the first is for level 2. The town hall's times are in ERAS (`raiseSeconds`). */
export const IMPROVE_SECONDS: readonly number[] = [30, 60, 2 * 60, 4 * 60, 6 * 60, 10 * 60];

/** How long it takes to improve a building into `kind`: 0 for a kind as it is first built. */
export function improveSeconds(kind: BuildingKind): number {
  return ERAS.find((era) => era.hall === kind)?.raiseSeconds ?? (BUILDINGS[kind].improve ? IMPROVE_SECONDS[LEVEL_OF[kind] - 2]! : 0);
}

/** What a building is for in the village, for the list of what is left behind (see `upkeepGroup` in eras.ts). */
export type Group = 'research' | 'homes' | 'farm' | 'work' | 'services' | 'storage';
/** `goal`: the goal of bringing all of them up to date. */
export const GROUP_INFO: Record<Group, { name: string; emoji: string; goal: string }> = {
  /** Not buildings: the key technologies (see TECHS). First, because learning them takes the longest. */
  research: { name: 'Key skills', emoji: '🏫', goal: 'Learn the key skills' },
  homes: { name: 'Homes', emoji: '🏠', goal: 'Improve every home' },
  farm: { name: 'Farm', emoji: '🌾', goal: 'Improve every farm building' },
  work: { name: 'Workplaces', emoji: '🔨', goal: 'Improve every workplace' },
  services: { name: 'Services', emoji: '🛒', goal: 'Improve every well, market, tavern and the school' },
  storage: { name: 'Storage', emoji: '📦', goal: 'Improve the barn' },
};
export const GROUPS = Object.keys(GROUP_INFO) as Group[];

/**
 * A village from before eras is in the first that housed all its villagers then
 * (see save.ts): the most each of the first four housed; more are a city.
 */
export const OLD_ERA_POPULATION: readonly number[] = [32, 80, 150, 240];

/** Residents take turns on outings. Everyone still counts towards food, jobs and happiness. */
export const OUT_PER_HOME = 2;
/** Seconds a villager stays where there is something to do, and anywhere else (least, most). */
export const WORK_SECONDS = [15, 40] as const;
export const STAY_SECONDS = [2, 7] as const;

// One allowance per family for each era, from Hamlet on (later eras keep to the last). The usual unlock rules still apply.
type Allowance = readonly number[];
const single: Allowance = [1];
const pair: Allowance = [1, 1, 2];
const pens: Allowance = [1, 2, 2, 3];
export const BUILD_LIMITS: Partial<Record<BuildingKind, Allowance>> = {
  cottage: [8, 14, 17, 20, 23, 24, 25],
  field: [6, 9, 13, 16, 20, 22, 24],
  well: [2, 3, 4, 4, 5],
  windmill: [1, 2],
  barn: single, barrel_stack: pair, crate_stack: pair,
  coop: pens, sheep_pen: pens, cow_pen: pens, beehive: pens, duck_house: pens, fish_pond: pens,
  berry_bush: [2, 2, 3, 4],
  bakery: pair, workshop: pair, basket_weaver: single, water_mill: single,
  sawmill: single, woodcutter_lodge: single, stonecutter_yard: single,
  forager_hut: single, quarry: pair, mine: single, fishing_dock: pair,
  market: [1, 2, 2, 3], tavern: pair, school: single,
  // A footbridge can span a wide pond between two opposing jetties.
  clock_tower: single, caravan_stop: single, jetty: [2], boathouse: single,
};

/** The era from which each outer region's land can be bought. */
export const REGION_ERA = ((): Record<Exclude<Region, 'valley'>, number> => {
  const out = {} as Record<Exclude<Region, 'valley'>, number>;
  ERAS.forEach((era, i) => { for (const region of era.regions) out[region] = i; });
  return out;
})();

/** Path colours (sRGB), a light and a dark that the surface plays between, for each path style. */
export const PATH_COLORS: Record<PathStyle, readonly [number, number]> = {
  earth: [0xcfb68a, 0xb29468],
  gravel: [0xd8d1c0, 0xbdb5a3],
  cobbles: [0xbfb8ad, 0x97928b],
  setts: [0xc48f78, 0xa06d5b],
  street: [0x99a0a6, 0x868d94],
  lane: [0xcdc8b8, 0xb3ae9d],
  light: [0xf3dfc4, 0xe2c6a6],
};

// ---- Day, night and weather ---------------------------------------------------

/** Real seconds in one game day, while the game keeps its own clock (about twenty minutes). */
export const DAY_SECONDS = 1200;
/** Time of day a new village starts at (0 midnight, 0.5 noon): about eight in the morning. */
export const DAY_START = 0.33;

/**
 * The first day of a new village is a long one: its sun sets only after this
 * many seconds of play, and the clock then catches up, a little faster, until
 * it is noon of the second day and everything is as in any other village.
 */
export const LONG_DAY_SUNSET = 15 * 60;
/** Until this day (see `dayCount`) the clock of a new village is its own. */
export const LONG_DAY_UNTIL = 1.5;

export type DayPhase = 'night' | 'dawn' | 'sunrise' | 'day' | 'golden' | 'dusk';
/** Where each part of the day begins, as a fraction of the day from midnight, in order. */
export const DAY_PHASES: readonly { phase: DayPhase; from: number; name: string }[] = [
  { phase: 'night', from: 0, name: 'Night' },
  { phase: 'dawn', from: 0.2, name: 'Dawn' },
  { phase: 'sunrise', from: 0.25, name: 'Sunrise' },
  { phase: 'day', from: 0.32, name: 'Day' },
  { phase: 'golden', from: 0.66, name: 'Golden hour' },
  { phase: 'dusk', from: 0.74, name: 'Dusk' },
  { phase: 'night', from: 0.8, name: 'Night' },
];
/** The sun is up between these times of day. */
export const SUNRISE = 0.25;
export const SUNSET = 0.76;

export type WeatherKind = 'clear' | 'cloudy' | 'windy' | 'mist' | 'drizzle' | 'rain' | 'storm' | 'snow';

export interface WeatherDef {
  kind: WeatherKind;
  name: string;
  emoji: string;
  /** How hard it rains, from 0 (dry) to 1. */
  rain: number;
  /** How much of the sky is cloud, from 0 to 1. */
  cloud: number;
  /** How hard the wind blows before each spell's own gusts, from 0 (calm) to 1. */
  wind: number;
  /** How hard it snows, from 0 to 1 (winter turns rain to snow; spring and autumn have a cold snap each). */
  snow: number;
}

export const WEATHER: Record<WeatherKind, WeatherDef> = {
  clear: { kind: 'clear', name: 'Clear', emoji: '☀️', rain: 0, cloud: 0.12, wind: 0.3, snow: 0 },
  cloudy: { kind: 'cloudy', name: 'Cloudy', emoji: '⛅', rain: 0, cloud: 0.6, wind: 0.42, snow: 0 },
  windy: { kind: 'windy', name: 'Windy', emoji: '🌬️', rain: 0, cloud: 0.36, wind: 0.8, snow: 0 },
  mist: { kind: 'mist', name: 'Misty', emoji: '🌫️', rain: 0, cloud: 0.4, wind: 0.08, snow: 0 },
  drizzle: { kind: 'drizzle', name: 'Light rain', emoji: '🌦️', rain: 0.35, cloud: 0.72, wind: 0.36, snow: 0 },
  rain: { kind: 'rain', name: 'Rain', emoji: '🌧️', rain: 0.75, cloud: 0.88, wind: 0.55, snow: 0 },
  storm: { kind: 'storm', name: 'Thunderstorm', emoji: '⛈️', rain: 1, cloud: 1, wind: 0.85, snow: 0 },
  snow: { kind: 'snow', name: 'Snow', emoji: '🌨️', rain: 0, cloud: 0.8, wind: 0.2, snow: 0.8 },
};

/**
 * Weather comes in spells this long (game seconds); each spell has one kind of
 * weather. Not a whole fraction of a day, so the changes come at a different
 * hour each day.
 */
export const WEATHER_SPELL_SECONDS = 270;
/** The last seconds of a spell, in which the sky turns into the next spell's weather (in the picture only). */
export const WEATHER_BLEND_SECONDS = 50;
/**
 * Every round of this many spells (about an hour of play) has a storm, a cold
 * snap and a windy spell in it (see src/sim/spells.ts).
 */
export const WEATHER_ROUND = 13;
/** Most spells of rain, storm or snow in a row: then the sky lightens for one. */
export const HEAVY_SPELLS = 3;
/**
 * The other spells' weather comes from a smooth "wetness" between 0 and 1 that drifts
 * from spell to spell (see src/sim/spells.ts), plus the season's `wet`: below
 * the first number it is clear, below the second cloudy, below the third light
 * rain, else rain (in winter, anything above the second is snow).
 */
export const WEATHER_WETNESS = [0.67, 0.82, 0.91] as const;
/** Mist lies from dawn until this time of the morning. */
export const MIST_UNTIL = 0.36;
/** On this share of days a thin bank of fog passes off the shore after noon, this thick at most (0 to 1). */
export const SEA_BANK_SHARE = 0.3;
export const SEA_BANK = 0.45;
/** Each spell's wind is its weather's, give or take half of this. */
export const WIND_SPREAD = 0.3;
/** The wind slowly turns: it takes about this long (game seconds) to swing to a new direction. */
export const WIND_TURN_SECONDS = 900;

/** Rain waters the crops: at full rain they grow this much faster (0.5 = half as fast again). */
export const RAIN_GROWTH = 0.5;
/** Irrigation: fields within IRRIGATION_RADIUS tiles of any water grow faster (0.35 = 35% faster). */
export const IRRIGATION_RADIUS = 2;
export const IRRIGATION_GROWTH = 0.35;
/**
 * Water map generator version for new villages (1 = original 3 ponds + river, 2 = adds starter ponds + valley
 * brook, 3 = the sea in the east, with the river running into it: see src/sim/coast.ts).
 */
export const WATER_VERSION = 3;
/** Seconds a villager takes to dig one canal tile, and the most villagers who dig at once. */
export const CANAL_DIG_SECONDS = 8;
export const CANAL_MAX_WORKERS = 4;
// ---- Seasons (see src/sim/seasons.ts) ---------------------------------------------

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/** The year's order. A new village starts on the first day of spring. */
export const SEASON_ORDER: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
/** Game days in each season: an hour of play a season, a year in four. */
export const SEASON_DAYS = 3;
/** The last share of a season over which the land's colours turn into the next one's (in the picture only). */
export const SEASON_BLEND = 0.2;

export interface SeasonDef {
  kind: Season;
  name: string;
  emoji: string;
  /** Added to every spell's wetness (see WEATHER_WETNESS): wet springs and autumns, dry summers. */
  wet: number;
  /** Share of days that start with mist, on a dry morning, besides one of every two that always does. */
  mist: number;
  /** Rain falls as snow. (Spring and autumn have a cold snap of snow now and then: see src/sim/spells.ts.) */
  snow: boolean;
  /** Said when the season comes, after which crops thrive in it. */
  arrive: string;
}

export const SEASONS: Record<Season, SeasonDef> = {
  spring: { kind: 'spring', name: 'Spring', emoji: '🌸', wet: 0.06, mist: 0.3, snow: false, arrive: 'Blossom on the trees and showers on the way.' },
  summer: { kind: 'summer', name: 'Summer', emoji: '🌞', wet: -0.12, mist: 0.1, snow: false, arrive: 'Long, warm days and clear skies.' },
  autumn: { kind: 'autumn', name: 'Autumn', emoji: '🍂', wet: 0.08, mist: 0.4, snow: false, arrive: 'Golden leaves, misty mornings and mushrooms in the woods.' },
  winter: { kind: 'winter', name: 'Winter', emoji: '❄️', wet: 0.04, mist: 0.4, snow: true, arrive: 'Frost on the fields and snow on the way. Wrap up warm.' },
};

/**
 * Each crop's season: in `best` it grows IN_SEASON_GROWTH times as fast; in `slow` it grows at
 * OFF_SEASON_GROWTH. Hardy crops have no slow season. Every season has a crop
 * that thrives in it from level 2.
 */
export const CROP_SEASONS: Record<CropKind, { best: readonly Season[]; slow: readonly Season[] }> = {
  wheat: { best: ['summer', 'autumn'], slow: ['winter'] },
  potato: { best: ['spring', 'winter'], slow: [] },
  corn: { best: ['summer'], slow: ['winter'] },
  pumpkin: { best: ['autumn'], slow: ['winter', 'spring'] },
};
export const IN_SEASON_GROWTH = 1.15;
export const OFF_SEASON_GROWTH = 0.8;
/** Snow lying on the fields slows every crop to this pace (it does not water them as rain does). */
export const SNOW_GROWTH = 0.6;

/**
 * A change in how fast a pen or workplace makes its batch: while every
 * condition given holds (any of the seasons, any of the weathers, any of the
 * parts of the day), batches come `rate` times as fast (1.2 a fifth faster,
 * 0.8 a fifth slower, 0 not at all). Several that hold together multiply.
 */
export interface Boost {
  seasons?: readonly Season[];
  weather?: readonly WeatherKind[];
  phases?: readonly DayPhase[];
  rate: number;
  /** In plain words, for the weather chip, e.g. "hens lay less". */
  text: string;
}

const WET: readonly WeatherKind[] = ['drizzle', 'rain', 'storm'];
const MORNING: readonly DayPhase[] = ['dawn', 'sunrise'];

/** What a batch comes from, as far as the weather goes (see `ProduceDef.boost`). */
export type BoostKind = 'eggs' | 'duck_eggs' | 'wool' | 'milk' | 'fish' | 'berries' | 'mushrooms';

/**
 * Boosts by what the batch comes from. Kept gentle: what the player cannot
 * plan for (the weather, the hour) moves things a little; the seasons, which
 * they can, more. Woodcutters, stonecutters, the mine and the weaver work the
 * same in all weathers.
 */
export const PRODUCE_BOOSTS: Record<BoostKind, readonly Boost[]> = {
  eggs: [
    { weather: WET, rate: 0.8, text: 'hens lay less' },
    { seasons: ['winter'], rate: 0.85, text: 'hens lay less' },
    { seasons: ['spring'], weather: ['clear'], phases: MORNING, rate: 1.4, text: 'hens lay more on a clear spring morning' },
  ],
  duck_eggs: [{ weather: WET, rate: 1.15, text: 'ducks love it' }],
  wool: [{ seasons: ['winter'], rate: 1.3, text: 'sheep grow thick wool' }],
  milk: [{ seasons: ['spring', 'autumn'], weather: ['clear', 'cloudy'], rate: 1.15, text: 'cows give more milk on mild days' }],
  fish: [
    { weather: WET, rate: 1.25, text: 'fish are biting' },
    { phases: ['dawn', 'dusk'], rate: 1.2, text: 'fish are biting' },
  ],
  berries: [
    { seasons: ['summer'], rate: 1.3, text: 'berries ripen fast' },
    { seasons: ['autumn'], rate: 1.2, text: 'brambles heavy with berries' },
    { seasons: ['winter'], rate: 0.5, text: 'few berries' },
  ],
  mushrooms: [
    { seasons: ['autumn'], rate: 1.4, text: 'mushrooms everywhere' },
    { weather: WET, rate: 1.25, text: 'mushrooms spring up' },
    { seasons: ['summer'], rate: 0.85, text: 'mushrooms are scarce' },
  ],
};

/**
 * Fishing from a jetty or a dock: in wet weather and at dawn and dusk the fish
 * rise more often (FISH_STAY is longer by this share) and the rare ones turn
 * up this many times as often.
 */
export const FISH_BITE_WET = 1.3;
export const FISH_BITE_TWILIGHT = 1.2;
export const RARE_FISH_WET = 1.6;
export const RARE_FISH_TWILIGHT = 1.5;

/** Clear skies while the sun is up lift every home's happiness by this many points. */
export const SUNNY_HAPPINESS = 4;
/** At night a villager waking at home goes out only this share of the time. */
export const NIGHT_OUTING_CHANCE = 0.12;

// ---- Life on the water (see src/sim/water.ts) ------------------------------------

export type FishKind =
  | 'minnow' | 'perch' | 'carp' | 'trout' | 'pike' | 'catfish' | 'eel' | 'sunscale' | 'moonfin' | 'stormrunner'
  | 'mackerel' | 'cod' | 'flounder' | 'lanternjaw';

export interface FishDef {
  kind: FishKind;
  name: string;
  emoji: string;
  /** Where it swims: still ponds, the flowing river, the sea, or any of them. */
  water: 'pond' | 'river' | 'sea' | 'any';
  /** The parts of the day it bites in, or null for any time. */
  phases: readonly DayPhase[] | null;
  /** The weather it bites in, or null for any. */
  weather: readonly WeatherKind[] | null;
  /** How often it is the fish, against the others that bite at that moment. */
  weight: number;
  /** A rare fish: a bigger, brighter shadow, and a feast. */
  rare?: boolean;
  /** Given for each one caught. The food always goes into the store, full or not. */
  food: number;
  xp: number;
  /** One line for the fish book. */
  note: string;
}

export const FISH: Record<FishKind, FishDef> = {
  minnow: {
    kind: 'minnow', name: 'Minnow', emoji: '🐟', water: 'any', phases: null, weather: null, weight: 9,
    food: 6, xp: 1, note: 'Tiny and everywhere, at any hour.',
  },
  perch: {
    kind: 'perch', name: 'Striped Perch', emoji: '🐠', water: 'pond', phases: ['sunrise', 'day', 'golden'], weather: null, weight: 7,
    food: 10, xp: 2, note: 'Ponds, in daylight.',
  },
  carp: {
    kind: 'carp', name: 'Mud Carp', emoji: '🎏', water: 'pond', phases: null, weather: ['cloudy', 'mist', 'drizzle', 'rain'], weight: 7,
    food: 12, xp: 2, note: 'Ponds, under grey skies.',
  },
  trout: {
    kind: 'trout', name: 'Brook Trout', emoji: '🐟', water: 'river', phases: ['sunrise', 'day', 'golden'], weather: ['clear', 'cloudy'], weight: 7,
    food: 11, xp: 2, note: 'The river, on a fair day.',
  },
  pike: {
    kind: 'pike', name: 'Reed Pike', emoji: '🐟', water: 'river', phases: ['dawn', 'sunrise', 'golden', 'dusk'], weather: null, weight: 4,
    food: 20, xp: 4, note: 'The river, as the light comes and goes.',
  },
  catfish: {
    kind: 'catfish', name: 'Whiskered Catfish', emoji: '🐡', water: 'any', phases: ['dusk', 'night'], weather: null, weight: 6,
    food: 14, xp: 3, note: 'Anywhere, after dark.',
  },
  eel: {
    kind: 'eel', name: 'Silver Eel', emoji: '🐟', water: 'river', phases: null, weather: ['drizzle', 'rain', 'storm'], weight: 5,
    food: 12, xp: 3, note: 'The river, in the rain.',
  },
  sunscale: {
    kind: 'sunscale', name: 'Sunscale Koi', emoji: '🌟', water: 'pond', phases: ['golden'], weather: ['clear'], weight: 1.2, rare: true,
    food: 60, xp: 20, note: 'Rare. A clear golden hour on a pond.',
  },
  moonfin: {
    kind: 'moonfin', name: 'Moonfin', emoji: '🌙', water: 'any', phases: ['dusk', 'night'], weather: ['clear'], weight: 1, rare: true,
    food: 75, xp: 25, note: 'Rare. A clear dusk or a clear night.',
  },
  stormrunner: {
    kind: 'stormrunner', name: 'Stormrunner', emoji: '⚡', water: 'river', phases: null, weather: ['rain', 'storm'], weight: 1, rare: true,
    food: 90, xp: 30, note: 'Rare. Leaps up the river in heavy rain.',
  },
  mackerel: {
    kind: 'mackerel', name: 'Striped Mackerel', emoji: '🐟', water: 'sea', phases: ['sunrise', 'day', 'golden'], weather: null, weight: 8,
    food: 12, xp: 2, note: 'The sea, in daylight.',
  },
  cod: {
    kind: 'cod', name: 'Harbour Cod', emoji: '🐟', water: 'sea', phases: null, weather: ['cloudy', 'windy', 'mist', 'drizzle', 'rain', 'snow'], weight: 6,
    food: 20, xp: 3, note: 'The sea, under grey or windy skies.',
  },
  flounder: {
    kind: 'flounder', name: 'Sand Flounder', emoji: '🐡', water: 'sea', phases: ['dawn', 'dusk', 'night'], weather: null, weight: 5,
    food: 14, xp: 3, note: 'The sea, from dusk until dawn.',
  },
  lanternjaw: {
    kind: 'lanternjaw', name: 'Lanternjaw', emoji: '🏮', water: 'sea', phases: ['dawn', 'dusk', 'night'], weather: ['mist', 'storm', 'windy', 'snow'], weight: 1.2, rare: true,
    food: 95, xp: 30, note: 'Rare. A light in the sea on a wild night or in the mist.',
  },
};
/** The fish book's order: common first. */
export const FISH_ORDER: FishKind[] = ['minnow', 'perch', 'carp', 'trout', 'pike', 'catfish', 'eel', 'sunscale', 'moonfin', 'stormrunner', 'mackerel', 'cod', 'flounder', 'lanternjaw'];

/**
 * Fish rise in every pond and along the river. Each body of water has one
 * place a fish may show for every FISH_TILES of its tiles, within these
 * limits. A place shows a fish for FISH_STAY seconds out of every FISH_CYCLE,
 * at its own moment and on its own tile each time, until it is caught.
 */
export const FISH_TILES = 12;
export const FISH_PLACES_MIN = 1;
export const FISH_PLACES_MAX = 6;
export const FISH_CYCLE = 50;
export const FISH_STAY = 32;
/** A fish can be caught when somewhere to fish from (`fishing`) is within this many tiles of it. */
export const FISH_REACH = 6;

// ---- The season's festivals (see src/sim/festivals.ts) ------------------------------

export interface FestivalDef {
  season: Season;
  /** The name of the festival itself; its decoration is a building (`BUILDINGS[kind]`). */
  name: string;
}

/** The twelve festivals, three for each season: every year a season holds the first of its three that the village has not had. */
export const FESTIVALS: Record<FestivalKind, FestivalDef> = {
  festival_kites: { season: 'spring', name: 'Kite Festival' },
  festival_chimes: { season: 'spring', name: 'Rain Festival' },
  festival_blossom_wheel: { season: 'spring', name: 'Blossom Festival' },
  festival_sun_catcher: { season: 'summer', name: 'Sun Festival' },
  festival_whale: { season: 'summer', name: 'Festival of the Sea' },
  festival_firefly_jar: { season: 'summer', name: 'Firefly Festival' },
  festival_straw_giant: { season: 'autumn', name: 'Straw Festival' },
  festival_harvest_crown: { season: 'autumn', name: 'Harvest Festival' },
  festival_leaf_owl: { season: 'autumn', name: 'Leaf Festival' },
  festival_ice_garden: { season: 'winter', name: 'Ice Festival' },
  festival_lantern_tower: { season: 'winter', name: 'Lantern Festival' },
  festival_snow_bear: { season: 'winter', name: 'Snow Festival' },
};
export const FESTIVAL_ORDER = Object.keys(FESTIVALS) as FestivalKind[];

/** What fills the season's bar, and by how many points each: what the player does, never what the hands do on their own. */
export type Deed = 'harvest' | 'collect' | 'fish' | 'wish' | 'ship' | 'improve' | 'research';
export const FESTIVAL_DEEDS: Record<Deed, { points: number; name: string; emoji: string }> = {
  harvest: { points: 1, name: 'Harvest a field', emoji: '🌾' },
  collect: { points: 1, name: 'Collect from a pen or a workplace', emoji: '🥚' },
  fish: { points: 4, name: 'Catch a fish', emoji: '🐟' },
  wish: { points: 8, name: 'Grant a wish', emoji: '😊' },
  ship: { points: 8, name: 'Help a ship', emoji: '🚣' },
  improve: { points: 8, name: 'Finish an improvement', emoji: '🔨' },
  research: { points: 20, name: 'Learn a skill', emoji: '🏫' },
};
/** Points that fill the bar. */
export const FESTIVAL_POINTS = 700;
/**
 * In each minute of play the first so many points count in full, and more only
 * by this share: a quiet player gets to the festival too, and a busy one not at once.
 */
export const FESTIVAL_MINUTE_POINTS = 12;
export const FESTIVAL_EXTRA_SHARE = 0.25;
/** How long a festival lasts, and how much happier every home is meanwhile. */
export const FESTIVAL_SECONDS = 4 * 60;
export const FESTIVAL_HAPPINESS = 5;
/** The villagers gather within this many tiles of the town hall. */
export const FESTIVAL_SQUARE = 3;
/** Once a season has given all of its three, its festival brings this share of what the store holds, of whatever there is least of. */
export const FESTIVAL_BASKET = 0.15;

/** Swimming off a jetty on a warm clear day (the day phase, clear sky) lifts homes nearby this many points. */
export const SWIM_HAPPINESS = 3;
/** Boats out from a boathouse on a fair day (clear or cloudy, sun up) lift homes nearby this many points. */
export const BOAT_HAPPINESS = 3;
/**
 * Lantern nights: on this share of nights, if the night is dry and the village
 * has a jetty or a boathouse, villagers float lanterns on the water, which
 * lifts every home this many points until dawn.
 */
export const LANTERN_NIGHT_SHARE = 0.4;
export const LANTERN_HAPPINESS = 5;
/** Lantern nights begin from this level. */
export const LANTERN_LEVEL = 4;

// ---- Research at the school (see src/sim/research.ts) -----------------------------

/**
 * Buildings that make something, by who brings it in without a tap once the
 * village knows how: the harvest hands, the herders, the carters.
 */
export type HandsFamily = 'fields' | 'pens' | 'works';

/** The family of each kind that makes something, by the kind it was first built as (see BASE_KIND). */
export const HANDS_FAMILY: Partial<Record<BuildingKind, HandsFamily>> = {
  field: 'fields',
  coop: 'pens', sheep_pen: 'pens', cow_pen: 'pens', duck_house: 'pens', fish_pond: 'pens',
  berry_bush: 'works', forager_hut: 'works', fishing_dock: 'works', basket_weaver: 'works',
  quarry: 'works', mine: 'works', woodcutter_lodge: 'works', stonecutter_yard: 'works',
};

export type TechLine = 'farm' | 'build' | 'life';
export const TECH_LINES: readonly TechLine[] = ['farm', 'build', 'life'];

/**
 * What a technology can change. Each kind has one function in research.ts that
 * the rules read, so a new technology is only a line of data here. `on` names
 * what it changes, and `by` how much: a share (0.1 = 10%) unless said.
 * - `yield`: how much a harvest or batch gives. On a kind (its first level), a
 *   family of hands, what helpers call it ('wood', 'stone'), or 'fish' caught by hand.
 * - `speed`: how fast it grows or is made. On the same.
 * - `help`: how much more a helper helps. On a kind.
 * - `store`: room in the store. On 'all', or one resource on top.
 * - `reach`: how many tiles further a service or helper reaches. On a kind.
 * - `happy`: points of happiness for every home. On 'day' (always) or 'night' (after dark, on top).
 * - `comfort`: how much more comfort a pretty thing gives. On a kind.
 * - `price`: how much less an improvement costs. On a resource.
 * - `time`: how much sooner. On 'build' (building and improving), 'research', 'trade' (wishes, caravans, the merchant), or
 *   'caravans' alone, on top.
 * - `pay`: how much more. On 'orders' (the coins of wishes and caravans), 'wishes' alone, on top, 'ships' (what ships give), 'festivals' (happiness and the basket), 'taxes', or 'xp' (all experience).
 * - `fish`: on 'season', how many rare fish come by themselves in each.
 * - `refund`: how much more of its price clearing a building gives back. On 'all'.
 * - `hands`: work done without a tap. On a family, or 'sow' (a field sows itself again). `by` is not read.
 * - `steady`: never slowed. On 'seasons' (crops) or 'weather' (everything). `by` is not read.
 */
export type TechEffectKind =
  | 'yield' | 'speed' | 'help' | 'store' | 'reach' | 'happy' | 'comfort' | 'price' | 'time' | 'pay' | 'refund' | 'hands' | 'steady' | 'fish';

export interface TechEffect {
  kind: TechEffectKind;
  on: readonly string[];
  by: number;
}

export type TechKind =
  | 'digging_stick' | 'baskets' | 'stone_axe' | 'rope' | 'fire_keeping' | 'stories'
  | 'plough' | 'seed_drill' | 'wheel' | 'two_man_saw' | 'writing' | 'herbs'
  | 'crop_rotation' | 'herders' | 'water_power' | 'arches' | 'aqueduct' | 'printing'
  | 'steam_thresher' | 'canning' | 'steam_engine' | 'railway' | 'gas_light' | 'post'
  | 'tractor' | 'cold_store' | 'electricity' | 'crane' | 'tram' | 'radio'
  | 'greenhouse' | 'drip_watering' | 'clean_power' | 'recycling' | 'computers' | 'parks'
  | 'garden_towers' | 'pollinator_drones' | 'robots' | 'star_glass' | 'sky_trams' | 'weather_dome';

export interface TechDef {
  kind: TechKind;
  name: string;
  emoji: string;
  /** What it does: at most six words, with its one number. */
  short: string;
  /** The age it belongs to, from 1. The school must have that level, and the village must have reached that era (age - 1). */
  age: number;
  line: TechLine;
  /** What must be known first: the one before it in its line of the age. */
  after?: TechKind;
  /** The town hall asks for it before it is raised to the next era. */
  key?: boolean;
  /** Paid when it is started: coins and one resource. */
  coins: number;
  cost: { what: Stored; amount: number };
  /** Play time it takes a school with nobody teaching; never above 30 minutes. */
  seconds: number;
  effect: TechEffect;
}

/** The six technologies of an age share its price range; each row: name, picture, words, coins, resource, amount, minutes, effect. */
type TechRow = [TechKind, string, string, string, number, Stored, number, number, TechEffect];
const effect = (kind: TechEffectKind, on: string | readonly string[], by = 1): TechEffect => ({ kind, on: typeof on === 'string' ? [on] : on, by });
const PLANTS = ['tree_oak', 'tree_pine', 'tree_birch', 'tree_apple', 'bush', 'hedge', 'flowerbed', 'rose_bush', 'garden', 'topiary'];

/** Ages in order; in each the lines in the order of TECH_LINES, two technologies in each. The first of farm and of build is a key. */
const TECH_ROWS: readonly (readonly TechRow[])[] = [
  [
    ['digging_stick', 'Digging stick', '🌱', 'Crops +10%', 50, 'food', 30, 1, effect('yield', 'fields', 0.1)],
    ['baskets', 'Baskets', '🧺', 'Berries and eggs +15%', 90, 'food', 50, 2, effect('yield', ['berry_bush', 'coop', 'duck_house'], 0.15)],
    ['stone_axe', 'Stone axe', '🪓', 'Wood +15%', 60, 'wood', 6, 1.5, effect('yield', 'wood', 0.15)],
    ['rope', 'Rope', '🔨', 'Building 10% sooner', 100, 'wood', 12, 2.5, effect('time', 'build', 0.1)],
    ['fire_keeping', 'Fire keeping', '🏡', 'Homes +3 happy', 80, 'wood', 10, 2, effect('happy', 'day', 3)],
    ['stories', 'Stories', '📖', 'Experience +5%', 100, 'food', 60, 3, effect('pay', 'xp', 0.05)],
  ],
  [
    ['plough', 'Plough', '🟫', 'Crops +10%', 180, 'food', 100, 4, effect('yield', 'fields', 0.1)],
    ['seed_drill', 'Seed drill', '🌱', 'Fields sow themselves', 280, 'wood', 15, 6, effect('hands', 'sow')],
    ['wheel', 'Wheel', '🛞', 'Stores hold +10%', 250, 'wood', 15, 5, effect('store', 'all', 0.1)],
    ['two_man_saw', 'Two-man saw', '🪚', 'Wood +15%', 350, 'food', 150, 11, effect('yield', 'wood', 0.15)],
    ['writing', 'Writing', '📋', 'Wishes pay +5%', 300, 'food', 120, 12, effect('pay', 'orders', 0.05)],
    ['herbs', 'Herbs', '🌿', 'Homes +3 happy', 350, 'food', 160, 14, effect('happy', 'day', 3)],
  ],
  [
    ['crop_rotation', 'Crop rotation', '🌾', 'Crops +10%', 600, 'food', 250, 5, effect('yield', 'fields', 0.1)],
    ['herders', 'Herders', '🐑', 'Herders collect from pens', 900, 'food', 300, 7, effect('hands', 'pens')],
    ['water_power', 'Water power', '💧', 'Mills help 25% more', 700, 'stone', 40, 6, effect('help', ['sawmill', 'water_mill'], 0.25)],
    ['arches', 'Arches', '🧱', 'Upgrades −5% stone', 900, 'stone', 60, 15, effect('price', 'stone', 0.05)],
    ['aqueduct', 'Aqueduct', '⛲', 'Wells reach +2 tiles', 800, 'stone', 60, 13, effect('reach', 'well', 2)],
    ['printing', 'Printing', '📖', 'Research 10% quicker', 900, 'wood', 120, 16, effect('time', 'research', 0.1)],
  ],
  [
    ['steam_thresher', 'Steam thresher', '🥄', 'Ripe crops come in themselves', 1500, 'wood', 120, 8, effect('hands', 'fields')],
    ['canning', 'Canning', '📦', 'Stores hold +10%', 1800, 'food', 700, 18, effect('store', 'all', 0.1)],
    ['steam_engine', 'Steam engine', '⚙️', 'Workplaces 15% quicker', 1700, 'stone', 70, 9, effect('speed', 'works', 0.15)],
    ['railway', 'Railway', '🛤️', 'Goods come in by themselves', 2200, 'wood', 250, 20, effect('hands', 'works')],
    ['gas_light', 'Gas light', '💡', 'Nights +3 happy', 1800, 'stone', 100, 18, effect('happy', 'night', 3)],
    ['post', 'Post', '✉️', 'Trade comes 20% sooner', 2000, 'wood', 200, 22, effect('time', 'trade', 0.2)],
  ],
  [
    ['tractor', 'Tractor', '🌽', 'Crops 15% quicker', 3500, 'food', 1200, 12, effect('speed', 'fields', 0.15)],
    ['cold_store', 'Cold store', '❄️', 'Food store +25%', 4000, 'stone', 250, 20, effect('store', 'food', 0.25)],
    ['electricity', 'Electricity', '⚡', 'Everything made 15% quicker', 3800, 'stone', 300, 13, effect('speed', ['works', 'pens'], 0.15)],
    ['crane', 'Crane', '🚧', 'Building 20% sooner', 4200, 'stone', 300, 22, effect('time', 'build', 0.2)],
    ['tram', 'Tram', '🛒', 'Markets, taverns +3 tiles', 4000, 'stone', 300, 22, effect('reach', ['market', 'tavern'], 3)],
    ['radio', 'Radio', '🎺', 'Homes +4 happy', 4500, 'wood', 600, 25, effect('happy', 'day', 4)],
  ],
  [
    ['greenhouse', 'Greenhouse', '🌷', 'Seasons never slow crops', 7000, 'stone', 500, 14, effect('steady', 'seasons')],
    ['drip_watering', 'Drip watering', '💧', 'Crops +15%', 8000, 'stone', 500, 22, effect('yield', 'fields', 0.15)],
    ['clean_power', 'Sun and wind power', '☀️', 'Workplaces 15% quicker', 7500, 'stone', 600, 15, effect('speed', 'works', 0.15)],
    ['recycling', 'Recycling', '📦', 'Clearing gives everything back', 8000, 'wood', 900, 25, effect('refund', 'all', 0.5)],
    ['computers', 'Computers', '📱', 'Research 20% quicker', 9000, 'stone', 700, 26, effect('time', 'research', 0.2)],
    ['parks', 'Parks', '🌳', 'Plants lift homes twice as much', 9000, 'wood', 900, 28, effect('comfort', PLANTS, 1)],
  ],
  [
    ['garden_towers', 'Garden towers', '🌿', 'Crops +25%', 14000, 'stone', 1200, 15, effect('yield', 'fields', 0.25)],
    ['pollinator_drones', 'Pollinator drones', '🍯', 'Beehives reach every field', 15000, 'food', 2500, 26, effect('reach', 'beehive', Infinity)],
    ['robots', 'Robots', '🛠️', 'Building 30% sooner', 15000, 'stone', 1300, 16, effect('time', 'build', 0.3)],
    ['star_glass', 'Star glass', '🌟', 'Upgrades −10% cost', 16000, 'stone', 1500, 28, effect('price', ['coins', 'wood', 'stone'], 0.1)],
    ['sky_trams', 'Sky trams', '☁️', 'Services reach every home', 17000, 'stone', 1500, 29, effect('reach', ['well', 'market', 'tavern'], Infinity)],
    ['weather_dome', 'Weather dome', '⛅', 'Weather never slows anything', 18000, 'stone', 1500, 30, effect('steady', 'weather')],
  ],
];

/** Every technology of all seven ages, in the order of the tree. The game offers those of the ages that exist (one for each of ERAS). */
export const TECHS: Record<TechKind, TechDef> = Object.fromEntries(TECH_ROWS.flatMap((rows, a) =>
  rows.map(([kind, name, emoji, short, coins, what, amount, minutes, does], i): [TechKind, TechDef] => {
    const line = TECH_LINES[Math.floor(i / 2)]!;
    const second = i % 2 === 1;
    return [kind, {
      kind, name, emoji, short, age: a + 1, line, coins, cost: { what, amount }, seconds: minutes * 60, effect: does,
      ...(second ? { after: rows[i - 1]![0] } : line === 'life' ? {} : { key: true }),
    }];
  }))) as Record<TechKind, TechDef>;
export const TECH_ORDER = Object.keys(TECHS) as TechKind[];

// ---- Landmarks ----------------------------------------------------------------------

/** Twelve old places in the outer regions, by area (see src/sim/landmarks.ts). Their models are `<name>_<step>`. */
export const LANDMARK_AREAS = {
  coast: ['old_lighthouse', 'sunken_harbour', 'whale_bones'],
  mountains: ['hot_spring', 'star_watch', 'ice_cave'],
  forest: ['hollow_tree', 'stone_circle', 'water_wheel'],
  road: ['travellers_inn', 'stone_bridge', 'ancient_gate'],
} as const;
export type LandmarkArea = keyof typeof LANDMARK_AREAS;
export type LandmarkKind = (typeof LANDMARK_AREAS)[LandmarkArea][number];

/**
 * One step of what the whole village builds together: a landmark's (clearing it, building it, finishing it) or a Great
 * Work's. It takes goods from the stores and never coins: coins are what a village grows with, and it should not grow later for it.
 */
export interface BuildStep {
  /** Brought in as many trips as it needs (see src/sim/goods.ts). */
  goods: Partial<Record<Stored, number>>;
  /** Play time the work takes, as the goods come in; never above 30 minutes. */
  seconds: number;
}
/** The villagers keep the food they eat in this many minutes: nothing they build together takes it. */
export const KEEP_FOOD_MINUTES = 5;
/** A trip to a site is worth the way from this share of a full store on, or with the last that is missing. */
export const TRIP_MIN = 0.25;

export interface LandmarkDef {
  kind: LandmarkKind;
  name: string;
  /** The age it belongs to, from 1: work on it can start once the village has reached that era (age - 1). */
  age: number;
  /** A line of its story: at most twelve plain words. */
  story: string;
  steps: readonly [BuildStep, BuildStep, BuildStep];
  gift: {
    /** What it gives for good once it is finished: at most six words, with its one number. */
    short: string;
    effect: TechEffect;
  };
}

/** Food, wood, stone, minutes. */
type StepRow = readonly [number, number, number, number];
const buildStep = ([food, wood, stone, minutes]: StepRow): BuildStep =>
  ({ goods: { ...(food ? { food } : {}), ...(wood ? { wood } : {}), ...(stone ? { stone } : {}) }, seconds: minutes * 60 });
type LandmarkRow = readonly [LandmarkKind, string, number, string, StepRow, StepRow, StepRow, string, TechEffect];

/**
 * All the numbers of the landmarks, in the order they open: name, age, story, the three steps, the gift.
 * Two open in each of the first five ages, and one in each of the last two, beside its Great Work. Their food is what
 * a village has over in their age: a store that is always full makes every harvest useless.
 */
const LANDMARK_ROWS: readonly LandmarkRow[] = [
  ['hollow_tree', 'Hollow Tree', 1, 'Children once slept in this tree when storms came over the valley.',
    [30, 16, 0, 2], [150, 20, 0, 3], [300, 30, 0, 5], 'Berries and mushrooms +25%', effect('yield', ['berry_bush', 'forager_hut'], 0.25)],
  ['whale_bones', 'Whale Bones', 1, 'A great whale came to rest here. Rare fish still visit her.',
    [300, 20, 0, 2], [500, 30, 0, 3], [800, 50, 0, 6], 'A rare fish each season', effect('fish', 'season', 1)],
  ['stone_circle', 'Stone Circle', 2, 'Nobody knows who set the stones. On feast days they shine.',
    [2000, 0, 0, 3], [3500, 0, 0, 5], [5500, 18, 0, 9], 'Festivals give +20%', effect('pay', 'festivals', 0.2)],
  ['sunken_harbour', 'Sunken Harbour', 2, 'One night the sea took the old quay and its last ship.',
    [2500, 0, 0, 3], [4500, 14, 0, 5], [7000, 0, 10, 9], 'Fishing +25%', effect('yield', ['fishing_dock', 'fish'], 0.25)],
  ['water_wheel', 'Old Water Wheel', 3, 'It sawed the wood for the first houses of the valley.',
    [6000, 0, 0, 5], [10000, 40, 0, 8], [15000, 60, 0, 13], 'Wood +10%', effect('yield', 'wood', 0.1)],
  ['hot_spring', 'Hot Spring', 3, 'Shepherds warmed their hands here in the longest winter.',
    [7000, 0, 0, 5], [11000, 0, 30, 8], [16000, 0, 40, 13], 'Homes +5 happy', effect('happy', 'day', 5)],
  ['ice_cave', 'Ice Cave', 4, 'The ice in this cave has never melted, not even in summer.',
    [13000, 0, 0, 6], [21000, 110, 0, 11], [30000, 0, 110, 19], 'Food store +15%', effect('store', 'food', 0.15)],
  ['travellers_inn', "Travellers' Inn", 4, 'Its lamp showed the way to everyone who came over the pass.',
    [14000, 0, 0, 6], [22000, 0, 80, 11], [32000, 140, 0, 20], 'Wishes pay +10%', effect('pay', 'wishes', 0.1)],
  ['old_lighthouse', 'Old Lighthouse', 5, 'For a hundred years its light brought every ship home.',
    [8000, 0, 0, 8], [13000, 0, 180, 15], [19000, 0, 240, 25], 'Ships give 10% more', effect('pay', 'ships', 0.1)],
  ['stone_bridge', 'Stone Bridge', 5, 'The brook broke it in one night. Caravans still tell of it.',
    [8000, 0, 0, 8], [13000, 260, 0, 15], [19000, 0, 260, 26], 'Caravans 20% sooner', effect('time', 'caravans', 0.2)],
  ['star_watch', 'Star Watch', 6, 'An old woman counted the stars here and drew them all.',
    [25000, 0, 0, 9], [40000, 0, 300, 17], [60000, 450, 0, 28], 'Research 10% quicker', effect('time', 'research', 0.1)],
  ['ancient_gate', 'Gate of the Ancients', 7, 'Those who came first went through it. The sun remembers them.',
    [35000, 0, 0, 10], [55000, 0, 380, 18], [80000, 0, 480, 30], 'Taxes +5%', effect('pay', 'taxes', 0.05)],
];

export const LANDMARKS: Record<LandmarkKind, LandmarkDef> = Object.fromEntries(LANDMARK_ROWS.map(
  ([kind, name, age, story, clear, build, finish, short, does]): [LandmarkKind, LandmarkDef] =>
    [kind, { kind, name, age, story, steps: [buildStep(clear), buildStep(build), buildStep(finish)], gift: { short, effect: does } }],
  )) as Record<LandmarkKind, LandmarkDef>;
/** In the order they open. */
export const LANDMARK_KINDS = Object.keys(LANDMARKS) as LandmarkKind[];

/** Experience for each step of a landmark, for each age it belongs to. */
export const LANDMARK_XP = 10;
/** Villagers who walk out to work on a landmark, at most. */
export const LANDMARK_WORKERS = 3;
/** Share of outings that go to a finished landmark. */
export const LANDMARK_VISITS = 0.08;

// ---- The Great Works (see src/sim/greatworks.ts) --------------------------------------

/** In the order of their ages. Their models are `<name>_<step>`. */
export const GREAT_WORK_KINDS = ['tower_of_light', 'wind_garden', 'sky_lift'] as const;
export type GreatWorkKind = (typeof GREAT_WORK_KINDS)[number];
/** Steps of each: 0 is nothing yet, 1 to 7 are being built, 8 is finished. */
export const GREAT_WORK_STEPS = 8;
/** Tiles a work in the valley takes, each way. */
export const GREAT_WORK_TILES = 3;

export interface GreatWorkDef {
  kind: GreatWorkKind;
  name: string;
  /** The age it belongs to, from 1: it can be begun once the village has reached that era (age - 1). */
  age: number;
  /** What it is, in at most twelve plain words. */
  story: string;
  /** One for each of GREAT_WORK_STEPS. */
  steps: readonly BuildStep[];
  /** What it gives for good once it is finished. */
  gift: { short: string; effect: TechEffect };
}

/** How much of all it takes each step of a Great Work needs (they come to 1), and its minutes. */
const WORK_SHARES = [0.06, 0.08, 0.1, 0.12, 0.14, 0.15, 0.17, 0.18] as const;
const WORK_MINUTES = [6, 8, 10, 12, 14, 16, 18, 20] as const;
/** Two figures are enough for an amount of goods. */
const plain = (n: number): number => { const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1); return Math.round(n / unit) * unit; };
type GreatWorkRow = readonly [GreatWorkKind, string, number, string, food: number, wood: number, stone: number, string, TechEffect];

/**
 * All the numbers of the Great Works: name, age, story, all the food, wood and stone it takes, the gift. Each is where the
 * full stores of its age go: an active village is about as long at it as at the age. Nothing ever waits for one: while there
 * is a hall to raise, which needs stone, they take none.
 */
const GREAT_WORK_ROWS: readonly GreatWorkRow[] = [
  ['tower_of_light', 'Tower of Light', 5, 'A lily of glass and lamps. At night the whole town shines.',
    400000, 12000, 0, 'Homes +5 happy', effect('happy', 'day', 5)],
  ['wind_garden', 'Wind Garden', 6, 'Seven windmills on islands of flowers, out in the sea.',
    800000, 24000, 0, 'Homes +5 happy', effect('happy', 'day', 5)],
  ['sky_lift', 'Sky Lift', 7, 'A cabin that rides up to the clouds, and down again.',
    900000, 35000, 30000, 'Homes +5 happy', effect('happy', 'day', 5)],
];

export const GREAT_WORKS: Record<GreatWorkKind, GreatWorkDef> = Object.fromEntries(GREAT_WORK_ROWS.map(
  ([kind, name, age, story, food, wood, stone, short, does]): [GreatWorkKind, GreatWorkDef] => [kind, {
    kind, name, age, story, gift: { short, effect: does },
    steps: WORK_SHARES.map((share, i) => buildStep([plain(food * share), plain(wood * share), plain(stone * share), WORK_MINUTES[i]!])),
  }],
)) as Record<GreatWorkKind, GreatWorkDef>;
/** Experience for each step of a Great Work, for each age it belongs to. */
export const GREAT_WORK_XP = 20;

/** With every post at the school filled, a research takes this much less time: a third at most. */
export const TEACHERS_QUICKER = 1 / 3;
/** Experience for finishing a research, for each age it belongs to. */
export const RESEARCH_XP = 15;

/**
 * What the perks were, before there was research (see save.ts): each came with
 * an era, and a village that had one knows this instead. Never remove an entry.
 */
export const OLD_PERKS: Readonly<Record<string, { era: number; tech: TechKind }>> = {
  replant: { era: 1, tech: 'seed_drill' }, harvest: { era: 2, tech: 'steam_thresher' }, herd: { era: 2, tech: 'herders' },
  haul: { era: 3, tech: 'railway' }, soil: { era: 4, tech: 'tractor' }, fodder: { era: 4, tech: 'electricity' }, tools: { era: 4, tech: 'steam_engine' },
};

/** The goal of a better school comes up once at most this many minutes of what comes in are missing for it. */
export const GOAL_WAIT_MINUTES = 5;
/**
 * A villager says thank you with a few coins when so many minutes of play went by without a goal paid or a level, in the
 * ages up to this one, and the player has done something for the village in them (see thanks.ts).
 */
export const THANKS_MINUTES = 6;
export const THANKS_COINS = 25;
export const THANKS_LAST_ERA = 1;

/** What the one school there was before research cost: what a village's costs less today is given back (see save.ts). */
export const OLD_SCHOOL = { coins: 900, wood: 50 } as const;

/**
 * Automation takes what is ready only once it has waited this share of its
 * time again (a crop of 10 minutes is brought in 2 minutes after it ripens),
 * so tapping still pays: about 83% of the output of a player who taps at once.
 */
export const AUTO_DELAY = 0.2;
/** Share of the experience a harvest or batch gives when automation brings it in. */
export const AUTO_XP = 0.2;
