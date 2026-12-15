
const themes = {
  'Técnica Geral': ['#414141','#838383','#f7f7f7','#e0e0e0','radial-gradient(ellipse at 0 0,#5553,transparent 23%)'],
  Ardoclama: ['#843c29','#ad7659','#fff3d9','#efe0c3','radial-gradient(ellipse at 0 0,#65301e78,transparent 19%),radial-gradient(ellipse at 100% 100%,#65301e70,transparent 17%)'],
  Gelatroz: ['#285575','#6d97ae','#f4fbff','#dbeaf3','repeating-linear-gradient(132deg,#588bab19 0 1px,transparent 2px 27px)'],
  Ventabruma: ['#2d6558','#709486','#f3fcf2','#e1eee2','repeating-radial-gradient(ellipse at 115% 48%,transparent 0 31px,#417b691e 32px 33px,transparent 34px 49px)'],
  Trovassombro: ['#49305f','#8050a8','#fbf7ff','#e8dcf2','radial-gradient(circle at 10% 12%,#8050a884 0 1px,transparent 3px),radial-gradient(circle at 92% 66%,#8050a884 0 2px,transparent 4px),linear-gradient(133deg,transparent 79%,#8050a858 79.4% 79.8%,transparent 80.2%),linear-gradient(30deg,transparent 87%,#8050a850 87.4% 87.8%,transparent 88.2%)'],
  Ferrovítreo: ['#414141','#838383','#f7f7f7','#e0e0e0','repeating-linear-gradient(45deg,#4d4d4d18 0 1px,transparent 2px 12px)'],
  Lacerangue: ['#941b24','#bc5155','#fff4ef','#f0d8d4','radial-gradient(ellipse 4px 7px at 93% 13%,#a2152659 55%,transparent 82%),radial-gradient(ellipse 2px 4px at 96% 17%,#a215265b 50%,transparent 85%),radial-gradient(ellipse 7px 4px at 5% 93%,#9c152a52 62%,transparent 90%),radial-gradient(circle 3px at 8% 90%,#a2152657 50%,transparent 90%),radial-gradient(ellipse at 0 100%,#a2152628,transparent 15%)'],
  Lumivério: ['#775912','#aa8a40','#fffbed','#f6ebc7','repeating-conic-gradient(from 15deg at 100% 0,#bd90291c 0 4deg,transparent 4deg 18deg)'],
  Umbranima: ['#171717','#555555','#ffffff','#e5e5e5','radial-gradient(ellipse at 0 80%,#1717174d,transparent 27%),radial-gradient(ellipse at 100% 0,#17171749,transparent 25%)']
};
const metalHues = {
  Ardoclama: -21, Gelatroz: 165, Ventabruma: 94, Trovassombro: 15,
  Lacerangue: -42, Lumivério: 5, Umbranima: 227
};
const select = document.getElementById('element');
const card = document.querySelector('.card');
const titleSize = document.getElementById('title-size');
function renderTitleSize() {
  card.dataset.titleSize = titleSize.value;
}
titleSize.addEventListener('change', renderTitleSize);
renderTitleSize();

const titleColorMode = document.getElementById('title-color-mode');
const titleColor = document.getElementById('title-color');
function renderTitleColor() {
  card.dataset.titleColor = titleColorMode.value;
  card.style.setProperty('--title-ink', titleColor.value);
  document.getElementById('title-color-picker').hidden = titleColorMode.value !== 'solid';
}
titleColorMode.addEventListener('change', renderTitleColor);
titleColor.addEventListener('input', renderTitleColor);
renderTitleColor();

const badgeColorMode = document.getElementById('badge-color-mode');
const badgeColor = document.getElementById('badge-color');
function renderBadgeColor() {
  const solid = badgeColorMode.value === 'solid';
  if (solid) card.style.setProperty('--badge-fill', badgeColor.value);
  else card.style.removeProperty('--badge-fill');
  document.getElementById('badge-color-picker').hidden = !solid;
}
badgeColorMode.addEventListener('change', renderBadgeColor);
badgeColor.addEventListener('input', renderBadgeColor);
renderBadgeColor();

