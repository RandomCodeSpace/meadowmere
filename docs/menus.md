# Menus

The player looks at a village, not at an interface. Every menu follows this page.

**Nothing stands behind text or pictures that float over the village.** They carry a white paper edge and a
soft shadow (`.cut`), which reads on snow, orange roofs, rain and night. Only four things have a surface: the
level square, the open group's tab, the strip, and real buttons. Corners are 5 to 8 px. No pills, no gloss.

## One container: the strip

- A strip runs along the bottom from edge to edge, under a striped awning (`src/ui/strip.ts`, `.strip`). It is
  20% of the screen high; with what stands over it, never more than a third. There is no window and no dimming.
- The village stays bright, moves under a finger and goes on living while a strip is open.
- **Close** is always the coral button at the right end, under the right thumb. A swipe down or Escape closes
  too, and so does a tap on empty ground, except with Build or Plant open: there a tap builds or sows.
  The tools make room for an open strip.
- **Every tap gets an answer, whatever is in hand.** With Build or Plant open, a tap on a building opens it (an empty
  field its seeds), one on a tree in the way shows its label with Clear, and one on wild land what it costs; once bought,
  building goes on. A tap beside the fields with seeds in hand makes the empty ones jump (`inTheWay`, `tap` in `src/main.ts`).
- Left: who or what it is. Middle: how it is doing. Right, beside close: what can be done.
- A row that is too long scrolls sideways and fades at the end that has more. No pages, no arrows.
- The awning's colour says what the strip is about: the group in Build, the hall, land.

Only an act that cannot be undone asks first. The question is a strip too (`src/ui/confirm.ts`): the coral button says
what it does ("Erase it"), close means no, and it takes no yes in its first moment, against a double tap.

## Where things are

