import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, parseReport } from './test-delta.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const make = (...pairs) => parseReport({tests:pairs.map(([id,status])=>({id,status}))});
test('same suite has no new regression',()=>assert.equal(compare(make(['x','pass']),make(['x','pass'])).gate,'NO_NEW_REGRESSION'));
test('missing test cannot silently inflate pass rate',()=>{let r=compare(make(['a','pass'],['b','pass']),make(['a','pass']));assert.equal(r.gate,'REGRESSION');assert.equal(r.coverage,0.5);assert.deepEqual(r.missing,[{id:'b',before:'pass'}]);});
test('pass to skip is a regression',()=>assert.equal(compare(make(['x','pass']),make(['x','skip'])).regressions.length,1));
test('pass to fail is a regression',()=>assert.equal(compare(make(['x','pass']),make(['x','fail'])).gate,'REGRESSION'));
test('new error is flagged',()=>assert.equal(compare(make(['a','pass']),make(['a','pass'],['b','error'])).newFailures.length,1));
test('old failure is visible, not relabeled passing',()=>{let r=compare(make(['x','fail']),make(['x','fail']));assert.equal(r.persistentFailures.length,1);assert.equal(r.gate,'NO_NEW_REGRESSION');});
test('fixed error is improved',()=>assert.equal(compare(make(['x','error']),make(['x','pass'])).improved.length,1));
test('duplicate test identity rejected',()=>assert.throws(()=>make(['x','pass'],['x','fail']),/duplicate/));
test('unknown outcome rejected',()=>assert.throws(()=>make(['x','maybe']),/invalid/));
test('empty baseline is not 100 percent coverage',()=>assert.equal(compare(make(),make(['x','pass'])).coverage,null));
test('ordering deterministic',()=>assert.deepEqual(compare(make(['z','pass'],['a','pass']),make()).missing.map(t=>t.id),['a','z']));
test('actual CLI flags fixture regression and emits valid JSON',()=>{const r=spawnSync(process.execPath,['test-delta.mjs','examples/before.json','examples/after.json','--json'],{encoding:'utf8'});assert.equal(r.status,1);assert.equal(JSON.parse(r.stdout).missing.length,1);});
test('actual CLI invalid input exits 2',()=>{const r=spawnSync(process.execPath,['test-delta.mjs','does-not-exist.json','examples/after.json'],{encoding:'utf8'});assert.equal(r.status,2);});

