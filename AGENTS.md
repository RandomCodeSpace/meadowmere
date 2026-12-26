# Meadowmere

A cozy single-player village and farm builder, played as an installed web app (PWA) on iPhone.
Real-time 3D with three.js behind a fixed isometric camera. The game runs entirely
on the device and saves to local storage. An optional Google sign-in keeps a cloud copy.

## Commands

- `pnpm install` once, then `pnpm dev` (local server), `pnpm test` (simulation tests),
  `pnpm build` (type-check + production build into `dist/`), `pnpm preview` (serve `dist/`).
- `pnpm test:e2e` plays the production build in Playwright's WebKit with an iPhone profile, held
  upright (the stage turned) and sideways (build, plant, harvest, reload, offline start), and fails
  on any console error. Run
  `pnpm exec playwright install webkit` once per machine. It serves on port 4174.
- `pnpm balance` runs the balance bot (`tools/balance/`): scripted players play the real rules
  for simulated hours and report pacing, e.g. `pnpm balance -- --hours 2 --seeds 101`. Use it to
  put numbers behind any change to `src/sim/defs.ts` or to the rules. `--jobs`, `--quick`
  (two villages) and `--compare <before.json> <after.json>` make that quick. `pnpm balance -- --followers` plays four players who only
  follow the hand, from very quick to very slow, in nine villages: run it for every change to the hand (`src/ui/guide.ts`), the goals or the first two ages.
- `pnpm looks <before> [<after>]` (`tools/looks/compare.mjs`) proves that a change which should not be seen is not seen: it
  builds two commits (or `.`, the files as they are, the default for the second), takes the same eight still pictures of a
  grown village from both (day, evening, night, rain, snow, fog, near and from high up) and compares them point by point, in
  about 20 seconds. The same build twice gives exactly 0. It writes a page of the differences and ends with code 1 when there are
  any. Run it for every change to `src/render/` that is only meant to be quicker or tidier. It sees neither the interface nor
  what goes wrong only while something moves.
- GitHub Actions (`.github/workflows/ci.yml`) runs the unit tests and the build on every pull request,
  every merge queue entry and every push to `main`; a push to a branch without a pull request runs nothing. The
  browser tests run on every pull request that is ready and on every merge queue entry, but not on
  drafts (their check is called `quick`), nor on `main` when the queue has tested that very commit.
  So keep unfinished work a draft, and mark it ready once: that starts the full tests. A push to
  `main` that passes is published to GitHub Pages at https://randomcodespace.github.io/meadowmere/.
- Models: `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python art/build_buildings.py`
  (or `art/build_nature.py`). Blender is on the MacBook and on AMIT-PC (there it is not on the PATH).
- `node tools/assets.mjs <folder>` writes what the build ships from `art/` (the model pack and the
  menu thumbnails) into a folder, to look at them. `pnpm dev` and `pnpm build` do this themselves.

## Cloud save

- Without `VITE_CLOUD_URL` the game hides cloud controls and makes no cloud requests.
  CI builds Pages with the repository variable `CLOUD_URL` set to
  `https://meadowmere-cloud.randomcodespace.workers.dev`. Never put secrets in Vite variables.
- Google is the only sign-in of the game (`googleButton` in `src/cloud/api.ts`). Passkeys were removed on 20 December 2026
  because they failed between an iPhone and a Windows PC: do not add them again. The Worker still has their
  endpoints (`register`, `login`), which the game no longer calls. `GOOGLE_CLIENT_ID` in `worker/wrangler.toml` is public, not a secret;
  without it the game shows no sign-in.
- `src/cloud/` handles the sign-in, revision checks and retries. `worker/` is a separate
  TypeScript package with its own lockfile. Run `pnpm install --frozen-lockfile` and
  `pnpm test` there for type checking, a dry build and Miniflare tests.
- Local only, create an ignored `worker/.dev.vars` containing `LOCAL_DEV=true` and
  `SESSION_KEY=<random secret>` on separate lines. Generate a fresh value with
  `openssl rand -hex 32`. In worker run `pnpm exec wrangler d1 migrations apply meadowmere --local`
  and `pnpm exec wrangler dev --local --port 8788`. From the repo root set
  `VITE_CLOUD_URL=http://127.0.0.1:8788` and run `pnpm dev --port 5186`. Use
  `http://localhost:5186` for the game. With Playwright WebKit and Chromium installed and that `pnpm dev` running,
  `node tools/cloud-check.mjs` exercises the local flow and writes screenshots under test-results/cloud. It brings a Worker
  and a Google identity of its own, from the build that `pnpm test` in worker makes: run that first.
- Production trusts only `https://randomcodespace.github.io`.
  All projects sharing that origin can access its browser storage. Keep that origin trusted.
  Never set `LOCAL_DEV` remotely. Sessions use bearer tokens and expire after a year.
  Rotating the Worker secret invalidates every session. The player signs in with Google again and has the same cloud copy.
- Deploy from worker after `pnpm exec wrangler login`. Set a unique random secret once with
  `pnpm exec wrangler secret put SESSION_KEY`. Run `pnpm run migrate:remote` (auto-confirms
  pending migrations in worker/migrations) and `pnpm run deploy`. CI runs these commands
  after tests on pushes to main only when both repository secrets `CLOUDFLARE_API_TOKEN`
  and `CLOUDFLARE_ACCOUNT_ID` are present. Otherwise deploy manually before publishing Pages.
- D1 keeps the latest ten revisions plus the last per UTC day within thirty days, pruned
  on write. Restore appends a revision, preserving the displaced village. The 512 KiB
  request limit includes JSON overhead and applies after decompression. The full map
  in tests/cloud.test.ts, 8,788 buildings, measures about 385,000 bytes.

## Layout

