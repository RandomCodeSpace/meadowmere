# Balance bot

The balance bot runs scripted human players against the real simulation in `src/sim/` (`stepEconomy`, `placeBuilding`, `upgradeBuilding`, `buyPlot`, `giveRequest`, `fillOrder`, `swapWithMerchant`). It reports pacing, resource curves, upgrade tier timing, goal stalls, and building value in both terminal text and JSON.

## Usage

```bash
pnpm balance -- --hours 2 --seeds 101
pnpm balance -- --quick --out /tmp/before.json
pnpm balance -- --compare /tmp/before.json /tmp/after.json
pnpm balance -- --hours 4 --seeds 101,202,303 --jobs 4 --out /tmp/balance.json
```

Flags:

- `--hours <n>`: simulated horizon in hours for every style (default `2`).
- `--seeds <a,b,c>`: comma-separated world seeds (default `101,202,303`).
- `--quick`: short tuning preset using two villages (`101,202` unless `--seeds` is set).
- `--jobs <n>`: maximum worker threads (default half of available CPU cores); workers run at low OS priority and print one-line progress to `stderr`.
- `--compare <before.json> <after.json>`: compare two saved balance JSON files in one command and exit without running simulations.
- `--apm <n>`: maximum actions per active minute for active styles; `casual_30m` plays 30-minute sittings at a slower pace and occasionally forgets checks, with no time passing between sittings (default `24`).
  Before every change to the goals or the first two ages look at it too: `runs[*].goalStood` is how long each goal was up, `runs[*].rewardGap` the longest time in the first two ages
  without a goal paid, a level or a villager's thanks (`tests/first-visits.test.ts` holds both). It collects from pens before it harvests, even when the village is hungry: a player who follows the hand does better.
  The bot's players do not use the hand. A player who does is `tests/follower.ts`: see "Players who follow the hand".
