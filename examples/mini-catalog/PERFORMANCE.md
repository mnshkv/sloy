# Sloy mini-catalog benchmark

- Version: `0.2.0-rc.3`, commit `dcb24e9ff27b726ace8f006d0a6cba1a623f55b5`, created 2027-01-01T17:34:53.270Z
- Environment: Apple M3, v22.18.0, rustc 1.101.0 (4fe83d837 2026-12-22), Playwright 1.64.1
- Settings: launches 24, every 6, actions 20, warmup 6, cycles 20
- Ranking: nearest-rank, ceil(p * n), no exclusions. ms.
- Clock: Performance.now() from navigation; commits are IndexedDB complete events. Frame is a requestAnimationFrame callback, not pixels.

## Publication

| Variant | Code gzip | JS | CSS | Wasm | Total raw | Total gzip |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 275898 | 80314 | 54073 | 141511 | 975678 | 277261 |
| full-embedded | 277174 | 81590 | 54073 | 141511 | 979292 | 278539 |
| full-photos | 275937 | 80314 | 54073 | 141550 | 975834 | 277300 |
| full-photos-embedded | 277213 | 81590 | 54073 | 141550 | 979448 | 278578 |
| stack | 193928 | 42971 | 20399 | 130558 | 599163 | 195285 |
| stack-embedded | 195241 | 44284 | 20399 | 130558 | 602774 | 196601 |
| stack-photos | 194930 | 43664 | 20566 | 130700 | 602464 | 196291 |
| stack-photos-embedded | 196192 | 44926 | 20566 | 130700 | 606074 | 197553 |

## Compact profiles

| Profile | JS gzip | CSS gzip | Modules |
| --- | ---: | ---: | ---: |
| page | 31629 | 13990 | 31 |
| stack | 41691 | 19971 | 36 |

## chromium 156.0.8078.4

Cold start (ms, p50 / p95):

| Variant | Items | ready | contentReady | initialCommit |
| --- | ---: | ---: | ---: | ---: |
| full | 1000 | 52.2 / 69.6 | 67.6 / 87.5 | 70.3 / 89.2 |
| full | 10000 | 53.2 / 75.9 | 68.8 / 95.2 | 71 / 101.9 |
| full-photos | 1000 | 51.8 / 68.7 | 67.3 / 86.6 | 69.6 / 96.8 |
| full-photos | 10000 | 53.6 / 74.6 | 68.7 / 92.3 | 71.1 / 100.3 |
| stack | 1000 | 44.9 / 67.8 | 60 / 78.3 | 66.6 / 83.1 |
| stack | 10000 | 45.6 / 58.9 | 61 / 77.3 | 66.9 / 82.8 |
| stack-photos | 1000 | 44.4 / 53.7 | 59.3 / 72.1 | 66.4 / 80.4 |
| stack-photos | 10000 | 44.1 / 63.1 | 59 / 80.2 | 65.7 / 83.4 |

Toggle a favorite (ms, p50 / p95):

| Variant | Items | sync | frame | commit |
| --- | ---: | ---: | ---: | ---: |
| full | 1000 | 0.5 / 0.8 | 16.7 / 17.4 | 1.2 / 1.9 |
| full | 10000 | 0.5 / 0.9 | 16.7 / 17.5 | 1.2 / 2.4 |
| full-photos | 1000 | 0.6 / 1.1 | 16.6 / 17.6 | 1.3 / 2.7 |
| full-photos | 10000 | 0.6 / 0.8 | 16.6 / 17.6 | 1.3 / 1.8 |
| stack | 1000 | 0.5 / 0.7 | 16.6 / 17.5 | 1.1 / 1.6 |
| stack | 10000 | 0.5 / 0.6 | 16.6 / 17.3 | 1.2 / 1.6 |
| stack-photos | 1000 | 0.5 / 0.6 | 16.6 / 17.3 | 1 / 1.3 |
| stack-photos | 10000 | 0.5 / 0.6 | 16.7 / 17.4 | 1.1 / 1.3 |

## webkit 27.2

Cold start (ms, p50 / p95):

| Variant | Items | ready | contentReady | initialCommit |
| --- | ---: | ---: | ---: | ---: |
| full | 1000 | 83 / 104 | 104 / 119 | 119 / 135 |
| full | 10000 | 83 / 112 | 104 / 135 | 118 / 151 |
| full-photos | 1000 | 83 / 96 | 105 / 116 | 120 / 131 |
| full-photos | 10000 | 83 / 101 | 104 / 126 | 118 / 147 |
| stack | 1000 | 58 / 75 | 79 / 90 | 91 / 104 |
| stack | 10000 | 58 / 70 | 77 / 92 | 89 / 106 |
| stack-photos | 1000 | 58 / 67 | 77 / 89 | 89 / 101 |
| stack-photos | 10000 | 57 / 81 | 78 / 98 | 90 / 116 |

Toggle a favorite (ms, p50 / p95):

| Variant | Items | sync | frame | commit |
| --- | ---: | ---: | ---: | ---: |
| full | 1000 | 1 / 2 | 17 / 18 | 2 / 6 |
| full | 10000 | 1 / 2 | 17 / 17 | 2 / 7 |
| full-photos | 1000 | 1 / 2 | 17 / 17 | 2 / 5 |
| full-photos | 10000 | 1 / 2 | 17 / 17 | 2 / 3 |
| stack | 1000 | 1 / 2 | 17 / 17 | 2 / 4 |
| stack | 10000 | 1 / 2 | 17 / 18 | 2 / 3 |
| stack-photos | 1000 | 1 / 2 | 17 / 17 | 2 / 3 |
| stack-photos | 10000 | 1 / 2 | 17 / 17 | 2 / 3 |

## Budgets

- Publication: {"codeGzip":{"full":285000,"stack":200000},"embeddedOverhead":2000,"photosOverhead":1500,"stackRatioOfFull":0.95}
- Compact profiles: {"page":{"jsGzip":34000,"cssGzip":15000},"stack":{"jsGzip":44000,"cssGzip":21000}}
- Runtime: {"minLaunches":6,"p50":{"ready":150,"contentReady":180,"initialCommit":200,"sync":8,"frame":25,"commit":12},"p95":{"ready":300,"contentReady":350,"initialCommit":400,"sync":20,"frame":35,"commit":30}}
- Baseline tolerances: {"p50":0.25,"p95":0.5}