function checkEncodedReports(baseline, candidate, expectedExit, fn, extraArgs=[]) {
  const dir = mkdtempSync(join(tmpdir(), 'test-delta-encoding-'));
  const before = join(dir, 'before.json'), after = join(dir, 'after.json');
  try {
    writeFileSync(before, baseline);
    writeFileSync(after, candidate);
    const result = spawnSync(process.execPath, ['bin/test-delta.mjs', before, after, ...(extraArgs.includes('--summary') ? [] : ['--json']), ...extraArgs], {encoding:'utf8'});
    assert.equal(result.status, expectedExit, result.stderr);
    fn(result);
  } finally {
    unlinkSync(before); unlinkSync(after); rmdirSync(dir);
  }
}
test('optional baseline guard prevents vacuous green reports in CI', () => {
  const empty=JSON.stringify({tests:[]});
  const full=JSON.stringify({tests:[{id:'one',status:'pass'}]});
  checkEncodedReports(empty,full,0,r=>assert.equal(JSON.parse(r.stdout).coverage,null));
  for(const baseline of [empty,'<testsuite tests="0"/>']) {
    checkEncodedReports(baseline,full,2,r=>{assert.equal(r.stdout,''); assert.match(r.stderr,/baseline contains no testcases/);},['--require-baseline']);
    checkEncodedReports(baseline,empty,2,r=>assert.match(r.stderr,/baseline contains no testcases/),['--require-baseline']);
  }
  checkEncodedReports(full,full,0,r=>assert.equal(JSON.parse(r.stdout).matched,1),['--require-baseline']);
  checkEncodedReports(full,empty,1,r=>assert.equal(JSON.parse(r.stdout).missing.length,1),['--require-baseline']);
});
test('CLI rejects duplicate and unknown options rather than silently ignoring them', () => {
  const full=JSON.stringify({tests:[{id:'one',status:'pass'}]});
  for(const flag of ['--json','--typo']) checkEncodedReports(full,full,2,r=>{assert.equal(r.stdout,''); assert.match(r.stderr,/Usage:/);},[flag]);
});
const prefix = Buffer.from('{"tests":[{"id":"');
const suffix = Buffer.from('","status":"pass"}]}');
const reportWith = bytes => Buffer.concat([prefix, Buffer.from(bytes), suffix]);
test('CLI rejects invalid UTF-8 rather than matching replacement characters', () => {
  checkEncodedReports(reportWith([0xef,0xbf,0xbd]), reportWith([0x80]), 2, result => {
    assert.match(result.stderr, /invalid UTF-8/); assert.equal(result.stdout, '');
  });
});
test('CLI rejects a truncated UTF-8 sequence in baseline', () => {
  checkEncodedReports(reportWith([0xe2,0x82]), reportWith([0xef,0xbf,0xbd]), 2, result => assert.match(result.stderr, /invalid UTF-8/));
});
test('CLI accepts legitimate U+FFFD and optional UTF-8 BOM', () => {
  const plain = reportWith([0xef,0xbf,0xbd]);
  const bom = Buffer.concat([Buffer.from([0xef,0xbb,0xbf]), plain]);
  checkEncodedReports(plain, bom, 0, result => assert.equal(JSON.parse(result.stdout).matched, 1));
});
test('CLI preserves valid non-ASCII test identities', () => {
  const report = reportWith(Buffer.from('\u6d4b\u8bd5\u{1f600}'));
  checkEncodedReports(report, report, 0, result => assert.equal(JSON.parse(result.stdout).unchanged[0].id, '\u6d4b\u8bd5\u{1f600}'));
});

// Exhaust every documented transition instead of relying on handpicked examples.
test('exhaustive status transition matrix', () => {
  const states = ['pass','fail','error','skip'];
  const expected = [
    ['unchanged','regressions','regressions','regressions'],
    ['improved','persistentFailures','persistentFailures','regressions'],
    ['improved','persistentFailures','persistentFailures','regressions'],
    ['improved','regressions','regressions','unchanged'],
  ];
  for (const [i,a] of states.entries()) for (const [j,b] of states.entries()) {
    const result = compare(make(['case',a]), make(['case',b]));
    const field = expected[i][j];
    assert.equal(result[field].length, 1, `${a} -> ${b}`);
    assert.equal(result.gate, field === 'regressions' ? 'REGRESSION' : 'NO_NEW_REGRESSION');
    assert.equal(result.matched, 1);
    assert.equal(result.coverage, 1);
  }
});
test('exhaustive presence and coverage invariants', () => {
  const states = ['pass','fail','error','skip',undefined];
  for (const a of states) for (const b of states) {
    const before = a ? make(['case',a]) : make();
    const after = b ? make(['case',b]) : make();
    const result = compare(before, after);
    assert.equal(result.matched + result.missing.length, before.size);
    assert.equal(result.matched + result.introduced.length, after.size);
    assert.equal(result.baselineCount, before.size);
    assert.equal(result.currentCount, after.size);
    assert.equal(result.coverage, before.size ? result.matched / before.size : null);
  }
});

