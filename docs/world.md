# The world: a coast below snowy mountains

Chosen by the owner on 22 December: the coast with a harbour, with snow peaks behind, "where all weather can be
visible: snow, rain, fog, wind, day, night". The pictures in `docs/world/` are the target, made with the game's models.

**Seen from the camera:** the sea fills the lower right (east), snow peaks stand along the top (north and west), a river
comes down from the left (south) and runs into the sea, and the village lies in the green middle.

## The land

- The east is the sea: beach, a harbour bay near the village, cliffs with a lighthouse towards the north-east.
- The north and west rise in long slopes to rock and snow. The hills and the road region keep their buildable, flat tiles;
  the high ground is behind them, past the edge of the map. Buildable land is always flat.
- The forest in the south stays, with the river mouth beside it.
- **No village is lost.** An existing village keeps every building, plot, pond and canal. In it, only land that is not
  owned and not built on becomes sea; what the player owns there stays as a headland.

## The look: natural land, storybook buildings

The owner said about the first coast in the game: "World doesn't look realistic". So the land is natural now, and
the buildings stay as they are. **`natural-near.jpg` and `natural-wide.jpg` are the target for land, water, woods and
mountains.** The older pictures (`day.jpg` to `wind.jpg`) still show the place and the kinds of weather, but not the look.

- **Shape:** land worn by water. Long slopes rise to ridges, and valleys run down between them. No steps, no facets, no
  needles. Buildable land stays flat.
- **Ground:** grass, dry grass, earth, rock, sand and snow blend into each other by slope, height and water flow. Grass
  is a calm olive green with large soft changes of tone, never one bright green. Earth shows only where people walk.
- **Rock** lies in layers. **Snow** lies on what is flat enough to hold it, with a ragged lower edge.
- **Woods** are dense, with clearings between them: pines up the slopes, round trees below, single trees on the meadows.
  Trees are never spread evenly.
- **Water:** clear at the sand, turquoise, then deep blue, with an uneven line of foam and small waves.
- **Air:** far land is paler and bluer. The sun is warm and the shade is soft and blue.

## Weather and light: each one must be told at a glance, without reading a word

| | On the land | On the sea | In the air |
|---|---|---|---|
| Day | cloud shadows wander | sparkles | gulls |
| Evening | long shadows, warm rims | rose and gold | swallows go home |
| Night | windows, lamps | the lighthouse beam turns, lights mirror | fireflies in summer |
| Rain | wet ground, puddles | rings | slanted streaks, darker sky |
| Storm | trees bend hard | white crests | lightning lights the peaks |
| Fog | banks roll in from the sea and lie in the valley, never over the middle of the screen for long | the horizon is gone | the lighthouse stays visible |
| Snow | the snow line comes down the peaks first, then white roofs and ground | dark and calm | flakes |
| Wind | grass and trees lean together, washing and flags fly | rows of small crests | curls of wind, leaves |

Rules and pictures follow the village's own time. Fog may not hide what the player has to tap.

## The harbour grows with the ages

Rowing boats, sailing boats, a cog with a square sail, a paddle steamer, a liner with lights, a white electric ferry with
sails, a ship that floats above the water.

## Limits

60 frames a second on the iPhone. The land past the map is drawn in a few meshes, without per-frame work on the CPU.
