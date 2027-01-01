# Sloy mini-catalog benchmark

- Version: `0.2.0-rc.3`, commit `4c70c39bd42beccb1d1366d2830068f84a9de351`, created 2027-01-01T17:40:07.508Z
- Environment: Apple M3, v22.18.0, rustc 1.101.0 (4fe83d837 2026-12-22), Playwright 1.64.1
- Settings: launches 24, every 6, actions 20, warmup 6, cycles 20
- Ranking: nearest-rank, ceil(p * n), no exclusions. ms.
- Clock: Performance.now() from navigation; commits are IndexedDB complete events. Frame is a requestAnimationFrame callback, not pixels.

## Publication

| Variant | Code gzip | JS | CSS | Wasm | Total raw | Total gzip |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 272559 | 80314 | 50734 | 141511 | 902718 | 273925 |
| full-embedded | 273835 | 81590 | 50734 | 141511 | 906332 | 275199 |
| full-photos | 272598 | 80314 | 50734 | 141550 | 902874 | 273964 |
| full-photos-embedded | 273874 | 81590 | 50734 | 141550 | 906488 | 275238 |
| stack | 192666 | 42971 | 19137 | 130558 | 570393 | 194030 |
| stack-embedded | 193979 | 44284 | 19137 | 130558 | 574004 | 195343 |
| stack-photos | 193683 | 43664 | 19319 | 130700 | 573694 | 195047 |
| stack-photos-embedded | 194945 | 44926 | 19319 | 130700 | 577304 | 196310 |

## Compact profiles

| Profile | JS gzip | CSS gzip | Modules |
| --- | ---: | ---: | ---: |
| page | 31629 | 13288 | 31 |
| stack | 41691 | 18732 | 36 |

## chromium 156.0.8078.4

Cold start (ms, p50 / p95):

| Variant | Items | ready | contentReady | initialCommit |
| --- | ---: | ---: | ---: | ---: |
| full | 1000 | 52.8 / 61.6 | 68.8 / 78.1 | 71.4 / 84.7 |
| full | 10000 | 54.7 / 60 | 71.3 / 76.9 | 78.7 / 83.5 |
| full-photos | 1000 | 54.4 / 66.5 | 69.9 / 83.6 | 72 / 88.7 |
| full-photos | 10000 | 53.1 / 67.7 | 69.4 / 84.7 | 73.1 / 87.5 |
| stack | 1000 | 45.7 / 51.9 | 60.8 / 69.1 | 66.5 / 71.5 |
| stack | 10000 | 45.2 / 51.9 | 60.6 / 67.3 | 66.3 / 69.9 |
| stack-photos | 1000 | 44.9 / 50 | 59.7 / 65.9 | 66.3 / 68.5 |
| stack-photos | 10000 | 46.3 / 51.7 | 62.1 / 68.4 | 67.2 / 70.9 |

Toggle a favorite (ms, p50 / p95):

| Variant | Items | sync | frame | commit |
| --- | ---: | ---: | ---: | ---: |
| full | 1000 | 0.5 / 0.6 | 16.7 / 18.3 | 1 / 1.3 |
| full | 10000 | 0.5 / 0.6 | 16.6 / 17.7 | 1 / 1.3 |
| full-photos | 1000 | 0.5 / 0.6 | 16.7 / 18.3 | 1.1 / 1.3 |
| full-photos | 10000 | 0.5 / 0.6 | 16.6 / 17.9 | 1 / 1.2 |
| stack | 1000 | 0.5 / 0.6 | 16.6 / 18.1 | 1 / 1.3 |
| stack | 10000 | 0.5 / 0.6 | 16.6 / 18 | 1.1 / 1.4 |
| stack-photos | 1000 | 0.4 / 0.6 | 16.6 / 18.1 | 1 / 1.3 |
| stack-photos | 10000 | 0.4 / 0.6 | 16.7 / 18.1 | 1 / 1.3 |

## webkit 27.2

Cold start (ms, p50 / p95):

| Variant | Items | ready | contentReady | initialCommit |
| --- | ---: | ---: | ---: | ---: |
| full | 1000 | 77 / 99 | 97 / 119 | 115 / 138 |
| full | 10000 | 79 / 100 | 100 / 122 | 117 / 140 |
| full-photos | 1000 | 77 / 93 | 97 / 114 | 114 / 133 |
| full-photos | 10000 | 78 / 98 | 98 / 112 | 116 / 132 |
| stack | 1000 | 54 / 70 | 74 / 90 | 87 / 102 |
| stack | 10000 | 56 / 69 | 75 / 90 | 88 / 105 |
| stack-photos | 1000 | 54 / 77 | 74 / 98 | 88 / 113 |
| stack-photos | 10000 | 55 / 79 | 75 / 93 | 87 / 105 |

Toggle a favorite (ms, p50 / p95):

| Variant | Items | sync | frame | commit |
| --- | ---: | ---: | ---: | ---: |
| full | 1000 | 1 / 2 | 17 / 18 | 2 / 4 |
| full | 10000 | 1 / 2 | 17 / 18 | 2 / 3 |
| full-photos | 1000 | 1 / 2 | 17 / 18 | 2 / 3 |
| full-photos | 10000 | 1 / 2 | 17 / 18 | 2 / 3 |
| stack | 1000 | 1 / 2 | 17 / 17 | 2 / 4 |
| stack | 10000 | 1 / 2 | 17 / 18 | 2 / 4 |
| stack-photos | 1000 | 1 / 2 | 17 / 18 | 2 / 4 |
| stack-photos | 10000 | 1 / 2 | 17 / 18 | 2 / 4 |

## Budgets

- Publication: {"codeGzip":{"full":280000,"stack":198000},"embeddedOverhead":2000,"photosOverhead":1500,"stackRatioOfFull":0.95}
- Compact profiles: {"page":{"jsGzip":34000,"cssGzip":14500},"stack":{"jsGzip":44000,"cssGzip":19500}}
- Runtime: {"minLaunches":6,"p50":{"ready":150,"contentReady":180,"initialCommit":200,"sync":8,"frame":25,"commit":12},"p95":{"ready":300,"contentReady":350,"initialCommit":400,"sync":20,"frame":35,"commit":30}}
- Baseline tolerances: {"p50":0.25,"p95":0.5}