| Tap | Opens |
|---|---|
| the town hall | in the first minutes only one sentence; then the next hall: one tile per group with its count, villagers, happiness, level and the price |
| the school | what it teaches, see below |
| the goal's flag | what the village asks for now and what villagers wish for, with the ships that want something and the season's festival last, each with "Go", or "Give" when the goods are there (a new player's flag shows the way at once) |
| a villager with a letter | the wishes, theirs first: what each asks for, what it brings, and "Give" or "Show me" |
| the level | the season, the coming weather, what grows faster and slower now |
| the face | happiness: what lifts it and which need falls short |
| the gear | Settings: Play, Looks, Village and Cloud. Five quick taps on the version in Looks bring out the cards for testing (phone check, frame meter, crowd test, test page) |
| the clipboard | what villagers wish for, a caravan's order first; over the strip the ships while one wants something, the season's festival, the merchant while he is here and the fish book |
| the sign over a ship | the ships that want something, that one first: its name, what it asks for (with what there is only while that is too little), what it gives, how long it waits, and "Give" or "Show me" |
| the map | the whole world, see below |
| a landmark or a Great Work, or its sign | the camera glides there: its steps, the goods it takes and the gift, see below |
| something small in the village | a label straight over it |

A tile of the town hall that is not full glides to the nearest building that is behind, the next tap to the next one.
Those buildings carry a small mark on the map only while the hall's strip is open.

Edit mode has the same strip: the pieces put away stand in its row, and close means Cancel, asked twice once
something moved.

## The school

One row of cards (`src/ui/school.ts`): what is being studied with its time and the scholars at work, then what can be
studied now, then what is closed with the one thing it waits for, and small at the end what is known. A tap on a card
starts it; stopping asks first and gives everything back. A tap on a closed one goes to the card it needs. What the town
hall waits for has the hall's own mark: the coral frame of its tiles, and the hall. The hall's tile for research goes to
the school. A card says what it does in at most six words (`TechDef.short`), and its picture comes from a sheet of its
own (`src/ui/techs.ts`), which the page fetches when the first of them shows.
What a building does by itself is switched on the building, not here.

## A landmark or a Great Work

One strip (`src/ui/landmark.ts`). Over it stand the name, one line of story, at most twelve words, and the gift with its
picture. In the row are the steps as pictures of the place itself with the present one larger: all four of a landmark, of a
Great Work how it stands and what it will be, with "4/8" beside its name. Then one crate for each thing the next step takes,
with how much of it is there. **A crate is green while the stores can spare a load; a tap brings it.** A tap on a pale one says why nothing can come. A bar and the time
that is left stand beside them: the work goes on as far as the goods reach. What is not open yet says the one thing it waits
for. A Great Work that takes land first says "Choose a place": its card is then the first in Build, under Pretty,
which opens on it, and costs nothing. With it in hand the camera goes to the free ground nearest to the hall, and the tiles it may stand on are green.
The Wind Garden has its place in the sea: a ring on the water, until its first step stands.
One small sign stands beside a place that goods can be brought to, one for all such places, and each has its pin on the map; none while there is nothing to bring.

## The map is the world

There is no second drawing of the village. The camera flies up until the whole world shows, and a few pins stand on it:
the town hall, the goal, what is ready, unhappy homes, land for sale with its price, the caravan, the landmark and the
Great Works that goods can be brought to, and the regions, the only ones with a name. A number says how many. A tap on a pin or on any place flies down there; close goes back to
where the player was. Fingers do not move the world up there; pinching in is a tap. Pins are placed one by one at the
nearest free spot (`spread` in `src/ui/map.ts`), never on each other or on a button.

## Signs over the village

`src/render/signs.ts` chooses them, the renderer only draws them.

- **One cause has one sign**, however many buildings it is about: one ripe field stands for all, one home for all without
  water. Done there, the sign goes on to the nearest next one. What looks after itself asks for nothing.
- **At most five**, the most useful first: wishes (those that can be granted before the others), the merchant, the
  caravan, a full store, an old place or a Great Work that goods can be brought to, ripe crops, full pens, what homes miss, work that goes on. Only what is on the screen counts.
- From high up only wishes and trade show. While the town hall's strip is open, only the marks of what is behind.
- **A wish is a bubble**, twice as large and warmer than the round signs, with the picture of what is wanted, and a green
  tick when it can be given now. Its card in the strip has the same bubble, the villager's name and their words. A ship
  that wants something has the same bubble over it and the same card, with the ship's name.
- **A full store** says so twice and nowhere else: its number in coral with a soft pulse, and one box over the barn (the
  hall before there is one). A tap on either opens the same strip: one sentence and one button (`roomHelp` in
  `src/ui/play.ts`). It names what can use some of it now, a wish, a ship, an old place or a Great Work (or that one waits for its place), or a better building;
  else what makes room, the barn. A field or a workplace that waits has "Make room" in place of its own button, to the same strip.

## Labels in the village

A tree, a crop, an animal or a villager gets a label, not a strip (`src/ui/labels.ts`): its name, at most four facts and
at most one button. That of a crop is Harvest when it is ripe and there is room for it, else the way to its field's strip. No sign shows through it, and it goes when a strip opens. It has no box and no close button, and takes no touch but on its button: a tap anywhere else puts it away.

## Buttons

| Rank | Looks | Use |
|---|---|---|
| `go` | leaf green | the one thing to do here: improve, collect, buy |
| `also` | paper | other things to do here |
| `quiet` | only a picture, over the strip's right end | move a building; clear it or cancel its work, which always asks first |
| close | coral | closes; coral is otherwise only for what is missing |

A locked button stays in its place, pale, with a lock and what opens it. While a building is being improved the
same place holds "Lend a hand" with the time that is left: a tap takes a few seconds off the work, and it is pale until
the builders need one again. The quiet sweep over the strip stops the work and gives everything back.

## The hand

**While a goal or a wish can be done now, the hand is not silent for more than ten seconds, and it leads to the end of the
action, not only to its first tap.** `tests/guide.test.ts` and `tests/e2e/hand.spec.ts` have a case for each place where
it once fell silent. So a step is only given when the one after it exists too (`buildFlow` asks for ground first).

- It never carries the view away from the village: what it leads to comes into sight with the town hall as near to the middle as
  that allows (`leadTo` in `src/main.ts`, `besideHall`).
- It points at the part of a building that shows: behind a higher roof that is further up or to a side (`pointOn` in the renderer).
- "Show me" on a wish brings the map to the home and leads to the end of that wish before anything else (`GuideContext.wish`).
- When a store is seven tenths full and the goal waits, it leads to a ship that takes some, or else to the old place or the Great Work that can take the goods,
  and to the crate there (`fullFlow`); or to a place for a Great Work that has none yet. In the first age only food goes there, from
  nine tenths on. What the goal is saving for stays, and so does the villagers' food for five minutes.
- When the store fills up, it takes a small harvest only if there is room left for the one the goal waits for, growing or ripe (potatoes, the goal's pens). Every way to a
  harvest asks the same rule (`gatherable`). Meanwhile it goes on with the other work; when there is none, it points at what the goal waits for and says "Keep room for the potatoes" (`roomFlow`).
- For the lesson of the stroke it keeps room for three fields of a row too, but for 12 seconds at most, when they are ripe or nearly so and the room will do (`strokeRoom`). **Beside something
  ripe that has room it never shows nothing for more than 15 seconds** (`tests/hand-to-village.test.ts`).
- With a Great Work in hand the camera goes to the free ground nearest to the hall, green tiles show where it fits, and the
  hand points at one (`roomForWork`). The Wind Garden has a ring on the water until its first step stands: a tap there opens it.
- A new field goes right beside another (`siteFor`), so that one stroke of the finger takes them all. Everything else gets a tile of room round it.
- A market goes where it reaches the homes, by one that wishes for it (`servedHome`). When no more may be built, "Show me"
  leads to moving the one there is. The coins for land stay in the purse while a plot is the goal; fish bring some meanwhile.
- With something in hand that a villager wishes for by their home, a ring marks the home and green tiles the ground
  that counts (`wishSpots`, `src/render/spots.ts`).
- **A button that says itself what it does gets no words**, only the ring and the hand (`saysItself`: Give, Show me, Raise, a name with
  a price). Words are for a card with a picture, a tile, a building, a round tool, the goal and a skill. They stand above the strip
  with all that lies over it, never on another card or button.
- Over a label it waits until the player has read it. It says "Tap to close" only when something waits behind the strip,
  and leaves a player alone who looks through Build.

While the village is a hamlet, and on until the first goals of the Village are done (up to its school: `learning`), the hand (`src/ui/guide.ts`) always has a next step when there is something to do: the goal's,
or while the goal waits, what is ripe, an empty field, a wish that can be granted, one more field, one more home, what
homes miss. Later it helps with goals and wishes only, and with food while the store holds less than five minutes of it.
While the goal is to save for the first hall it leads to no new home, but for the beds that hall needs ("Beds for the new hall"): who is told to save is not led to spend.
While a hall of any age waits only for villagers (coins may still come in) and a home stands empty because nobody will move in, what that home lacks comes before
the harvest, and the hand says why ("Water for the empty home": `emptyFlow`). Food for five minutes comes first; once a building for it is in hand, only when half of that food is gone (`foodFirst`).
What the goal costs next (`goalPrice`) stays in the store: the hand gives no wish the wood and stone the goal is saving for,
but the one the player asked to be shown, and collects what the goal is short of. It never leads into hunger: food for five minutes stays in the store. It says so in at
most five words. It shows at once to a player who follows it, and after a pause to one who does not. When what it points
at is out of sight, it points at the goal, which leads there, from below all its words. It stands right at a card, in front of the tabs.
`tests/follow.test.ts` plays a player who does only what the hand says, `tests/hand-to-village.test.ts` two slow ones in nine villages up to the first
hall and a very quick one for ten minutes, and `tests/hand-to-town.test.ts` follows it as far as the Town.
`tests/late-hand.test.ts` follows it in two late cities and, by taps on the screen, `tests/e2e/late-hand.spec.ts` in one of them: between two things done it never points at the same thing twice.
**The hand teaches the stroke** (`src/ui/slide.ts`; when: `strokeToShow` in `src/sim/stroke.ts`): to a player who taps fields one by one it shows, on three to
five of them side by side (a tile of open ground between two does not matter), that one finger drawn over them takes them all (over no more than there is room for in the store). It presses down on the first, slides over the others twice and slowly, and says
"Slide to harvest", or "Slide to sow" with a seed in hand. The words stand still over the fields. It comes 1.5 seconds after the last press, only where all of the
row is in sight and no strip but Plant is open, ends with any press, and never comes again once the player has done it ("All in one stroke!") or has seen it three times. For less motion it is a
still picture with an arrow. While it shows, the pointing hand rests.
A new goal that is not about one building needs its case in `guideStep`, and in `goalPrice` when it costs something.

## Small moments

- **A new village starts quietly** (`src/ui/quiet.ts`): only the level, the goal, the coins, Settings and Build are there. Each
  other number and button appears when it first means something, with one short message. All of them have their place
  from the start and only become visible, so nothing moves under a finger. Every other village shows everything.
- **Plant puts the seed that suits the player first**, picked already (`seedFor` in `src/sim/seeds.ts`): potatoes or corn for one whose fields rest for
  long, and nothing changes for one who keeps up. Once a visit a line says what the player gains ("Corn needs fewer taps: 90 food from one harvest."), never that it grows or waits while they are away. A tap on another
  seed is the player's choice, and Plant opens on theirs from then on. The hand suggests the same seed, and never takes one out of the player's hand.
- **A villager says thank you** (`src/sim/thanks.ts`) when a player of the first two ages has worked for six minutes and nothing was paid: the villager
  waves, hearts and "+25" rise over their home, and one message has their name and what for ("Clara: thank you for the bread.").
- **Newcomers say hello.** The first villager of each of the first five homes steps out, waves and says their name in a
  label without a button; later one in ten does. The camera never moves for it.
- **An age begins** (`src/moment.ts`): the light runs over the town, the name stands under the new hall, then the camera goes
  out for three seconds to what the age brings, with one line of at most seven words, and home to the hall. All numbers,
  buttons, signs and news step aside for it (`Hud.hush`) and come back after it. One tap ends it at once. It never takes the
  camera from a player who builds, sows or reads a strip, nor from one whose phone asks for less motion: they see the light and the name.
- **Back after half an hour or more**, the player reads that the village waited, then the goal. Nothing happens while the game is closed,
  so no message ever says that something was lost or missed.
- **What's new is a letter** beside the map. It never opens by itself, and goes once it is read.
- **Open ground rustles** under a finger, a boat rings its bell. These sounds are softer than any other.

## Improve all

Over a building's strip, left of move and clear, stands one button with how many of its kind are behind the age and the whole
price ("Improve 8"). One tap begins as many as can be paid; the rest follow as coins come in. Then it says how many are
to go, with "Stop": no more begin, and what has begun goes on (`allHtml` in `src/ui/details.ts`, rules in `src/sim/improve.ts`).

## The town hall

Its strip has a tile for the key skills (a tap opens the list of what the school teaches, still a sheet) and one for each
of the five groups of buildings of `leftBehind` (`src/sim/eras.ts`) with how many are
ready, then villagers and happiness, and the level only while it is short. A tap on a group that is behind goes to its next
building, the nearest to the hall first and past what is being worked on already, then opens Build at each building that
is missing, and then goes round again. While the hall is being raised all is paid: the strip says what the new era
brings and counts down, and the quiet sweep stops the work.

## Pictures with numbers

- A fact is a picture and a number (`src/ui/facts.ts`): +8/min, 9 tiles, room for 6. Its words are the label for
  screen readers. Sentences stay out, except a building's description, which opens from its line in Build.
- A price is a tag with coins and at most one material; what the village is short of turns coral. Anything there can be no
  more of shows a tick and the count, and stands last.
- Pictures come from `src/icons.ts` by name and from `thumbnailOf` (`src/render/pack.ts`). No emoji on screen.
- Messages are one short outlined line under the numbers, two at a time, and the next ones wait their turn. Why
  something cannot be done comes at once. They take no touch and go by themselves. Over the map one stands at a time,
  along the bottom, where no pin goes.

## The goal

The goal keeps its words, also with a strip open. When big numbers leave no room beside its flag they are written short
first (20.2k), and then the words go under the flag (`fit` in `src/ui/topbar.ts`). No sign over the village lies on them. On a narrow phone the goal stands under the level.

## Resources

Coins, food and two building materials, the last three with one bar each against one limit. A tap on a number opens
its strip: where it comes from, how much a minute, what uses it. There is no other store, and nothing is sold from it.
While nothing in the village makes it, the strip has a button to build what does (`firstMaker` in `src/ui/play.ts`), or a
locked one with when that opens (`laterMaker`).
The materials can change name and picture with the era (`EraDef.materials`), so **no menu names one**: ask
`src/ui/resources.ts`, the only file that knows how the rules store them.

## Build

Five groups by what the player wants to do (`BUILD_GROUPS` in `src/sim/categories.ts`): **Homes** and what villagers
need near them, **Farm**, **Work**, **Water**, **Pretty** (plants, street, sights;
before them what a festival gave and stands nowhere).

## Sizes

All sizes are in `--u`: one pixel on a phone with 756 px between its safe areas, 0.9 on the smallest, 1.4 at most.
Text is at least 13.5u (12 px on the smallest phone), and anything a finger presses at least 44 px.
`tests/e2e/stage.spec.ts` checks both at 568 × 320. The font is Playpen Sans (SIL OFL, `public/fonts/`), cut to
the letters the game uses: a new character needs a new subset.
