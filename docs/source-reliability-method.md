# Source reliability method (`beta-v1`)

`score = (wins + 2.5) / (closed trades + 5)`

- A win is a closed position with realised P&L above zero.
- New sources start at 0.5. One trade moves the score by about 0.08.
- Effective confidence = model confidence × (0.5 + score), capped at 1. A neutral source changes nothing; a misleading one lowers it.
- A source stops being followed only after 8 or more closed trades with a score under 0.3.
- SEC 8-Ks count as three sources (results, deals, other events), so the system can learn which kind misleads.
- Each change is stored with the before and after score, the observed move, holding time, exit reason and formula version.

This is a working heuristic. A profitable trade does not show that its source caused the profit, and a week of trades is a very small sample.

Tests: `tests/risk.test.ts` ("check 05: source score") and `tests/pipeline.test.ts` ("sells by the deadline ... then scores the source").
