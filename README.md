# Test Delta
A Node.js CLI for reviewing changes between two structured test reports. It does not execute submitted code, call any API, or send data anywhere. It detects missing baseline cases, regressions, newly failing cases and persistent failures separately. A smaller suite cannot silently inflate the coverage metric.

## Usage (Node.js 18+)
```sh
npm ci --ignore-scripts --no-audit --no-fund
node test-delta.mjs examples/before.json examples/after.json --json
node --test test-delta.test.mjs
```
JSON input schema: `{"tests":[{"id":"stable-unique-name","status":"pass"}]}`.
Allowed statuses: pass, fail, error, skip. Duplicate ids and invalid statuses are rejected. Reports must be valid UTF-8 JSON or JUnit XML (an optional leading UTF-8 BOM is accepted); malformed bytes are rejected instead of silently replacing test identities. The input file limit is 16 MiB. Output is deterministic and includes matched baseline coverage.

Exit codes: 0 no newly detected regression, 1 regression/missing/new failure, 2 invalid input. A zero code is NOT an assertion that all tests passed; persistent failures appear separately.

For CI jobs that always expect a nonempty baseline, add `--require-baseline`. This fails with exit code 2 if the baseline contains zero tests (JSON or XML). Without this opt-in, an empty baseline is permitted for a first run and its coverage is `null`, not 100%. A nonempty baseline against an empty candidate is still a regression (exit 1).

```sh
node bin/test-delta.mjs baseline.xml current.xml --json --require-baseline
```

For CI logs that should not include test names, use `--summary` in place of `--json`: it emits the same gate, counts and coverage as JSON, but category arrays are replaced by their lengths and invalid-input details are suppressed. `--summary` and `--json` are mutually exclusive. The gate and exit codes are unchanged. Keep detailed logs private when diagnosing errors. This only redacts output from Test Delta itself; it does not redact the CI runner, other commands, or published artifacts.

All examples are synthetic and intentionally small. Future work: additional report formats, more tests for edge cases, and maintainers' usability feedback.

Initial public version. Licensed under MIT; see LICENSE.


## Install locally (package release preparation)
The npm package name `algo-goer-test-delta` is provisional; it is not yet published. From a clone, run `npm pack`, then install the generated `.tgz` into a separate project:

```sh
npm install --save-dev ./algo-goer-test-delta-0.1.0.tgz
npx --no-install test-delta baseline.json current.json --json
```

The CLI, library, license notices, README and bundled parser are included. No post-install scripts or runtime network calls are required. The tarball bundles the pinned XML parser and its dependency for offline installation. The same exit codes are used by the standalone CLI and installed command. A CI workflow can run `npx --no-install test-delta` after generating the two reports. Use stable test identifiers and keep the baseline separate from the candidate. Never silently regenerate the baseline from the candidate.

This release-preparation step does not publish to npm. The existing JSON schema remains unchanged.

## JUnit XML reports

JUnit XML (UTF-8) is automatically detected by the first non-whitespace character. Both a testsuite and a testsuites wrapper with nested suites are accepted. Testcase outcomes are mapped from failure, error, and skipped elements; absence indicates pass. DTDs, malformed XML, ambiguous or misplaced outcomes (including outcome elements inside metadata), unknown structural extensions, duplicate identities and excessive nesting are rejected. XML identity is the JSON-serialized tuple [classname, name]; when classname is absent or blank, the first tuple member is the nested suite-name array. For mixed JSON/XML reports, JSON ids must exactly match these serialized tuples. Summary counts are not used in place of testcase records. When present, tests, failures, errors and skipped must be nonnegative safe integers; a suite or wrapper declaring more records than actually present in its subtree is rejected as incomplete. Lower counts are allowed because some producers summarize direct children only; the observed testcase records always determine outcomes.

### Node.js native JUnit reporter

Node's built-in test runner can emit JUnit directly. Top-level testcase records in its testsuites wrapper are supported when a nonempty classname attribute is present (the file attribute is optional), as are conventional nested suites. Use unique test names within each classname: absolute file paths are intentionally excluded from identities so different checkout directories do not cause false missing tests. Ambiguous duplicate identities are rejected.

For example, capture separate runs using Node 18.17+ (or a current supported LTS):

```sh
node --test --test-reporter=junit > baseline.xml
# Capture the candidate's report from the candidate revision, even if its tests fail.
node --test --test-reporter=junit > current.xml
node bin/test-delta.mjs baseline.xml current.xml --json
```

Keep the original baseline separately. A failed candidate test runner can still emit a valid report; ensure your CI captures it before running Test Delta, and do not treat Test Delta as a replacement for the runner's failure status.

## GitHub Actions integration (pre-release)
After the repository version is published and tagged, pin the action to the reviewed commit SHA in a workflow. It requires Node.js 18+ on the runner. Generate and store both reports before running it; the inputs are report file paths. An exit code of 1 fails the workflow on a detected regression; an exit code of 2 fails it on invalid input. A zero code means no *new* regression, not necessarily every test passed. The optional action input `require-baseline` accepts the literal strings `'true'` or `'false'` (default: `'false'`). Set it to `'true'` when your CI requires a nonempty baseline. An empty baseline then exits 2, matching the CLI's `--require-baseline` behavior; invalid input values also fail with exit 2 instead of silently disabling the guard.

```yaml
- uses: Algo-Goer/test-delta@<reviewed-commit-sha>
  with:
    baseline: reports/baseline.xml
    current: reports/current.xml
    require-baseline: 'true'
```

Set `summary-only: 'true'` to print only aggregate counts, optionally together with `require-baseline: 'true'`. The default `'false'` preserves the detailed JSON output; invalid settings fail with exit 2. In summary mode the action uses the CLI's redacted error message as well.

The action installs the pinned parser from the checked-in lockfile, without lifecycle scripts. The action does not execute code from reports or transmit their contents to external services. Its JSON output is printed to the workflow log, so use only reports appropriate for that log's visibility; summary-only mode does not protect data elsewhere in the workflow.

## Continuous integration
The CI workflow runs the test suite, verifies offline installation of the packed CLI, and exercises the composite action on Windows and Linux with Node.js 18, 22 and 24. Node.js 18 is retained as a compatibility target; use a supported Node.js LTS version for new installations. The workflow uses synthetic reports only and read-only repository permissions.
