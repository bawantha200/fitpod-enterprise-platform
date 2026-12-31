# Phase 07.2 measurements

Use Node 22.16 and local PostgreSQL 18 on Windows. From repository root in a fresh PowerShell process run the following commands. The scripts reuse the checked-in Phase 06 benchmark with its original assertions, synthetic data, identity verification and cleanup. No external connection is needed.

```powershell
$env:NODE_ENV='test'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:M02_LOCAL_PG='1'
foreach ($round in 'repeat1','repeat2','sparse','dense') { node qualification/m026/profile.cjs $round }
node qualification/m026/summarize.cjs
```

06 is the incoming run. R1 and R2 use fresh processes and unchanged timing boundaries. Each used four connections, 12 warmups before each 44 availability requests, then four warmups before 24 same-pod creations. Legacy runs first. The 11 lengths span 30–180 minutes. Weekly split hours, a short day, cleaning, 10/15/20-minute new buffers, alternating issued occupancy and two future revisions match Phase 06.

Milliseconds except requests per second, counts and decimal MB. N excludes warmup. Each SQL count includes transaction commands. Loop is event-loop p99. Memory is process RSS at case end.

| Run | Mode | Call | Grid | N | Median | p95 | p99 | req/s | SQL/req | Errors | Loop | RSS MB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 06 | legacy | availability | 10 | 44 | 730.32 | 1436.05 | 1684.18 | 3.16 | 11 | 0 | 1682.96 | 146.28 |
| 06 | legacy | availability | 15 | 44 | 335.61 | 942.19 | 1185.72 | 5.91 | 11 | 0 | 749.73 | 191.13 |
| 06 | legacy | availability | 30 | 44 | 249.85 | 515.12 | 623.11 | 8.89 | 11 | 0 | 318.24 | 216.61 |
| 06 | legacy | create | 30 | 24 | 361.02 | 662.61 | 697.5 | 7.06 | 20 | 0 | 180.49 | 240.82 |
| 06 | versioned | availability | 10 | 44 | 931.76 | 1878.99 | 2267.17 | 2.62 | 11 | 0 | 1841.3 | 402.88 |
| 06 | versioned | availability | 15 | 44 | 344.88 | 874.97 | 1011.76 | 6.22 | 11 | 0 | 696.78 | 310.95 |
| 06 | versioned | availability | 30 | 44 | 249.15 | 473.27 | 513.88 | 9.7 | 11 | 0 | 353.89 | 397.62 |
| 06 | versioned | create | 30 | 24 | 337.57 | 632.19 | 775.15 | 6.98 | 23 | 0 | 186.78 | 301.94 |
| R1 | legacy | availability | 10 | 44 | 708.74 | 1406.38 | 1489.5 | 3.22 | 11 | 0 | 859.83 | 234 |
| R1 | legacy | availability | 15 | 44 | 400.37 | 850.4 | 1077.45 | 5.78 | 11 | 0 | 785.38 | 234.77 |
| R1 | legacy | availability | 30 | 44 | 286.85 | 602.23 | 659.7 | 7.59 | 11 | 0 | 413.93 | 270.86 |
| R1 | legacy | create | 30 | 24 | 370.3 | 846.93 | 902.97 | 5.95 | 20 | 0 | 219.55 | 277.9 |
| R1 | versioned | availability | 10 | 44 | 794.35 | 1530.8 | 1761.65 | 2.93 | 11 | 0 | 1216.35 | 415.11 |
| R1 | versioned | availability | 15 | 44 | 401.3 | 1049.72 | 1090.06 | 5.79 | 11 | 0 | 858.78 | 387.06 |
| R1 | versioned | availability | 30 | 44 | 269.59 | 460.52 | 498.89 | 9.4 | 11 | 0 | 359.92 | 351.24 |
| R1 | versioned | create | 30 | 24 | 344.69 | 662.67 | 789.06 | 6.48 | 23 | 0 | 209.32 | 345.29 |
| R2 | legacy | availability | 10 | 44 | 787.86 | 1446.76 | 1539.03 | 3.06 | 11 | 0 | 1056.44 | 237.32 |
| R2 | legacy | availability | 15 | 44 | 333.05 | 950 | 1037.09 | 5.91 | 11 | 0 | 808.98 | 238.29 |
| R2 | legacy | availability | 30 | 44 | 261.81 | 502.44 | 691.68 | 8.97 | 11 | 0 | 364.64 | 330.74 |
| R2 | legacy | create | 30 | 24 | 368.16 | 707.87 | 710.96 | 6.46 | 20 | 0 | 209.45 | 252.66 |
| R2 | versioned | availability | 10 | 44 | 839.93 | 1549.24 | 1888.32 | 2.97 | 11 | 0 | 1232.08 | 420.58 |
| R2 | versioned | availability | 15 | 44 | 352.27 | 882.58 | 1019.09 | 6.23 | 11 | 0 | 770.18 | 360.63 |
| R2 | versioned | availability | 30 | 44 | 314.52 | 495.96 | 712.82 | 8.54 | 11 | 0 | 379.58 | 334.57 |
| R2 | versioned | create | 30 | 24 | 336.62 | 738.63 | 749.71 | 6.54 | 23 | 0 | 226.49 | 333.85 |
| Sparse | legacy | availability | 10 | 44 | 853.44 | 1599.04 | 1756.59 | 2.74 | 11 | 0 | 1329.59 | 180.87 |
| Sparse | legacy | availability | 15 | 44 | 388.13 | 873.55 | 1037.57 | 6.01 | 11 | 0 | 602.93 | 212.21 |
| Sparse | legacy | availability | 30 | 44 | 259.98 | 463.86 | 524.95 | 9.39 | 11 | 0 | 314.05 | 343.22 |
| Sparse | legacy | create | 30 | 24 | 331.81 | 712.6 | 726.61 | 6.68 | 20 | 0 | 205.13 | 251.75 |
| Sparse | versioned | availability | 10 | 44 | 825.52 | 1570.72 | 1749.68 | 2.84 | 11 | 0 | 1362.1 | 402.76 |
| Sparse | versioned | availability | 15 | 44 | 349.15 | 886.53 | 1023.4 | 6.11 | 11 | 0 | 737.67 | 316.82 |
| Sparse | versioned | availability | 30 | 44 | 278.34 | 469.6 | 500.88 | 9.54 | 11 | 0 | 391.12 | 378.67 |
| Sparse | versioned | create | 30 | 24 | 348.33 | 688.13 | 729.1 | 6.79 | 23 | 0 | 180.36 | 324.58 |
| Dense | legacy | availability | 10 | 44 | 483.02 | 914.03 | 1046.31 | 5.13 | 11 | 0 | 592.97 | 113.57 |
| Dense | legacy | availability | 15 | 44 | 251.15 | 508.22 | 552.76 | 8.91 | 11 | 0 | 349.96 | 144.86 |
| Dense | legacy | availability | 30 | 44 | 106.27 | 198.14 | 222.87 | 24.09 | 11 | 0 | 130.15 | 117.86 |
| Dense | legacy | create | 30 | 24 | 416.54 | 744.26 | 924.23 | 5.74 | 20 | 0 | 228.72 | 211.04 |
| Dense | versioned | availability | 10 | 44 | 351.67 | 648.34 | 761.19 | 6.95 | 11 | 0 | 519.05 | 282.48 |
| Dense | versioned | availability | 15 | 44 | 221.92 | 416.77 | 459.28 | 11.44 | 11 | 0 | 330.04 | 270.14 |
| Dense | versioned | availability | 30 | 44 | 95.37 | 173.77 | 191.77 | 27.25 | 11 | 0 | 117.51 | 233.84 |
| Dense | versioned | create | 30 | 24 | 391.16 | 742.26 | 808.64 | 6.37 | 23 | 0 | 194.51 | 244.97 |

