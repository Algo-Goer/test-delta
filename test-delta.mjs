#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseJUnit } from './junit.mjs';
const MAX_BYTES = 16 * 1024 * 1024;
const STATUS = new Set(['pass','fail','error','skip']);
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0;
export function parseReport(data, label='report') {
  if (!data || typeof data !== 'object' || !Array.isArray(data.tests)) throw new Error(label + ': expected {tests: [...]}');
  const tests = new Map();
  for (const [i,t] of data.tests.entries()) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id.trim() || !STATUS.has(t.status)) throw new Error(label + ': invalid test at index ' + i);
    if (tests.has(t.id)) throw new Error(label + ': duplicate test id: ' + JSON.stringify(t.id));
    tests.set(t.id, t.status);
  }
  return tests;
}
export function readReport(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error(path + ': expected regular file <= 16 MiB');
  const bytes = readFileSync(path);
  if(bytes.length > MAX_BYTES) throw new Error(path + ': file exceeded 16 MiB');
  // Lossy UTF-8 decoding can turn distinct corrupt IDs into the same valid ID.
  let decoded;
  try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error(path + ': invalid UTF-8'); }
  return decoded.trimStart().startsWith('<') ? parseJUnit(decoded,path) : parseReport(JSON.parse(decoded),path);
}
export function compare(before, after) {
  const missing=[], introduced=[], regressions=[], improved=[], persistentFailures=[], unchanged=[];
  const bad = s => s === 'fail' || s === 'error';
  for(const id of [...before.keys()].sort(cmp)) {
    const a=before.get(id), b=after.get(id);
    if (!after.has(id)) { missing.push({id,before:a}); continue; }
    if (a === b) { unchanged.push({id,status:a}); if(bad(b)) persistentFailures.push({id,status:b}); }
    else if ((a === 'pass' && b !== 'pass') || (a === 'skip' && bad(b))) regressions.push({id,before:a,after:b});
    else if (b === 'pass') improved.push({id,before:a,after:b});
    else { if(bad(b)) persistentFailures.push({id,status:b}); else regressions.push({id,before:a,after:b}); }
  }
  for(const id of [...after.keys()].sort(cmp)) if(!before.has(id)) introduced.push({id,status:after.get(id)});
  const newFailures = introduced.filter(t => bad(t.status));
  const baselineCount=before.size, currentCount=after.size, matched=baselineCount-missing.length;
  const gate = missing.length>0 || regressions.length>0 || newFailures.length>0 ? 'REGRESSION' : 'NO_NEW_REGRESSION';
  return {gate, baselineCount, currentCount, matched, coverage: baselineCount===0?null:matched/baselineCount, missing, regressions, introduced, newFailures, improved, persistentFailures, unchanged};
}
export function main(args) {
  const usage='Usage: node test-delta.mjs BASELINE CURRENT [--json | --summary] [--require-baseline]';
  if (args.length===1 && args[0]==='--help') {
    console.log(usage);
    return 0;
  }
  const flags=args.slice(2), options=new Set(flags);
  if (args.length<2 || flags.length!==options.size || flags.some(flag=>flag!=='--json' && flag!=='--summary' && flag!=='--require-baseline') || (options.has('--json') && options.has('--summary'))) {console.error(usage); return 2;}
  try {
    const before=readReport(args[0]), after=readReport(args[1]);
    if(options.has('--require-baseline') && !before.size) throw new Error('baseline contains no testcases (--require-baseline)');
    const r=compare(before,after);
    if(options.has('--summary')) {
      const {gate, baselineCount, currentCount, matched, coverage}=r;
      const summary={gate,baselineCount,currentCount,matched,coverage};
      for(const field of ['missing','regressions','introduced','newFailures','improved','persistentFailures','unchanged']) summary[field]=r[field].length;
      console.log(JSON.stringify(summary,null,2));
    } else if(options.has('--json')) console.log(JSON.stringify(r,null,2));
    else {
      console.log(r.gate + '\nMatched: '+r.matched+'/'+r.baselineCount+'; current: '+r.currentCount);
      for(const field of ['missing','regressions','newFailures','persistentFailures','improved','introduced']) {
        console.log(field+': '+r[field].length);
        for (const t of r[field]) console.log('  '+JSON.stringify(t));
      }
      console.log('NO_NEW_REGRESSION does not certify every test passes.');
    }
    return r.gate==='REGRESSION'?1:0;
  } catch(e) {console.error(options.has('--summary') ? 'Invalid input: details suppressed by --summary' : 'Invalid input: '+String(e.message).replace(/[\r\n]/g,' '));return 2;}
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
