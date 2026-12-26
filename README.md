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


## Install locally (package release preparation)
The npm package name `algo-goer-test-delta` is provisional; it is not yet published. From a clone, run `npm pack`, then install the generated `.tgz` into a separate project:

```sh
npm install --save-dev ./algo-goer-test-delta-0.1.0.tgz
npx --no-install test-delta baseline.json current.json --json
```

Only the CLI, library, license and README are included. No post-install scripts, network calls or external runtime dependencies are required. The same exit codes are used by the standalone CLI and installed command. A CI workflow can run `npx --no-install test-delta` after generating the two reports. Use stable test identifiers and keep the baseline separate from the candidate. Never silently regenerate the baseline from the candidate.

This release-preparation step does not publish to npm. The existing JSON schema remains unchanged; JUnit XML interoperability is planned separately.

## GitHub Actions integration (pre-release)
After the repository version is published and tagged, pin the action to the reviewed commit SHA in a workflow. It requires Node.js 18+ on the runner. Generate and store both reports before running it; the inputs are report file paths. An exit code of 1 fails the workflow on a detected regression; an exit code of 2 fails it on invalid input. A zero code means no *new* regression, not necessarily every test passed. The action does not execute code from reports or transmit their contents to external services. Its JSON output is printed to the workflow log, so use only reports appropriate for that log's visibility.

## Continuous integration
The CI workflow runs the test suite, verifies offline installation of the packed CLI, and exercises the composite action on Windows and Linux with Node.js 18, 22 and 24. Node.js 18 is retained as a compatibility target; use a supported Node.js LTS version for new installations. The workflow uses synthetic reports only and read-only repository permissions.
