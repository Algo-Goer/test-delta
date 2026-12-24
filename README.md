# Test Delta
A dependency-free Node.js CLI for reviewing changes between two structured test reports. It does not execute submitted code, call any API, or send data anywhere. It detects missing baseline cases, regressions, newly failing cases and persistent failures separately. A smaller suite cannot silently inflate the coverage metric.

## Usage (Node.js 18+)
```sh
node test-delta.mjs examples/before.json examples/after.json --json
node --test test-delta.test.mjs
```
JSON input schema: `{"tests":[{"id":"stable-unique-name","status":"pass"}]}`.
Allowed statuses: pass, fail, error, skip. Duplicate ids and invalid statuses are rejected. Reports must be valid UTF-8 JSON (an optional leading UTF-8 BOM is accepted); malformed bytes are rejected instead of silently replacing test identities. The input file limit is 16 MiB. Output is deterministic and includes matched baseline coverage.

Exit codes: 0 no newly detected regression, 1 regression/missing/new failure, 2 invalid input. A zero code is NOT an assertion that all tests passed; persistent failures appear separately.

All examples are synthetic and intentionally small. Future work: interoperability with common test report formats, more tests for edge cases, and maintainers' usability feedback.

Initial public version. Licensed under MIT; see LICENSE.