test('JUnit CLI handles nested suites, entities, failure and skipped outcomes', () => {
  const before = '<testsuites><testsuite name="outer"><testsuite name="inner"><testcase classname="a&amp;b" name="one"/><testcase name="two"/><testcase name="three"><error/></testcase></testsuite></testsuite></testsuites>';
  const after = '<testsuites><testsuite name="outer"><testsuite name="inner"><testcase classname="a&amp;b" name="one"><failure><![CDATA[<fake/>]]></failure></testcase><testcase name="two"><skipped/></testcase><testcase name="three"/></testsuite></testsuite></testsuites>';
  checkEncodedReports(before,after,1,r=>{
    const report=JSON.parse(r.stdout);
    assert.equal(report.matched,3);
    assert.equal(report.regressions.length,2);
    assert.equal(report.improved.length,1);
    assert.ok(report.regressions.some(x=>x.id===JSON.stringify([['outer','inner'],'two'])));
  });
});
test('JUnit CLI supports mixed JSON and XML identities',() => {
  const id=JSON.stringify(['Class','case']);
  checkEncodedReports(JSON.stringify({tests:[{id,status:'pass'}]}),'<testsuite><testcase classname="Class" name="case"/></testsuite>',0,r=>assert.equal(JSON.parse(r.stdout).matched,1));
});
test('JUnit rejects malicious and ambiguous XML instead of reporting success',() => {
  const baseline='<testsuite><testcase classname="C" name="ok"/></testsuite>';
  for (const xml of [
    '<!DOCTYPE testsuite [<!ENTITY x SYSTEM "file:///not-read">]><testsuite><testcase name="&x;"/></testsuite>',
    '<testsuite><testcase name="oops"></testsuite>',
    '<testsuite><testcase name="dup"/><testcase name="dup"/></testsuite>',
    '<testsuite><testcase name="x"><failure/><skipped/></testcase></testsuite>',
    '<testsuite><testcase name="x"><flakyFailure/></testcase></testsuite>',
    '<testsuites><testcase name="misplaced"/></testsuites>',
    '<?xml version="1.0" encoding="UTF-16"?><testsuite/>',
    '<testsuite/><testsuite/>',
    '<testsuite><testcase name="&unbound;"/></testsuite>'
  ]) checkEncodedReports(baseline,xml,2,r=>{assert.equal(r.stdout,''); assert.match(r.stderr,/Invalid input/);});
});
test('JUnit identity tuple prevents ambiguous delimiter collisions',() => {
  const xml='<testsuite><testcase classname="a.b" name="c"/><testcase classname="a" name="b.c"/></testsuite>';
  checkEncodedReports(xml,xml,0,r=>assert.equal(JSON.parse(r.stdout).matched,2));
});


// A testcase must not become a pass simply because its outcome is nested in metadata.
test('JUnit rejects hidden outcome tags inside metadata or other outcomes', () => {
  const baseline = '<testsuite><testcase name="x"/></testsuite>';
  for (const xml of [
    '<testsuite><testcase name="x"><properties><failure/></properties></testcase></testsuite>',
    '<testsuite><testcase name="x"><system-out><error/></system-out></testcase></testsuite>',
    '<testsuite><testcase name="x"><failure><skipped/></failure></testcase></testsuite>',
    '<testsuite><properties><error/></properties><testcase name="x"/></testsuite>'
  ]) checkEncodedReports(baseline, xml, 2, result => assert.match(result.stderr, /misplaced JUnit testcase, suite or outcome/));
});
test('JUnit still accepts outcome-looking text escaped or enclosed in CDATA', () => {
  const baseline = '<testsuite><testcase name="x"/></testsuite>';
  const after = '<testsuite><testcase name="x"><system-out><![CDATA[<failure/>]]></system-out><system-err>&lt;error/&gt;</system-err></testcase></testsuite>';
  checkEncodedReports(baseline, after, 0, result => assert.equal(JSON.parse(result.stdout).matched, 1));
});

