{
const $ = id => document.getElementById(id);
const PAGE = 60, NO_PROMPT = 'No prompt found in this image.';

let all = [], shown = [], limit = PAGE, loaded = false, skipped = new Set(), view = 'grid', current = 0, run = 0;
let root = null; // the remembered folder
let picked = []; // up to two images to compare, A and B
const cards = new Map(); // image -> function that shows whether it is picked

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function highlight(p, text, q) {
  const at = q ? text.toLowerCase().indexOf(q) : -1;
  if (at < 0) { p.textContent = text; return; }
  p.append(text.slice(0, at), el('mark', '', text.slice(at, at + q.length)), text.slice(at + q.length));
}

async function copy(button, text) {
  const label = 'Copy prompt';
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; }
  catch { button.textContent = 'Copy failed'; }
  setTimeout(() => button.textContent = label, 1600);
}

// The image with name, size and folder below. Used by both grid and list.
function picture(item, index) {
  const cap = el('div', 'cap');
  const shot = el('button', 'shot'), img = el('img');
  img.loading = 'lazy'; img.decoding = 'async';
  img.width = item.width; img.height = item.height; img.alt = '';
  img.src = item.url;
  shot.setAttribute('aria-label', 'Show ' + item.name + ' full size');
  shot.onclick = () => open(index);
  shot.append(img); cap.append(el('span', 'name', item.name), el('span', 'dim', `${item.width} × ${item.height}`));
  if (item.dir) cap.append(el('span', 'dir', item.dir));
  return [shot, cap];
}

// The buttons and outline that show whether an image is picked for comparison
function markButton(b, item) {
  const at = picked.indexOf(item);
  b.className = 'cmp ' + (['a', 'b'][at] || '');
  b.setAttribute('aria-pressed', at >= 0);
  b.textContent = at < 0 ? 'Compare' : 'Selected as ' + 'AB'[at];
}

// The full prompt with its buttons. Used by both grid and list.
function promptText(item, q, pic) {
  const acts = el('div', 'acts'), cmp = el('button', 'cmp');
  pic.classList.add('pic');
  const mark = () => {
    const at = picked.indexOf(item);
    markButton(cmp, item);
    pic.classList.toggle('a', at === 0); pic.classList.toggle('b', at === 1);
    pic.querySelector('.badge')?.remove();
    if (at >= 0) pic.append(el('span', 'badge', 'AB'[at]));
  };
  cmp.onclick = () => toggle(item);
  cards.set(item, mark); mark();
  if (!item.prompt) { acts.append(cmp); return [el('p', 'prompt none', NO_PROMPT), acts]; }
  const p = el('p', 'prompt'), k = el('button', '', 'Copy prompt');
  highlight(p, item.prompt, q);
  k.onclick = () => copy(k, item.prompt);
  acts.append(k, cmp);
  return [p, acts];
}

function tile(item, index, q) {
  const li = el('li'), pic = el('div'), text = el('div', 'text');
  pic.append(...picture(item, index));
  text.append(...promptText(item, q, pic));
  li.append(pic, text);
  return li;
}

function row(item, index, q) {
  const tr = el('tr'), a = el('td'), b = el('td'), pic = el('div');
  b.dataset.l = 'Text prompt';
  pic.append(...picture(item, index)); a.append(pic);
  b.append(...promptText(item, q, pic));
  tr.append(a, b);
  return tr;
}

// Adds the next batch without redrawing what is already on the page
function add(from) {
  const q = $('q').value.trim().toLowerCase(), make = view === 'grid' ? tile : row;
  $(view === 'grid' ? 'grid' : 'rows').append(...shown.slice(from, limit).map((i, n) => make(i, from + n, q)));
  $('more').hidden = shown.length <= limit;
}

const inDir = (i, d) => !d || (d === '/' ? !i.dir : i.dir === d || i.dir.startsWith(d + '/'));

