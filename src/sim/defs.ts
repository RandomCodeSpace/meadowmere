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
export const BASE_STORAGE = 150;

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
 * While the purse holds fewer coins than this, the town hall pays a small
 * allowance (coins per second), so a player who spends everything can always
 * afford a field and seeds again.
 */
export const ALLOWANCE_BELOW = 40;
export const ALLOWANCE_RATE = 0.2;
/**
 * When the food store holds less than this many seconds of eating, villagers
 * bring in a ripe harvest (or a pen's batch) themselves, one a second, and sow
 * the same seed again if the purse allows: a village with a well-kept farm
 * stays fed, if not well fed, while the player is away. They bring in only the
 * food: no goods, no experience, no goal. The store stays low, so homes stay
 * content rather than happy until the player comes back to farm.
 */
export const LARDER_LOW_SECONDS = 45;
/** Surplus food beyond storage is sold for this many coins each. */
export const SURPLUS_PRICE = 0.5;
/** Fraction of the build cost returned when a building is removed. */
export const REFUND = 0.5;
/** Longest time the village keeps running while the game is closed. */
export const MAX_OFFLINE_SECONDS = 2 * 3600;

export type BuildingKind =
  | 'townhall' | 'cottage' | 'cottage_2' | 'cottage_3' | 'field' | 'road' | 'well' | 'market' | 'barn'
  | 'woodcutter_lodge' | 'stonecutter_yard' | 'sawmill' | 'construction_site'
  | 'windmill' | 'tavern' | 'fountain' | 'garden'
  | 'tree_oak' | 'tree_pine' | 'tree_birch' | 'tree_apple' | 'bush' | 'hedge' | 'flowerbed'
  | 'bench' | 'lamp' | 'statue' | 'scarecrow' | 'haystack' | 'rock'
  | 'coop' | 'sheep_pen' | 'cow_pen'
  | 'workshop' | 'bakery' | 'school' | 'bandstand' | 'chapel' | 'clock_tower'
  | 'fence' | 'stone_wall' | 'cart' | 'pumpkin_patch_decor' | 'well_bucket'
  | 'townhall_2' | 'townhall_3' | 'townhall_4' | 'townhall_5' | 'market_2' | 'tavern_2'
  | 'barrel_stack' | 'crate_stack' | 'lantern_post' | 'flower_arch'
  | 'barn_3' | 'barn_4' | 'barn_5' | 'workshop_3'
  | 'woodcutter_lodge_2' | 'woodcutter_lodge_3' | 'stonecutter_yard_2' | 'stonecutter_yard_3' | 'sawmill_2' | 'sawmill_3'
  | 'barn_2' | 'coop_2' | 'well_2' | 'bakery_2' | 'workshop_2'
  | 'bridge' | 'jetty'
  | 'rose_bush' | 'topiary' | 'bird_bath' | 'sundial' | 'picnic_blanket' | 'maypole' | 'pie_stall' | 'festival_tent'
  | 'bunting' | 'lantern_string'
  // The four regions of the outer ring (see `Region`).
  | 'berry_bush' | 'forager_hut' | 'beehive' | 'fishing_dock' | 'quarry' | 'mine' | 'caravan_stop' | 'outcrop'
  // Life on the water (see src/sim/water.ts).
  | 'fish_pond' | 'duck_house' | 'basket_weaver' | 'boathouse' | 'water_mill'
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
  hills: { name: 'Northern Hills', emoji: '⛰️', desc: 'Stony hills: quarry stone here, and later dig a mine for gems.' },
  river: { name: 'Eastern River', emoji: '🏞️', desc: 'A river runs through it: build fishing docks on its banks.' },
  forest: { name: 'Southern Forest', emoji: '🌲', desc: 'Deep woods full of berries: foragers and beehives work here.' },
  road: { name: 'Western Road', emoji: '🛤️', desc: 'The road to the next town: caravans stop here with big orders.' },
};

export type AnimalKind = 'chicken' | 'sheep' | 'cow';

/**
 * What a pen of animals, or a workplace of the outer regions, makes. One batch
 * at a time; it waits to be collected.
 */
export interface ProduceDef {
  /** The animals that live in a pen; none for a workplace. */
  animal?: AnimalKind;
  /** How many animals live in the pen (0 for a workplace). */
  count: number;
  /** Plural, as in "Eggs are ready". */
  name: string;
  /** One unit of the good, as in "for each egg". */
  one: string;
  emoji: string;
  /** Seconds from the start of a batch until it can be collected. */
  seconds: number;
  /** Given per collection. Food that does not fit in storage is sold. */
  food: number;
  /** The kind of good a batch is, and how many units of it go into the storehouse. */
  good: ProduceGood;
  goods: number;
  /** Base price of one unit of the good, in coins. */
  price: number;
  xp: number;
  /**
   * What a batch is made from (a water mill grinds wheat): taken from the
   * storehouse when the batch is collected, which waits until it is there.
   */
  input?: { good: GoodKind; count: number };
}

export interface BuildingDef {
  kind: BuildingKind;
  name: string;
  desc: string;
  emoji: string;
  w: number;
  h: number;
  cost: number;
  /** An improvement that keeps an existing building's art, including its era styles. */
  model?: BuildingKind;
  /** Player level needed to build it. */
  level: number;
  /** Build-menu tab, or null when the player cannot build it. */
  category: Category | null;
  xp: number;
  housing?: number;
  /**
   * What this building can be improved into, in place. The price of the
   * improvement is the difference between the two `cost` values, so `cost` is
   * always what the building is worth in total.
   */
  upgradeTo?: BuildingKind;
  jobs?: number;
  storage?: number;
  /** Extra capacity for each good. */
  goodsStorage?: number;
  waterRadius?: number;
  marketRadius?: number;
  /** Beauty points given to every home within `beautyRadius`. */
  beauty?: number;
  beautyRadius?: number;
  /** Extra harvest yield as a fraction (0.25 = +25%). */
  harvestBonus?: number;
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
  /** Paid from the storehouse when building or improving into this kind. */
  wood?: number;
  stone?: number;
  planks?: number;
  /** Timed projects use the 2×2 construction site until finished. */
  buildSeconds?: number;
  /**
   * Settlement era (index into ERAS) the village must have reached to build
   * it or, for a kind something improves into, to improve into it.
   */
  era?: number;
  // Small niches, so no decoration is merely a cheaper or dearer copy of another.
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
  /** Extra units of goods every animal pen within `beautyRadius` gives per batch (the best one counts). */
  penGoods?: number;
}

export const MATERIALS = ['wood', 'stone', 'planks'] as const;
export const TREE_REGROW_SECONDS = 10 * 60;
export const TREE_WOOD = 4;
export const ROCK_STONE = 3;
export const OUTCROP_STONE = 8;

