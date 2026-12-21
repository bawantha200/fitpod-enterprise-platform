// Local syntax, import and architecture lint using the existing Expo Babel toolchain.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { parseSync, traverse } = require('@babel/core');

const root = path.resolve(__dirname, '..');
const files = ['App.js', 'index.js', 'metro.config.js', 'postcss.config.mjs'];
for (const dir of ['src', 'scripts', 'test', 'tests']) {
  for (const file of fs.readdirSync(path.join(root, dir), { recursive: true })) {
    if (/\.[cm]?js$/.test(file)) files.push(dir + '/' + file.replaceAll('\\', '/'));
  }
}

const runtimeGlobals = new Set(['__DEV__', 'require', 'module', 'exports', 'window', 'localStorage',
  'requestAnimationFrame', 'cancelAnimationFrame', 'alert', 'document']);
const errors = [];
let imports = 0;
for (const file of files) {
  const filename = path.join(root, file);
  const requireFrom = createRequire(filename);
  const ast = parseSync(fs.readFileSync(filename, 'utf8'), {
    filename, babelrc: false, configFile: false, sourceType: 'unambiguous', parserOpts: { plugins: ['jsx'] },
  });
  function check(source) {
    if (source?.type !== 'StringLiteral') return;
    const id = source.value;
    const location = file + ':' + source.loc.start.line;
    imports++;
    let target;
    try {
      target = requireFrom.resolve(id);
    } catch {
      errors.push(location + ' unresolved import ' + id);
      return;
    }
    if (!id.startsWith('.')) return;
    const relative = path.relative(root, target).replaceAll('\\', '/');
    if (file.startsWith('src/') && relative.startsWith('../')) errors.push(location + ' outside mobile');
    if (/^src\/(features|services)\//.test(file) && /^src\/views\//.test(relative)) {
      errors.push(location + ' presentation dependency ' + relative);
    }
    if (/^src\/views\/screens\/(Home|Payment)Screen\.js$/.test(file) && relative.startsWith('src/services/')) {
      errors.push(location + ' use the view model for service calls');
    }
  }
  traverse(ast, {
    Program({ scope }) {
      if (!file.startsWith('src/')) return;
      for (const name of Object.keys(scope.globals)) {
        if (!(name in globalThis) && !runtimeGlobals.has(name)) errors.push(file + ' unbound name ' + name);
      }
    },
    ImportDeclaration: p => check(p.node.source),
    ExportNamedDeclaration: p => check(p.node.source),
    ExportAllDeclaration: p => check(p.node.source),
    CallExpression({ node }) {
      if (node.callee.name === 'require' || node.callee.type === 'Import') check(node.arguments[0]);
    },
  });
}
console.log(files.length + ' files parsed, ' + imports + ' static references checked');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