const seal = document.getElementById('symbol-preview');
const fallback = document.querySelector('.seal-text');
for (const name of Object.keys(themes)) select.add(new Option(name, name));
select.value = 'Ardoclama';

const frameMode = document.getElementById('frame-color-mode');
const frameColor = document.getElementById('frame-color');
const frameAssets = [['.card-frame', 'moldura-ilustrada'], ['.badge-frame', 'losango-elemental']];
const metalTemplates = new Map();
let frameRevision = 0;
let frameReady = Promise.resolve();

async function loadMetalTemplate(asset) {
  const image = new Image();
  image.src = asset + '.png';
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function setMetalSource(selector, source) {
  const image = card.querySelector(selector);
  if (image.getAttribute('src') !== source) image.src = source;
  if (selector === '.card-frame') {
    card.querySelector('.frame-shell').style.borderImageSource = 'url("' + image.src + '")';
  }
}

async function tintFrame(selector, asset, color, revision) {
  if (!metalTemplates.has(asset)) {
    metalTemplates.set(asset, loadMetalTemplate(asset).catch(error => {
      metalTemplates.delete(asset);
      throw error;
    }));
  }
  const template = await metalTemplates.get(asset);
  if (revision !== frameRevision) return;
  const pixels = new ImageData(new Uint8ClampedArray(template.data), template.width, template.height);
  const channels = color.slice(1).match(/../g).map(channel => parseInt(channel, 16));
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const light = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    for (let c = 0; c < 3; c++) {
      data[i + c] = light < 0.5 ? channels[c] * 2 * light : channels[c] + (255 - channels[c]) * (2 * light - 1);
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  canvas.getContext('2d').putImageData(pixels, 0, 0);
  setMetalSource(selector, canvas.toDataURL());
}

function renderFrame() {
  const revision = ++frameRevision;
  const custom = frameMode.value === 'custom';
  document.getElementById('frame-color-picker').hidden = !custom;
  if (custom) {
    const color = frameColor.value;
    card.style.setProperty('--metal-filter', 'none');
    card.querySelector('.frame-bridge').style.background =
      'linear-gradient(#282424, ' + color + ' 43%, #fff4df 51%, ' + color + ' 64%, #282424)';
    frameReady = Promise.all(frameAssets.map(([selector, asset]) => tintFrame(selector, asset, color, revision)));
    frameReady.catch(() => { if (revision === frameRevision) document.querySelector('.status').textContent = 'Falha ao carregar a moldura.'; });
    return;
  }
  frameReady = Promise.resolve();
  const customMetal = { Ardoclama: ['ardoclama', '#ff792e'], Lacerangue: ['lacerangue', '#f24242'], Umbranima: ['umbranima', '#171717'], Trovassombro: ['trovassombro', '#8050a8'] }[select.value];
  for (const [selector, asset] of frameAssets) {
    setMetalSource(selector, asset + '.png');
  }
  card.querySelector('.frame-bridge').style.background = customMetal
    ? 'linear-gradient(#282424, ' + customMetal[1] + ' 43%, #fff4df 51%, ' + customMetal[1] + ' 64%, #282424)'
    : '';
  if (customMetal) {
    frameReady = Promise.all(frameAssets.map(([selector, asset]) => tintFrame(selector, asset, customMetal[1], revision)));
    frameReady.catch(() => { if (revision === frameRevision) document.querySelector('.status').textContent = 'Falha ao carregar a moldura.'; });
  }
  const hue = metalHues[select.value];
  card.style.setProperty('--metal-filter', customMetal || select.value === 'Técnica Geral' ? 'none' : hue === undefined ? 'grayscale(1)' :
    'grayscale(1) sepia(.4) hue-rotate(' + hue + 'deg) saturate(1.4375)');
}
frameMode.addEventListener('change', renderFrame);
frameColor.addEventListener('change', renderFrame);

function contrastingText(hex) {
  const channels = hex.slice(1).match(/../g).map(pair => {
    const value = parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return luminance > 0.179 ? '#000000' : '#ffffff';
}

for (const [part, textProperty] of [['detail', '--trait-text'], ['banner', null], ['surface', '--body-text']]) {
  const mode = document.getElementById(part + '-color-mode');
  const color = document.getElementById(part + '-color');
  const picker = document.getElementById(part + '-color-picker');
  function renderPartColor() {
    const custom = mode.value === 'custom';
    picker.hidden = !custom;
    card.style.setProperty('--' + part + '-color', custom ? color.value : '');
    if (textProperty) card.style.setProperty(textProperty, custom ? contrastingText(color.value) : '');
  }
  mode.addEventListener('change', renderPartColor);
  color.addEventListener('input', renderPartColor);
  renderPartColor();
}

function renderTheme() {
  const names = ['--theme-ink', '--theme-soft', '--paper', '--shade', '--detail'];
  themes[select.value].forEach((value, index) => {
    const color = index < 4
      ? 'hsl(from ' + value + ' h calc(s * 1.25) l)'
      : value;
    card.style.setProperty(names[index], CSS.supports('color', color) ? color : value);
  });
  renderFrame();
  const useInitial = !seal.hasAttribute('src');
  fallback.textContent = select.value === 'Técnica Geral' ? '◇' : select.value[0];
  fallback.hidden = !useInitial;
  seal.hidden = useInitial;
}
select.addEventListener('change', renderTheme);
renderTheme();


const rulesInput = document.getElementById('rules');
const rulesSize = document.getElementById('rules-size');
const selectionSize = document.getElementById('selection-size');
let rulesText = rulesInput.value;
let sizes = Array(rulesText.length).fill(0);

function updateRulesSize() {
  card.style.setProperty('--rules-size', rulesSize.value + 'cqw');
}
rulesSize.addEventListener('change', updateRulesSize);
updateRulesSize();

rulesInput.addEventListener('input', () => {
  const next = rulesInput.value;
  if (next === rulesText) return;
  let start = 0;
  while (start < Math.min(next.length, rulesText.length) && next[start] === rulesText[start]) start++;
  let suffix = 0;
  while (suffix < Math.min(next.length, rulesText.length) - start &&
    next[next.length - 1 - suffix] === rulesText[rulesText.length - 1 - suffix]) suffix++;
  const inherited = sizes[start] || sizes[start - 1] || 0;
  sizes = [
    ...sizes.slice(0, start),
    ...Array(next.length - start - suffix).fill(inherited),
    ...sizes.slice(rulesText.length - suffix)
  ];
  rulesText = next;
});

selectionSize.addEventListener('change', () => {
  const start = rulesInput.selectionStart;
  const end = rulesInput.selectionEnd;
  if (start < end && selectionSize.value !== '') {
    sizes.fill(Number(selectionSize.value), start, end);
    renderRules(document.querySelector('.copy'), rulesInput.value);
    rulesInput.focus();
    rulesInput.setSelectionRange(start, end);
  } else {
    document.querySelector('.status').textContent = 'Selecione um trecho no campo Texto da carta.';
  }
  selectionSize.value = '';
});

function appendSizedText(node, text, offset) {
  let start = 0;
  while (start < text.length) {
    const size = sizes[offset + start];
    let end = start + 1;
    while (end < text.length && sizes[offset + end] === size) end++;
    const content = text.slice(start, end);
    if (size) {
      const span = document.createElement('span');
      span.style.fontSize = size + 'cqw';
      span.textContent = content;
      node.append(span);
    } else {
      node.append(content);
    }
    start = end;
  }
}

function appendInlineMarkdown(node, text, offset) {
  const markers = /(\*\*\*|___|\*\*|__|\*|_)(?=\S)(.+?)(?<=\S)\1(?![*_])/g;
  let end = 0;
  for (const match of text.matchAll(markers)) {
    const [original, marker, content] = match;
    appendSizedText(node, text.slice(end, match.index), offset + end);
    const style = document.createElement(marker.length > 1 ? 'strong' : 'em');
    node.append(style);
    if (marker.length === 3) {
      const italic = document.createElement('em');
      style.append(italic);
      appendSizedText(italic, content, offset + match.index + marker.length);
    } else {
      appendSizedText(style, content, offset + match.index + marker.length);
    }
    end = match.index + original.length;
  }
  appendSizedText(node, text.slice(end), offset + end);
}

function renderRules(output, text) {
  output.replaceChildren();
  let block;
  for (const match of text.matchAll(/[^\n]+|\n(?=\n)/g)) {
    const line = match[0];
    if (!line.trim()) {
      block = undefined;
      continue;
    }
    const quote = /^\s*>\s?/.exec(line);
    const tag = quote ? 'blockquote' : 'p';
    if (block?.localName !== tag) {
      block = document.createElement(tag);
      output.append(block);
    } else {
      block.append('\n');
    }
    const prefix = quote ? quote[0].length : 0;
    appendInlineMarkdown(block, line.slice(prefix), match.index + prefix);
  }
}

const fields = document.querySelectorAll('[data-field]');
for (const output of fields) {
  const key = output.dataset.field;
  const input = document.getElementById(key);
  function update() {
    const value = input.value;
    if (key === 'rules') renderRules(output, value);
    else output.textContent = key === 'tier' && value.trim() ? 'Nível ' + value.trim() : value;
    output.hidden = !value.trim();
  }
  input.addEventListener('input', update);
  input.addEventListener('change', update);
  update();
}
select.addEventListener('change', event => {
  if (!event.isTrusted) return;
  const category = document.getElementById('type');
  if (select.value === 'Técnica Geral') category.value = 'Técnica Geral';
  else if (category.value === 'Técnica Geral') category.value = 'Técnica elemental';
  category.dispatchEvent(new Event('input'));
});
const traitsInput = document.getElementById('traits');
const traitList = document.getElementById('trait-list');
traitsInput.addEventListener('input', () => {
  const traits = traitsInput.value.split(',').map(value => value.trim()).filter(Boolean);
  traitList.replaceChildren(...traits.map(trait => {
    const tag = document.createElement('span');
    tag.className = 'trait';
    tag.textContent = trait;
    return tag;
  }));
  traitList.hidden = traits.length === 0;
});

const actions = document.getElementById('action');
const actionMark = document.getElementById('action-mark');
const actionPaths = {
  passive: ['M 10 2 L 18 10 L 10 18 L 2 10 Z', 20, true],
  '1': ['M 2 10 L 5 7 L 8 10 L 5 13 Z M 5 4 L 9 0 L 19 10 L 9 20 L 5 16 L 11 10 Z', 20],
  '2': ['M 2 10 L 5 7 L 8 10 L 5 13 Z M 5 4 L 9 0 L 19 10 L 9 20 L 5 16 L 11 10 Z M 18 4 L 22 0 L 32 10 L 22 20 L 18 16 L 24 10 Z', 33],
  '3': ['M 2 10 L 5 7 L 8 10 L 5 13 Z M 5 4 L 9 0 L 19 10 L 9 20 L 5 16 L 11 10 Z M 18 4 L 22 0 L 32 10 L 22 20 L 18 16 L 24 10 Z M 31 4 L 35 0 L 45 10 L 35 20 L 31 16 L 37 10 Z', 46],
  free: ['M 2 10 L 5 7 L 8 10 L 5 13 Z M 6 4 L 9 1 L 18 10 L 9 19 L 6 16 L 12 10 Z', 20, true],
  reaction: ['M 4 8 A 7 7 0 1 1 5 14 M 4 8 L 4 3 M 4 8 L 9 8', 20, true]
};
actions.addEventListener('change', () => {
  const icon = actionPaths[actions.value];
  actionMark.replaceChildren();
  actionMark.hidden = !icon;
  if (!icon) return;
  const [shape, width, outline] = icon;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + width + ' 20');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', actions.selectedOptions[0].textContent);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', shape);
  path.setAttribute('fill', outline ? 'none' : 'currentColor');
  if (outline) {
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.4');
  }
  svg.append(path);
  actionMark.append(svg);
});

const status = document.querySelector('.status');
const cardAssets = {};
const restoreAsset = {};
const studioOrigin = location.origin;
let studioLink = null;
let restoringDraft = false;
for (const [id, original] of Object.entries({art: null, symbol: null, texture: null, 'texture-back': null})) {
  const input = document.getElementById(id);
  const preview = document.getElementById(id + '-preview');
  const restore = document.querySelector('[data-restore="' + id + '"]');
  const opacity = document.getElementById(id + '-opacity');
  let activeUrl;
  let revision = 0;
  function replaceImage(src, isUpload) {
    if (activeUrl) URL.revokeObjectURL(activeUrl);
    activeUrl = isUpload ? src : undefined;
    if (src) preview.src = src;
    else preview.removeAttribute('src');
    preview.hidden = !src;
    restore.disabled = !src;
    if (opacity) opacity.disabled = !src;
    if (id === 'symbol') renderTheme();
  }
  restoreAsset[id] = file => {
    revision++;
    input.value = '';
    if (file) cardAssets[id] = file;
    else delete cardAssets[id];
    replaceImage(file ? URL.createObjectURL(file) : original, Boolean(file));
  };
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    const current = ++revision;
    const url = URL.createObjectURL(file);
    const probe = new Image();
    probe.src = url;
    try {
      await probe.decode();
    } catch {
      URL.revokeObjectURL(url);
      if (current !== revision) return;
      input.value = '';
      status.textContent = 'Não foi possível abrir a imagem. Tente PNG, JPEG ou WebP.';
      return;
    }
    if (current !== revision) {
      URL.revokeObjectURL(url);
      return;
    }
    replaceImage(url, true);
    cardAssets[id] = file;
    saveDraft();
    status.textContent = opacity ? 'Textura aplicada.' : id === 'art' ? 'Ilustração atualizada.' : 'Símbolo atualizado.';
  });
  restore.addEventListener('click', () => {
    revision++;
    input.value = '';
    replaceImage(original, false);
    delete cardAssets[id];
    saveDraft();
    status.textContent = opacity ? 'Textura removida.' : id === 'art' ? 'Ilustração removida.' : 'Símbolo removido.';
  });
}
for (const id of ['texture', 'texture-back']) {
  const control = document.getElementById(id + '-opacity');
  const percentage = document.getElementById(id + '-percent');
  const image = document.getElementById(id + '-preview');
  function updateOpacity() {
    image.style.opacity = control.valueAsNumber / 100;
    percentage.value = control.value + '%';
  }
  control.addEventListener('input', updateOpacity);
  updateOpacity();
}