const WOOD_BATCH: ProduceDef = { count: 0, name: 'Wood', one: 'Log', emoji: '🪵', seconds: 60, food: 0, good: 'wood', goods: 4, price: 3, xp: 2 };
const STONE_BATCH: ProduceDef = { count: 0, name: 'Stone', one: 'Stone', emoji: '🪨', seconds: 90, food: 0, good: 'stone', goods: 3, price: 8, xp: 2 };
const PLANK_BATCH: ProduceDef = {
  count: 0, name: 'Planks', one: 'Plank', emoji: '🪚', seconds: 90, food: 0, good: 'planks', goods: 2, price: 10, xp: 5,
  input: { good: 'wood', count: 4 },
};

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  // The town hall is improved once for each settlement era (see ERAS): each
  // tier gives more work, comfort and storage, and is raised only once the
  // village meets the next era's needs.
  townhall: {
    kind: 'townhall', name: 'Town Hall', emoji: '🏛️', w: 3, h: 3, cost: 0, level: 99,
    category: null, xp: 0, jobs: 4, beauty: 3, beautyRadius: 7, removable: false, upgradeTo: 'townhall_2',
    desc: 'The heart of your hamlet. Gives work to 4 villagers.',
  },
  townhall_2: {
    kind: 'townhall_2', name: 'Clock Hall', emoji: '🏛️', w: 3, h: 3, cost: 700, level: 4,
    category: null, xp: 60, jobs: 6, beauty: 5, beautyRadius: 9, storage: 100, goodsStorage: 20, removable: false,
    upgradeTo: 'townhall_3',
    desc: 'The town hall with a clock tower over the door: the hall of a village. Work for 6 villagers.',
  },
  townhall_3: {
    kind: 'townhall_3', name: 'Grand Hall', emoji: '🏛️', w: 3, h: 3, cost: 2700, level: 6,
    category: null, xp: 150, jobs: 8, beauty: 7, beautyRadius: 11, storage: 250, goodsStorage: 50, removable: false,
    upgradeTo: 'townhall_4',
    desc: 'A copper roof, a balcony and a gilded lantern: the hall of a town. Work for 8 villagers.',
  },
  townhall_4: {
    kind: 'townhall_4', name: 'Guildhall', emoji: '🏛️', w: 3, h: 3, cost: 7700, level: 8,
    category: null, xp: 250, jobs: 10, beauty: 9, beautyRadius: 13, storage: 500, goodsStorage: 100, removable: false,
    upgradeTo: 'townhall_5', stone: 30,
    desc: 'Brick and hill stone, with a weighing room for the merchants: the hall of a market town. Work for 10.',
  },
  townhall_5: {
    kind: 'townhall_5', name: 'City Hall', emoji: '🏛️', w: 3, h: 3, cost: 17700, level: 10,
    category: null, xp: 400, jobs: 12, beauty: 11, beautyRadius: 15, storage: 900, goodsStorage: 180, removable: false,
    stone: 60,
    desc: 'A dome over a colonnade and a bell heard across the map: the hall of a city. Work for 12.',
  },
  cottage: {
    kind: 'cottage', name: 'Cottage', emoji: '🏡', w: 2, h: 2, cost: 120, level: 1,
    category: 'homes', xp: 10, housing: 4, upgradeTo: 'cottage_2',
    desc: 'Home for 4 villagers. They move in when the home is a happy one.',
  },
  cottage_2: {
    kind: 'cottage_2', name: 'Timber House', emoji: '🏠', w: 2, h: 2, cost: 240, level: 3,
    category: null, xp: 20, housing: 6, upgradeTo: 'cottage_3',
    desc: 'A cottage with a second storey. Home for 6 villagers.',
  },
  cottage_3: {
    kind: 'cottage_3', name: 'Grand House', emoji: '🏘️', w: 2, h: 2, cost: 480, level: 6,
    category: null, xp: 40, housing: 9, era: 1,
    desc: 'The finest home in the valley. Home for 9 villagers.',
  },
  field: {
    kind: 'field', name: 'Field', emoji: '🟫', w: 2, h: 2, cost: 30, level: 1,
    category: 'farm', xp: 3, jobs: 1, paint: true,
    desc: 'Plant crops here and harvest them for food and goods to trade.',
  },
  barn: {
    kind: 'barn', name: 'Barn', emoji: '🛖', w: 2, h: 2, cost: 300, level: 3,
    category: 'storage', xp: 25, jobs: 2, storage: 250, goodsStorage: 60, upgradeTo: 'barn_2',
    desc: 'Stores 250 more food and 60 more of each good, and gives work to 2 villagers.',
  },
  barn_2: {
    kind: 'barn_2', name: 'Big Barn', emoji: '🛖', w: 2, h: 2, cost: 750, level: 5, planks: 4,
    category: null, xp: 40, jobs: 3, storage: 550, goodsStorage: 140, era: 1, upgradeTo: 'barn_3',
    desc: 'A raised hay loft. Stores 550 food and 140 of each good, and gives work to 3 villagers.',
  },
  barn_3: {
    kind: 'barn_3', name: 'Loft Barn', emoji: '🛖', model: 'barn_2', w: 2, h: 2, cost: 1700, level: 6, planks: 8, stone: 12,
    category: null, xp: 70, jobs: 5, storage: 1100, goodsStorage: 280, era: 2, upgradeTo: 'barn_4',
    desc: 'A second loft keeps grain dry and leaves more room for building supplies.',
  },
  barn_4: {
    kind: 'barn_4', name: 'Granary', emoji: '🛖', model: 'barn_2', w: 2, h: 2, cost: 3500, level: 8, planks: 14, stone: 24,
    category: null, xp: 110, jobs: 8, storage: 1750, goodsStorage: 450, era: 3, upgradeTo: 'barn_5',
    desc: 'Stone-lined bins hold the harvest. Racks above keep timber and trade goods safe.',
  },
  barn_5: {
    kind: 'barn_5', name: 'City Granary', emoji: '🛖', model: 'barn_2', w: 2, h: 2, cost: 6900, level: 10, planks: 24, stone: 40,
    category: null, xp: 180, jobs: 12, storage: 2750, goodsStorage: 700, era: 4,
    desc: 'Hoists bring full carts of provisions up to the top floor.',
  },
  windmill: {
    kind: 'windmill', name: 'Windmill', emoji: '🌬️', w: 2, h: 2, cost: 500, level: 4,
    category: 'farm', xp: 40, jobs: 3, harvestBonus: 0.25,
    desc: 'Every harvest gives 25% more food (two windmills give 50%, the most). Work for 3 villagers.',
  },
  coop: {
    kind: 'coop', name: 'Chicken Coop', emoji: '🐔', w: 2, h: 2, cost: 160, level: 2,
    category: 'animals', xp: 18, jobs: 2,
    upgradeTo: 'coop_2',
    produce: { animal: 'chicken', count: 3, name: 'Eggs', one: 'Egg', emoji: '🥚', seconds: 90, food: 14, good: 'eggs', goods: 3, price: 4, xp: 4 },
    desc: 'A few hens who lay eggs. Tap the coop when they are ready.',
  },
  coop_2: {
    kind: 'coop_2', name: 'Hen House', emoji: '🐔', w: 2, h: 2, cost: 420, level: 4,
    category: null, xp: 25, jobs: 3,
    produce: { animal: 'chicken', count: 5, name: 'Eggs', one: 'Egg', emoji: '🥚', seconds: 90, food: 24, good: 'eggs', goods: 5, price: 4, xp: 6 },
    desc: 'A laying wing for more hens. Bigger batches of eggs.',
  },
  sheep_pen: {
    kind: 'sheep_pen', name: 'Sheep Pen', emoji: '🐑', w: 3, h: 3, cost: 360, level: 4,
    category: 'animals', xp: 35, jobs: 3,
    produce: { animal: 'sheep', count: 3, name: 'Wool', one: 'Wool', emoji: '🧶', seconds: 300, food: 0, good: 'wool', goods: 3, price: 28, xp: 12 },
    desc: 'Sheep whose wool fetches a good price.',
  },
  cow_pen: {
    kind: 'cow_pen', name: 'Cow Pen', emoji: '🐄', w: 3, h: 3, cost: 550, level: 6,
    category: 'animals', xp: 55, jobs: 4,
    produce: { animal: 'cow', count: 2, name: 'Milk', one: 'Milk', emoji: '🥛', seconds: 240, food: 60, good: 'milk', goods: 3, price: 15, xp: 14 },
    desc: 'Cows give milk: plenty of food and some to trade.',
  },
  well: {
    kind: 'well', name: 'Well', emoji: '💧', w: 1, h: 1, cost: 80, level: 1,
    category: 'homes', xp: 8, waterRadius: 6, upgradeTo: 'well_2',
    desc: 'Fresh water for every home within 6 tiles.',
  },
  well_2: {
    kind: 'well_2', name: 'Well House', emoji: '💧', w: 1, h: 1, cost: 260, level: 4,
    category: null, xp: 15, waterRadius: 9,
    desc: 'A stone well-house with a roof. Fresh water for every home within 9 tiles.',
  },
  road: {
    kind: 'road', name: 'Path', emoji: '🟨', w: 1, h: 1, cost: 4, level: 1,
    category: 'paths', xp: 0, paint: true, walkable: true, flat: true, doorstep: 1,
    desc: 'Villagers walk faster on paths, and a home with a path to its door is a little cosier.',
  },
  market: {
    kind: 'market', name: 'Market', emoji: '🛒', w: 2, h: 2, cost: 250, level: 2,
    category: 'services', xp: 20, jobs: 3, marketRadius: 8,
    upgradeTo: 'market_2',
    desc: 'Shopping for homes within 8 tiles. Work for 3 villagers.',
  },
  market_2: {
    kind: 'market_2', name: 'Covered Market', emoji: '🛒', w: 2, h: 2, cost: 850, level: 5,
    category: null, xp: 40, jobs: 5, marketRadius: 11, era: 1,
    desc: 'Stalls under one big roof. Shopping for homes within 11 tiles, and work for 5 villagers.',
  },
  tavern: {
    kind: 'tavern', name: 'Tavern', emoji: '🍺', w: 2, h: 2, cost: 600, level: 5,
    category: 'services', xp: 45, jobs: 3, beauty: 6, beautyRadius: 8,
    upgradeTo: 'tavern_2',
    desc: 'A cheerful evening spot. Big comfort boost within 8 tiles.',
  },
  tavern_2: {
    kind: 'tavern_2', name: 'Inn', emoji: '🍺', w: 2, h: 2, cost: 1500, level: 7,
    category: null, xp: 60, jobs: 4, beauty: 8, beautyRadius: 10, stone: 12, era: 2,
    desc: 'Rooms upstairs and tables outside. Comfort for homes within 10 tiles.',
  },
  tree_oak: {
    kind: 'tree_oak', name: 'Oak Tree', emoji: '🌳', w: 1, h: 1, cost: 15, level: 1,
    category: 'decor', xp: 1, beauty: 1, beautyRadius: 3, paint: true,
    desc: 'A little shade makes nearby homes nicer.',
  },
  bush: {
    kind: 'bush', name: 'Flowering Bush', emoji: '🌸', w: 1, h: 1, cost: 12, level: 1,
    category: 'decor', xp: 1, beauty: 1, beautyRadius: 2, paint: true,
    desc: 'Small and cheap. Brightens the homes right beside it.',
  },
  tree_birch: {
    kind: 'tree_birch', name: 'Birch Tree', emoji: '🌳', w: 1, h: 1, cost: 15, level: 2,
    category: 'decor', xp: 1, beauty: 1, beautyRadius: 3, paint: true, pathBeauty: 1,
    desc: 'Slim and pale, and twice as pretty beside a path.',
  },
  bench: {
    kind: 'bench', name: 'Bench', emoji: '🪑', w: 1, h: 1, cost: 30, level: 2,
    category: 'decor', xp: 2, beauty: 2, beautyRadius: 3,
    desc: 'Somewhere to sit. Villagers like to stop here.',
  },
  scarecrow: {
    kind: 'scarecrow', name: 'Scarecrow', emoji: '🧑‍🌾', w: 1, h: 1, cost: 30, level: 2,
    category: 'decor', xp: 2, beauty: 2, beautyRadius: 3,
    desc: 'A friendly face among the fields.',
  },
  hedge: {
    kind: 'hedge', name: 'Hedge', emoji: '🌿', w: 1, h: 1, cost: 10, level: 3,
    category: 'decor', xp: 1, beauty: 1, beautyRadius: 2, paint: true,
    desc: 'Drag to grow a tidy green wall.',
  },
  haystack: {
    kind: 'haystack', name: 'Haystack', emoji: '🌾', w: 1, h: 1, cost: 15, level: 3,
    category: 'animals', xp: 1, beauty: 1, beautyRadius: 3, penGoods: 1,
    desc: 'Golden bales of fodder: animal pens within 3 tiles give one more of their goods a batch.',
  },
  lamp: {
    kind: 'lamp', name: 'Lamp Post', emoji: '💡', w: 1, h: 1, cost: 45, level: 3,
    category: 'paths', xp: 2, beauty: 2, beautyRadius: 4, light: 2,
    desc: 'A warm light that reaches a little further than flowers do, and cheers homes more after dark.',
  },
  tree_apple: {
    kind: 'tree_apple', name: 'Apple Tree', emoji: '🍎', w: 1, h: 1, cost: 45, level: 4,
    category: 'decor', xp: 2, beauty: 3, beautyRadius: 3, paint: true,
    desc: 'Heavy with red apples.',
  },
  statue: {
    kind: 'statue', name: 'Statue', emoji: '🗿', w: 1, h: 1, cost: 320, level: 7,
    category: 'decor', xp: 35, beauty: 7, beautyRadius: 7, era: 4,
    desc: 'The founders in bronze, raised when the village becomes a city. The biggest comfort boost there is.',
  },
  flowerbed: {
    kind: 'flowerbed', name: 'Flower Bed', emoji: '🌷', w: 1, h: 1, cost: 30, level: 2,
    category: 'decor', xp: 2, beauty: 2, beautyRadius: 3, paint: true,
    desc: 'Bright flowers. Good comfort for the price.',
  },
  tree_pine: {
    kind: 'tree_pine', name: 'Pine Tree', emoji: '🌲', w: 1, h: 1, cost: 15, level: 3,
    category: 'decor', xp: 1, beauty: 1, beautyRadius: 3, paint: true, shelter: 2,
    desc: 'Evergreen and tidy. Homes sheltered by pines stay cosy when it rains.',
  },
  garden: {
    kind: 'garden', name: 'Garden', emoji: '🪴', w: 2, h: 2, cost: 200, level: 4,
    category: 'decor', xp: 18, beauty: 6, beautyRadius: 5,
    desc: 'A small park. Strong comfort boost within 5 tiles.',
  },
  fountain: {
    kind: 'fountain', name: 'Fountain', emoji: '⛲', w: 1, h: 1, cost: 240, level: 5,
    category: 'decor', xp: 30, beauty: 6, beautyRadius: 6,
    desc: 'The pride of the village square.',
  },
  workshop: {
    kind: 'workshop', name: 'Workshop', emoji: '🔨', w: 2, h: 2, cost: 360, level: 3, wood: 4, stone: 2, buildSeconds: 60,
    category: 'crafts', xp: 45, jobs: 4, upgradeTo: 'workshop_2',
    desc: 'Benches, tools and sawdust. Work for 4 villagers.',
  },
  workshop_2: {
    kind: 'workshop_2', name: 'Joinery', emoji: '🔨', w: 2, h: 2, cost: 900, level: 6, planks: 6,
    category: null, xp: 60, jobs: 7, era: 1, upgradeTo: 'workshop_3',
    desc: 'A dormer loft over the benches. Work for 7 villagers.',
  },
  workshop_3: {
    kind: 'workshop_3', name: 'Master Joinery', emoji: '🔨', model: 'workshop_2', w: 2, h: 2, cost: 2200, level: 8, planks: 12, stone: 8,
    category: null, xp: 100, jobs: 14, era: 3,
    desc: 'Master carpenters and their apprentices share a new floor of workbenches.',
  },
  bakery: {
    kind: 'bakery', name: 'Bakery', emoji: '🥖', w: 2, h: 2, cost: 480, level: 4, wood: 4, stone: 4, buildSeconds: 90,
    category: 'crafts', xp: 50, jobs: 6, upgradeTo: 'bakery_2',
    desc: 'Warm bread every morning. Work for 6 villagers.',
  },
  bakery_2: {
    kind: 'bakery_2', name: 'Bakehouse', emoji: '🥖', w: 2, h: 2, cost: 1150, level: 7, planks: 4,
    category: null, xp: 70, jobs: 9, era: 2,
    desc: 'An upper floor and a second oven. Work for 9 villagers.',
  },
  school: {
    kind: 'school', name: 'School', emoji: '🏫', w: 3, h: 3, cost: 900, level: 6,
    category: 'services', xp: 90, jobs: 6, beauty: 6, beautyRadius: 9, era: 1,
    desc: 'Lessons and a bell. Work for 6 villagers, and homes within 9 tiles are proud of it.',
  },
  bandstand: {
    kind: 'bandstand', name: 'Bandstand', emoji: '🎺', w: 2, h: 2, cost: 550, level: 5,
    category: 'decor', xp: 80, beauty: 8, beautyRadius: 8, era: 1,
    desc: 'Music on summer evenings. A big comfort boost within 8 tiles.',
  },
  chapel: {
    kind: 'chapel', name: 'Chapel', emoji: '⛪', w: 2, h: 3, cost: 800, level: 6,
    category: 'decor', xp: 110, beauty: 9, beautyRadius: 9, era: 1,
    desc: 'A quiet place with a bell tower. Comfort for homes within 9 tiles.',
  },
  clock_tower: {
    kind: 'clock_tower', name: 'Clock Tower', emoji: '🕰️', w: 2, h: 2, cost: 1000, level: 7, planks: 6, stone: 8, buildSeconds: 180,
    category: 'services', xp: 140, beauty: 10, beautyRadius: 12, era: 2,
    desc: 'Seen from every corner of the valley. Comfort for homes within 12 tiles.',
  },
  fence: {
    kind: 'fence', name: 'Fence', emoji: '🪵', w: 1, h: 1, cost: 10, level: 2,
    category: 'paths', xp: 1, beauty: 1, beautyRadius: 2, paint: true,
    desc: 'Drag to run a wooden fence along a field or a path.',
  },
  stone_wall: {
    kind: 'stone_wall', name: 'Stone Wall', emoji: '🧱', w: 1, h: 1, cost: 20, level: 4,
    category: 'paths', xp: 1, beauty: 2, beautyRadius: 2, paint: true,
    desc: 'Drag to build a low wall of old stones.',
  },
  well_bucket: {
    kind: 'well_bucket', name: 'Water Bucket', emoji: '🪣', w: 1, h: 1, cost: 10, level: 2,
    category: 'decor', xp: 1, beauty: 1, beautyRadius: 2,
    desc: 'A full bucket left by the path.',
  },
  cart: {
    kind: 'cart', name: 'Hand Cart', emoji: '🛞', w: 1, h: 1, cost: 30, level: 3,
    category: 'decor', xp: 2, beauty: 2, beautyRadius: 3,
    desc: 'A little wooden cart, waiting for the next load.',
  },
  pumpkin_patch_decor: {
    kind: 'pumpkin_patch_decor', name: 'Pumpkin Pile', emoji: '🎃', w: 1, h: 1, cost: 25, level: 5,
    category: 'decor', xp: 2, beauty: 2, beautyRadius: 3,
    desc: 'Pumpkins piled on a crate. Cheerful in autumn and all year.',
  },
  barrel_stack: {
    kind: 'barrel_stack', name: 'Barrels', emoji: '🛢️', w: 1, h: 1, cost: 20, level: 2,
    category: 'storage', xp: 1, beauty: 1, beautyRadius: 2, storage: 25,
    desc: 'A few barrels stacked by a door. They keep 25 more food.',
  },
  crate_stack: {
    kind: 'crate_stack', name: 'Crates', emoji: '📦', w: 1, h: 1, cost: 20, level: 2,
    category: 'storage', xp: 1, beauty: 1, beautyRadius: 2, goodsStorage: 5,
    desc: 'Wooden crates, packed and waiting. They hold 5 more of each good.',
  },
  lantern_post: {
    kind: 'lantern_post', name: 'Lantern Post', emoji: '🏮', w: 1, h: 1, cost: 35, level: 3,
    category: 'paths', xp: 2, beauty: 2, beautyRadius: 3, light: 3,
    desc: 'A lantern on a short post to light the way home: much cosier after dark.',
  },
  flower_arch: {
    kind: 'flower_arch', name: 'Flower Arch', emoji: '💐', w: 1, h: 1, cost: 60, level: 4,
    category: 'paths', xp: 3, beauty: 3, beautyRadius: 3, walkable: true, doorstep: 2,
    desc: 'An arch of climbing roses to walk through. Over the way to a door, it makes that home cosier still.',
  },
  bridge: {
    kind: 'bridge', name: 'Footbridge', emoji: '🌉', w: 1, h: 3, cost: 120, level: 4,
    category: 'water', xp: 10, beauty: 2, beautyRadius: 3, walkable: true, onWater: 'bridge', fishing: true,
    desc: 'An arched bridge across the pond. Each end must reach the shore or a jetty.',
  },
  jetty: {
    kind: 'jetty', name: 'Jetty', emoji: '🛶', w: 1, h: 3, cost: 60, level: 3,
    category: 'water', xp: 5, beauty: 2, beautyRadius: 3, walkable: true, onWater: 'jetty', fishing: true,
    leisure: 'swim', leisureRadius: 8,
    desc: 'Planks out over the water: fish from the end, and villagers nearby swim off it on warm clear days.',
  },
  // Garden pieces and festival decorations (art round nine). Each has its own
  // place among the others: none gives as much comfort for its price, as far
  // and as densely as an older one, so none makes another pointless.
  picnic_blanket: {
    kind: 'picnic_blanket', name: 'Picnic Blanket', emoji: '🧺', w: 1, h: 1, cost: 25, level: 2,
    category: 'decor', xp: 2, beauty: 2, beautyRadius: 2,
    desc: 'A checked blanket and a basket on the grass.',
  },
  rose_bush: {
    kind: 'rose_bush', name: 'Rose Bush', emoji: '🌹', w: 1, h: 1, cost: 28, level: 4,
    category: 'decor', xp: 2, beauty: 2, beautyRadius: 3, paint: true,
    desc: 'A round bush full of roses. Drag to plant a row.',
  },
  bird_bath: {
    kind: 'bird_bath', name: 'Bird Bath', emoji: '🐦', w: 1, h: 1, cost: 40, level: 4,
    category: 'decor', xp: 3, beauty: 2, beautyRadius: 4,
    desc: 'A stone basin where the sparrows splash.',
  },
  bunting: {
    kind: 'bunting', name: 'Bunting', emoji: '🎏', w: 1, h: 1, cost: 12, level: 4,
    category: 'decor', xp: 1, beauty: 1, beautyRadius: 3, paint: true,
    desc: 'Drag to string flags from post to post. The rows join at the corners.',
  },
  topiary: {
    kind: 'topiary', name: 'Topiary', emoji: '🌲', w: 1, h: 1, cost: 60, level: 5,
    category: 'decor', xp: 4, beauty: 3, beautyRadius: 4,
    desc: 'A yew clipped into neat round tiers.',
  },
  sundial: {
    kind: 'sundial', name: 'Sundial', emoji: '🕛', w: 1, h: 1, cost: 70, level: 5,
    category: 'decor', xp: 5, beauty: 3, beautyRadius: 5,
    desc: 'Tells the time when the sun is out. Comfort reaches 5 tiles.',
  },
  lantern_string: {
    kind: 'lantern_string', name: 'Lantern String', emoji: '🏮', w: 1, h: 1, cost: 30, level: 5,
    category: 'paths', xp: 2, beauty: 2, beautyRadius: 4, paint: true, light: 1,
    desc: 'Drag to hang paper lanterns from post to post. They glow after dark.',
  },
  pie_stall: {
    kind: 'pie_stall', name: 'Pie Stall', emoji: '🥧', w: 1, h: 1, cost: 90, level: 5,
    category: 'decor', xp: 6, beauty: 4, beautyRadius: 4,
    desc: 'Warm pies under a striped awning.',
  },
  maypole: {
    kind: 'maypole', name: 'Maypole', emoji: '🎀', w: 1, h: 1, cost: 150, level: 6,
    category: 'decor', xp: 15, beauty: 5, beautyRadius: 6,
    desc: 'Ribbons to dance around. Comfort for homes within 6 tiles.',
  },
  festival_tent: {
    kind: 'festival_tent', name: 'Festival Tent', emoji: '🎪', w: 2, h: 2, cost: 400, level: 6,
    category: 'decor', xp: 45, beauty: 7, beautyRadius: 7, era: 3,
    desc: 'A striped tent for the summer fair. Comfort for homes within 7 tiles.',
  },
  rock: {
    kind: 'rock', name: 'Rocks', emoji: '🪨', w: 1, h: 1, cost: 10, level: 99,
    category: null, xp: 0,
    desc: 'Old boulders. Clear them to make room.',
  },
  // The outer regions. Each workplace makes a good of its own, collected like
  // a pen's batch; each is built only in its region (see `region`, `beside`).
  berry_bush: {
    kind: 'berry_bush', name: 'Berry Bush', emoji: '🫐', w: 1, h: 1, cost: 40, level: 3,
    category: 'wilds', xp: 2, region: 'forest', paint: true,
    produce: { count: 0, name: 'Berries', one: 'Berry', emoji: '🫐', seconds: 150, food: 8, good: 'berries', goods: 2, price: 5, xp: 2 },
    desc: 'Brambles heavy with berries. They grow wild in the forest too: buy the land and pick them.',
  },
  forager_hut: {
    kind: 'forager_hut', name: "Forager's Hut", emoji: '🍄', w: 2, h: 2, cost: 260, level: 3,
    category: 'wilds', xp: 25, jobs: 2, region: 'forest',
    produce: { count: 0, name: 'Mushrooms', one: 'Mushroom', emoji: '🍄', seconds: 180, food: 24, good: 'mushrooms', goods: 3, price: 7, xp: 6 },
    desc: 'Foragers bring baskets of mushrooms out of the forest. Work for 2.',
  },
  beehive: {
    kind: 'beehive', name: 'Beehive', emoji: '🍯', w: 1, h: 1, cost: 150, level: 5,
    category: 'animals', xp: 10, region: 'forest',
    produce: { count: 0, name: 'Honey', one: 'Honey', emoji: '🍯', seconds: 360, food: 0, good: 'honey', goods: 2, price: 22, xp: 6 },
    desc: 'Bees among the forest flowers. Honey fetches a fine price.',
  },
  fishing_dock: {
    kind: 'fishing_dock', name: 'Fishing Dock', emoji: '🐟', w: 2, h: 2, cost: 420, level: 4,
    category: 'water', xp: 35, jobs: 3, region: 'river', harbour: true, beside: 'water', fishing: true,
    produce: { count: 0, name: 'Fish', one: 'Fish', emoji: '🐟', seconds: 240, food: 40, good: 'fish', goods: 3, price: 11, xp: 10 },
    desc: 'Nets and a landing stage on the river bank: plenty of food, fish to trade, and new kinds for the fish book. Work for 3.',
  },
  quarry: {
    kind: 'quarry', name: 'Quarry', emoji: '⛏️', w: 2, h: 2, cost: 650, level: 5,
    category: 'wilds', xp: 50, jobs: 4, region: 'hills',
    produce: { count: 0, name: 'Stone', one: 'Stone', emoji: '🪨', seconds: 120, food: 0, good: 'stone', goods: 6, price: 8, xp: 10 },
    desc: 'Cut stone from the hills. The Inn, the Grand Hall and the mine are built with it. Work for 4.',
  },
  mine: {
    kind: 'mine', name: 'Mine', emoji: '💎', w: 2, h: 2, cost: 2200, level: 8,
    category: 'wilds', xp: 120, jobs: 6, region: 'hills', stone: 30, era: 3,
    produce: { count: 0, name: 'Gems', one: 'Gem', emoji: '💎', seconds: 600, food: 0, good: 'gems', goods: 2, price: 70, xp: 30 },
    desc: 'A shaft deep into the hills, shored up with quarry stone. Gems are worth a fortune. Work for 6.',
  },
  caravan_stop: {
    kind: 'caravan_stop', name: 'Caravan Stop', emoji: '🐫', w: 2, h: 2, cost: 900, level: 6,
    category: 'services', xp: 80, jobs: 3, region: 'road', beside: 'road',
    desc: 'A yard by the western road. Caravans from the next town stop here with big orders. Work for 3.',
  },
  // Life on the water. The ponds' trades open with the village (as the river
  // does); the boathouse and the water mill, bigger works, with the town.
  fish_pond: {
    kind: 'fish_pond', name: 'Fish Pond', emoji: '🎏', w: 2, h: 2, cost: 280, level: 4,
    category: 'animals', xp: 25, jobs: 1, era: 1,
    produce: { count: 0, name: 'Fish', one: 'Fish', emoji: '🐟', seconds: 300, food: 22, good: 'fish', goods: 2, price: 11, xp: 6 },
    desc: 'A dug pond stocked with carp. Net a few fish whenever they have grown.',
  },
  duck_house: {
    kind: 'duck_house', name: 'Duck House', emoji: '🦆', w: 1, h: 1, cost: 140, level: 3,
    category: 'animals', xp: 14, beside: 'water', era: 1,
    produce: { count: 0, name: 'Duck eggs', one: 'Duck egg', emoji: '🪺', seconds: 150, food: 10, good: 'duck_eggs', goods: 3, price: 5, xp: 4 },
    desc: 'A little house on the bank for the ducks. They leave big blue eggs in the straw.',
  },
  basket_weaver: {
    kind: 'basket_weaver', name: "Weaver's Hut", emoji: '🧺', w: 2, h: 2, cost: 320, level: 4,
    category: 'crafts', xp: 30, jobs: 2, beside: 'water', era: 1,
    produce: { count: 0, name: 'Baskets', one: 'Basket', emoji: '🧺', seconds: 270, food: 0, good: 'baskets', goods: 2, price: 17, xp: 7 },
    desc: 'Reeds and lily stems cut from the shallows, woven into baskets and mats. Must stand by water. Work for 2.',
  },
  boathouse: {
    kind: 'boathouse', name: 'Boathouse', emoji: '🚣', w: 2, h: 2, cost: 450, level: 5,
    category: 'water', xp: 40, jobs: 2, beauty: 6, beautyRadius: 7, beside: 'water', fishing: true,
    leisure: 'boat', leisureRadius: 10, era: 2,
    desc: 'Rowing boats for fair days: homes within 10 tiles are happier when the boats are out. Fish from its slip. Must stand by water.',
  },
  water_mill: {
    kind: 'water_mill', name: 'Water Mill', emoji: '🎡', w: 2, h: 2, cost: 700, level: 5,
    category: 'crafts', xp: 60, jobs: 3, region: 'river', beside: 'water', era: 2,
    produce: {
      count: 0, name: 'Flour', one: 'Flour', emoji: '🫓', seconds: 200, food: 0, good: 'flour', goods: 3, price: 16, xp: 8,
      input: { good: 'wheat', count: 8 },
    },
    desc: 'The river turns its wheel to grind wheat into flour, which fetches far more. Each batch takes 8 wheat. Work for 3.',
  },
  canal: {
    kind: 'canal', name: 'Canal', emoji: '⛏️', w: 1, h: 1, cost: 25, level: 3, era: 1,
    category: 'water', xp: 2, paint: true, flat: true,
    desc: 'Mark a route from water for villagers to dig. Fields within 2 tiles grow 35% faster.',
  },
  woodcutter_lodge: {
    kind: 'woodcutter_lodge', name: "Woodcutter's Lodge", emoji: '🪓', w: 2, h: 2, cost: 90, level: 3,
    category: 'crafts', xp: 8, jobs: 2,
    produce: WOOD_BATCH, upgradeTo: 'woodcutter_lodge_2',
    desc: 'Cuts logs from its own woodlot. You can also clear wild trees for wood. They grow back on open ground.',
  },
  woodcutter_lodge_2: {
    kind: 'woodcutter_lodge_2', name: 'Timber Lodge', emoji: '🪓', model: 'woodcutter_lodge', w: 2, h: 2, cost: 390, level: 4, wood: 8, stone: 4,
    category: null, xp: 25, jobs: 4, era: 1, produce: { ...WOOD_BATCH, goods: 8 }, upgradeTo: 'woodcutter_lodge_3',
    desc: 'A second crew brings in twice as many logs.',
  },
  woodcutter_lodge_3: {
    kind: 'woodcutter_lodge_3', name: 'Timber Guild', emoji: '🪓', model: 'woodcutter_lodge', w: 2, h: 2, cost: 1290, level: 8, planks: 8, stone: 12,
    category: null, xp: 65, jobs: 8, era: 3, produce: { ...WOOD_BATCH, goods: 16 },
    desc: 'Foresters and teamsters bring logs straight to the lodge.',
  },
  stonecutter_yard: {
    kind: 'stonecutter_yard', name: 'Stone Yard', emoji: '⛏️', w: 2, h: 2, cost: 100, level: 3,
    category: 'crafts', xp: 8, jobs: 2,
    produce: STONE_BATCH, upgradeTo: 'stonecutter_yard_2',
    desc: 'Cuts building stone here in the valley. Clearing wild rocks gives stone too.',
  },
  stonecutter_yard_2: {
    kind: 'stonecutter_yard_2', name: 'Masonry Yard', emoji: '⛏️', model: 'stonecutter_yard', w: 2, h: 2, cost: 400, level: 4, wood: 8, stone: 4,
    category: null, xp: 25, jobs: 4, era: 1, produce: { ...STONE_BATCH, goods: 6 }, upgradeTo: 'stonecutter_yard_3',
    desc: 'Another cutting bench doubles the supply of building stone.',
  },
  stonecutter_yard_3: {
    kind: 'stonecutter_yard_3', name: 'Masons’ Guild', emoji: '⛏️', model: 'stonecutter_yard', w: 2, h: 2, cost: 1300, level: 8, planks: 8, stone: 12,
    category: null, xp: 65, jobs: 8, era: 3, produce: { ...STONE_BATCH, goods: 12 },
    desc: 'Master masons cut and dress stone for the whole settlement.',
  },
  sawmill: {
    kind: 'sawmill', name: 'Sawmill', emoji: '🪚', w: 2, h: 2, cost: 250, level: 3, wood: 4, stone: 2, buildSeconds: 45,
    category: 'crafts', xp: 25, jobs: 3,
    produce: PLANK_BATCH, upgradeTo: 'sawmill_2',
    desc: 'Saws 4 wood into 2 planks for the Clock Tower and building upgrades.',
  },
  sawmill_2: {
    kind: 'sawmill_2', name: 'Twin Sawmill', emoji: '🪚', model: 'sawmill', w: 2, h: 2, cost: 750, level: 5, planks: 4, stone: 6,
    category: null, xp: 40, jobs: 5, era: 1, produce: { ...PLANK_BATCH, goods: 3 }, upgradeTo: 'sawmill_3',
    desc: 'A finer blade makes 3 planks from the same 4 logs.',
  },
  sawmill_3: {
    kind: 'sawmill_3', name: 'Precision Sawmill', emoji: '🪚', model: 'sawmill', w: 2, h: 2, cost: 1950, level: 8, planks: 10, stone: 16,
    category: null, xp: 80, jobs: 9, era: 3, produce: { ...PLANK_BATCH, goods: 4 },
    desc: 'Precision guides turn 4 logs into 4 planks with less waste.',
  },
  construction_site: {
    kind: 'construction_site', name: 'Construction Site', emoji: '🚧', w: 2, h: 2, cost: 0, level: 99,
    category: null, xp: 0, desc: 'The builders are at work.',
  },
  outcrop: {
    kind: 'outcrop', name: 'Outcrop', emoji: '⛰️', w: 2, h: 2, cost: 10, level: 99,
    category: null, xp: 0,
    desc: 'A crag of old hill stone. Clear it to make room.',
  },
};

