# Results

Run on 6 December 2026 using PostgreSQL 16.16 on GitHub Actions.

[Workflow run 47675608231](https://github.com/AhmadAmerBakran/last-item-in-shop/actions/runs/47675608231), commit `a311c33`.

Both customers read stock 1 at READ COMMITTED. The observer checked the blocking process ID before A committed.

| Observation | Ordinary update | Conditional update |
| --- | --- | --- |
| Stock read by A / B | 1 / 1 | 1 / 1 |
| A / B process ID | 84 / 85 | 86 / 85 |
| B blocked by | 84 | 86 |
| Rows updated by A / B | 1 / 1 | 1 / 0 |
| Final stock | -1 | 0 |
| Purchases | A, B | A |

Other checks from the same run:

```
Rollback: {"stock":1,"purchases":0}
Single purchase: {"stock":0,"purchases":1}
Empty stock: {"stock":0,"purchases":1}
```

All three test groups passed. The HTTP test covered both demo modes and checked what an independent connection could see at each manual step.

The process IDs are specific to this run. They will be different when the experiment is repeated. The tests do not measure throughput or prove that other purchase code is safe.