document.getElementById('print').addEventListener('click', () => window.print());

async function embedImage(source, destination) {
  if (source.hidden) return;
  await source.decode();
  const canvas = document.createElement('canvas');
  canvas.width = source.naturalWidth;
  canvas.height = source.naturalHeight;
  canvas.getContext('2d').drawImage(source, 0, 0);
  destination.src = canvas.toDataURL();
}

async function renderCardPng() {
    await frameReady;
    const metadata = {
      version: 1,
      title: document.getElementById('name').value.trim(),
      body: rulesInput.value,
      element: select.value,
      level: document.getElementById('tier').value.trim(),
      category: document.getElementById('type').value.trim(),
      action: actions.value === 'na' ? '' : actions.selectedOptions[0].textContent.trim(),
      traits: traitsInput.value.trim(),
    };
    const width = Math.ceil(card.getBoundingClientRect().width);
    const height = Math.ceil(card.getBoundingClientRect().height);
    const bleed = Math.max(0, Math.ceil(card.getBoundingClientRect().top -
      card.querySelector('.element-badge').getBoundingClientRect().top));
    const exportHeight = height + bleed;
    const snapshot = card.cloneNode(true);
    const originals = [card, ...card.querySelectorAll('*')];
    const copies = [snapshot, ...snapshot.querySelectorAll('*')];
    const images = [];
    for (const [index, original] of originals.entries()) {
      const computed = getComputedStyle(original);
      for (const property of computed) {
        if (!property.startsWith('--')) {
          copies[index].style.setProperty(property, computed.getPropertyValue(property));
        }
      }
      if (original instanceof HTMLImageElement) {
        copies[index].removeAttribute('src');
        images.push(embedImage(original, copies[index]));
      }
    }
    await Promise.all(images);
    snapshot.querySelector('.frame-shell').style.borderImageSource = 'url("' + snapshot.querySelector('.card-frame').src + '")';
    Object.assign(snapshot.style, {margin: '0', top: bleed + 'px', boxShadow: 'none', width: width + 'px', height: height + 'px'});
    const markup = new XMLSerializer().serializeToString(snapshot);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + exportHeight +
      '"><foreignObject width="100%" height="100%">' + markup + '</foreignObject></svg>';
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.max(2, Math.ceil(1200 / width));
    canvas.width = width * scale;
    canvas.height = exportHeight * scale;
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG indisponível');
    const png = await embedCardMetadata(blob, metadata);
    return {png, metadata};
}