/**
 * The kind each building was first built as: an improved building names the
 * kind at the foot of its `upgradeTo` chain (`townhall_3` → `townhall`,
 * `market_2` → `market`). Anything that looks for a kind by name (a goal, the
 * town hall, a villager's errand) looks through this, so every tier counts.
 */
export const BASE_KIND = ((): Record<BuildingKind, BuildingKind> => {
  const before = new Map<BuildingKind, BuildingKind>();
  for (const def of Object.values(BUILDINGS)) if (def.upgradeTo) before.set(def.upgradeTo, def.kind);
  const base = {} as Record<BuildingKind, BuildingKind>;
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    let first = kind;
    while (before.has(first)) first = before.get(first)!;
    base[kind] = first;
  }
  return base;
})();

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
  { id: 'paths', name: 'Paths', emoji: '🧱', what: 'paths, fences, walls and lamps' },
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

export type CropKind = 'wheat' | 'carrot' | 'potato' | 'corn' | 'strawberry' | 'cabbage' | 'pumpkin' | 'sunflower';

export interface CropDef {
  kind: CropKind;
  /** Plural, as in "Carrots growing". */
  name: string;
  /** One unit of the crop, as in "for each carrot". */
  one: string;
  emoji: string;
  /** Seconds from planting to ripe. */
  growTime: number;
  cost: number;
  food: number;
  /** Units of the crop that go into the storehouse per harvest. */
  goods: number;
  /** Base price of one unit, in coins. */
  price: number;
  xp: number;
  level: number;
}