function draw() {
  const q = $('q').value.trim().toLowerCase(), size = $('size').value, dir = $('folderPick').value;
  shown = all.filter(i => (!q || (i.prompt + ' ' + i.name + ' ' + i.dir).toLowerCase().includes(q)) && inDir(i, dir) && (!size || `${i.width}x${i.height}` === size));
  const by = { new: (a, b) => b.time - a.time, old: (a, b) => a.time - b.time, name: () => 0 }[$('sort').value];
  shown.sort((a, b) => by(a, b) || a.name.localeCompare(b.name, 'en', { numeric: true }));
  cards.clear(); label(); $('rows').replaceChildren(); $('grid').replaceChildren();
  $('list').hidden = view === 'grid' || !shown.length; $('tools').hidden = !all.length; $('grid').hidden = view !== 'grid';
  add(0);
  $('empty').hidden = shown.length > 0;
  $('emptyText').textContent = !loaded ? 'Choose the folder where ComfyUI saves your images. Subfolders are included. Images are read on your computer and never uploaded.'
    : all.length ? 'No images match your search.' : 'This folder has no PNG, JPG or WebP images.';
  $('clear').hidden = !all.length;
  const missing = all.filter(i => !i.prompt).length;
  $('status').textContent = !loaded ? ''
    : `Showing ${shown.length} of ${all.length} image${all.length === 1 ? '' : 's'}` + (missing ? `, ${missing} without a prompt` : '') + (skipped.size ? `, ${skipped.size} could not be read` : '');
}

function folders() {
  const count = new Map();
  for (const i of all) {
    const parts = i.dir ? i.dir.split('/') : [];
    if (!parts.length) count.set('/', (count.get('/') || 0) + 1);
    parts.forEach((_, n) => { const k = parts.slice(0, n + 1).join('/'); count.set(k, (count.get(k) || 0) + 1); });
  }
  const names = [...count].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
  $('folderPick').replaceChildren(new Option('All folders', ''), ...names.map(([k, n]) => new Option(`${k === '/' ? 'No folder' : k} (${n})`, k)));
}

function sizes() {
  const count = new Map();
  for (const i of all) { const k = `${i.width}x${i.height}`; count.set(k, (count.get(k) || 0) + 1); }
  $('size').replaceChildren(new Option('All sizes', ''), ...[...count].sort((a, b) => b[1] - a[1]).map(([k, n]) => new Option(`${k.replace('x', ' × ')} (${n})`, k)));
}

async function readFile({ file, path }) {
  const parts = path.split('/');
  // Path below the chosen folder; images directly in it show the folder's own name
  const item = { file, path: path || file.name, dir: parts.length > 2 ? parts.slice(1, -1).join('/') : parts.length === 2 ? parts[0] : '', name: file.name, url: URL.createObjectURL(file), width: 0, height: 0, time: file.lastModified, prompt: '' };
  const png = await ComfyMeta.readPng(file).catch(() => null);
  if (png) {
    item.width = png.width; item.height = png.height;
    // A broken prompt must not hide an image that is otherwise fine
    try { if (png.text.prompt) item.prompt = ComfyMeta.findPrompt(png.text.prompt, png.text.workflow); } catch {}
  }
  if (!item.width) {
    const img = new Image(); img.src = item.url;
    try { await img.decode(); item.width = img.naturalWidth; item.height = img.naturalHeight; }
    catch { URL.revokeObjectURL(item.url); return null; }
  }
  return item;
}

// list: [{ file, path }] where path is "folder/subfolder/image.png"
// keep: a refresh. Images that have not changed are reused and the filters stay as they are.
// scope: path of the only folder in the list. Images outside it are left alone.
async function load(list, keep = false, scope = '') {
  let next = [];
  const files = list.filter(f => isImage(f.path || f.file.name));
  const mine = ++run, failed = new Set(), fresh = [];
  const known = new Map(keep ? all.map(i => [i.path, i]) : []);
  for (const f of files) {
    const old = known.get(f.path);
    if (old && old.file.lastModified === f.file.lastModified && old.file.size === f.file.size) next.push(old);
    else fresh.push(f);
  }
  let added = 0;
  for (let n = 0; n < fresh.length; n += 16) {
    const part = fresh.slice(n, n + 16), items = await Promise.all(part.map(f => readFile(f).catch(() => null)));
    items.forEach((item, k) => { if (item) { next.push(item); added++; } else failed.add(part[k].path || part[k].file.name); });
    if (mine !== run) return next.forEach(i => { if (!all.includes(i)) URL.revokeObjectURL(i.url); });
    $('status').textContent = `Reading ${Math.min(n + 16, fresh.length)} of ${fresh.length} images`;
  }
  if (scope) {
    const outside = path => !path.startsWith(scope + '/');
    next = next.concat(all.filter(i => outside(i.path)));
    skipped.forEach(path => { if (outside(path)) failed.add(path); });
  }
  const used = new Set(next);
  all.forEach(i => { if (!used.has(i)) URL.revokeObjectURL(i.url); });
  all = next; skipped = failed; loaded = true; limit = PAGE;
  const was = [$('folderPick').value, $('size').value];
  folders(); sizes();
  if (keep) ['folderPick', 'size'].forEach((id, n) => { if ([...$(id).options].some(o => o.value === was[n])) $(id).value = was[n]; });
  else $('q').value = '';
  picked = keep ? picked.map(p => all.find(i => i.path === p.path)).filter(Boolean) : [];
  tray();
  draw();
  if (keep) $('status').textContent += `. ${added || 'No'} new image${added === 1 ? '' : 's'}${scope ? ' in ' + scope.split('/').slice(1).join('/') : ''}.`;
}
const isImage = name => /\.(png|jpe?g|webp)$/i.test(name);
const fromInput = files => [...files].map(file => ({ file, path: file.webkitRelativePath || '' }));