// Aggregate counters must not claim tests or failures absent from the actual records.
test('JUnit rejects summaries claiming missing testcase or outcome records', () => {
  const baseline = '<testsuite><testcase name="present"/></testsuite>';
  for (const xml of [
    '<testsuite tests="2" failures="1"><testcase name="present"/></testsuite>',
    '<testsuite tests="1" failures="1"><testcase name="present"/></testsuite>',
    '<testsuite tests="1" errors="1"><testcase name="present"/></testsuite>',
    '<testsuite tests="1" skipped="1"><testcase name="present"/></testsuite>',
    '<testsuites tests="2"><testsuite tests="1"><testcase name="present"/></testsuite></testsuites>',
    '<testsuites><testsuite tests="1" failures="1"><testcase name="present"/></testsuite><testsuite><testcase name="elsewhere"><failure/></testcase></testsuite></testsuites>',
    '<testsuite tests="1"/>'
  ]) checkEncodedReports(baseline, xml, 2, result => {
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /declares .* but contains only/);
  });
});
test('JUnit rejects invalid declared counts', () => {
  const baseline = '<testsuite><testcase name="present"/></testsuite>';
  for (const n of ['-1','1.5','NaN','1e2','9007199254740992','']) {
    checkEncodedReports(baseline, '<testsuite tests="'+n+'"><testcase name="present"/></testsuite>', 2, result => assert.match(result.stderr,/invalid testsuite tests count/));
  }
});
test('JUnit accepts complete nested and direct-only suite summaries without replacing observed outcomes', () => {
  const xml = '<testsuites tests="4" failures="1" errors="1" skipped="1"><testsuite name="outer" tests="1"><testcase name="direct"/><testsuite name="inner" tests="3" failures="1" errors="1" skipped="1"><testcase name="a"><failure/></testcase><testcase name="b"><error/></testcase><testcase name="c"><skipped/></testcase></testsuite></testsuite></testsuites>';
  checkEncodedReports(xml,xml,0,result => {
    const report=JSON.parse(result.stdout);
    assert.equal(report.matched,4);
    assert.equal(report.persistentFailures.length,2);
  });
  const a='<testsuite tests="1" failures="0"><testcase name="x"/></testsuite>';
  const b='<testsuite tests="1" failures="0"><testcase name="x"><failure/></testcase></testsuite>';
  checkEncodedReports(a,b,1,result=>assert.equal(JSON.parse(result.stdout).regressions.length,1));
});

// Node's native JUnit reporter emits top-level testcase elements with classname (and file on newer versions).
test('native Node JUnit reports compare through the packaged CLI entry point', () => {
  const dir=mkdtempSync(join(tmpdir(),'test-delta-node-junit-'));
  const source=join(dir,'native.test.mjs'), before=join(dir,'before.xml'), after=join(dir,'after.xml');
  try {
    const generate=(failed,path) => {
      writeFileSync(source, [
        "import { test, describe, it } from 'node:test';",
        "test('standalone stable',()=>{});",
        "test('standalone changed',()=>{"+(failed?"throw Error('synthetic failure');":"")+"});",
        "test('standalone skipped',{skip:true},()=>{});",
        "describe('nested suite',()=>{it('nested stable',()=>{});});"
      ].join('\n'));
      const env={...process.env}; delete env.NODE_TEST_CONTEXT;
      const report=spawnSync(process.execPath,['--test','--test-reporter=junit',source],{encoding:'utf8',env});
      assert.equal(report.status,failed?1:0,report.stderr);
      assert.match(report.stdout,/<testsuites>/);
      writeFileSync(path,report.stdout,'utf8');
    };
    generate(false,before); generate(true,after);
    const result=spawnSync(process.execPath,['bin/test-delta.mjs',before,after,'--json'],{encoding:'utf8'});
    assert.equal(result.status,1,result.stderr);
    const report=JSON.parse(result.stdout);
    assert.equal(report.matched,4); assert.equal(report.coverage,1);
    assert.deepEqual(report.regressions,[{id:JSON.stringify(['test','standalone changed']),before:'pass',after:'fail'}]);
    assert.equal(report.unchanged.length,3);
  } finally {
    for (const p of [source,before,after]) { try { unlinkSync(p); } catch (e) { if(e.code!=='ENOENT') throw e; } }
    rmdirSync(dir);
  }
});
test('flat Node-style JUnit still rejects malformed inputs and ambiguous duplicates', () => {
  const base='<testsuites><testcase name="x" classname="test" file="fixture.mjs"/></testsuites>';
  for(const xml of [
    '<testsuites><testcase name="x" classname=" "/></testsuites>',
    '<testsuites><testcase name="x" file="fixture.mjs"/></testsuites>',
    '<testsuites><testcase name="x" classname="test" file="a.mjs"/><testcase name="x" classname="test" file="b.mjs"/></testsuites>',
    '<testsuites><testcase name="x" classname="test" file="fixture.mjs"><system-out><failure/></system-out></testcase></testsuites>',
    '<testsuites tests="2"><testcase name="x" classname="test" file="fixture.mjs"/></testsuites>'
  ]) checkEncodedReports(base,xml,2,r=>assert.equal(r.stdout,''));
});

