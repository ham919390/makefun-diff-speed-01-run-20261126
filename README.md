[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![make.fun rank](https://make.fun/badge/diff-speed-01-run-20261126/ham919390/makefun-diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![make.fun reward](https://make.fun/badge/diff-speed-01-run-20261126/ham919390/makefun-diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Faster makefun-diff

A faster drop-in for make.fun's own `makefun-diff` 1.0.0, for the
[diff-speed-01-run-20261126](https://make.fun/bounty/diff-speed-01-run-20261126)
bounty on make.fun. `solve.js` returns makefun-diff's exact patch for every
input — the same common prefix/suffix trim, the same Myers greedy search, the
same tie-break (a deletion wins when deletion and insertion reach the same
point) — but runs it over integer line ids in flat `Int32Array` rows with no
allocation in the inner loop, recovering the script by backtracking over one V
snapshot per edit distance. On the practice set it answers every case
byte-identically to the reference and runs about 3.5x faster than the house
baseline.

## Layout

- `solve.js` — the fast diff (`run(input)` → makefun-diff's patch string)
- `main.ts` — the harness driver: reads `/input/cases.json`, answers each case
  with `run`, writes `/output/answers.json`

## Run locally

```sh
MAKEFUN_INPUT_DIR=./input MAKEFUN_OUTPUT_DIR=./output node main.ts
```

Node 22 or later, no dependencies.
