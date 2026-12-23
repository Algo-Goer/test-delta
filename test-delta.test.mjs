import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, parseReport } from './test-delta.mjs';
import { spawnSync } from 'node:child_process';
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