// The folder is remembered in the browser's own database (IndexedDB) on this computer
const store = (mode, use) => new Promise((done, fail) => {
  const req = indexedDB.open('comfyui-bildgalleri', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('val');
  req.onerror = () => fail(req.error);
  req.onsuccess = () => {
    const tx = req.result.transaction('val', mode), q = use(tx.objectStore('val'));
    tx.oncomplete = () => { req.result.close(); done(q.result); };
    tx.onerror = tx.onabort = () => { req.result.close(); fail(tx.error); };
  };
});

async function walk(dir, path, out) {
  for await (const entry of dir.values()) {
    const p = path + '/' + entry.name;
    if (entry.kind === 'directory') await walk(entry, p, out);
    else if (isImage(entry.name)) out.push([entry, p]);
  }
  return out;
}

// With a subfolder chosen in the folder filter, Refresh looks only there
const refreshDir = () => { const d = $('folderPick').value; return root && d !== '/' && d !== root.name ? d : ''; };
function label() {
  if (!root || !loaded) return;
  const d = refreshDir();
  $('again').textContent = d ? 'Refresh ' + d.split('/').pop() : 'Refresh';
  $('again').title = `Look for new images in ${d || root.name}`;
}

async function loadRoot(keep) {
  const mine = root; // the user can choose another folder, or forget this one, while it is being read
  $('again').disabled = true;
  try {
    let dir = root, scope = '';
    if (keep && refreshDir()) {
      try {
        for (const name of refreshDir().split('/')) dir = await dir.getDirectoryHandle(name);
        scope = root.name + '/' + refreshDir();
      } catch { dir = root; } // the subfolder is gone, so check everything
    }
    $('status').textContent = `Looking for images in ${dir.name}`;
    const found = await walk(dir, scope || mine.name, []), list = [];
    for (let n = 0; n < found.length; n += 64) {
      const part = await Promise.all(found.slice(n, n + 64).map(async ([h, path]) => {
        try { return { file: await h.getFile(), path }; } catch { return null; }
      }));
      list.push(...part.filter(Boolean));
      if (root !== mine) return;
    }
    if (root !== mine) return;
    await load(list, keep, scope);
    label();
  } catch {
    if (root === mine) $('status').textContent = `The folder ${mine.name} could not be read. It may have been moved or deleted. Choose it again.`;
  } finally { $('again').disabled = false; $('again').hidden = !root; }
}

async function pickRoot() {
  try { root = await showDirectoryPicker({ id: 'comfyui', mode: 'read' }); }
  catch (e) {
    if (e.name !== 'AbortError') $('status').textContent = 'The browser could not open that folder. Try another folder, or use Choose images.';
    return;
  }
  await store('readwrite', s => s.put(root, 'mapp')).then(() => { $('forget').hidden = false; }, () => {});
  await loadRoot(false);
}

async function restore() {
  root = await store('readonly', s => s.get('mapp')).catch(() => null) || null;
  if (!root) return;
  $('forget').hidden = false;
  if (!root.queryPermission || await root.queryPermission({ mode: 'read' }) === 'granted') return loadRoot(false);
  $('again').textContent = `Reopen ${root.name}`;
  $('again').hidden = false;
}

async function forget() {
  try { await store('readwrite', s => s.delete('mapp')); }
  catch { $('status').textContent = 'The folder could not be forgotten. Clear the browsing data for this page instead.'; return; }
  run++; root = null; // stops any reading in progress
  all.forEach(i => URL.revokeObjectURL(i.url));
  all = []; picked = []; skipped = new Set(); loaded = false; limit = PAGE; $('q').value = '';
  $('again').hidden = $('forget').hidden = true;
  folders(); sizes(); tray(); draw();
  $('status').textContent = 'The folder is forgotten. Your files are not touched.';
}
$('forget').onclick = forget;

$('again').onclick = async () => {
  if (root.requestPermission && await root.requestPermission({ mode: 'read' }) !== 'granted') return;
  await loadRoot(loaded);
};
// Chrome and Edge can remember the folder. Other browsers use the ordinary folder picker.
$('folder').onclick = e => { if (window.showDirectoryPicker) { e.preventDefault(); pickRoot(); } };

function open(n) {
  const i = shown[current = n];
  $('big').src = i.url; $('big').alt = i.prompt || i.name;
  $('vName').textContent = i.name;
  $('vDir').textContent = i.dir;
  $('vSize').textContent = `${i.width} × ${i.height}`;
  $('vPrompt').textContent = i.prompt || NO_PROMPT;
  $('vCopy').hidden = !i.prompt; markButton($('vCmp'), i);
  $('prev').disabled = n === 0; $('next').disabled = n === shown.length - 1;
  if (!$('view').open) $('view').showModal();
}

// A third pick replaces B, so A can stay as the reference
function toggle(item) {
  if (picked.includes(item)) picked = picked.filter(i => i !== item);
  else picked = [...picked.slice(0, 1), item];
  tray();
}

function tray() {
  cards.forEach(mark => mark());
  $('tray').hidden = !picked.length;
  ['slotA', 'slotB'].forEach((id, n) => {
    const i = picked[n], box = $(id);
    box.hidden = !i; box.replaceChildren();
    if (!i) return;
    const img = el('img'), name = el('span', '', i.name); img.src = i.url; img.alt = ''; name.title = i.path;
    box.append(el('span', 'badge', 'AB'[n]), img, name);
  });
  $('trayHint').textContent = picked.length === 1 ? 'Select one more image to compare.' : '';
  $('trayGo').disabled = picked.length < 2;
}

// Read when needed, so that a big folder still loads fast
async function settingsOf(item) {
  const png = await ComfyMeta.readPng(item.file).catch(() => null);
  try { return png?.text.prompt ? ComfyMeta.findSettings(png.text.prompt) : []; } catch { return []; }
}

function settingsTable(sa, sb) {
  const order = [...new Set([...sa, ...sb].map(s => s.name))];
  // Keep the usual order even when one image lacks some of the settings
  const all = ['Model', 'LoRA', 'Seed', 'Steps', 'CFG', 'Guidance', 'Sampler', 'Scheduler', 'Denoise', 'Shift', 'Text encoder', 'VAE'].filter(n => order.includes(n));
  const table = el('table'), head = el('thead'), body = el('tbody'), top = el('tr'), differs = [], both = sa.length && sb.length;
  table.id = 'settings';
  top.append(el('th', '', 'Settings'), ...['a', 'b'].map(c => { const th = el('th', c); th.append(el('span', 'badge', c.toUpperCase())); return th; }));
  head.append(top);
  for (const name of all) {
    const values = [sa, sb].map(list => list.find(s => s.name === name)?.value || ''), diff = both && values[0] !== values[1];
    if (diff) differs.push(name);
    const tr = el('tr'), th = el('th', '', name); th.scope = 'row';
    tr.append(th, ...values.map((v, n) => {
      const td = el('td', 'ab'[n] + (v ? '' : ' missing'));
      td.append(v && diff ? el('mark', '', v) : v || (name === 'LoRA' ? 'None' : 'Not in image'));
      return td;
    }));
    body.append(tr);
  }
  table.append(head, body);
  return { table, differs, found: all.length };
}

async function compare() {
  const [a, b] = picked, d = comparePrompts(a.prompt, b.prompt);
  const [sa, sb] = await Promise.all([a, b].map(settingsOf)), set = settingsTable(sa, sb);
  const words = n => `${n} word${n === 1 ? '' : 's'}`;
  const resized = a.width !== b.width || a.height !== b.height;
  $('verdict').textContent = (!a.prompt && !b.prompt ? 'Neither image contains a prompt.'
    : !a.prompt || !b.prompt ? `Only ${a.prompt ? 'A' : 'B'} contains a prompt.`
    : a.prompt === b.prompt ? 'The prompts are identical.'
    : d.tooLong ? 'The prompts differ, but are too long to compare word by word.'
    : d.onlyA + d.onlyB ? `The prompts differ: ${words(d.onlyA)} only in A, ${words(d.onlyB)} only in B.`
    : 'The prompts use the same words. Only punctuation or spacing differs.')
    + (resized ? ' The image sizes differ.' : ' The image sizes are the same.')
    + (!set.found ? ' No settings were found in the images.'
      : !sa.length || !sb.length ? ` Only ${sa.length ? 'A' : 'B'} contains settings.`
      : set.differs.length ? ` Different settings: ${set.differs.join(', ')}.` : ' The settings are the same.');
  $('sides').replaceChildren(...[[a, d.a], [b, d.b]].map(([i, parts], n) => {
    const side = el('section', 'side ' + 'ab'[n]), img = el('img'), cap = el('div', 'cap'), p = el('p', 'prompt'), acts = el('div', 'acts');
    side.setAttribute('aria-label', 'Image ' + 'AB'[n]);
    img.src = i.url; img.alt = i.name;
    cap.append(el('span', 'badge', 'AB'[n]), el('span', 'name', i.name), el('span', resized ? 'dim differs' : 'dim', `${i.width} × ${i.height}`));
    if (i.dir) cap.append(el('span', 'dir', i.dir));
    if (!i.prompt) { p.classList.add('none'); p.textContent = NO_PROMPT; }
    else {
      // With only one prompt there is nothing to compare, so nothing is marked
      const marked = a.prompt && b.prompt && !d.tooLong;
      for (const t of parts) p.append(t.diff && marked ? el('mark', '', t.text) : t.text);
      const k = el('button', '', 'Copy prompt'); k.onclick = () => copy(k, i.prompt); acts.append(k);
    }
    side.append(img, cap, p, acts);
    return side;
  }), ...(set.found ? [set.table] : []));
  $('compare').showModal(); $('compare').scrollTop = 0;
}
$('trayGo').onclick = compare;
$('trayClear').onclick = () => { picked = []; tray(); };
$('cClose').onclick = () => $('compare').close();
$('vCmp').onclick = () => { toggle(shown[current]); markButton($('vCmp'), shown[current]); };

const step = d => { if (shown[current + d]) open(current + d); };

$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('close').onclick = () => $('view').close();
$('vCopy').onclick = () => copy($('vCopy'), shown[current].prompt);
$('view').onkeydown = e => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); };
for (const id of ['folder', 'files']) $(id).onchange = async e => { const list = fromInput(e.target.files); e.target.value = ''; if (list.length) { root = null; $('again').hidden = true; await load(list); } };
const reset = () => { limit = PAGE; draw(); };
$('q').oninput = reset; $('size').onchange = reset; $('folderPick').onchange = reset; $('sort').onchange = reset;
$('clear').onclick = () => { $('q').value = ''; $('size').value = ''; $('folderPick').value = ''; reset(); };
const more = () => { if (shown.length > limit) { const from = limit; limit += PAGE; add(from); } };
$('more').onclick = more;
const nearEnd = new IntersectionObserver(e => { if (e[0].isIntersecting) more(); }, { rootMargin: '600px' });
nearEnd.observe($('more'));
const show = v => { view = v; $('asGrid').setAttribute('aria-pressed', v === 'grid'); $('asList').setAttribute('aria-pressed', v === 'list'); reset(); };
$('asGrid').onclick = () => show('grid'); $('asList').onclick = () => show('list');
$('zoom').oninput = e => document.documentElement.style.setProperty('--w', e.target.value + 'px');
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true; });
addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); $('drop').hidden = true; const list = fromInput(e.dataTransfer.files); root = null; $('again').hidden = true; load(list); } });
folders(); sizes(); draw(); restore();
}
