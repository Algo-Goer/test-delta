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
  parser.on('opentag', ({name,attributes}) => {
    if (stack.length >= 128) fail('XML nesting exceeds 128 elements');
    const parent=stack.at(-1), kind=parent?.kind;
    let item={kind:'ignore'};
    if (!parent) {
      if (name!=='testsuite' && name!=='testsuites') fail('expected testsuite or testsuites root');
      item={kind:name, suite:attributes.name};
    } else if (kind==='ignore' || kind==='outcome') {
      if (name==='testcase' || name==='testsuite' || name==='testsuites' || resultTags.has(name)) fail('misplaced JUnit testcase, suite or outcome');
    } else if (kind==='testsuites' || kind==='testsuite') {
      if (name==='testsuite') item={kind:name,suite:attributes.name};
      else if (name==='testcase' && kind==='testsuite') {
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
    }
  });
  parser.write(xml).close();
  return cases;
}
