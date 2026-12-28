// Run with: node --test tests/metadata.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const file = join(__dirname, '..', 'metadata.js');
const meta = require(file);

test('a crafted, unterminated string cannot freeze the page', () => {
  const code = `require(${JSON.stringify(file)}).parse('{"a": "' + '\\\\"'.repeat(400000)); console.log('done')`;
  const run = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 5000 });
  assert.equal(run.stdout.trim(), 'done');
});

test('NaN and Infinity become null, but not inside strings', () => {
  assert.deepEqual(meta.parse('{"a": NaN, "b": [-Infinity, Infinity], "c": "NaN \\" Infinity", "d": "\\\\"}'),
    { a: null, b: [null, null], c: 'NaN " Infinity', d: '\\' });
});

test('broken JSON gives null', () => {
  for (const text of ['{"a": NaN, "b', '{"a": "x\\', '{"a": NaN, "b\\\\']) assert.equal(meta.parse(text), null);
});