export const CROPS: Record<CropKind, CropDef> = {
  wheat: { kind: 'wheat', name: 'Wheat', one: 'Wheat', emoji: '🌾', growTime: 30, cost: 4, food: 10, goods: 4, price: 2, xp: 2, level: 1 },
  carrot: { kind: 'carrot', name: 'Carrots', one: 'Carrot', emoji: '🥕', growTime: 90, cost: 8, food: 26, goods: 3, price: 6, xp: 5, level: 2 },
  corn: { kind: 'corn', name: 'Corn', one: 'Corn', emoji: '🌽', growTime: 300, cost: 15, food: 66, goods: 3, price: 14, xp: 12, level: 3 },
  pumpkin: { kind: 'pumpkin', name: 'Pumpkins', one: 'Pumpkin', emoji: '🎃', growTime: 1800, cost: 30, food: 180, goods: 5, price: 26, xp: 30, level: 5 },
  potato: { kind: 'potato', name: 'Potatoes', one: 'Potato', emoji: '🥔', growTime: 120, cost: 11, food: 32, goods: 4, price: 6, xp: 6, level: 2 },
  strawberry: { kind: 'strawberry', name: 'Strawberries', one: 'Strawberry', emoji: '🍓', growTime: 240, cost: 13, food: 55, goods: 3, price: 12, xp: 10, level: 3 },
  cabbage: { kind: 'cabbage', name: 'Cabbages', one: 'Cabbage', emoji: '🥬', growTime: 600, cost: 20, food: 110, goods: 4, price: 16, xp: 18, level: 4 },
  sunflower: { kind: 'sunflower', name: 'Sunflowers', one: 'Sunflower', emoji: '🌻', growTime: 1200, cost: 25, food: 70, goods: 5, price: 21, xp: 26, level: 6 },
};