- `--stall-minutes <n>`: active minutes without goal progress before recording a stall (default `10`).
- `--followers [<n>]`: play the players who follow the hand instead, in `n` villages (default 9), and nothing else (see below).
- `--no-landmarks`: the players leave the landmarks alone, to compare the pace with and without them.
- `--saves <folder>`: leave each village there as it stood at the start and the end of each age: `<style>-<seed>-age<1..7>-<start|end>.json`
  (the save) and `.txt` (a backup, to load in the game's Settings). At an end the next hall can be raised that moment.
- `--styles <a,b>`: optional comma-separated subset of strategy IDs to run.
- `--loopholes`: also run the generic loophole hunt (`tools/balance/loopholes.ts`) and include findings in the report.
- `--loopholes-only`: run only the loophole hunt across saved states (fresh, early, mid, late) and exit.
- `--out <path>`: destination path for the JSON report (default: `balance.json` in a new temporary folder; its path is printed).

## Players who follow the hand

`pnpm balance -- --followers` plays four players who only do what the hand points at, in nine new villages, in about 15 seconds: a tap every 0.9 seconds (very quick), every
2.5 (quick), every 10 (very slow), and one who plays 40 seconds and looks away for 60. For each it prints when the hand showed the stroke, when the Village came, the goal that stood longest,
hunger, and the longest time in which something ripe had room in the store and the hand showed nothing. Look at it before every change to the hand, the goals or the first two ages. `tests/hand-to-village.test.ts` holds the same players (`playFollower`) to their limits: a Village within 45 minutes for
the slow ones; for the very quick one no goal of the first ten minutes over four minutes, and the stroke shown within ten;
and for all of them never more than 15 seconds of that silence. These players see every lesson the rules allow. On the screen a button or a roof can be in front of the fields, so with real taps
it comes later or not at all: `playFollower(…, false)` plays somebody who never sees it.
A quick player finds other faults than a slow one: their store is full from minute five on, and they stand still when something big waits for room.

`tests/follower.ts` plays somebody who only does what the hand points at, at any pace. It builds where the hand builds (`siteFor` in `src/ui/guide.ts`), and every
test and measure with a follower must do so. Until #161 (23 December 2026) it built on the nearest free ground instead, edge to edge, where the hand left a tile of room.
That hid two faults: fields lay scattered, so that nobody was shown the stroke, and in about one village in nine the last home stood out of reach of a well.
So do not compare with these numbers from before it:

- the minutes to the Village and the Town of every follower (quick, slow, very slow, and the one who often looks away) in #153, #158 and #160, "nobody over 90 minutes" among them;
- what `first-minutes`, `first-half-hour`, `hand-to-town` and `late-hand` in `tests/` found up to then. All four pass with the real places too.

The numbers of the bot's own players hold, the attentive one and the 30-minute player (`casual_30m`) among them: they choose their places themselves.
With the real places, and room kept for the goal's harvest, the first hall stands after 23 minutes for the very quick follower, 24 for the quick one, 36 for the very slow one
and 36 for the one who looks away (the middle of 27 villages; the slowest of all takes 43). Nine villages are too few to judge a minute for the quick ones: compare 27 (`--followers 27`).

## Generic discovery from `defs.ts`

`tools/balance/catalog.ts` derives all roles from `src/sim/defs.ts` instead of hard-coding names:

- **Upgrade tiers**: walked from `BuildingDef.upgradeTo` and `BASE_KIND`. Any new tier (such as tier 3 or tier 4 buildings) appears automatically in `upgradeAnalysis`, `upgradeMedianWall`, and `pickUpgradeCandidate`.
- **Producers & recipes**: any buildable with `produce` is collected, traded, built, and analyzed automatically (animal pens, quarries, fisheries, or foragers). Recipe inputs (`produce.input`) and building good costs are discovered generically from `defs.ts` without naming goods, so upstream producers, input crops, and material reserves adapt automatically when goods or recipes change.
- **Storage and goods capacity**: discovered from `storage` and `goodsStorage`.
- **Services and decor**: discovered from `waterRadius`, `marketRadius`, `beauty`, `beautyRadius`, `onWater`, and `category`.
- **Crops and goods**: discovered from `CROPS`, `CROP_ORDER`, and `GOODS`.
- **Map size and land**: `tools/balance/planner.ts` reads `MAP_W`, `MAP_H`, `PLOT_SIZE`, `PLOT_COUNT`, and `plotRect`, scanning inside owned plot bounds so larger maps (such as 96x96) and new regions require no planner edits.

## Things to do

`tools/balance/things.ts` looks every four seconds of play at how many different useful things a player could do (`usefulThings`: harvest, collect, sow, fish, each wish that can be granted now, improve, lending the builders a hand, research, the goal, a home, land, a caravan, the merchant). What can always be had for a few coins and nobody needs, such as another haystack, does not count. The report shows the share of play with at least three and with none, the longest stretch with fewer than three and with none in each era, the share with fewer than two (what saving for a big price feels like), and the share with at least three within the last 30 seconds: a quick player leaves nothing open for long, so the first number alone looks worse the better they play. The aim is 85% in every age.

## The ages

`tools/balance/ages.ts` keeps one row for each age (`runs[*].ages`): how long it lasted, coins and taps a minute, the longest time between two taps, wishes an hour and their share of the coins, the coins left at the end and what the next hall waited for. The table "Ages" of the report is what the prices are tuned with: `IMPROVE_COINS`, `IMPROVE_MATERIAL` and the row of the town hall in `defs.ts`. The goal, for the attentive player over nine villages (`--seeds 101,202,303,404,505,606,707,808,909 --hours 26 --styles attentive`): Village 24 to 30 minutes, Town 2.5 hours, Steam Town 5.5, Electric City 10, Green City 16, Sky City 24.

## Adding a strategy

1. Add a new `StrategySpec` entry to `defaultStrategies()` in `tools/balance/strategies.ts`:
   - Set `id`, `description`, `sensible` (`true` for human styles included in building verdicts, `false` for diagnostic baselines), and `kind` (`'attentive' | 'farmer' | 'builder' | 'trader' | 'greedy' | 'careless'`).
   - Configure `session` (`activeSeconds`, `awaySchedule` for the time the game is closed in between, `horizonSeconds`, `actionsPerMinute`, `lookIntervalSeconds`).
   - Tune behavior with `maxHomes`, `targetFieldsMin`, `targetFieldsMax`, `preferWorkplaces`, `decorVariety`, `proactiveDecor`, `landTightShare`, `landSpareMultiple`, `cropMode`, and `upgradeWeights`.
2. If the strategy needs new decision logic, add a pure helper in `tools/balance/strategies.ts` and export it so `tests/balance.test.ts` can cover it directly.
3. Run `pnpm test` and `pnpm balance -- --hours 2 --seeds 101 --styles <your-id>` to check pacing and runtime.

## Diffing before and after a rule change

Save a baseline JSON report before editing `src/sim/defs.ts` or `src/sim/`, then run again after the change:

```bash
pnpm balance -- --hours 4 --seeds 101,202,303 --out /tmp/before.json
# make rule or defs.ts changes
pnpm balance -- --hours 4 --seeds 101,202,303 --out /tmp/after.json
```

The text report's **Era pacing** table gives each style's median time to each settlement era (with
how many seeds reached it, and active time for away schedules); in JSON it is
`strategies[*].upgradeMedianWall[<era hall>]` (`townhall_2` … `townhall_7`). Eras pace over hours
for active styles, so use a longer horizon to see the last ages, e.g. `--hours 26`.

The **Research** lines give, for each style, how long the village stood ready for each next hall but for
its research (the longest of all seeds, active time), how much of the time a research went on or was
there to start, and when each technology was found out (`runs[*].research`, kept by
`tools/balance/research.ts`). `runs[*].totalAutomated` counts the harvests and batches the hands
brought in. Styles find out what the hall or a goal asks for first, then whatever costs half their purse
at most; casual styles give every field a crop to keep, active styles half of them. Set `research: false`
on a strategy to play without it (it then stays a hamlet).

The **Landmarks and Great Works** lines give, for each style, how long the next hall waited for wood or stone that had gone
there (the longest of all seeds), how much of the time a landmark was being worked on or could be, when each was finished, and
what they took in each age in how many trips (`runs[*].landmarks`, kept by `tools/balance/landmarks.ts`). Styles bring a load
as soon as the stores can spare one, but no wood or stone that they keep for the goal or the hall. Set `landmarks: false` on a strategy to play without;
its players pass the landmark goals by, unpaid. Two villages alone move an era by some 3 minutes either way, so
compare several before believing a difference.

The **Ages** lines give, for each style and age, how long it took, taps a minute and the longest time between two, what came in,
the wishes, how much of the time the stores of food, wood and stone were full (what is made then is of no use), and what the
next hall waited for (`runs[*].ages`, kept by `tools/balance/ages.ts`).

The **Taps** lines give, for each style and age, the ten most frequent things a tap did, what was built and improved most (a
village's number), where the coins went, the longest time from one purchase to the next, and the dearest single thing in minutes of what
comes in (`runs[*].acts`, kept by `tools/balance/acts.ts`). What costs less than half a minute of that is no purchase: nobody saves for it.

Compare `strategies[*].levelMedianWall`, `strategies[*].upgradeMedianWall`, `strategies[*].stallSummary`, `strategies[*].curves`, and `neverWorthBuilding` across the two files.