test('Node 18/22-style flat records and newer file-tagged records share stable identities', () => {
  const old='<testsuites><testcase name="x" classname="test"/></testsuites>';
  const newer='<testsuites><testcase name="x" classname="test" file="another-checkout/fixture.mjs"/></testsuites>';
  checkEncodedReports(old,newer,0,r=>assert.equal(JSON.parse(r.stdout).matched,1));
});

test('actual composite action entry point preserves default and enforces the opt-in baseline gate', () => {
  const run = (required, current='examples/empty.json', baseline='examples/empty.json') => {
    const env = {...process.env, TEST_DELTA_BASELINE:baseline, TEST_DELTA_CURRENT:current};
    if (required === undefined) delete env.TEST_DELTA_REQUIRE_BASELINE;
    else env.TEST_DELTA_REQUIRE_BASELINE=required;
    return spawnSync(process.execPath,['github-action.mjs'],{encoding:'utf8',env});
  };
  for (const required of [undefined, 'false']) {
    const result=run(required);
    assert.equal(result.status,0,result.stderr);
    assert.equal(JSON.parse(result.stdout).coverage,null);
  }
  const rejected=run('true');
  assert.equal(rejected.status,2);
  assert.equal(rejected.stdout,'');
  assert.match(rejected.stderr,/baseline contains no testcases/);
  const passed=run('true','examples/before.json','examples/before.json');
  assert.equal(passed.status,0,passed.stderr);
  assert.equal(JSON.parse(passed.stdout).coverage,1);
  const regression=run('true','examples/empty.json','examples/before.json');
  assert.equal(regression.status,1,regression.stderr);
  assert.equal(JSON.parse(regression.stdout).gate,'REGRESSION');
});

test('composite action rejects malformed boolean and missing report paths', () => {
  const env={...process.env,TEST_DELTA_BASELINE:'examples/before.json',TEST_DELTA_CURRENT:'examples/before.json'};
  for(const value of ['', 'TRUE', 'yes', 'false --json', '$(echo injected)']) {
    const result=spawnSync(process.execPath,['github-action.mjs'],{encoding:'utf8',env:{...env,TEST_DELTA_REQUIRE_BASELINE:value}});
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
    assert.match(result.stderr,/must be exactly true or false/);
  }
  for(const name of ['TEST_DELTA_BASELINE','TEST_DELTA_CURRENT']) {
    const result=spawnSync(process.execPath,['github-action.mjs'],{encoding:'utf8',env:{...env,[name]:''}});
    assert.equal(result.status,2);
    assert.match(result.stderr,/Both baseline and current/);
  }
});