/** Seed cards and the storehouse list, quickest crop first. */
export const CROP_ORDER: CropKind[] = ['wheat', 'carrot', 'potato', 'strawberry', 'corn', 'cabbage', 'sunflower', 'pumpkin'];

// ---- Goods and trading --------------------------------------------------------

/** Goods that pens of animals and the outer regions' workplaces make (see `ProduceDef.good`). */
export type ProduceGood =
  | 'eggs' | 'wool' | 'milk' | 'berries' | 'mushrooms' | 'honey' | 'fish' | 'stone' | 'gems'
  | 'duck_eggs' | 'baskets' | 'flour' | 'wood' | 'planks';
/** Everything the storehouse holds: every crop and every animal product. */
export type GoodKind = CropKind | ProduceGood;

export interface GoodDef {
  kind: GoodKind;
  /** Plural, as in "12 Carrots". */
  name: string;
  /** One unit, as in "for each carrot". */
  one: string;
  emoji: string;
  /** Base price of one unit: what the storehouse sells it for. */
  price: number;
  /** Units one harvest or one collection gives. */
  batch: number;
  /** A crop: the level it unlocks at. An animal product: the pen that makes it. */
  level: number;
  pen?: BuildingKind;
}

/** Every good, derived from `CROPS` and the pens' `produce`: crops first, then animal products. */
export const GOODS: GoodDef[] = [
  ...CROP_ORDER.map((kind): GoodDef => {
    const c = CROPS[kind];
    return { kind, name: c.name, one: c.one, emoji: c.emoji, price: c.price, batch: c.goods, level: c.level };
  }),
  // One entry per good: an improved pen (a hen house) makes the same eggs as the coop it was, and
  // a fish pond the same fish as a fishing dock.
  ...Object.values(BUILDINGS).filter((d, i, all) => d.produce && BASE_KIND[d.kind] === d.kind
    && all.findIndex((o) => o.produce?.good === d.produce!.good) === i).map((d): GoodDef => {
    const p = d.produce!;
    return { kind: p.good, name: p.name, one: p.one, emoji: p.emoji, price: p.price, batch: p.goods, level: d.level, pen: d.kind };
  }),
];
export const GOOD_INFO = Object.fromEntries(GOODS.map((g) => [g.kind, g])) as Record<GoodKind, GoodDef>;