document.getElementById('png').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const {png, metadata} = await renderCardPng();
    const url = URL.createObjectURL(png);
    const link = document.createElement('a');
    const name = metadata.title;
    link.download = (name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'carta-de-niru') + '.png';
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    status.textContent = 'PNG baixado com os dados para importar no Estúdio.';
  } catch {
    status.textContent = 'Não foi possível exportar a carta como PNG neste navegador.';
  } finally {
    button.disabled = false;
  }
});

const editor = document.querySelector('.editor');
const draftStatus = document.getElementById('draft-status');
const draftFields = [...editor.querySelectorAll('input[id]:not([type=file]), select[id], textarea[id]')]
  .filter(field => field !== selectionSize);
const defaultFields = Object.fromEntries(draftFields.map(field => [field.id, field.value]));
const draftDb = new Promise((resolve, reject) => {
  const request = indexedDB.open('niru-atelier', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('drafts');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

function snapshotDraft() {
  return {
    version:1, fields:Object.fromEntries(draftFields.map(field => [field.id, field.value])),
    sizes:[...sizes], assets:{...cardAssets}, studioLink,
  };
}

async function draftTransaction(mode, operation) {
  const db = await draftDb;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', mode);
    const request = operation(tx.objectStore('drafts'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}

let draftChanged = false;
async function saveDraft() {
  if (restoringDraft) return;
  draftChanged = true;
  const draft = snapshotDraft();
  try {
    await draftTransaction('readwrite', store => store.put(draft, 'current'));
    draftStatus.textContent = 'Rascunho salvo neste navegador.';
  } catch {
    draftStatus.textContent = 'Este navegador não conseguiu salvar o rascunho.';
  }
}

function applyDraft(draft) {
  if (draft?.version !== 1 || !draft.fields || !Array.isArray(draft.sizes)) throw new Error('Rascunho incompatível.');
  restoringDraft = true;
  try {
    for (const field of draftFields) {
      const value = draft.fields[field.id] ?? defaultFields[field.id];
      if (typeof value === 'string' && (!(field instanceof HTMLSelectElement) ||
        [...field.options].some(option => option.value === value))) field.value = value;
    }
    rulesText = rulesInput.value;
    const fontSizes = new Set([0, 3.7, 4.5, 5.3, 6.2]);
    sizes = Array.from({length:rulesText.length}, (_, i) => fontSizes.has(draft.sizes[i]) ? draft.sizes[i] : 0);
    for (const field of draftFields) {
      field.dispatchEvent(new Event('input'));
      field.dispatchEvent(new Event('change'));
    }
    for (const [id, restore] of Object.entries(restoreAsset)) {
      const asset = draft.assets?.[id];
      restore(asset instanceof Blob && asset.type.startsWith('image/') ? asset : null);
    }
    studioLink = typeof draft.studioLink === 'string' ? draft.studioLink : null;
  } finally {
    restoringDraft = false;
  }
}

editor.addEventListener('input', event => {
  if (draftFields.includes(event.target)) saveDraft();
});
editor.addEventListener('change', event => {
  if (draftFields.includes(event.target) || event.target === selectionSize) saveDraft();
});
draftTransaction('readonly', store => store.get('current')).then(draft => {
  if (draft && !draftChanged) {
    applyDraft(draft);
    draftStatus.textContent = 'Rascunho restaurado.';
  }
}).catch(() => { draftStatus.textContent = 'O rascunho local está indisponível.'; });

async function packDraft(draft) {
  const {assets, ...state} = draft;
  const form = new FormData();
  form.append('state', JSON.stringify(state));
  for (const [id, blob] of Object.entries(assets)) form.append(id, blob, id);
  const result = await new Response(form).blob();
  if (result.size > 20 * 1024 * 1024) throw new Error('Os arquivos editáveis excedem 20 MB.');
  return result;
}

async function unpackDraft(blob) {
  if (!(blob instanceof Blob) || !blob.type.startsWith('multipart/form-data;')) throw new Error('Rascunho indisponível.');
  const form = await new Response(blob).formData();
  const draft = JSON.parse(form.get('state'));
  draft.assets = Object.fromEntries(Object.keys(restoreAsset).map(id => [id, form.get(id)]));
  return draft;
}

let transfer;
const studioDialog = document.getElementById('studio-dialog');
const studioFrame = document.getElementById('studio-frame');
document.getElementById('close-studio').onclick = () => studioDialog.close();
studioDialog.addEventListener('close', () => {
  transfer = undefined;
  studioFrame.removeAttribute('src');
});
function openStudio(mode) {
  const nonce = crypto.randomUUID();
  document.getElementById('studio-dialog-title').textContent = mode === 'send' ?
    'Enviar ao compêndio' : 'Importar do compêndio';
  studioFrame.src = new URL('../estudio/', location.href).href + '?atelier=' + mode + '&embed=1&v=selecao-3#' + nonce;
  studioDialog.showModal();
  transfer = {frame:studioFrame.contentWindow, nonce, mode};
  if (mode === 'send') {
    const draft = snapshotDraft();
    transfer.payload = Promise.all([renderCardPng(), packDraft(draft)]).then(([card, design]) =>
      ({...card, design, target:draft.studioLink})).catch(error => {
        status.textContent = error.message || 'Não foi possível preparar a carta.';
        return null;
      });
  }
}

document.getElementById('send-studio').onclick = () => openStudio('send');
document.getElementById('pick-studio').onclick = () => openStudio('pick');
window.addEventListener('message', async event => {
  const active = transfer;
  const message = event.data;
  if (!active || event.origin !== studioOrigin || event.source !== active.frame || message?.nonce !== active.nonce) return;
  if (message.type === 'niru-ready' && active.mode === 'send') {
    const payload = await active.payload;
    if (transfer !== active) return;
    active.frame.postMessage({type:'niru-card', nonce:active.nonce, payload}, studioOrigin);
    if (payload) status.textContent = 'Carta enviada para revisão no compêndio.';
  }
  if (message.type === 'niru-saved' && active.mode === 'send' && typeof message.id === 'string') {
    studioLink = message.id;
    saveDraft();
    status.textContent = 'Carta salva no rascunho do compêndio.';
    studioDialog.close();
  }
  if (message.type === 'niru-import' && active.mode === 'pick') {
    try {
      const talent = message.talent;
      const draft = message.design ? await unpackDraft(message.design) :
        {version:1, fields:{...defaultFields}, sizes:[], assets:{}};
      if (draft.fields.rules !== talent.body) draft.sizes = [];
      const actionsByLabel = {
        '1 ação':'1', '2 ações':'2', '3 ações':'3', 'Ação livre':'free', 'Reação':'reaction', 'Passivo':'passive', 'Passiva':'passive',
      };
      Object.assign(draft.fields, {
        name:talent.title, rules:talent.body, tier:String(talent.level), traits:talent.traits ?? '',
        type:talent.kind === 'path' ? 'Path puro' :
          talent.kind === 'general' ? 'Técnica geral' : draft.fields.type || 'Técnica elemental',
        action:actionsByLabel[talent.action] ?? 'na',
      });
      draft.fields.element = talent.kind === 'general' ? 'Técnica Geral' : talent.element;
      draft.studioLink = talent.id;
      if (!window.confirm('Importar esta carta e substituir o rascunho atual do Ateliê?')) return;
      applyDraft(draft);
      await saveDraft();
      status.textContent = message.design ? 'Carta editável importada.' : 'Texto importado. A arte editável desta carta antiga está indisponível.';
      studioDialog.close();
    } catch (error) {
      status.textContent = error.message || 'Não foi possível importar a carta.';
    }
  }
});