test('summary mode retains full gate and counters without exposing test identities', () => {
  const before=JSON.stringify({tests:[{id:'secret-pass',status:'pass'},{id:'secret-missing',status:'pass'},{id:'secret-persistent',status:'fail'},{id:'secret-fixed',status:'error'}]});
  const after=JSON.stringify({tests:[{id:'secret-pass',status:'skip'},{id:'secret-persistent',status:'fail'},{id:'secret-fixed',status:'pass'},{id:'secret-new',status:'error'}]});
  checkEncodedReports(before,after,1,r=>assert.deepEqual(JSON.parse(r.stdout).missing,[{id:'secret-missing',before:'pass'}]));
  checkEncodedReports(before,after,1,r=>{
    assert.doesNotMatch(r.stdout+r.stderr,/secret-/);
    assert.deepEqual(JSON.parse(r.stdout),{gate:'REGRESSION',baselineCount:4,currentCount:4,matched:3,coverage:.75,missing:1,regressions:1,introduced:1,newFailures:1,improved:1,persistentFailures:1,unchanged:1});
  },['--summary']);
});
test('summary mode returns safe invalid-input message and null coverage without changing gate semantics', () => {
  const full=JSON.stringify({tests:[{id:'secret-case',status:'pass'}]});
  const empty=JSON.stringify({tests:[]});
  checkEncodedReports(full,full,0,r=>{assert.doesNotMatch(r.stdout,/secret-/);assert.equal(JSON.parse(r.stdout).unchanged,1);},['--summary']);
  checkEncodedReports(empty,full,0,r=>assert.equal(JSON.parse(r.stdout).coverage,null),['--summary']);
  checkEncodedReports(empty,full,2,r=>{assert.equal(r.stdout,'');assert.match(r.stderr,/Invalid input/);},['--summary','--require-baseline']);
  const dup=JSON.stringify({tests:[{id:'secret-duplicate',status:'pass'},{id:'secret-duplicate',status:'fail'}]});
  checkEncodedReports(full,dup,2,r=>{assert.equal(r.stdout,'');assert.match(r.stderr,/Invalid input/);assert.doesNotMatch(r.stderr,/secret-/);},['--summary']);
});
test('composite summary-only emits redacted counts and rejects malformed setting', () => {
  const env={...process.env,TEST_DELTA_BASELINE:'examples/before.json',TEST_DELTA_CURRENT:'examples/after.json',TEST_DELTA_REQUIRE_BASELINE:'true'};
  const run=value=>spawnSync(process.execPath,['github-action.mjs'],{encoding:'utf8',env:{...env,TEST_DELTA_SUMMARY_ONLY:value}});
  const full=run('false'); assert.equal(full.status,1,full.stderr); assert.ok(Array.isArray(JSON.parse(full.stdout).missing));
  const summary=run('true'); assert.equal(summary.status,1,summary.stderr); assert.equal(JSON.parse(summary.stdout).missing,1);
  for(const value of ['','yes','TRUE']) { const invalid=run(value);assert.equal(invalid.status,2);assert.equal(invalid.stdout,'');assert.match(invalid.stderr,/summary-only must be exactly true or false/); }
});

test('summary mode redacts JUnit identities and rejects conflicting or duplicate output options', () => {
  const baseline='<testsuite><testcase classname="secret-class" name="secret-case"/></testsuite>';
  const after='<testsuite><testcase classname="secret-class" name="secret-case"><failure>secret-message</failure></testcase></testsuite>';
  checkEncodedReports(baseline,after,1,r=>{assert.equal(JSON.parse(r.stdout).regressions,1);assert.doesNotMatch(r.stdout+r.stderr,/secret-/);},['--summary']);
  const duplicate='<testsuite><testcase name="secret-dup"/><testcase name="secret-dup"/></testsuite>';
  checkEncodedReports(baseline,duplicate,2,r=>{assert.equal(r.stdout,'');assert.doesNotMatch(r.stderr,/secret-/);},['--summary']);
  for(const other of ['--json','--summary']) checkEncodedReports(baseline,after,2,r=>assert.match(r.stderr,/Usage:/),['--summary',other]);
});