/** Capacity per good before any barn. Each barn adds its `goodsStorage`. */
export const BASE_GOODS_STORAGE = 60;

/** Orders on the board at once, and one more from `ORDER_EXTRA_SLOT_LEVEL`. */
export const ORDER_SLOTS = 3;
export const ORDER_EXTRA_SLOT_LEVEL = 5;
/** What an order asks for is worth about this much at base prices: `BASE + PER_LEVEL × level`. */
export const ORDER_VALUE_BASE = 20;
export const ORDER_VALUE_PER_LEVEL = 24;
/** How far an order's worth strays either way from the above, as a fraction. */
export const ORDER_VALUE_SPREAD = 0.25;
/** An order pays between these multiples of the base value of what it asks for. */
export const ORDER_PREMIUM_MIN = 1.6;
export const ORDER_PREMIUM_MAX = 2.0;
/** Experience an order gives per coin of base value asked for. */
export const ORDER_XP_PER_VALUE = 0.08;
/** No order asks for more than this share of the storehouse. */
export const ORDER_MAX_SHARE = 0.6;
/** Seconds before an empty slot gets a new order: after one is filled, and after one is thrown away. */
export const ORDER_REFILL_SECONDS = 15;
export const ORDER_DISCARD_SECONDS = 120;
/**
 * Orders favour what the farm makes: the village remembers which goods it
 * produced in the last `RECENT_GOODS_SECONDS` of game time, and each kind an
 * order asks for comes from those with this chance, otherwise from any good
 * the player can make, so orders still nudge the player to try new crops.
 */
export const RECENT_GOODS_SECONDS = 3 * 3600;
export const ORDER_RECENT_SHARE = 0.75;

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
/** He buys one kind of good at this multiple of its base price… */
export const MERCHANT_BUY_PREMIUM = 2.5;
/** …up to about this many times an order's worth of it. */
export const MERCHANT_BUY_VALUE = 1.5;
/** He sells the goods missing from one order at this multiple of their base price… */
export const MERCHANT_SELL_PREMIUM = 1.5;
/** …but only for an order that is at least this far along (share of its base value already held). */
export const MERCHANT_SELL_MIN_HELD = 0.4;

/**
 * Caravans, while the village has a caravan stop: the first comes this long
 * after the stop is built, then one every MIN to MAX seconds, and each waits
 * at the stop for CARAVAN_STAY with one big order.
 */
export const CARAVAN_FIRST = 5 * 60;
export const CARAVAN_MIN_GAP = 45 * 60;
export const CARAVAN_MAX_GAP = 75 * 60;
export const CARAVAN_STAY = 3 * 3600;
/** A caravan's order is worth this many ordinary orders at base prices… */
export const CARAVAN_VALUE = 3;
/** …pays between these multiples of that value… */
export const CARAVAN_PREMIUM_MIN = 2.2;
export const CARAVAN_PREMIUM_MAX = 2.6;
/** …and this many times an ordinary order's experience per coin of value. */
export const CARAVAN_XP_SCALE = 1.5;
/** Each kind a caravan asks for is a good of the outer regions with this chance, when the village makes any. */
export const CARAVAN_REGION_SHARE = 0.7;
/** A caravan never asks for more than this share of the storehouse. */
export const CARAVAN_MAX_SHARE = 0.8;