## Between-run variability

Three uninstrumented rounds. CV is sample standard deviation of p95 divided by the mean. p99 in each case is the maximum observation.

| Mode | Call | Grid | Min p95 | Max p95 | Mean p95 | CV % |
|---|---|---|---|---|---|---|
| legacy | availability | 10 | 1406.38 | 1446.76 | 1429.73 | 1.46 |
| legacy | availability | 15 | 850.4 | 950 | 914.2 | 6.06 |
| legacy | availability | 30 | 502.44 | 602.23 | 539.93 | 10.06 |
| legacy | create | 30 | 662.61 | 846.93 | 739.14 | 13 |
| versioned | availability | 10 | 1530.8 | 1878.99 | 1653.01 | 11.85 |
| versioned | availability | 15 | 874.97 | 1049.72 | 935.76 | 10.55 |
| versioned | availability | 30 | 460.52 | 495.96 | 476.58 | 3.77 |
| versioned | create | 30 | 632.19 | 738.63 | 677.83 | 8.09 |

## Diagnostic rounds

Sparse uses 1,095 holds. Dense uses 4,380 over the same dates. Both collect nested in-process timings and PostgreSQL log durations. The diagnostic hooks add overhead. Values below are per request except net heap change in MB per batch, which includes garbage collection. DB sums logged server work including parse and bind. History measures client elapsed time and can include waiting for the JS event loop. Slot generation includes conversion, overlap and pricing. Zone conversion includes calls inside pricing. Do not sum nested columns. JSON times cover availability only. Raw JSON includes all counters and process memory.

