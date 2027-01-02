import { main } from './test-delta.mjs';

const { TEST_DELTA_BASELINE: before, TEST_DELTA_CURRENT: after,
  TEST_DELTA_REQUIRE_BASELINE: required = 'false', TEST_DELTA_SUMMARY_ONLY: summary = 'false' } = process.env;
if (!before || !after) {
  console.error('Both baseline and current action inputs are required.');
  process.exitCode = 2;
} else if (required !== 'true' && required !== 'false') {
  console.error('require-baseline must be exactly true or false.');
  process.exitCode = 2;
} else if (summary !== 'true' && summary !== 'false') {
  console.error('summary-only must be exactly true or false.');
  process.exitCode = 2;
} else {
  process.exitCode = main([before, after, summary === 'true' ? '--summary' : '--json', ...(required === 'true' ? ['--require-baseline'] : [])]);
}