/** XP needed to reach each level; index 0 is level 1. */
export const LEVEL_XP = [0, 40, 150, 450, 1100, 2400, 4500, 7500, 12000, 18000];
export const MAX_LEVEL = LEVEL_XP.length;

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

/** However many windmills there are, harvests never gain more than this fraction. */
export const MAX_HARVEST_BONUS = 0.5;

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
export const STAND_INS: Partial<Record<BuildingKind, readonly StandInPart[]>> = {};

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
   * the hall's own level, coins and stone: villagers, overall happiness (%),
   * and buildings it must have (any tier at or above the one named).
   */
  needs: { population: number; happiness: number; buildings: readonly BuildingKind[] };
  path: PathStyle;
  /** Outer regions whose land can be bought from this era on. */
  regions: readonly Exclude<Region, 'valley'>[];
  desc: string;
}

/**
 * The five settlement eras, in order. A village is in era 0 (a hamlet) until
 * it raises its town hall; each era raises the most villagers it can house,
 * gives more storage (through the hall), opens buildings (`BuildingDef.era`)
 * and outer regions, and changes how the village is built and paved.
 */
export const ERAS: readonly EraDef[] = [
  {
    name: 'Hamlet', emoji: '🛖', hall: 'townhall', population: 32,
    needs: { population: 0, happiness: 0, buildings: [] }, path: 'earth', regions: [],
    desc: 'A few thatched cottages and earth paths around the town hall.',
  },
  {
    name: 'Village', emoji: '🏡', hall: 'townhall_2', population: 80,
    needs: { population: 20, happiness: 65, buildings: ['market'] }, path: 'gravel', regions: ['forest', 'river'],
    desc: 'The forest and river open. Upgrade your house, barn, market and workshop. Build a school, keep ducks or raise fish.',
  },
  {
    name: 'Town', emoji: '🏘️', hall: 'townhall_3', population: 150,
    needs: { population: 55, happiness: 70, buildings: ['tavern', 'school'] }, path: 'cobbles', regions: ['hills'],
    desc: 'Stone houses and cobbled streets. Opens the hills, the clock tower, the Inn, the Bakehouse, the boathouse and the water mill.',
  },
  {
    name: 'Market Town', emoji: '🏬', hall: 'townhall_4', population: 180,
    needs: { population: 90, happiness: 75, buildings: ['market_2', 'quarry'] }, path: 'setts',
    regions: ['road'],
    desc: 'Brick houses and rails in the streets. Opens the western road and its caravans, the mine and the festival tent.',
  },
  {
    name: 'City', emoji: '🏙️', hall: 'townhall_5', population: 200,
    needs: { population: 150, happiness: 80, buildings: ['clock_tower', 'caravan_stop'] }, path: 'street',
    regions: [],
    desc: 'Smooth streets and room for 200 villagers. Opens the founders\' statue.',
  },
];

/** Old saves used this limit to decide which hall their population needed. */
export const LEGACY_MARKET_TOWN_CAP = 240;

/** Residents take turns on outings. Everyone still counts towards food, jobs and happiness. */
export const OUT_PER_HOME = 2;

// One allowance per family, from Hamlet through City. The usual unlock rules still apply.
type Allowance = readonly [number, number, number, number, number];
const single: Allowance = [1, 1, 1, 1, 1];
const pair: Allowance = [1, 1, 2, 2, 2];
const pens: Allowance = [1, 2, 2, 3, 3];
export const BUILD_LIMITS: Partial<Record<BuildingKind, Allowance>> = {
  cottage: [6, 10, 17, 20, 23],
  field: [6, 9, 13, 16, 20],
  well: [2, 3, 4, 4, 5],
  windmill: [1, 2, 2, 2, 2],
  barn: single, barrel_stack: pair, crate_stack: pair,
  coop: pens, sheep_pen: pens, cow_pen: pens, beehive: pens, duck_house: pens, fish_pond: pens,
  berry_bush: [2, 2, 3, 4, 4],
  bakery: pair, workshop: pair, basket_weaver: single, water_mill: single,
  sawmill: single, woodcutter_lodge: single, stonecutter_yard: single,
  forager_hut: single, quarry: pair, mine: single, fishing_dock: pair,
  market: [1, 2, 2, 3, 3], tavern: pair, school: pair,
  // A footbridge can span a wide pond between two opposing jetties.
  clock_tower: single, caravan_stop: single, jetty: [2, 2, 2, 2, 2], boathouse: single,
};

/** The era from which each outer region's land can be bought. */
export const REGION_ERA = ((): Record<Exclude<Region, 'valley'>, number> => {
  const out = {} as Record<Exclude<Region, 'valley'>, number>;
  ERAS.forEach((era, i) => { for (const region of era.regions) out[region] = i; });
  return out;
})();