| Run | Mode | Call | Grid | Candidates | Zone calls | DB | History | Rebuild | Resolve | Slots | Candidate times | Overlap | Pricing | Zone | JSON | Heap delta |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Sparse | legacy | availability | 10 | 96 | 5060.45 | 1.76 | 0 | 0 | 0 | 354.67 | 32.92 | 0.03 | 320.65 | 336.54 | 0.08 | -2.28 |
| Sparse | legacy | availability | 15 | 52 | 2458.09 | 2.02 | 0 | 0 | 0 | 153.31 | 15.82 | 0.01 | 137.03 | 146.04 | 0.05 | 1.69 |
| Sparse | legacy | availability | 30 | 32 | 1600.91 | 1.41 | 0 | 0 | 0 | 97.05 | 8.69 | 0.01 | 88.05 | 93.03 | 0.03 | 0.1 |
| Sparse | legacy | create | 30 | 32 | 2172.13 | 236.62 | 0 | 0 | 0 | 125.47 | 8.9 | 0 | 116.16 | 121.4 | 0 | 1.87 |
| Sparse | versioned | availability | 10 | 96 | 5023.64 | 7.44 | 1.3 | 0.29 | 0.05 | 335.99 | 29.09 | 0.02 | 306.12 | 323.85 | 0.09 | 10.46 |
| Sparse | versioned | availability | 15 | 52 | 2421.27 | 4.2 | 0.95 | 0.23 | 0.04 | 147.31 | 15.33 | 0.01 | 131.68 | 141.7 | 0.05 | 1.26 |
| Sparse | versioned | availability | 30 | 32 | 1600.91 | 8.64 | 1.08 | 0.22 | 0.04 | 91.4 | 8.61 | 0 | 82.59 | 88.38 | 0.03 | 1.02 |
| Sparse | versioned | create | 30 | 32 | 2172.13 | 228.24 | 0.33 | 0.25 | 0.04 | 122.84 | 8.94 | 0 | 113.51 | 118.9 | 0 | 7.29 |
| Dense | legacy | availability | 10 | 96 | 2089.09 | 2.29 | 0 | 0 | 0 | 181.39 | 40.07 | 0.04 | 140.5 | 170.27 | 0.07 | 2.44 |
| Dense | legacy | availability | 15 | 52 | 1335.14 | 2.17 | 0 | 0 | 0 | 97.55 | 17.71 | 0.05 | 79.35 | 93.07 | 0.03 | 2.67 |
| Dense | legacy | availability | 30 | 32 | 523.64 | 2.05 | 0 | 0 | 0 | 35.28 | 9.95 | 0.01 | 25.11 | 33.94 | 0.02 | 1.13 |
| Dense | legacy | create | 30 | 32 | 2172.13 | 276.98 | 0 | 0 | 0 | 145.56 | 10.37 | 0 | 134.67 | 140.9 | 0 | 13.55 |
| Dense | versioned | availability | 10 | 96 | 1984.77 | 7.8 | 1.09 | 0.29 | 0.04 | 125.36 | 28.58 | 0.02 | 96.28 | 120.87 | 0.05 | -0.54 |
| Dense | versioned | availability | 15 | 52 | 1230.82 | 5.37 | 0.92 | 0.23 | 0.04 | 75.61 | 15.57 | 0.01 | 59.82 | 72.91 | 0.03 | 3.51 |
| Dense | versioned | availability | 30 | 32 | 523.64 | 4.26 | 0.86 | 0.22 | 0.04 | 30.98 | 8.88 | 0.01 | 21.98 | 29.75 | 0.02 | 5.94 |
| Dense | versioned | create | 30 | 32 | 2172.13 | 265.02 | 0.38 | 0.29 | 0.04 | 128.82 | 9.29 | 0 | 119.1 | 124.9 | 0 | 8.76 |