- `src/sim/` — the game rules. Pure TypeScript: no DOM, no three.js, deterministic, fixed 0.1 s step.
  Everything here is covered by `tests/`. Add a test with every rule change.
  Whoever changes `state.buildings`, a building's kind or its construction raises `state.rev`; look buildings up in
  `buildingIndex(state)` (homes, producers, schools, counts, worked out once for each `rev`) rather than going through all of them.
  The build menu's five groups are `BUILD_GROUPS` in `categories.ts`, by what the player wants to do; a kind's
  `category` (`CATEGORIES` in `defs.ts`) decides its group, with exceptions in `APART`, and its roof colour.
  Code that means "a decoration" uses `isDecoration`, never a tab: decorations sit in several.
  `variants.ts` picks which look-alike model (`MODEL_VARIANTS`, `ANIMAL_VARIANTS`, `CITIZEN_BODIES`,
  `CITIZEN_HEADS` in `defs.ts`) each tree, rock, animal and villager is drawn with, from a hash.
  `BUILDING_ROWS` in `defs.ts` has one row for each building with all its levels: a value is the same at every level, or a
  list with one for each level (`null` where a level has none). `BUILDINGS` is made from it, a kind for each level. **The level is
  the age**: `barn` is of the Hamlet, `barn_2` of the Village, up to `barn_7`; what opens later starts later (`from`), so a
  mine is `mine` (age 4), then `mine_5`. `LEVEL_OF` and `BASE_KIND` read a kind; never cut its name apart.
  What an improvement costs comes from one number for each age (`IMPROVE_COINS`, `IMPROVE_MATERIAL`, `IMPROVE_XP`) times
  the row's `size`: those tables, and the row of the town hall, are the pace of the game. The hall costs little on purpose, no more than
  four homes' improvements of its age: it is the last thing left to buy, and when it was dear a player saved up to 74 minutes for it
  and bought nothing. Slow an age down with its improvements, never with the hall. `BuildingDef.improve` is the price
  of the step into a level; `cost`, `wood` and `stone` are the price of one built new at that level, which is all steps together.
  A village builds at the level of its age: `defNow(state, kind)` says what a kind is then, with its name, price and picture.
  Menus and prices read that, never `BUILDINGS[kind]`, and data names the first kind of a family.
  Buildings improve in place along `upgradeTo` (chains of any length: data in `defs.ts` only); code that
  looks for a kind by name uses `isKind(kind, 'market')` or `townHall(state)` so every tier counts.
  `improve.ts` is "improve all": `improveAllPlan(state, kind)` says what every building of a family still costs up to the
  village's age, `improveAll` begins as many as can be paid and goes on by itself as coins and materials come in
  (`state.improveAll`, saved as `ia`), first asked first served, `stopImproveAll` begins no more. Each step is an ordinary improvement.
  Improving takes time (`improveSeconds`: `IMPROVE_SECONDS` by level, `EraDef.raiseSeconds` for the hall;
  never over 30 minutes), any number at once. `upgradeBuilding` pays and sets `Building.improvement`;
  until `finishImprovement` the building stays what it was and keeps working. `cancelImprovement` gives
  everything back. `state.sites` holds what is being built and improved (improvements are saved as `im`).
  `lendHand` is the player lending the builders a hand: `HAND_SECONDS` off the work, once in `HAND_GAP` for each site.
  There are four resources (`RESOURCE_INFO` in `defs.ts`, the one table of where each comes from and what
  it is for; read it through `resourceInfo(what, era)` in `eras.ts`, because the two materials can change
  with the era: `EraDef.materials`): coins without limit, and food, wood and stone in one store
  (`state.food`, `.wood`, `.stone`) with one limit for each (`state.storage`: `BASE_STORAGE`, the hall, barns).
  One action gives one thing: a crop is food, a producer gives `produce.gives`. A harvest or batch goes in
  whole or waits (`waitsForRoom`); trees, rocks, fish taken by hand, the merchant's swaps and refunds always go in. Everything
  costs coins and at most one of wood and stone. Buildings that make nothing themselves help others with
  one number (`BuildingDef.helps`, worked out in `refreshBonuses`). `resources.ts` has the words and numbers
  the interface shows (`flows`: income and use a minute).
  Nothing comes from nothing: `refundOf` gives everything back for an unfinished building and half of all
  that was paid (improvements too) for a finished one; experience for building is paid once for each the
  village has ever had at once (`state.raised`, saved as `xb`); the merchant's swaps lose a little.
  `pnpm balance -- --loopholes-only` hunts for ways round this in played villages, and must find none.
  `eras.ts` is the seven settlement eras, or ages (`ERAS` in `defs.ts`: Hamlet, Village, Town, Steam Town,
  Electric City, Green City, Sky City; `AGES`). An attentive player reaches them after about 25 minutes, 2.5, 5.5, 10, 16 and
  24 hours of play: keep it so, and keep three useful things to do in every age (`tools/balance/README.md`). After the last age the
  hall earns stars (`STARS`): goals at the end of the list, paid once like any goal, so nothing more is saved (`hallStars`). The era is the town hall's tier (`state.era`, derived): raising the hall needs the era's
  villagers and happiness, and nothing left behind (`eraNeeds`). `leftBehind` is the one list of what is:
  by group (homes, farm, work, services, storage: `upkeepGroup`), every building without every improvement
  its eras have opened or still being worked on, and every essential that does not stand
  (`EraDef.needs`: homes, fields, and one of each building named so far). The rule, the hall's panel, the
  goals (`Quest.group`, made by `readyGoals`) and the guide all read it. No improvement may need more than
  the next hall does (`tests/upkeep.test.ts` checks every chain and era). `buildLimit(kind, era)` is how many
  of a kind an era allows. Each era caps the population, opens buildings
  (`BuildingDef.era`) and outer regions (`REGION_ERA`). Saves from before eras are placed in the era
  their hall and head count call for. Goals (`quests.ts`) name the building (`Quest.building`) or
  era (`Quest.era`) they ask for; a goal never asks for a building its era has not opened yet.
  A goal's reward is paid once (`state.goalsPaid`, saved as `gp`): a goal a reordered list brings
  round again is passed over without paying. One that `stays` (the barn's) lets none that waited come before it, so that its coins are not spent on another. The goal of an age is paid the moment its hall stands, whatever goal is up, and a goal that is done never waits. What the player does all the time pays now and then while they save
  for something (`byAndBy`, `Quest.quiet`): such a goal never comes up, and no other waits for it, because it would hide the one they save for. `Quest.improve` names the family of which a goal asks to improve one. A goal can wait while it is still far off (`Quest.waits`): the goals after it come up first
  (`goalIndex`; with `Quest.steps` it steps aside again, as the key skills do while the school teaches one; `state.quest` stays the first goal that is not paid). What takes a slow player long is asked for in
  steps that share one reward: the coins of the first hall (`saveGoal`, `Quest.saves`; `hallOf` is the hall a goal is about, raising it or saving for it), the plots of land (`landGoal`).
  `looks.ts` says which of the seven ages a building is drawn in: `<kind>_a<age>` (`LOOK_FROM` lists the kinds and
  their first age). A building with levels wears the age of its level, so what is behind shows; one without wears its era's age.
  To add anything else with looks by age (fences, villagers, ships, vehicles), name its GLBs `<stem>_a<1..7>` (with
  optional `_2`..`_9` look-alikes and `__<part>` moving parts), include every age up to `LAST_AGE` in `allModelKeys()`
  (`src/render/pack.ts`) and any menu pictures in `thumbnailKeys()`. `ageLookOf` (`looks.ts`) and `packAgeOf` (`pack.ts`)
  then place each model and its moving parts into `models-a<age>.bin` automatically—nothing age-keyed may stay in
  `models-base.bin`. Every caller in `src/render/` must pass age-keyed names through `models.resolve(key)` (or
  `models.resolveAge(age, templates)` when multiple parts such as a villager's body and head must share one loaded age),
  and re-check when `models.version` advances so fallbacks swap cleanly once the age pack arrives.
  The village lives only while the game is open: there is no catch-up, `savedAt` is only for showing, and
  every time in the rules is play time.
  `weather.ts` is the time of day and the weather: both follow from the seed and `state.time` alone
  (nothing saved). "Follow my clock" sets `state.localClock` every frame, which changes only the light of
  the hour (`skyTime`), never a rule. Rain waters
  crops and clear daytime skies lift happiness (numbers in `defs.ts`).
  The map is 96×96: the 72×72 valley in the middle (it grows wild exactly as the 72×72 map did),
  and an outer ring one plot deep of four regions (`regionAt`: hills north, river east, forest
  south, road west). Region buildings carry `region` (and `beside` water or road) and are built
  only there; the quarry gives stone. Caravans (`trade.ts`) come to a
  caravan stop with one big order. Kinds with no model yet are drawn from pieces of others
  (`STAND_INS` in `defs.ts`): remove an entry once its GLB and thumbnail are in `art/`.
  `requests.ts` is what villagers wish for, three at a time, fewer in a small village (`mostRequests`; `state.requests`, saved as `rq`): `REQUESTS` in `defs.ts` has a
  row for each kind (its words, picture, minutes and `ask`), so a new kind is a row, its id and its line in `DOES` of
  `tests/requests.test.ts`. `makeRequest` draws one the village can do now (`offer`), never of the kind there was last, and leans
  towards what the next hall needs. Goods are handed over with `giveRequest`; anything else is granted as soon as it is done
  (`requestHave`). One nobody grants goes away after `REQUEST_STAY` and nothing else happens. A wish pays coins and experience, lifts every home
  for a while (`gladness`), and every eighth puts a present by the home (`REQUEST_GIFTS`: kinds with `gift`, in no menu).
  From `REQUEST_NEW_HOME_ERA` on a home just improved (`requests.newHome`, saved as `rq.n`) may bring a house-warming (`during: 'newHome'`),
  one at a time, whose thanks is always a present. The
  villager is real: a save keeps their id. The interface reads `requestsOf` and `requestOf`. A save without `rq` is from
  the time of the order board: `requestsFromOrders` makes wishes of its orders and pays out what the rest would have gained.
  `festivals.ts` is the season's festival (`FESTIVALS` in `defs.ts`: three for each season; `state.festivals`, saved as `fe`). What the player
  does fills the bar of the season through `cheer(state, deed)` (`FESTIVAL_DEEDS`), with less for more in one minute, so that a quiet
  player gets there too. Full, it begins the festival (`stepFestivals`): villagers go to the square round the hall, homes are happier, and the
  village wins the decoration (kinds with `gift`, in no category), or a basket of goods once the season has given all of its three. A bar
  that is not full keeps its points for the next year. `canPutUp` is a decoration won that stands nowhere: clearing one puts it away.
  `ships.ts` is trade by sea: one of the ships at anchor wants something for a while (`state.ships`, saved as `fl`; two at once from
  the fifth era, `SHIPS_AT_ONCE`). `SHIPS` in `defs.ts` has a row for each kind (words, picture, age, `ask` and what it `gives`), so a new
  kind is a row and its id. Most take food, wood or stone of a fixed worth (`SHIP_WORTH`), never a share of the store: a small village would miss it for its homes. Few give coins. A new `ShipGift` needs a
  case in `thank` and in `gainsOf`. The player hands over goods (`giveShip`), taps a building (`showSight`) or a place (`findPlace`). No building
  is needed; a dock or a boathouse, and a `pay` effect on 'ships', make ships give more (`shipMore`). Nobody helped: it stops asking, and that is all.
  A gift that can have nothing to help (research, an improvement, a landmark's step) has a line in `useful`: its ship does not come, or takes nothing.
  Presents wait in `state.ships.gifts` until the player puts them up (`canPutUp`), and go back there when they are cleared.
  `coast.ts` is the sea in the east (water version 3): the shore, the harbour bay, the river mouth and
  `LIGHTHOUSE`, pure functions of the row and the seed, for rows past the map too (`coastAt`, `seaAt`,
  `riverAt` for a village). In every row the sea runs from `state.coast[y]` east. The bay reaches
  through the valley nearly to the starting land; a plot with hardly any land is not for sale (`plotLand`, `PLOT_MIN_LAND`). A building with
  `harbour` may stand by the sea there too, not only in its region (`harbourOpen` in `shore.ts`). Never change its numbers:
  they are the ground of saved villages. `shore.ts` puts the sea into a village from before it: plots of
  the eastern edge that are owned or built on stay land (`state.headlands`), decided at the first load and
  then saved. Saves never name water version 3 or a sea fish where an older game reads them (it would start
  a new village): they go at the end of `SaveData.w.t`, which older games carry over unread.
  `spells.ts` plans the weather: every `WEATHER_ROUND` spells has a storm, a cold snap and a windy spell.
  `vista.ts` is `seaFog`, `snowLine` and `windAt`, for the picture only.
  The seasons (`SEASONS`, `SEASON_DAYS` in `defs.ts`) follow from the clock too (`seasonAt`, `yearPosition`
  in `weather.ts`): they shift the weather's odds and turn
  rain to snow in winter (spring and autumn have a cold snap). `seasons.ts` is what the season, the weather and the hour do to the farm: each
  crop's pace (`CROP_SEASONS`) and each producer's (`produce.boost` in `PRODUCE_BOOSTS`), applied once a game second by moving
  `plantedAt` and `batchStart` (nothing new saved), and the plain words the weather chip and panels show.
  `water.ts` is life on the water: fish rise at places on every pond, the river and the sea (`activeFish`),
  from the seed and the clock alone, of a kind for the water, the hour and the weather (`FISH`);
  a tap catches one within `FISH_REACH` of a building with `fishing` (jetty, bridge, fishing dock,
  boathouse) into the fish book (`state.waterside`, saved as `w`). Jetties (`leisure: 'swim'`) and
  boathouses (`'boat'`) lift nearby homes on warm or fair days; lantern nights lift every home.
  `research.ts` is what the school teaches: `TECHS` in `defs.ts`, six technologies for each of the seven ages in three
  lines (farm, build, life); the game offers those of the eras that exist (`LAST_TECH_AGE`). One at a time
  (`state.research`), for coins and one of food, wood and stone, in play time only; the school must have the
  level of the age (`school` to `school_7`, one a village), and teachers make it up to `TEACHERS_QUICKER` quicker. Stopping gives all back.
  A technology does one thing with one number (`TechDef.effect`). Each kind of effect has one function there
  (`yieldMore`, `priceShare`, `reachMore` and so on) that the rules read, so a new technology is only a row of data.
  `keyTechs` are those the next hall asks for (the `research` group of `leftBehind`). The interface reads
  `researchLines` and `known(state, id)`. What is stored under each limit comes from `limitOf(state, what)`,
  what a building costs to improve from `improvementCost`, never straight from `defs.ts`.
  `hands.ts` is buildings that look after themselves: a 'hands' technology opens it for a whole family
  (`HANDS_FAMILY`: fields, pens and ponds, workplaces), and `Building.handsOff` switches it off for one; a field keeps a crop
  (`Building.assign`) with the seed drill. `stepHands` runs once a game second: the hands take what is ready
  `AUTO_DELAY` late, for `AUTO_XP` of the experience (a building waiting for room is drawn with a crate).
  `stroke.ts` says when the hand shows that one stroke of the finger harvests or sows all fields side by side (`strokeToShow`): once,
  to a player who has taken `STROKE_TAPS` fields one by one. `main.ts` counts them (`fieldTaken`); `strokeKnown` is saved as `sk`. It needs three fields side by side, so the hand puts
  a new field right beside another (`siteFor` in `guide.ts`); a follower in a test must build there too (`tests/follower.ts`), or it hides what the hand does wrong.
  A full store has no room for three fields at once, so the hand leaves that free for a few seconds when the lesson is due (`strokeRoom`), and for the harvest a goal waits for as long as it takes, with a word about it (`gatherable`, `roomFlow` in `guide.ts`).
  `src/ui/slide.ts` is that hand (`lookAt`: how it moves), and `teach` in `guide.ts` begins and ends its showings. A finger that goes down on a ripe field with room for it, or
  with a seed in hand on an empty one, never moves the map; `src/input/way.ts` sees to it that a quick one leaves out no field.
  `seeds.ts` is the seed that suits how a player plays (`seedFor`): the longer fields rest, ripe or empty, until the player sows them again (`state.fieldRest`, saved
  as `cw`), the longer a crop it is (`PATIENT_CROPS`), because it gives more food for each tap. Only play time counts, and none while there is plenty of food. Plant, the hand and the
  balance bot read it; for a player who keeps up it is null, and nothing changes. A quick follower of the hand must never get one (`tests/first-minutes.test.ts`).
  `thanks.ts` is a villager's thank-you in the first two ages: after `THANKS_MINUTES` of play without a goal paid or a level, `THANKS_COINS` for what the player did in that
  time, never for nothing (`state.thanks`, its start saved as `ty`). The same sum was taken from other rewards of the active player.
  `landmarks.ts` is the twelve old places that a village restores: `state.landmarks` (name to step, 0 ruin to 3 finished; one not
  named is a ruin), one at a time (`state.restoring`), saved as `lm`, and what was brought for its step as `lb` (without it the step is paid for). All their numbers are the one table `LANDMARK_ROWS` in `defs.ts`;
  two open in each of the first five ages, one in each of the last two. A finished one gives one number
  for good: a `TechEffect` like a technology's, read by the same functions of `research.ts` (`Source`). A village from before
  landmarks has its lighthouse (`OLD_LANDMARKS`).
  `goods.ts` is how the village pays for what it builds together, landmarks and Great Works alike: a step (`BuildStep`) takes food,
  wood and stone and never coins, because coins are what a village grows with. The player brings what the stores can spare (`load`: the
  villagers keep the food of `KEEP_FOOD_MINUTES`, and a trip brings at least `TRIP_MIN` of a full store or the last that is missing),
  in as many trips as it takes, and the work goes on as far as the goods reach (`workOn`). **This is where full stores go**: a full food
  store makes every harvest useless, and before this one was full nine tenths of the late ages. Their food is what a village has over in its age.
  `greatworks.ts` is the Great Works of the last three ages, by the same rules in eight steps (`GREAT_WORKS`), side by side and beside a
  landmark: `state.works`, saved as `gw`. The tower and the lift stand on land of the village: their place is a building of their name, put
  up for nothing (`canPutUp`), and what is built is kept when it is moved or cleared. The garden has its place in the sea (`windGardenSite`).
  Nothing in the game waits for one, and they take no stone before the last hall, which needs it. Villagers walk to the tower and the lift and hammer there while the work goes on (`callToWorks`). `sites.ts` shows both alike to the interface (`siteOf`, `bringTo`, `siteSpot`).
  They stand (`landmarkSites`) past the map's edge, where no village owns land, from the seed alone, clear of each other on the screen too.
  Villagers walk out to the work (`callToLandmark` in `citizens.ts`, the state `beyond`); it goes on without them when no way leads there.
  Goals for them (`Quest.landmark`, `Quest.work`) step back while nothing can be brought, and every other goal may pass them.
  Research and what is known are saved as `rs`. A save without it is from before research: `OLD_PERKS` says what its perks
  become, it knows the key technologies of the eras behind it, and its school is a `school_2`.
  `arrange.ts` moves buildings about for nothing. The player edits a draft (`startEdit`: a copy of the
  village, never saved); `applyLayout` takes over the new places, all or none, checking every rule of
  placing for the whole result, and changes nothing but positions (`tests/arrange.test.ts` fuzzes this).
  What grew wild and canals stay put. Anything new that depends on where a building stands must follow a
  move: derive it from `state.rev`, or settle it in `applyLayout` as for the villagers' routes.
  `save.ts` reads every older save: one without `xb` is from before the four resources, and `OLD_GOODS`,
  `OLD_CROPS` and their like in `defs.ts` say what its goods, crops and perks become. One without `ag` is from before there was
  a level for every age: `OLD_LEVELS` says which level of today each of its kinds is, and a building gets the level of the
  age it was drawn in, if that is higher, so nothing falls behind. `SAVE_VERSION` stays 1:
  an older build starts a new village when it cannot read a save.
- `src/render/` — three.js only. Reads the game state, never changes it. `renderer.ts` draws the
  village; `effects.ts` the pond surface and particles; `ground.ts` grass colours, tufts and
  flowers; `animals.ts` the animals in their pens; `life.ts` the ducks, lily pads and reeds on the
  ponds and the pets at homes; `wild.ts` the quieter look of land not yet bought; `instances.ts`
  and `models.ts` the models; `scene.matrixWorldAutoUpdate` is `false` so static meshes cost no
  matrix traversal (move dynamic objects via `InstancedMesh` `instanceMatrix` at identity, or call
  `updateMatrixWorld()` / `updateMatrixWorld(true)` after any `Object3D` transform change; `tests/render-matrix.test.ts` guards this);
  `boundaries.ts` which piece (straight, turned, corner) each fence and wall tile shows;
  `sky.ts` the sun and moon, the colour of the hour, cloud shadows, wet ground, mist, lit windows and
  the wind in everything that sways, all as uniforms in the valley's materials (no extra passes);
  `outdoors.ts` rain streaks, fog banks, curls of wind, lamp glows, fireflies and birds (one draw each, none while absent).
  The water surface (`effects.ts`) is one mesh and one material for every pond and the river: the
  current, foam at banks and posts, depth, and the sky, sun and moon it mirrors (`WaterLight` from
  `sky.ts`). `waterlife.ts` draws fish shadows, boats, swimmers, floating lanterns and lights
  mirrored in the water (one draw each, none while absent).
  The outline of ponds and rivers is `drawnCover` in `effects.ts`, over the shares of water at the tiles' corners (`bankShare`, which
  keeps it off the trees): whatever must end where the water does asks that, never the square tile.
  Window panes and lamp glass glow after dark: the packer marks the colours in `LIT_COLORS`
  (`pack.ts`) and `models.ts` adds `LIT_MARK` to their red, which the shaders read and remove.
  Every building takes its own shade from where it stands (`markBuilding` in `models.ts`, read in `sky.ts`), homes most
  of all, and the seasons leave it alone (only the leaves in its garden turn, `LEAF_BLUE`; from `EVERGREEN_AGE` on nothing). Snow lies on it in
  patches, by its colour (`SNOW_COLOR`): much on homes, pale stone and calm roofs, little on the colour of a use, none on the hall's plum.
  Ripe wheat has colours of its own (`RIPE_WHEAT`), clear of straw and orange roofs. `motion.ts` says how each moving part moves, by the name the art gives it.
  `view.ts` how far the camera may zoom out and pan in play: the middle of the screen anywhere on the map,
  so every tile, corners included, can be brought to the middle at any zoom (with a menu open
  along the bottom, half the menu further down, to the middle of what shows above it), and
  `MOUNTAIN_VIEW` tiles past the north and west edges, up to the peaks and the sky. `fitWorld` is the
  view from high up for the map (`renderer.world`, span up to `WORLD_SPAN`).
  **The land is natural** (the target pictures are `docs/world/natural-*.jpg` on the branch `docs/gameplay-plan`, not on `main`). `tools/land.mjs` bakes the hills and
  mountains round the map (warped ridged noise, rounds of erosion) into `public/land.bin`: height and water flow, level at
  the map's edge, and without coast, river or road. Run `node tools/land.mjs` after a change there and commit the file.
  `terrain.ts` cuts those into it for each village when it loads and makes two small textures: which way the land faces
  with its shade, and flow, woods, shore and stones. `Terrain.settle` keeps the last three true on the map as trees, rocks
  and water change. `soil.ts` is the one ground material for the map and the land past it: grass, needles, gravel, earth,
  rock, sand and snow blended by those, over one tileable grain texture made when the game starts. The
  attribute `aPath` says what a vertex is: 0 open ground, a path code (`paths.ts`, painted over the soil by `paintPath`),
  `OWN_COLOR` for what keeps its colour (dug canals, things laid into the land), and `ROAD_PAST` for the ribbon that
  carries the old road on past the map's western edge in the style of the era.
  `shoreline.ts` rounds the coast of the rules into the curve that beach, cliffs, woods and the sea's edge all follow.
  `border.ts` puts it together (`BORDER` tiles past each edge, from `borderReach`): one mesh a block for the land and all
  that never moves on it, and trees instanced per chunk, culled exactly against the fixed camera. Past `CANOPY_FROM` tiles
  the woods are the land itself, raised and coloured as one roof of leaves; in the south, nearest to the viewer, single trees
  (`CROWNS`) stand on that roof to the end. `closing` lets the woods run out towards the map in bays, so that no line shows where it ends. Not part of the game: a tap there only shows a
  word on it. Far behind the north and west edges the land melts into the sky (`skyBehind` in `sky.ts`).
  The sea is part of the one water surface (`effects.ts`): how far it is from the shore, and which way the river runs, come
  from a second texture made once when a village loads (`chartSea`).
  `harbour.ts` is the lighthouse's lamp and turning beam, and the ships of the village's age (`ship_a<age>`): two cross
  on lanes off the coast, two lie at anchor by the village (`berths`: the first is the ship of the first place in `state.ships`). They are one instanced draw of one model, kept for one age at a time.
  `instances.ts` splits every model's instances into 12×12-tile chunks that three.js leaves out
  when off screen; zoomed far out it draws one mesh per model for the whole map instead, and the
  shadow map always draws whole-map copies on their own layer. `visible.ts` finds the triangles of
  trees and rocks the fixed camera can never see (left out on screen, kept for shadows) and makes
  their coarser far models. `shared.ts` keeps the number of geometries low: once trees and rocks are light, all of them lie end to end in
  one (`Grove`), and each mesh draws its own stretch; a building without its moving part is the first stretch of the whole model. A mesh made
  with a tree's or a rock's geometry gets it through `wear`.
  `spots.ts` marks the home a wish is for and the tiles that count (`wishSpots`), or where a Great Work in hand fits by the hall (`roomForWork`), one draw, none while absent.
  `signs.ts` (no three.js) chooses the signs over the village: one for each cause, at most `MOST_SIGNS`, wishes first.
  The landmark and the Great Works that goods can be brought to now are one cause (`site`): the sign stays with one of them while it can.
  `storeKeeper` in `src/sim/places.ts` is the building a full store shows on; `takerOf` (`src/sim/sites.ts`) is where a full store
  can go: the sentence about it (`roomHelp`) and the hand (`fullFlow` in `guide.ts`, from `MUCH` of a store on, in the first age from `NEARLY_FULL`) both ask it, after a ship that takes the goods.
  **The landmarks** as pictures (their rules: `src/sim/landmarks.ts`): `?landmarks=3` or `?landmarks=hollow_tree:2,ice_cave:1` in the
  address shows them in these steps, whatever the village has.
  The ground is levelled for them in `terrain.ts` and kept clear of trees in `border.ts`; the camera may go `LANDMARK_VIEW` tiles past
  the southern and eastern edges to reach them. `landmarkview.ts` draws them: one draw each up close, one for all from high up, one for
  all in the shadow map; their lamps and steam join the village's own. A step that goes up while the village runs is told of
  (`onStep`, the camera glides there) and springs up as the camera arrives. Whatever goods can be brought to now has a sign beside it
  (`takers` in `renderer.ts`, one sign for all of them), as on the map. Their models are a pack of their own
  (`models-landmarks.bin`), asked for after the first frame and kept offline once a village has them.
  **The Great Works** (`GREAT_WORK_KINDS` in `defs.ts`, `src/sim/greatworks.ts`: a tower and a lift of 3x3 tiles in the valley, a garden in
  the sea at `windGardenSite`, which the ships leave free) are built in eight steps, `<name>_1` to `_8` (their rules: `src/sim/greatworks.ts`).
  The renderer reads `worksToDraw`; before the first step the place in the valley is a building site, and a ring on the water marks that of the garden, which a tap finds (`gardenOpen`). `?works=5` or `?works=tower_of_light:8,sky_lift:3` shows them, whatever the village has.
  The tower is 10 tiles tall and the lift 26: `glideTo` in `main.ts` goes back until all of it shows (`spanFor`).
  `greatworkview.ts` draws them as the landmarks are drawn; its table `LIGHTS` says which lamps burn at which step and light the ground, and
  `MILLS` where the one rotor of the art turns. Each has a pack of its own (`models-<name>.bin`), loaded once its place is chosen or its first goods are there.
  `pick.ts` finds what a finger touches: the nearest model as drawn along the line of sight
  (`GameRenderer.pickBuilding`), floating markers first. With no tool in hand taps go through it, never
  straight to the ground tile, which lies behind a roof; tools still work on the ground.
  `paths.ts` paints the paths in the ground's own shader, in one of the seven `PATH_STYLES` (`EraDef.path`): each
  path tile carries a code of its neighbours (`pathCode`), from which the shader draws kerbs, round corners, ruts,
  rails and lines, over the grass; a tile with no path beside it is a few stepping stones (`pathStones`). `lamplight.ts` is the light of the lamps, a colour for each age (`LAMP_COLORS`), the fires at the doors of the first two ages (`HEARTHS`), and what they throw on the ground (a small texture, laid out
  with the glows of `GLOWS`, which are listed by model).
  `yards.ts` marks the ground between three buildings or more that stand close, from Steam Town on; the same shader paves it (`yardLook`).
  `traffic.ts` is what drives on the paths, only a picture: `Traffic` (no three.js) reads the path codes into networks
  of at least six tiles and drives between markets, stores and workplaces, keeping right and stopping for villagers;
  `stepAside` is where a villager is drawn so that nobody stands in a vehicle; `Vehicles` draws it, one draw for each kind the
  age has (`FLEETS`) and one for the shade. One vehicle for every `TILES_EACH` tiles of street. The tram needs rails, so only paths one
  tile wide carry it, and in a large town it has lines of its own by the hall (`layLines`).
  `countryside.ts` is what the late ages put on the land past the map's edge (`SEEN`: railway, pylons, turbines, sun panels, airships,
  floating gardens): `planCountry` says where, from the land alone, never on land for sale nor before a building,
  and no garden before a landmark or the Wind Garden (on the screen a tile up is a tile back). The railway's line
  (`BorderLand.railZ`) is level ground in every age.
  `visitors.ts` drives the merchant and the caravan in and out over the old western road, at one pace on the screen at
  any game speed: they start early enough to park when `nextAt` comes, or simply appear, and drive off when gone. They keep to paths
  as far as those go (`driveOver`). While they drive they are `Traffic.guests`: vehicles wait for them, villagers step
  aside, and they wait for nobody, because the rules set their time.
  `poses.ts` is what villagers do with their hands (wave, hoe, hammer, saw, sit, fish, play), chosen once for each stop
  from where the rules have them (`choosePose`). No skeletons: the arms are found when a body loads (sleeves must stay
  pieces of their own), the vertex shader turns them, and the pose travels in the whole parts of the cloth colour.
  `GameRenderer.wave(id, seconds)` lets any villager wave; whoever has a wish does so now and then.
  In the rules villagers stay `WORK_SECONDS` where there is something to do (`BUSY` in `citizens.ts`). They roll dice of their
  own there, so where they walk never changes what trade, orders or happiness bring.
- `src/input/` — touch and mouse gestures. A tap acts at once; a second one within `DOUBLE_TAP_MS` zooms.
- `src/ui/` — the DOM interface drawn over the canvas. **Read `docs/menus.md` before you touch a menu.**
  The game is always landscape: canvas and interface sit on one `#stage`, which `styles.css` turns a quarter
  clockwise on an upright screen (iOS home-screen apps cannot lock orientation). Layout inside reads the stage
  (`@container stage`, `cqw`/`cqh`, `--u`), never the viewport; page positions (`clientX`, `getBoundingClientRect`,
  `elementFromPoint`) go through `stage` in `src/ui/stage.ts`.
  `hud.ts` owns the interface: `topbar.ts` (level, goal, resources, tools), `build.ts` (the Build and Plant strips),
  the messages and the label over what was tapped in the village (`labels.ts` says what it shows). `strip.ts` is the shared strip: its row scrolls under the finger, a pull down closes it.
  `panel.ts` is the strip that shows one `PanelView` at a time: `details.ts` (a building, a plot, a resource),
  `hall.ts` (the town hall and what the next one waits for), `school.ts` (what the school teaches, from `researchLines`;
  `techs.ts` its pictures, in the order of `art/build_research_icons.py`), `goals.ts` (behind the goal's flag: the goal and what villagers wish for; anything else that
  asks something of the player joins as a `Wish`, as the season's festival does), `sky.ts` (behind the level: season, weather, what grows faster),
  `mood.ts` (happiness), `settings.ts` (Settings, What's new, backup, cloud save) and `confirm.ts` (a question
  before something that cannot be undone), `orders.ts` (wishes with the caravan, the merchant) and
  `fishbook.ts`, `ships.ts` and `festival.ts`. A view writes its strip with `panel.write(key, …)`, again only when the key changes, and what runs on in it through `panel.dyn`.
  `landmark.ts` is the strip of a landmark or a Great Work: its story and gift over the awning, its steps as pictures of its own models, a crate for each thing it takes, and the time.
  `progress.ts` gives each group of `leftBehind` (`src/sim/eras.ts`) its picture for the hall's strip: the only file
  of the interface that knows what the next town hall waits for.
  `resources.ts` is the only file that knows where the rules keep the four resources and what each is called,
  `trade.ts` the only one that knows how they write down the caravan's order and the merchant's deal.
  `facts.ts` turns what a building does into pictures with numbers. Styles: `menus.css`; `styles.css` holds the
  stage and the guide.
  The guide (`guide.ts`): `guideStep` is the goal's next step, `handStep` that or, in the Hamlet era, the work there is while the
  goal waits, and later food while it is short, what the goal costs (`goalPrice`, kept from wishes) and what villagers wish for;
  `tests/follow.test.ts`, `tests/hand-to-village.test.ts` (the four players of `pnpm balance -- --followers`, nine villages), `tests/hand-to-town.test.ts` and `tests/late-hand.test.ts` play a player who only follows it (`tests/follower.ts`),
  `tests/e2e/late-hand.spec.ts` the same by taps on the screen (what the hand points at must do something: it never goes in a circle), and
  "The hand" in `docs/menus.md` has its rules (never silent while a goal or a wish can be done). It reads where its button is on every update (safe areas can arrive late and
  move the buttons), and keeps its hand and label off the button it points at and its row, and off the goal.
  `newcomer.ts` is who says hello by name on moving in: news until they have been out of the door once.
  A new village starts quietly (`quiet.ts`): each button and number appears when it first means something; browser tests see
  all of them unless they call `waitForGame(page, true)`.
  The village map (`map.ts`, opened by `#btn-town`) is the living world: `main.ts` flies the camera up to `renderer.worldView`
  (`flyUp`, `fitWorld`; `renderer.world` lets the view past the limits of play until it is down again) and the pins come out when it is there.
  They are laid out again only when something they show changed, never per frame. What they lead to comes from
  `src/sim/places.ts` (`places`), the goal's place from `goalplace.ts`. `maptaps.ts` stops the click WebKit sends to a
  button near a tap on the map.
  Edit mode (from the map or a panel's Move) is `editor.ts` (gestures and what the strip offers, `EditView`)
  and `editstrip.ts` (its markup only, on the shared strip). While it is open `main.ts` stops the clock and draws the draft
  (`renderer.continueWith`), and `this.state` stays the old village, so a save, reload or Cancel needs no undoing.
- `src/audio.ts` — the taps' sounds, the one audio context (made at the first tap; iPhone's silent switch and the player's own
  music are respected by the audio session `ambient`) and the one rule for all sound: at most `MAX_VOICES` at once, the world's among them
  (the one that is over soonest gives way), and nothing leaves over -1 dB (`ceiling`). Sound off, or the page hidden, suspends the context;
  with sound off from the start there is none. `src/world-mix.ts` says what one hears of
  the world from where the camera is (pure numbers, 0 is no sound; at most `MOST` layers, thunder counted as one), `src/world-sounds.ts` makes it with
  Web Audio: no files, no nodes for what is not heard, changes only by slow curves. What only the picture knows (lightning, the train) comes
  from `GameRenderer.happening`. Nobody can listen in a test: after a change there, or to a tap's sound, run `pnpm sounds <folder>`
  (`tools/sounds.mjs`; parts of names after it for only those), which plays every layer, every tap and five scenes to WAV, measures loudness, peaks, clicks, voices and loop seams, and
  ends with code 1 when a rule is broken: the loudest 0.05 s of the world at least 5 dB below the tap's (`UNDER_TAP`), the worst click below 6
  (below 9 for the town and the fire, whose voices and sparks have corners of their own).
- `src/moment.ts` — the order of things when an age begins (light, name, out, there, home) and where the camera is; no three.js, so
  `tests/moment.test.ts` plays it. What the age shows is `GameRenderer.stageAge`, `ageScene` and `raiseScene`: for the first two something in the
  village, from Steam Town on the countryside, where each thing waits for its cue (`Countryside.stage`, `raise`, `release`) and then goes on by itself.
  It uses the particles and models that are there, no shader of its own. The line about it is in `AGE_LINES` in `main.ts`.
- `src/main.ts` — wires the above together: game loop, saving, tools.
- `src/keep.ts` — opens the village on this device and never loses it. A save that cannot be read as a whole is put aside
  as it was (`meadowmere.save.kept`) and opens without the part that is wrong (`SPARE_PARTS`: every one may be missing, as in
  older saves) or without buildings nobody knows; if nothing helps, the copy from before the last update opens
  (`meadowmere.save.before`). A village put aside comes back by itself when a newer version can read it and it was played for longer. A new part of the save goes into `SPARE_PARTS` when a village can do without it.
- `art/` — Blender Python that generates every model. `art/common.py` holds the conventions
  (1 unit = 1 tile, front faces -Y, flat colours only). Outputs land in `art/models` (GLB) and
  `art/thumbs` (256 px PNG). These are the sources; the game never loads them directly.
- `art/agekit.py` — the materials, pieces and rules of the seven ages; `art/build_ages_*.py` build every kind in every
  age from it. A new building needs its looks there and a line in `LOOK_FROM`.
  What stands at the water turns to it (`waterTurns` in `renderer.ts`: dock, boathouse, mill, duck house), so players see all
  four of its sides: give its back walls windows or stones too (`back_window`, `back_stones`), and its sign on every side.
  Colour says what a building is for: `generate` gives the shared roof (and brick) materials the colour of the kind's use
  (`USES`, `PAINT`), with the hues of `FAMILY_COLORS`, and homes keep the calm material of their age. So use the shared
  materials for roofs, and a colour of its own for a prop that must not change (`HAY`).
  Every public building hangs out one lamp in the colour of its use (`LAMPS`, `lamp_at_door`; `LAMP_AT` moves one that
  hangs badly). `OWN_LIGHTS` in `pack.ts` lists the lit colours that keep their hue after dark; `LIT_COLORS` all glow warm.
  In the last two ages glass lights up at night (`after_dark`), and only rings of light off the ground shine.
- Two faces of different colours must not lie in one plane where the camera sees them: they flicker. `PLANTED` in `build_buildings.py` holds the
  greens for what is planted for show, and a lamp of `lamp` there also needs a line in `GLOWS` (`renderer.ts`) to light the ground.
- `art/landkit.py` — the shapes, building sites and rules of the landmarks; `art/build_landmarks_{coast,mountains,forest,road}.py`
  build three each: `<name>_0` ruin, `_1` cleared, `_2` being built, `_3` finished (at most 1,500 triangles), each with a `_far` (60).
- `art/build_festivals.py` — the decorations of the season festivals, twelve in all. They stand in every age, so they use no age's materials.
- `art/build_great_works.py` — the Great Works: eight steps of each (at most 2,500 triangles), each with a `_far` (80). They are never turned. No line is thinner than
  `LEAST`, rings of light on the ground or the water are only painted, and a glow of `LIGHTS` (`greatworkview.ts`) stands only where the model has a lamp. Snow covers what is lower than a fifth of a tile, so a flat building site needs a raised rim and a flag (`bank`, `pennant`). Its `MILLS` and that of `greatworkview.ts` must agree.
- The hall of the last age wears its stars: `hall_stars_a7`, `_2` to `_5` (`art/build_ages_homes.py`, `hallStarsModel` in `looks.ts`), laid over it by `extraOf` in `renderer.ts`.
- `art/build_icons.py` renders the pictures of the interface, `python tools/icons.py` (needs Pillow) packs them: `village.webp` before play, at most 125 KB,
  new ones at the end; `emblems.webp`, the emblems of the ages (`emblem(age)` in `src/icons.ts`), when the first of them shows.
- `art/build_ages_leisure.py` — the church, the bandstand and the fair of the later ages: three looks beside the first one, which names no age;
  `LOOK_SHARED` (`looks.ts`) says which look belongs to which age.
- Homes are warm in every age (`BOARDS`, `CORAL`, `APRICOT`, `CREAMY`); green roofs belong to the services. From the Steam Town on `sturdy` makes every
  line at least `LINE` wide and `close_joints` leaves no gaps between bricks and planks, or they blink on a phone; `lighten` takes hidden faces off the homes.
- `art/build_people.py` — the villagers: two bodies and three hats for each age, and the heads every age shares. In a body
  plain white is the cloth that takes the villager's colour (`CLOTH_COLORS`); `markDyed` in `models.ts` keeps the rest.
- `art/build_land.py` — what the last four ages put on the land outside the town.
- `art/build_vehicles.py` — the vehicle of each age (three kinds in Steam Town, each one draw), the merchant's
  and the caravan's (its stop is built without it).
- `art/build_face.py` — the app icon and the loading picture, rendered from the game's own models into `art/face/` (not committed);
  `python tools/face.py` cuts the sizes in `public/icons/` from them. Upright phones show the same picture, because the stage is turned.
- `tools/assets.mjs` — plain Node, no dependencies, run by a Vite plugin on every `pnpm dev` and
  `pnpm build`: packs the GLBs into gzipped packs (`ALL_PACK_FILES` in `src/render/pack.ts`, which reads them:
  `models-base.bin`, one for each age, the festivals, the landmarks and each Great Work) and ships 176 px copies of only the thumbnails the menus show. Nothing generated is committed, so it
  cannot fall behind the GLBs, and a machine without Blender builds the game from what is in `art/`.
- `public/probe.html` — standalone page that measures the real frame rate on a phone.
- `src/phone-check.ts` — the phone check (Settings, Looks, five quick taps on the version): the camera flies over the player's own village
  by itself (`PARTS`: normal, close, from high up, the map, normal again for the heat), then one word (`judge`) and "Copy report" (`report`: no
  personal data, nothing is sent). It plays on a copy (`Game.check` in `main.ts`): the village stands still and is not saved meanwhile.
  `window.meadowmere.startCheck(0.15)` runs a short one.
- `tests/shared.test.ts` — meshes that draw a stretch of a shared geometry. `tests/world-mix.test.ts`, `tests/world-sounds.test.ts` — what one hears where and when, and that silence costs nothing. `tests/bank.test.ts`, `tests/woods.test.ts` — the drawn bank keeps off trees, the woods past the map close without a line. `tests/countryside.test.ts` — what the late ages put outside the town, in six villages. `tests/moment.test.ts` — the moment an age begins. `tests/slide.test.ts` — how the hand that teaches the stroke moves, and that a quick finger misses no field. `tests/phone-check.test.ts` — the phone check: arithmetic, plan, word, report. `tests/sim.test.ts` — the rules. `tests/menus.test.ts` — what the menus read: resources, facts, pictures, font. `tests/regions.test.ts` — the outer regions, caravans, the camera limits. `tests/water.test.ts` — fish, the fish book, water buildings, leisure on the water. `tests/coast.test.ts`, `tests/shore.test.ts` — the coast, and saves from before the sea. `tests/vista.test.ts` — the weather's plan, fog, the snow line and wind. `tests/research.test.ts` — research, every effect, the hall's key technologies, saves from before it. `tests/hands.test.ts` — buildings that look after themselves, storage limits, saves. `tests/requests.test.ts` — what villagers wish for, each kind, saves, old order boards. `tests/festival-rules.test.ts` — the season's festivals (`tests/festivals.test.ts` is their art). `tests/ships.test.ts` — the ships that want something: each kind, when they come, presents, saves. `tests/first-minutes.test.ts` — the first 15 minutes of a player who only follows the guide (`tests/follower.ts`). `tests/resources.test.ts` — the four resources, helpers, and that nothing comes from nothing. `tests/upkeep.test.ts` — nothing left behind, improvements that take time. `tests/levels.test.ts` — a level for every age, prices, building at the level of the age, every old kind in every era. `tests/improve.test.ts` — improving all buildings of a family. `tests/stroke.test.ts` — when the hand shows the stroke over the fields, and that it does so within ten minutes in new villages. `tests/keep.test.ts` — a town and a Sky City open with any part of their save damaged. `tests/goals-paid.test.ts` — a goal that is done is paid at once; saves from before the goals round the first hall changed. `tests/first-half-hour.test.ts` — a reward at least every seven minutes, and what the hand shows after the first hall. `tests/first-visits.test.ts` — the first four visits of a player who comes for half an hour at a time and is slow: the hall in two of them, a reward every seven minutes, no goal that stands too long; run it before every change to the goals or the first two ages. `tests/seeds.test.ts` — the seed that suits a player. `tests/thanks.test.ts` — when a villager says thank you, and for what. `tests/hand-and-stars.test.ts` — lending the builders a hand, the stars of the hall. `tests/sim-cache.test.ts` — the indexes the rules look buildings up in. `tests/helpers.ts` — `improve`, `put`, `catchUp` and other small helpers for tests. `tests/old-saves.test.ts` — real saves from before the four resources (`tests/fixtures/`). `tests/boundaries.test.ts` — fence and wall pieces. `tests/pack.test.ts` — the model pack against
  its sources in `art/`. `tests/thumbs.test.ts` — the thumbnails the same way, beside it, because two of its tests build every picture. `tests/landmarks.test.ts` — where the landmarks stand, over 400 villages and the old saves. `tests/restoring.test.ts` — the landmarks' numbers, goods, steps, gifts, goals, workers and saves. `tests/works.test.ts` — the rules of the Great Works. `tests/greatworks.test.ts` — where the Wind Garden lies, how the Great Works are drawn and lit. `tests/places.test.ts` — the map's geometry, the places it lists, picking by line of sight. `tests/e2e/` — the browser play tests.

## Rules for every agent, on every machine

- **Commits are signed and carry no co-author line.** No `Co-Authored-By`, no "generated with"
  footers. If this machine cannot produce a signature GitHub verifies, say so instead of pushing.
- **Land through a pull request and the merge queue; never push to `main`.** Work on a branch
  rebased onto `origin/main`, push signed commits, open a pull request, and make sure CI is green.
  The queue bot in `.github/workflows/auto-queue.yml` puts ready pull requests into the merge queue
  automatically, or you can run `scripts/queue-pr <number>` yourself. The merge queue tests each
  entry on top of the entries ahead of it and squash-merges it into `main`, with GitHub signing the
  squash commit. If the queue drops a pull request for a real merge conflict, its author must rebase
  onto `origin/main` and push again.
- **Clean up remote branches after merge.** Confirm the pull request merged and GitHub removed
  its branch from `origin`. If your branch remains at the merged head, delete it from `origin`.
  Never manually delete someone else's branch or a branch with newer work. Leave local branches alone.
- **Target is iPhone Safari at 60 fps, 120 where the phone allows.** Keep per-frame work free of
  allocations, keep draw calls low (one instanced draw per model per visible chunk, one per model when zoomed
  far out), and do not add dependencies
  without a clear need.
- **The simulation stays independent of rendering.** If a feature needs both, put the rule in
  `src/sim/` and the picture in `src/render/`.
- **Original art only.** Do not copy the look, names or characters of existing games.
- **Verify before reporting.** Run `pnpm test`, `pnpm build` and `pnpm test:e2e`; for anything
  visible, look at it running in the WebKit iPhone profile (`window.meadowmere` is the running
  game, `window.meadowmere.advance(seconds)` runs the village forward). Say plainly what you
  could not check (nobody but the owner can test on the real iPhone).
- **Tell players what changed.** Every pull request that changes something a player can see or
  feel adds a short plain line to `src/ui/changelog.ts` (the top entry if it is still the same
  day, else a new entry with a new id at the top). The game shows unread entries as "What's new"
  after an update, and in Settings.
- **Game speed:** Choose 1× to 60× in Settings. Speed travels with the village save.
  Never change numbers in
  `defs.ts` to make testing quicker.
- **Numbers live in `src/sim/defs.ts`.** Costs, times, yields and levels are tuned there by the
  balance bot; do not scatter them through the code.

## How the owner wants work distributed

Development is spread across three machines (MacBook, AMIT-PC, a Linux cloud box) and several
models (Claude Fable and Opus, GPT Astra, Gemini Neon and Helium), by expertise and availability,
to balance load. Claude Opus leads the game and makes or decides its graphics; Astra and Neon help (Neon with rules
and performance, not with 3D work). Remote machines work from this repository: clone, branch, push, pull request.

All three machines push signed commits that GitHub verifies. One difference: the MacBook's
GitHub sign-in cannot push commits that create or change files under `.github/workflows/`;
make those changes from AMIT-PC or the cloud box. Playwright's WebKit is on the MacBook and
AMIT-PC; the cloud box has Chromium only. Run browser tests on AMIT-PC or let GitHub run them, not on the MacBook:
they overloaded it. There, run only light checks (unit tests, type checks) and one Blender job at a time.
