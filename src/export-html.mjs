// A single offline snapshot. Only the game's own web modules and manifest art
// are read here. No repository or overlay path is used to look up a file.
import { readFileSync, realpathSync } from 'node:fs';
import { posix, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';

const root = realpathSync(resolve(import.meta.dirname, '..'));
const web = (name) => readFileSync(resolve(root, 'web', name), 'utf8');
const png = (bytes) => 'data:image/png;base64,' + bytes.toString('base64');
const hash = (code) => "'sha256-" + createHash('sha256').update(code).digest('base64') + "'";
const json = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

function embeddedManifest() {
  const game = resolve(root, 'art/game');
  const player = resolve(root, 'art/approved/player--default.png');
  return JSON.parse(readFileSync(resolve(game, 'manifest.json'), 'utf8'), (_, value) => {
    if (typeof value !== 'string' || !value.endsWith('.png')) return value;
    const file = realpathSync(resolve(game, value));
    if (file !== player && !file.startsWith(game + sep)) throw new Error('素材の参照先が不正です: ' + value);
    return png(readFileSync(file));
  });
}

// data: modules have no base directory. Give the relative imports and re-exports
// used in web/ stable, bare names, resolved by the browser's native import map.
function importMap() {
  const imports = {};
  function add(name) {
    const id = 'codecity/' + name;
    if (Object.hasOwn(imports, id)) return id;
    if (!/^[\w-]+(?:\/[\w-]+)*\.js$/.test(name)) throw new Error('不明なモジュール: ' + name);
    imports[id] = null;
    const src = web(name).replace(/(\bfrom\s+|\bimport\s*(?:\(\s*)?)(['"])(\.\.?\/[\w./-]+\.js)\2/g,
      (_, prefix, quote, path) => prefix + quote + add(posix.join(posix.dirname(name), path)) + quote);
    imports[id] = 'data:text/javascript;base64,' + Buffer.from(src).toString('base64');
    return id;
  }
  add('main.js');
  return json({ imports });
}

export function townHTML(town, ground) {
  const map = importMap(), entry = "import 'codecity/main.js';";
  const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; img-src data:; style-src 'unsafe-inline'; script-src data: "
    + hash(map) + ' ' + hash(entry);
  const css = web('style.css') + (town.overlay ? '\n' + web('overlay.css') : '');
  const payload = json({ town: { ...town, groundImage: png(ground) }, manifest: embeddedManifest() });
  const page = web('index.html');
  const styleTag = '<link rel="stylesheet" href="/web/style.css">';
  const scriptTag = '<script type="module" src="/web/main.js"></script>';
  if (!page.includes(styleTag) || !page.includes(scriptTag)) throw new Error('web/index.html の読み込み位置が見つかりません。');
  return page
    .replace(styleTag, () => '<meta http-equiv="Content-Security-Policy" content="' + policy + '">\n<style>' + css + '</style>')
    .replace(scriptTag, () => '<script type="application/json" id="codecity-snapshot">' + payload + '</script>\n'
      + '<script type="importmap">' + map + '</script>\n'
      + '<script type="module">' + entry + '</script>');
}
