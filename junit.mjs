import { SaxesParser } from 'saxes';
export function parseJUnit(xml, label='report') {
  const cases = new Map(), stack = [];
  const fail = message => { throw new Error(label + ': ' + message); };
  const parser = new SaxesParser({xmlns:false});
  parser.on('error', error => fail(error.message));
  parser.on('doctype', () => fail('DTD is prohibited'));
  parser.on('xmldecl', decl => {
    if (decl.encoding && !/^utf-8$/i.test(decl.encoding)) fail('expected UTF-8 XML declaration');
  });
  const resultTags = new Map([['failure','fail'], ['error','error'], ['skipped','skip']]);
  const metadata = new Set(['properties','system-out','system-err']);
  const summaryFields = ['tests','failures','errors','skipped'];
  const countFields = new Map([['fail','failures'],['error','errors'],['skip','skipped']]);
  const suiteItem = (name, attributes) => {
    const declared = {};
    for (const field of summaryFields) {
      if (attributes[field] === undefined) continue;
      const value = Number(attributes[field]);
      if (!/^\d+$/.test(attributes[field]) || !Number.isSafeInteger(value)) fail('invalid '+name+' '+field+' count');
      declared[field] = value;
    }
    return {kind:name, suite:attributes.name, declared,
      observed:{tests:0,failures:0,errors:0,skipped:0}};
  };
  parser.on('opentag', ({name,attributes}) => {
    if (stack.length >= 128) fail('XML nesting exceeds 128 elements');
    const parent=stack.at(-1), kind=parent?.kind;
    let item={kind:'ignore'};
    if (!parent) {
      if (name!=='testsuite' && name!=='testsuites') fail('expected testsuite or testsuites root');
      item=suiteItem(name,attributes);
    } else if (kind==='ignore' || kind==='outcome') {
      if (name==='testcase' || name==='testsuite' || name==='testsuites' || resultTags.has(name)) fail('misplaced JUnit testcase, suite or outcome');
    } else if (kind==='testsuites' || kind==='testsuite') {
      if (name==='testsuite') item=suiteItem(name,attributes);
      // Node's native JUnit reporter emits classname-tagged cases directly
      // inside testsuites. Keep rejecting unqualified flat cases and misplaced metadata.
      else if (name==='testcase' && (kind==='testsuite' ||
        (kind==='testsuites' && stack.length===1 && attributes.classname?.trim()))) {
        if (!attributes.name?.trim()) fail('testcase requires a nonempty name');
        const owner=attributes.classname?.trim() ? attributes.classname : stack.filter(e=>e.kind==='testsuite').map(e=>e.suite??'');
        item={kind:'testcase',id:JSON.stringify([owner,attributes.name]),status:'pass',hasOutcome:false};
      } else if (!metadata.has(name)) fail('unsupported JUnit element: '+name);
    } else if (kind==='testcase') {
      if (resultTags.has(name)) {
        if (parent.hasOutcome) fail('multiple outcomes for testcase '+parent.id);
        parent.status=resultTags.get(name); parent.hasOutcome=true;
        item={kind:'outcome'};
      } else if (!metadata.has(name)) fail('unsupported testcase element: '+name);
    }
    stack.push(item);
  });
  const checkText = value => {
    if (value.trim() && ['testsuite','testsuites','testcase'].includes(stack.at(-1)?.kind)) fail('unexpected text in JUnit structure');
  };
  parser.on('text',checkText);
  parser.on('cdata',checkText);
  parser.on('closetag', () => {
    const item=stack.pop();
    if(item?.kind==='testcase') {
      if(cases.has(item.id)) fail('duplicate test id: '+item.id);
      cases.set(item.id,item.status);
      const observed=stack.at(-1).observed;
      observed.tests++;
      const field=countFields.get(item.status);
      if (field) observed[field]++;
    } else if (item?.observed) {
      for (const field of summaryFields) {
        if (item.declared[field] > item.observed[field]) {
          fail(item.kind+' declares '+item.declared[field]+' '+field+' but contains only '+item.observed[field]+' matching testcase records');
        }
      }
      const parent=stack.at(-1);
      if (parent?.observed) for (const field of summaryFields) parent.observed[field]+=item.observed[field];
    }
  });
  parser.write(xml).close();
  return cases;
}
