# TaskRunner

Для запуска тестов: `npm test`

## Результаты тестов

```
▶ TaskRunner
  ✔ should respect the concurrency limit (153.005994ms)
  ✔ should deduplicate concurrent tasks with the same key (51.561628ms)
  ✔ should retry a failing task with exponential backoff (34.450652ms)
  ✔ should fail a task after all retries are exhausted (32.64645ms)
  ✔ should handle graceful shutdown correctly (101.401878ms)
✔ TaskRunner (375.283376ms)
ℹ tests 5
ℹ suites 1
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 377.862282
```