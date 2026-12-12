import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { townHTML } from '../src/export-html.mjs';

test('HTMLに埋め込んだ題字と会話をそのまま復元し、スクリプトの終了タグにも展開しない', () => {
  const town = { repo: { name: '日本語 & $& </script><em>街</em>' }, overlay: { title: { text: '本文\n</ScRiPt>' } } };
  const html = townHTML(town, Buffer.from('abc'));
  assert.equal(html.includes('<em>街'), false);
  assert.equal(html.includes('src="/web/'), false);
  assert.equal(html.includes('href="/web/'), false);
  const payload = JSON.parse(html.match(/id="codecity-snapshot">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(payload.town, { ...town, groundImage:'data:image/png;base64,YWJj' });
  assert.match(payload.manifest.characters.player.src, /^data:image\/png;base64,/);
  const map = JSON.parse(html.match(/type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.ok(map.imports['codecity/main.js']);
  for (const url of Object.values(map.imports)) {
    const code = Buffer.from(url.split(',')[1], 'base64').toString('utf8');
    for (const [, name] of code.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*)['"]([^'"]+\.js)['"]/g)) {
      assert.ok(map.imports[name], name);
    }
  }
});

test('CLIでの同時出力、出力先の衝突、未指定、既存HTMLの保護', t => {
  const dir = mkdtempSync(join(tmpdir(), 'codecity-html-'));
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  const cli = resolve(import.meta.dirname, '../codecity.mjs');
  mkdirSync(join(dir, 'example'));
  writeFileSync(join(dir, 'example', 'README.md'), '# demo\n\nExample');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd:dir, encoding:'utf8', timeout:30000 });
  assert.equal(run('example', '--html').status, 2);
  assert.equal(run('example', '--html', 'x.html', '--json', './x.html').status, 2);
  const first = run('--html', 'x.html', 'example', '--json', 'x.json', '--ground', 'x.png');
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stderr, /共有/);
  const output = readFileSync(join(dir, 'x.html'), 'utf8');
  const { town } = JSON.parse(output.match(/id="codecity-snapshot">([\s\S]*?)<\/script>/)[1]);
  const saved = JSON.parse(readFileSync(join(dir, 'x.json'), 'utf8'));
  assert.deepEqual(town, { ...saved, groundImage: 'data:image/png;base64,' + readFileSync(join(dir, 'x.png')).toString('base64') });
  writeFileSync(join(dir, 'x.html'), '変更済み');
  assert.equal(run('example', '--html', 'x.html').status, 1);
  assert.equal(readFileSync(join(dir, 'x.html'), 'utf8'), '変更済み');
});
