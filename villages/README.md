# Late villages of the seven ages

Only to look at and to test with. This branch never goes to `main`.

The balance bot (an active player, village 101) played them with the rules of `feat/seven-ages`: festivals, landmarks
paid with coins, no Great Works yet. In `green-city-late` the next town hall can be raised at once.

| File | Age | Play time | Villagers | Coins | Buildings |
|---|---|---|---|---|---|
| `green-city-early` | Green City | 15 h 56 min | 231 | 82,103 | 198 |
| `green-city-late` | Green City | 22 h 57 min | 264 | 46,126 | 224 |
| `sky-city-early` | Sky City | 23 h 13 min | 264 | 72,145 | 226 |
| `sky-city-late` | Sky City | 25 h 30 min | 265 | 19,731 | 231 |

- **`.txt`** is a backup. Copy the whole text and paste it in the game's Settings under "Bring back".
- **`.json`** is the save itself. In a test, put it into the local storage under `meadowmere.save.v1` before the game starts.

Make more with `pnpm balance -- --hours 26 --seeds 101 --styles attentive --saves <folder>`.