/** Path colours (sRGB), a light and a dark that the surface plays between, for each path style. */
export const PATH_COLORS: Record<PathStyle, readonly [number, number]> = {
  earth: [0xe2cc97, 0xc9ad76],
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
/**
 * Game days in each season, while the game keeps its own clock: an hour of
 * play a season, a year in four. Following the phone's clock, the seasons
 * follow its calendar instead (spring from March, as north of the equator).
 */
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
  wheat: { best: ['summer'], slow: ['winter'] },
  carrot: { best: ['spring'], slow: [] },
  potato: { best: ['autumn', 'winter'], slow: [] },
  strawberry: { best: ['spring'], slow: ['autumn', 'winter'] },
  corn: { best: ['summer'], slow: ['winter'] },
  cabbage: { best: ['autumn', 'winter'], slow: ['summer'] },
  sunflower: { best: ['summer'], slow: ['winter'] },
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

/**
 * Boosts by the good made. Kept gentle: what the player cannot plan for (the
 * weather, the hour) moves things a little; the seasons, which they can, more.
 * The quarry, the mine, the weaver and the mill work the same in all weathers.
 */
export const PRODUCE_BOOSTS: Partial<Record<ProduceGood, readonly Boost[]>> = {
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
  honey: [
    { seasons: ['summer'], rate: 1.4, text: 'bees busy among the flowers' },
    { seasons: ['spring'], rate: 1.1, text: 'bees waking up' },
    { seasons: ['winter'], rate: 0, text: 'bees rest in the hive' },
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
  /** A rare fish: a bigger, brighter shadow, worth coins. */
  rare?: boolean;
  /** Given for each one caught: food, units of fish for the storehouse, coins and experience. */
  food: number;
  goods: number;
  coins: number;
  xp: number;
  /** One line for the fish book. */
  note: string;
}

export const FISH: Record<FishKind, FishDef> = {
  minnow: {
    kind: 'minnow', name: 'Minnow', emoji: '🐟', water: 'any', phases: null, weather: null, weight: 9,
    food: 3, goods: 1, coins: 0, xp: 1, note: 'Tiny and everywhere, at any hour.',
  },
  perch: {
    kind: 'perch', name: 'Striped Perch', emoji: '🐠', water: 'pond', phases: ['sunrise', 'day', 'golden'], weather: null, weight: 7,
    food: 6, goods: 1, coins: 0, xp: 2, note: 'Ponds, in daylight.',
  },
  carp: {
    kind: 'carp', name: 'Mud Carp', emoji: '🎏', water: 'pond', phases: null, weather: ['cloudy', 'mist', 'drizzle', 'rain'], weight: 7,
    food: 9, goods: 1, coins: 0, xp: 2, note: 'Ponds, under grey skies.',
  },
  trout: {
    kind: 'trout', name: 'Brook Trout', emoji: '🐟', water: 'river', phases: ['sunrise', 'day', 'golden'], weather: ['clear', 'cloudy'], weight: 7,
    food: 7, goods: 1, coins: 0, xp: 2, note: 'The river, on a fair day.',
  },
  pike: {
    kind: 'pike', name: 'Reed Pike', emoji: '🐟', water: 'river', phases: ['dawn', 'sunrise', 'golden', 'dusk'], weather: null, weight: 4,
    food: 12, goods: 2, coins: 0, xp: 4, note: 'The river, as the light comes and goes.',
  },
  catfish: {
    kind: 'catfish', name: 'Whiskered Catfish', emoji: '🐡', water: 'any', phases: ['dusk', 'night'], weather: null, weight: 6,
    food: 10, goods: 1, coins: 0, xp: 3, note: 'Anywhere, after dark.',
  },
  eel: {
    kind: 'eel', name: 'Silver Eel', emoji: '🐟', water: 'river', phases: null, weather: ['drizzle', 'rain', 'storm'], weight: 5,
    food: 8, goods: 1, coins: 0, xp: 3, note: 'The river, in the rain.',
  },
  sunscale: {
    kind: 'sunscale', name: 'Sunscale Koi', emoji: '🌟', water: 'pond', phases: ['golden'], weather: ['clear'], weight: 1.2, rare: true,
    food: 4, goods: 0, coins: 90, xp: 20, note: 'Rare. A clear golden hour on a pond.',
  },
  moonfin: {
    kind: 'moonfin', name: 'Moonfin', emoji: '🌙', water: 'any', phases: ['dusk', 'night'], weather: ['clear'], weight: 1, rare: true,
    food: 4, goods: 0, coins: 110, xp: 25, note: 'Rare. A clear dusk or a clear night.',
  },
  stormrunner: {
    kind: 'stormrunner', name: 'Stormrunner', emoji: '⚡', water: 'river', phases: null, weather: ['rain', 'storm'], weight: 1, rare: true,
    food: 6, goods: 0, coins: 130, xp: 30, note: 'Rare. Leaps up the river in heavy rain.',
  },
  mackerel: {
    kind: 'mackerel', name: 'Striped Mackerel', emoji: '🐟', water: 'sea', phases: ['sunrise', 'day', 'golden'], weather: null, weight: 8,
    food: 8, goods: 1, coins: 0, xp: 2, note: 'The sea, in daylight.',
  },
  cod: {
    kind: 'cod', name: 'Harbour Cod', emoji: '🐟', water: 'sea', phases: null, weather: ['cloudy', 'windy', 'mist', 'drizzle', 'rain', 'snow'], weight: 6,
    food: 12, goods: 2, coins: 0, xp: 3, note: 'The sea, under grey or windy skies.',
  },
  flounder: {
    kind: 'flounder', name: 'Sand Flounder', emoji: '🐡', water: 'sea', phases: ['dawn', 'dusk', 'night'], weather: null, weight: 5,
    food: 10, goods: 1, coins: 0, xp: 3, note: 'The sea, from dusk until dawn.',
  },
  lanternjaw: {
    kind: 'lanternjaw', name: 'Lanternjaw', emoji: '🏮', water: 'sea', phases: ['dawn', 'dusk', 'night'], weather: ['mist', 'storm', 'windy', 'snow'], weight: 1.2, rare: true,
    food: 6, goods: 0, coins: 140, xp: 30, note: 'Rare. A light in the sea on a wild night or in the mist.',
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

// ---- Perks: buildings that look after themselves (see src/sim/perks.ts) -----------

/**
 * The families of buildings that make something, each with its own perks:
 * fields; pens of animals and the ponds' stock; and the workplaces of the
 * wilds and the water. A perk is bought once for its whole family, so every
 * building of it, built before or after, has it; each building can then have
 * it switched off on its own.
 */
export type PerkFamily = 'fields' | 'pens' | 'works';

export const PERK_FAMILY_INFO: Record<PerkFamily, { name: string; emoji: string; desc: string }> = {
  fields: { name: 'Fields', emoji: '🌾', desc: 'Every field.' },
  pens: { name: 'Pens & ponds', emoji: '🐔', desc: 'Chicken coops, sheep and cow pens, duck houses and fish ponds.' },
  works: { name: 'Workplaces', emoji: '⛏️', desc: 'Berry bushes, foragers, beehives, fishing docks, the weaver, the quarry, the mine, the water mill, woodcutters, stone yards and sawmills.' },
};

/** The family of each kind that makes something, by the kind it was first built as (see BASE_KIND). */
export const PERK_FAMILY: Partial<Record<BuildingKind, PerkFamily>> = {
  field: 'fields',
  coop: 'pens', sheep_pen: 'pens', cow_pen: 'pens', duck_house: 'pens', fish_pond: 'pens',
  berry_bush: 'works', forager_hut: 'works', beehive: 'works', fishing_dock: 'works', basket_weaver: 'works',
  quarry: 'works', mine: 'works', water_mill: 'works',
  woodcutter_lodge: 'works', stonecutter_yard: 'works', sawmill: 'works',
};

export type PerkKind = 'replant' | 'harvest' | 'herd' | 'haul' | 'soil' | 'fodder' | 'tools' | 'cart';

/** What a perk does, which tells the rules how to apply it (see src/sim/perks.ts). */
export type PerkEffect =
  /** A field keeps the crop it was given and is sown again with it whenever it is empty. */
  | 'replant'
  /** What is ready is brought into the storehouse without a tap, a little late (AUTO_DELAY). */
  | 'auto'
  /** Crops grow, or batches come, this much faster (PERK_SPEED). */
  | 'speed'
  /** What automation brings in that the storehouse cannot hold is sold (CART_PRICE) instead of waiting. */
  | 'sell';

export interface PerkDef {
  kind: PerkKind;
  /** The bit a building's saved switches use for it. Never changed, never reused. */
  bit: number;
  name: string;
  emoji: string;
  desc: string;
  effect: PerkEffect;
  /** The families of buildings it works on. */
  families: readonly PerkFamily[];
  /** Settlement era (index into ERAS) the village must have reached to buy it. */
  era: number;
  cost: number;
  /** Stone it costs too, from the storehouse. */
  stone?: number;
}

/**
 * The perks, in the order the overview lists them: each family's automation
 * first (opening with the eras), the City's quicker work, then the market cart.
 * Prices are tuned with the balance bot.
 */
export const PERKS: Record<PerkKind, PerkDef> = {
  replant: {
    kind: 'replant', bit: 1, name: 'Seed drill', emoji: '🌱', effect: 'replant', families: ['fields'], era: 1, cost: 500,
    desc: 'Give a field a crop to keep: it is sown again with it as soon as it is empty, the seed paid from the purse.',
  },
  harvest: {
    kind: 'harvest', bit: 2, name: 'Harvest hands', emoji: '🧺', effect: 'auto', families: ['fields'], era: 2, cost: 2000,
    desc: 'Ripe crops are brought into the store without a tap, a little after they ripen.',
  },
  herd: {
    kind: 'herd', bit: 4, name: 'Herders', emoji: '🧑‍🌾', effect: 'auto', families: ['pens'], era: 2, cost: 1500,
    desc: 'Eggs, wool, milk and fish are collected from pens and ponds without a tap, a little after they are ready.',
  },
  haul: {
    kind: 'haul', bit: 8, name: 'Carters', emoji: '🛞', effect: 'auto', families: ['works'], era: 3, cost: 3000, stone: 20,
    desc: 'Workplaces send in what they make without a tap, a little after it is ready. The water mill starts again whenever there is wheat.',
  },
  soil: {
    kind: 'soil', bit: 16, name: 'Rich soil', emoji: '🪱', effect: 'speed', families: ['fields'], era: 4, cost: 5000,
    desc: 'Crops grow faster.',
  },
  fodder: {
    kind: 'fodder', bit: 32, name: 'Good fodder', emoji: '🌿', effect: 'speed', families: ['pens'], era: 4, cost: 4000,
    desc: 'Pens and ponds have their batches ready sooner.',
  },
  tools: {
    kind: 'tools', bit: 64, name: 'Better tools', emoji: '🛠️', effect: 'speed', families: ['works'], era: 4, cost: 5000, stone: 40,
    desc: 'Workplaces have their batches ready sooner.',
  },
  cart: {
    kind: 'cart', bit: 128, name: 'Market cart', emoji: '🛒', effect: 'sell', families: ['fields', 'pens', 'works'], era: 4, cost: 3000,
    desc: 'When a good runs out of space, the hands sell its surplus at a lower price.',
  },
};
export const PERK_ORDER: PerkKind[] = ['replant', 'harvest', 'herd', 'haul', 'soil', 'fodder', 'tools', 'cart'];

/**
 * Automation takes what is ready only once it has waited this share of its
 * time again (a crop of 10 minutes is brought in 2 minutes after it ripens),
 * so tapping still pays: about 83% of the output of a player who taps at once.
 */
export const AUTO_DELAY = 0.2;
/** Share of the experience a harvest or batch gives when automation brings it in. */
export const AUTO_XP = 0.2;
/**
 * Share of each good’s capacity automation leaves empty, for what the player brings
 * in by hand: the hands never crowd out a tap (a quarry's stone, an order's crop).
 */
export const AUTO_ROOM = 0.2;
/** How much faster a 'speed' perk makes crops grow or batches come (0.15 = 15% faster). */
export const PERK_SPEED = 0.15;
/** Share of a good's price the market cart gets for what the storehouse cannot hold. */
export const CART_PRICE = 0.6;
