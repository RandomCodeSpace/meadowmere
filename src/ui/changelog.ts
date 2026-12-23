// What's new, shown in the game after an update (newest first).
//
// Every pull request that changes something a player can see or feel adds a
// line here: to the top entry if it is still today's, otherwise a new entry at
// the top with a new id. Write for players, in a few plain words each.

export interface ChangeEntry {
  /** Unique and never reused; the game remembers the newest id a player has seen. */
  id: string;
  /** Shown as the heading, e.g. "20 December". */
  date: string;
  items: string[];
}

export const CHANGELOG: ChangeEntry[] = [
  {
    id: '2026-12-23k',
    date: '23 December',
    items: [
      'The ships by the coast talk to you now. A bubble over a ship shows what it wants, and each kind has its own name. They bring presents, rare fish and more.',
      'While you restore an old place, a ship may bring a crate of goods for it. The Old Lighthouse makes every ship give more, the Stone Circle every festival.',
      'A present is never lost: put it away, and it waits in Build, under Pretty.',
      'A new village starts with one wish at a time. Your first research brings wood for the barn.',
      'From the Green City on, people in a home you just improved may wish for a lamp, flowers, a tree or a seat beside it. They always give you a present.',
    ],
  },
  {
    id: '2026-12-23i',
    date: '23 December',
    items: [
      'The hand saves the coins for land when that is your goal, puts your first market where the homes can reach it, and keeps your village in view.',
      'Tap a pale crate to see why nothing can come yet, and Wood or Stone at the top to see what makes it.',
      'Bubbles and signs never lie on the words of your goal.',
    ],
  },
  {
    id: '2026-12-23h',
    date: '23 December',
    items: [
      'Three Great Works to build in the last three ages: the Tower of Light, the Wind Garden in the sea and the Sky Lift. Each rises in eight steps.',
      'Great Works and old places cost no coins now. Tap a crate to bring food, wood or stone from your stores, in as many trips as you like.',
      'Villagers walk over and hammer while the work goes on.',
      'A full store, a sign and the hand show you which place can take your goods.',
      'Improving a building costs a little less in most ages.',
      'The jetty comes earlier and costs half as much.',
    ],
  },
  {
    id: '2026-12-23g',
    date: '23 December',
    items: [
      'Meadowmere has a new face: an icon and a loading picture by the bay.',
      'The world has a sound of its own: waves by the sea, wind, rain, birds in the morning, crickets at night, the fire at a door, the murmur of your town, and the train.',
      'Always softer than your taps. For quiet, turn off World sounds in Settings.',
    ],
  },
  {
    id: '2026-12-23f',
    date: '23 December',
    items: [
      'The hand leads you on from the Village: it keeps the wood and stone your goal needs, and shows you where to get more.',
      'When your village is short of food, the hand shows you what to harvest and sow, in every age.',
      'Tap a growing crop, then the name of its field: there you improve it or choose a crop to keep. A full building opens too, and says what makes room.',
      'In the later ages the hand knows every goal too: where more beds come from, which fish is new for your book, what is left to improve.',
      'While the school teaches a skill you need, the next goal comes up. It only points at a fish you can see, never at one behind a roof.',
    ],
  },
  {
    id: '2026-12-23c',
    date: '23 December',
    items: [
      'Signs over your village are fewer: one for each thing, never more than five. A full store shows one box, over the barn.',
      'A wish is a warm bubble over the villager, with a picture of what they want. A green tick means you can give it.',
      'When a new age begins you see what it brings: the first train comes in, the lights go on, the first airship rises. One tap ends it.',
      'The land outside grows up with the town: a railway, power lines, wind turbines, and in the last age gardens in the air.',
      'Homes have warm roofs in every age, and snow lies on roofs, crops and grass.',
      'By night a fire burns at the doors of a Hamlet and a Village, and street lamps shine in every age.',
      'The hand shows you the way to the end now: to fish that bite, to a building behind another, to a wish you want to grant.',
      'With a bench, a tree or a lamp in hand that somebody wishes for, their home and the right places near it are marked.',
      'The goal always keeps its words, and a full store tells you what can use some of it.',
    ],
  },
  {
    id: '2026-12-23b',
    date: '23 December',
    items: [
      'Your village can now grow through seven ages: Hamlet, Village, Town, Steam Town, Electric City, Green City and Sky City.',
      'Every building has a level for each age, with a new name, a new look and more use. What you build late is built at the level of your age.',
      'You build with steel and brick from the Steam Town on, and with composite and glass from the Green City on. What is in your store changes with them.',
      'Improve all buildings of one kind with one tap: the button over a building shows how many and the whole price.',
      'The school teaches 12 more skills, for the Green City and the Sky City.',
      'A village from before keeps its people, land and buildings. A Market Town is a Steam Town now, and a City an Electric City.',
      'The travelling merchant now trades with you when your stores are full too.',
      'Lend your builders a hand: tap a building they work on, then the green button. It is ready a little sooner each time.',
      'After the Sky City your town hall earns stars. Each star is a big goal, and makes your villagers pay a little more.',
      'Twelve old places wait beyond your land: a hollow tree, a sunken harbour, an ice cave and more. Restore them step by step.',
      'Each one you finish helps the whole village for good. Tap a ruin, or its sign on the map, to see its story and its gift.',
    ],
  },
  {
    id: '2026-12-23',
    date: '23 December',
    items: [
      'Every season has a festival now. Harvests, fish, wishes, improvements and research fill its bar, and then the whole village meets in the square.',
      'Each of the twelve festivals gives a decoration that nothing else gives. Put it where you like, move it, or put it away for later.',
      'A bar that is not full when the season ends waits for you until the next year. You cannot miss a festival.',
      'Newcomers tell you their name. Tap a boat or a ship, and it answers.',
      'What’s new waits in a letter beside the map until you open it.',
      'A new village starts quietly: buttons appear when you first need them.',
      'Look closely at your villagers: they hoe the fields, hammer in the workshop, sit on benches and fish from the jetty. Children play, and whoever is new or has a wish waves.',
      'The church, the fair, the bandstand and the garden light their lamps at night, and paper lanterns shine on the grass.',
      'Hedges, roses and gardens have the greens of the trees beside them, and some roofs and fences no longer flicker.',
      'The lamps by the doors are softer glass now. A single path tile is a few stepping stones in the grass.',
      'Your village is safer: the game keeps a copy from before each update, and opens it even when a part of the save is damaged.',
    ],
  },
  {
    id: '2026-12-22',
    date: '22 December',
    items: [
      'Your villagers have wishes now, in place of the order board. Look for the bubble over a villager, and tap them to see what they want.',
      'A wish takes a few minutes: bring food or wood, catch a fish, plant a tree, improve a home. It pays coins and stars, and makes every home happier for a while.',
      'Now and then a thankful villager puts a present by their home, which you cannot buy. A wish you leave goes away, and nothing is lost.',
      'A new village has a long, dry first day, more to do in its first minutes, and small first wishes. The hand also points at ripe fields while you wait.',
      'Research at the school: 30 skills in five eras, from the digging stick to the radio. Each one helps in one plain way.',
      'The school can now be improved in every era. The more teachers it has, the quicker it works.',
      'A village from before already knows the key skills of its eras so far, and its school is a Village School.',
      'Farmhands, herders and carters are skills now. What your village had, it still has. Tap the gear in a name to switch it off.',
      'The pointing hand always knows a next step: gather, sow, fill an order, or lay out one more field.',
      'With seeds or a building in hand, a tap on a house, a tree or wild land now opens that.',
      'Messages wait their turn, so you can read each one.',
      'Faster startup and smaller downloads: menu pictures are much lighter, and later ages load in the background as your village grows.',
      'The map button now flies up over your whole world. Tap a place or a pin to fly down there.',
      'Orders, the merchant, the fish book and automation open as slim strips too.',
      'Tap a tree, a crop or a villager: a short label shows what it is, with one button.',
      'The sea now lies in the east and snowy mountains stand behind the valley, with beaches, ships and a lighthouse.',
      'You see every weather on land and sea: fog rolls in, storms light the peaks, wind bends the trees, snow whitens it all.',
      'A new village has a harbour bay next to the town, with fish of its own and room for a fishing dock. Every village keeps all its land.',
      'Tap your town hall to see what the next one waits for. Tap a tile there to go to a building that is behind.',
      'Tap the flag for what your village asks for, the level for season and weather, and the face for happiness.',
      'Trees, bushes and rocks look natural: leafy crowns, layered pines and weathered stone. Pines stay green in autumn.',
      'Every building has a new look for each era, from straw huts to brick and copper. More than 30 kinds of building change shape.',
      'A building you have not improved keeps an older look, so you see at once what is left behind.',
      'Every building now shows by its colour what it is for: green for services, blue for workshops, gold for the farm, rose for animals, brown for stores and plum for the town hall. Homes keep calm roofs.',
      'After dark every public building lights a lamp in the same colour, so you find the shops and workshops at night too.',
      'Saws, cranes, windmills and steam engines move. Lamps and light bulbs glow after dark.',
      'The streets change with every era too: earth, gravel, cobbles, brick with rails, then smooth streets with a white line.',
      'Lamps, fences, carts and benches change with the era, and lamps now light the ground around them at night.',
      'Your villagers have new faces and dress for their era: straw hats and tunics, hoods, aprons, top hats, then summer dresses and boaters.',
      'Traffic drives on paths of six tiles or more: ox carts, horse carts, covered wagons, a steam tram on its rails, then motor cars. It stops for your villagers.',
      'The travelling merchant and the caravan have a vehicle of your era. Watch them drive in from the western road and leave again.',
      'Build, Plant and every building now open as one slim strip along the bottom, so you always see your village.',
      'Tap a number at the top to see where it comes from and what uses it.',
      'Build has five groups: Homes, Farm, Work, Water and Pretty. Slide a row sideways to see more.',
      'Rearrange your village for free. Tap the hammer on the map, or Move on a building, then drag it where you like.',
      'In edit mode, put buildings, paths and fences into the tray while you make room. Nothing changes until you tap Done.',
      'The map button opens a map of your valley. Tap a place to go there, or a button to find ripe crops, unhappy homes, land for sale or the caravan.',
      'A tap on a fish catches it, even with a duck swimming beside it.',
      'A tap now opens the building you see, even in a crowded village. Tap twice to zoom in, and twice again to zoom out.',
      'Swipe through the Build cards. Slide a building to the edge of the screen to move the map along.',
      'New pictures for crops, goods, tools and moods, made like the village itself.',
      'Tap a missing item on an order to find where to grow or make it.',
      'Tap your level for the forecast and the crops in season. Goals now show where to start a canal.',
      'Your village now waits for you. Nothing happens while the game is closed or in the background.',
      'Clearing a building asks first.',
      'Winter brings real snow, and rain leaves puddles. Chimney smoke is soft, and the ground is worn around buildings.',
      'Timber Houses and Grand Houses come in different shapes and shades.',
      'Ponds and the river have soft light, small waves and natural banks.',
      'Fixed: a new village that follows your clock could fail to load in summer or autumn.',
      'There are now four resources: coins, food, wood and stone. Goods your village had in store were paid out in coins at full price, and planks became wood again.',
      'Before you raise your town hall, bring every building up to date. The town hall shows what is missing, and a tap takes you there.',
      'Improvements and new town halls now take from 30 seconds to 30 minutes of play. Buildings keep working meanwhile. Stop the work to get everything back.',
    ],
  },
  {
    id: '2026-12-21',
    date: '21 December',
    items: [
      'New wooden menus and a village crest. Orders show how many you have over how many you need.',
      'Build has six tabs. Tap the info button for details. Town Hall shows only what you still need.',
      'On the Order board, tap the green check to fill an order or the red bin to throw it away.',
      'Pick seeds by their pictures. Settings → Guide explains crops, seasons and the new shortcut icons.',
      'Tap a tree, rock, path, decoration or building, then choose Clear from its menu.',
      'Phone tools sit at the edges. Menus open beside them, and from level 3 the target shows your goal when tapped.',
      'The game checks for updates when you return or reconnect.',
      'Lighter labels and smaller phone menus leave more of your village in view.',
      'Grow one barn through five stages. Improve your woodcutter, Stone Yard, Sawmill and Joinery in place. Existing buildings stay put.',
      'Wood, stone and planks now show their own storage limits at the front of the Storehouse.',
      'Build shows how many you can place. At the limit, tap a card to see upgrades. Trees and ornaments are in Decor.',
      'Reach Village to improve barns, markets and workshops. A Big Barn adds space for 300 food and 80 more of each good.',
      'Families take turns going out, up to two at a time. A City welcomes up to 200 villagers.',
      'Tap the pointing hand or its build prompt to place your cottage on the glowing spot.',
      'Tap the arrows to browse Build and Plant. Home details close when you pick a tool.',
      'The Town Hall panel steps aside while your village transforms.',
      'See all your goods at once. Tap an item for its price, or pick a crop right on the field.',
      'The smaller clock shows your level. Tap it for XP and the forecast.',
      'Town Hall upgrades now bring free replanting, harvesting, collection and faster production. The Market cart stays optional.',
      'New hand-drawn symbols mark crops, goods and village needs. Swallows are smaller overhead.',
      'Each good has its own storage. Full wheat stores no longer stop wood, stone or eggs from coming in.',
    ],
  },
  {
    id: '2026-12-20',
    date: '20 December',
    items: [
      'Buttons in the upgrade list and other menus now stay in place while you press them.',
      '☁️ Sign in with Google in Settings, then pull your saved village or back up the one on this device.',
      '🐟 Look for ten different fish by their shapes and colors, and watch swallows flap and glide over town.',
      '🐦 Tap the bluebird for orders, the map to return to town, or the new tool belt for water buildings and stored goods.',
      '🏛️ Beside the clock, see which upgrades you can afford and what your next town hall still needs.',
      '🪵 Clear wild trees and rocks for supplies. Trees grow back on open ground. Cut planks at the sawmill and watch new buildings take shape.',
      '🏛️ Five eras from Hamlet to City, raised at the town hall; homes and shops change from timber to stone to brick.',
      '✨ When you raise the town hall, watch a wave of light transform the village street by street.',
      '🎣 Water: fishing and a fish book, boats, a water mill, duck eggs, swimming and lantern nights.',
      '🗺️ A bigger world: hills, a river, a forest and a road around the valley, each with its own buildings.',
      'Roofs are colour-coded by what a building is for, matching the build menu tabs. Settings can turn it off.',
      '🌄 Pan to the edge of your land to see the countryside beyond it.',
      '☀️ Day and night, weather and wind.',
      '⚙️ Buy perks to let farmhands tend fields, pens and workshops while you are away.',
      '🧱 The build menu has eleven tabs: Homes, Farm, Town, Animals, Storage, Crafts, Garden, Paths, Decor, Water and Wilds. A tab not open yet says what opens it.',
      '🍂 Seasons change what grows best. Check the forecast and look for seasonal hints on seeds.',
      '👆 Tap anything in the world. With Build or Plant open, a tap on something ready collects it.',
      '⏩ Choose game speed in Settings. It follows your village across devices and while you are away.',
      '🖱️ On a computer, a right click or Escape puts the Build, Plant or Clear tool away.',
      '📱 The installed game keeps its landscape view and Settings in reach when you turn the phone.',
    ],
  },
];

/** The entries a player has not seen yet, given the newest id they saw (all of them capped at `max`). */
export function unseenChanges(lastSeen: string | null, max = 3): ChangeEntry[] {
  const at = lastSeen ? CHANGELOG.findIndex((e) => e.id === lastSeen) : -1;
  const fresh = at === -1 ? CHANGELOG : CHANGELOG.slice(0, at);
  return fresh.slice(0, max);
}

export const NEWEST_CHANGE = CHANGELOG[0]?.id ?? '';
