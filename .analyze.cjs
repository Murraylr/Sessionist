const r = require('./.test-results.json');
const bs = String.fromCharCode(92);
const norm = (s) =>
  s
    .split(bs)
    .join('/')
    .replace(/.*\/tests\//, 'tests/');
const files = r.testResults.map((t) => ({
  f: norm(t.name),
  s: t.status,
  fail: t.assertionResults.filter((a) => a.status === 'failed').length,
}));
const failed = files.filter((x) => x.s !== 'passed').sort((a, b) => b.fail - a.fail);
console.log('=== STILL-FAILING FILES (fail count) ===');
failed.forEach((x) => console.log(String(x.fail).padStart(4), x.f));
console.log('\nfailed-files:', failed.length);
