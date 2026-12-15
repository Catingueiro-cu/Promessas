const siteBase = new URL('./', import.meta.url);
const routePath = location.pathname.slice(siteBase.pathname.length).replace(/\/?index\.html$/, '').replace(/\/$/, '');
const localImages = new Map();
let localDraft;
const isStudio = routePath === 'estudio';
const jsonResponse = (data, status = 200) => Response.json(data,{status});

async function readPublished(path = 'compendio.json') {
  const response = await fetch(new URL(path,siteBase),{cache:'no-store'});
  if (!response.ok) throw new Error('Não foi possível ler o catálogo público.');
  return response.json();
}

let dbPromise;
function draftDb() {
  dbPromise ??= new Promise((resolve,reject) => {
    const request = indexedDB.open('niru-pages:' + siteBase.pathname,1);
    request.onupgradeneeded = () => request.result.createObjectStore('catalog');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function draftOperation(commit) {
  const db = await draftDb();
  return new Promise((resolve,reject) => {
    const tx = db.transaction('catalog',commit ? 'readwrite' : 'readonly');
    const store = tx.objectStore('catalog');
    const req = store.get('draft');
    let result, error;
    req.onsuccess = () => {
      try {
        result = commit ? commit(req.result) : req.result;
        if (commit) store.put(result,'draft');
      } catch (cause) {
        error = cause;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(error ?? tx.error);
    tx.onerror = () => reject(tx.error);
  });
}

function loadImages(draft) {
  for (const [id, url] of localImages) {
    if (draft.files[id]?.png) continue;
    URL.revokeObjectURL(url);
    localImages.delete(id);
  }
  for (const [id,file] of Object.entries(draft.files)) {
    if (file.png && !localImages.has(id)) localImages.set(id, URL.createObjectURL(file.png));
  }
}

async function ensureDraft() {
  const published = await readPublished();
  let draft = await draftOperation();
  if (!draft) {
    draft = await draftOperation(existing => existing ?? {catalog:published,files:{},baseRevision:published.revision});
  } else {
    // Keep the Studio's local draft, but always inherit the published element palette.
    const colors = new Map(published.elements.map(element => [element.name, element.color]));
    const elements = draft.catalog.elements.map(element => {
      const color = colors.get(element.name);
      return color && color !== element.color ? {...element, color} : element;
    });
    if (elements.some((element, index) => element !== draft.catalog.elements[index])) {
      draft = await draftOperation(current => ({...current, catalog:{...current.catalog, elements}}));
    }
  }
  localDraft = draft;
  loadImages(draft);
  return draft;
}

function validData(data, current) {
  const string = (value, limit) => typeof value === 'string' && value.length <= limit;
  return data && string(data.revision, 64) && string(data.rules, 100000)
    && string(data.general, 100000) && string(data.paths, 100000)
    && Array.isArray(data.elements) && data.elements.length === current.elements.length
    && data.elements.every((e, i) => e?.name === current.elements[i].name && string(e.notes, 100000))
    && Array.isArray(data.talents) && data.talents.length <= 2000
    && new Set(data.talents.map(t => t?.id)).size === data.talents.length
    && data.talents.every(t => t && string(t.id, 120) && t.id && string(t.title, 160)
      && (t.cardId == null || typeof t.cardId === 'string' && /^[a-f0-9-]{36}$/.test(t.cardId))
      && (t.traits == null || string(t.traits, 1000))
      && t.title.trim() && string(t.action, 80) && string(t.body, 40000)
      && [1, 5, 9, 13, 17].includes(t.level)
      && ['elemental', 'general', 'path'].includes(t.kind)
      && (t.kind !== 'path' || t.level === 9)
      && (t.kind === 'general' ? current.attributes : current.elements).some(e => e.name === t.element));
}

function catalogError(talents) {
  const elementsWithPath = new Set();
  for (const talent of talents) {
    if (talent.kind !== 'path') continue;
    if (elementsWithPath.has(talent.element)) return talent.element + ' já tem um Path puro.';
    elementsWithPath.add(talent.element);
  }
  return null;
}

async function siteRequest(path, options = {}) {
  try {
    if (path === '/api/arquivo') return jsonResponse({...await readPublished('arquivo.json'),editor:false});
    if (path.startsWith('/api/projeto-carta/')) {
      if (!isStudio) return jsonResponse({error:'Projeto disponível no Estúdio.'},403);
      const id = decodeURIComponent(path.split('/').at(-1));
      const file = (await ensureDraft()).files[id]?.design;
      return file ? new Response(file) : jsonResponse({error:'Projeto editável indisponível neste navegador.'},404);
    }
    if (!isStudio) return jsonResponse({...await readPublished(),editor:false});
    const draft = await ensureDraft();
    if (!options.method || options.method === 'GET') return jsonResponse({...draft.catalog,editor:true});
    if (options.method !== 'PUT') return jsonResponse({error:'Método indisponível.'},405);
    const form = options.body instanceof FormData ? options.body : null;
    const next = JSON.parse(form ? form.get('compendio') : options.body);
    if (!validData(next,draft.catalog)) throw new Error('Revise os dados do compêndio.');
    const issue = catalogError(next.talents);
    if (issue) throw new Error(issue);
    const png = form?.get('carta');
    const design = form?.get('projeto');
    const target = form?.get('talento');
    if (png && (!(png instanceof Blob) || png.size > CARD_PNG_LIMIT)) throw new Error('O PNG deve ter até 12 MB.');
    if (design && (!(design instanceof Blob) || design.size > 20 * 1024 * 1024)) throw new Error('O projeto editável deve ter até 20 MB.');
    if (png) readCardPng(new Uint8Array(await png.arrayBuffer()));
    const result = await draftOperation(current => {
      if (current.catalog.revision !== next.revision) throw new Error('O rascunho mudou em outra aba. Recarregue o Estúdio.');
      const files = {...current.files};
      const talents = next.talents.map(({editableCard, ...t}) => {
        if (t.id !== target || !png) return {...t,editableCard:Boolean(files[t.cardId]?.design)};
        const cardId = crypto.randomUUID();
        files[cardId] = {png,design};
        return {...t,cardId,editableCard:Boolean(design)};
      });
      const retained = new Set(talents.map(t => t.cardId));
      for (const id of Object.keys(files)) if (!retained.has(id)) delete files[id];
      const {editor, ...record} = next;
      return {...current,files,catalog:{...record,talents,revision:crypto.randomUUID()}};
    });
    localDraft = result;
    loadImages(result);
    return jsonResponse({...result.catalog,editor:true});
  } catch (error) {
    return jsonResponse({error:error.message},400);
  }
}

const CARD_PNG_LIMIT = 12 * 1024 * 1024;
const CARD_PNG_KEYWORD = 'Niru Talent';
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const crcTable = Uint32Array.from({length: 256}, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function pngCrc(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function* pngChunks(bytes) {
  const invalid = () => new Error('Selecione um arquivo PNG válido.');
  if (bytes.length < 45 || !pngSignature.every((value, index) => bytes[index] === value)) throw invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let hasImageData = false;
  for (let start = 8; start + 12 <= bytes.length;) {
    const size = view.getUint32(start);
    const end = start + 12 + size;
    if (end > bytes.length) throw invalid();
    const type = String.fromCharCode(...bytes.subarray(start + 4, start + 8));
    if (view.getUint32(end - 4) !== pngCrc(bytes.subarray(start + 4, end - 4))) throw invalid();
    if (start === 8) {
      if (type !== 'IHDR' || size !== 13) throw invalid();
      const width = view.getUint32(start + 8);
      const height = view.getUint32(start + 12);
      if (!width || !height || width * height > 24000000) throw new Error('A carta excede as dimensões aceitas.');
    }
    if (type === 'IDAT') hasImageData = true;
    if (type === 'IEND') {
      if (!hasImageData || size !== 0 || end !== bytes.length) throw invalid();
      yield {type, start};
      return;
    }
    yield {type, start, payload: bytes.subarray(start + 8, end - 4)};
    start = end;
  }
  throw invalid();
}

function readCardPng(bytes) {
  if (bytes.length > CARD_PNG_LIMIT) throw new Error('O PNG deve ter até 12 MB.');
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let metadata = null;
  for (const {type, payload} of pngChunks(bytes)) {
    if (type !== 'iTXt') continue;
    const separator = payload.indexOf(0);
    if (separator !== CARD_PNG_KEYWORD.length
      || String.fromCharCode(...payload.subarray(0, separator)) !== CARD_PNG_KEYWORD) continue;
    try {
      if (metadata || payload.length > 256000 || payload[separator + 1] !== 0 || payload[separator + 2] !== 0) throw new Error();
      const languageEnd = payload.indexOf(0, separator + 3);
      const keywordEnd = languageEnd < 0 ? -1 : payload.indexOf(0, languageEnd + 1);
      if (keywordEnd < 0) throw new Error();
      metadata = JSON.parse(decoder.decode(payload.subarray(keywordEnd + 1)));
      if (metadata?.version !== 1 || typeof metadata.title !== 'string' || typeof metadata.body !== 'string'
        || metadata.title.length > 160 || metadata.body.length > 40000) throw new Error();
    } catch {
      throw new Error('Os dados da carta estão inválidos. Exporte o PNG novamente pelo Ateliê.');
    }
  }
  return metadata;
}

async function downloadCardBackup() {
  const response = await siteRequest('/api/compendio', {cache:'no-store'});
  if (!response.ok) throw new Error('Falha ao ler o catálogo.');
  const {editor, ...catalog} = await response.json();
  if (!editor) throw new Error('Entre no Estúdio para baixar o backup.');
  const entries = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  const utf8 = new TextEncoder();
  function add(name, bytes) {
    const path = utf8.encode(name);
    const crc = pngCrc(bytes);
    const header = new Uint8Array(30 + path.length);
    const info = new DataView(header.buffer);
    info.setUint32(0,0x04034b50,true);
    info.setUint16(4,20,true);
    info.setUint16(6,0x800,true);
    info.setUint16(12,0x21,true);
    info.setUint32(14,crc,true);
    info.setUint32(18,bytes.length,true);
    info.setUint32(22,bytes.length,true);
    info.setUint16(26,path.length,true);
    header.set(path,30);
    const central = new Uint8Array(46 + path.length);
    const record = new DataView(central.buffer);
    record.setUint32(0,0x02014b50,true);
    record.setUint16(4,20,true);
    central.set(header.subarray(4,28),6);
    record.setUint32(42,offset,true);
    central.set(path,46);
    offset += header.length + bytes.length;
    directorySize += central.length;
    if (offset + directorySize + 22 > 0xffffffff) throw new Error('O backup excede o limite de tamanho do ZIP.');
    entries.push(header,bytes);
    directory.push(central);
  }
  add('compendio.json', utf8.encode(JSON.stringify(catalog,null,2)));
  const objects = {};
  for (const talent of catalog.talents) {
    if (!talent.cardId || objects[talent.cardId]) continue;
    const id = talent.cardId;
    const png = await fetch(cardUrl(id));
    if (!png.ok) throw new Error('Falha ao baixar a carta de ' + talent.title + '.');
    const file = 'cartas/' + id + '.png';
    add(file,new Uint8Array(await png.arrayBuffer()));
    const object = {png:file};
    if (talent.editableCard) {
      const editable = await siteRequest('/api/projeto-carta/' + encodeURIComponent(id));
      if (!editable.ok) throw new Error('Falha ao baixar o projeto editável de ' + talent.title + '.');
      object.design = 'projetos/' + id + '.niru';
      object.contentType = editable.headers.get('Content-Type');
      add(object.design,new Uint8Array(await editable.arrayBuffer()));
    }
    objects[id] = object;
  }
  add('manifesto.json', utf8.encode(JSON.stringify({version:1,objects},null,2)));
  const ending = new Uint8Array(22);
  const view = new DataView(ending.buffer);
  view.setUint32(0,0x06054b50,true);
  view.setUint16(8,directory.length,true);
  view.setUint16(10,directory.length,true);
  view.setUint32(12,directorySize,true);
  view.setUint32(16,offset,true);
  const url = URL.createObjectURL(new Blob([...entries,...directory,ending], {type:'application/zip'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'compendio-niru-' + new Date().toISOString().slice(0,10) + '.zip';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),30000);
}

let githubSession;

function openPublish() {
  const githubOwner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const githubRepo = siteBase.pathname.split('/').filter(Boolean)[0] || (githubOwner ? githubOwner + '.github.io' : '');
  openDialog('Publicar para os jogadores',
    '<form id="publish-form"><label>Conta do GitHub<input name="owner" required></label>' +
    '<label>Repositório<input name="repo" required></label><label>Branch<input name="branch" value="main" required></label>' +
    '<label>Token do GitHub<input name="token" type="password" autocomplete="off" ' +
    (githubSession ? 'placeholder="Usar token desta aba"' : 'required') +
    '></label><button type="submit" class="primary">Publicar alterações</button></form>' +
    '<p id="publish-status" role="status"></p>');
  const form = byId('publish-form');
  form.elements.owner.value = githubSession?.owner ?? githubOwner;
  form.elements.repo.value = githubSession?.repo ?? githubRepo;
  form.elements.branch.value = githubSession?.branch ?? 'main';
  form.onsubmit = async event => {
    event.preventDefault();
    const {owner,repo,branch,token} = Object.fromEntries(new FormData(form));
    const status = byId('publish-status');
    const button = form.querySelector('button');
    const previous = githubSession;
    const credential = token.trim() || (previous?.owner === owner && previous.repo === repo && previous.branch === branch ? previous.token : '');
    if (!credential) { status.textContent = 'Informe o token para este repositório.'; return; }
    form.elements.token.value = '';
    button.disabled = true;
    byId('close-dialog').disabled = true;
    saving = true;
    try {
      const commit = await publishCatalog({owner,repo,branch,token:credential}, message => {status.textContent = message;});
      githubSession = {owner,repo,branch,token:credential};
      status.textContent = 'Commit ' + commit.slice(0,7) + ' criado. O GitHub Pages ainda pode levar alguns minutos para atualizar.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
      byId('close-dialog').disabled = false;
      saving = false;
    }
  };
}

async function publishCatalog(settings, progress) {
  const {owner,repo,branch,token} = settings;
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo) || !branch.trim()) throw new Error('Confira a conta, o repositório e a branch.');
  const root = 'https://api.github.com/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo);
  async function git(path, method = 'GET', body, accept = 'application/vnd.github+json') {
    const response = await fetch(root + path, {
      method, redirect:'error', headers:{Accept:accept, Authorization:'Bearer ' + token,
        'Content-Type':'application/json', 'X-GitHub-Api-Version':'2022-11-28'},
      body:body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('O GitHub recusou o acesso. Confira o token e a permissão Contents.');
      if (response.status === 409 || response.status === 422) throw new Error('O GitHub recusou a gravação. Confira a branch e se ela recebeu outro commit.');
      throw new Error('Falha no GitHub (' + response.status + '). Verifique a configuração e o primeiro deploy.');
    }
    return response.json();
  }

  const draft = await draftOperation();
  if (!draft) throw new Error('Salve um rascunho antes de publicar.');
  progress('Conferindo a versão do repositório…');
  const ref = 'heads/' + branch.split('/').map(encodeURIComponent).join('/');
  const head = await git('/git/ref/' + ref);
  const parent = head.object.sha;
  const previous = await git('/contents/docs/compendio.json?ref=' + parent, 'GET', undefined,'application/vnd.github.raw+json');
  if (previous.revision !== draft.baseRevision) {
    throw new Error('O catálogo do repositório mudou desde a abertura deste rascunho. Exporte seu backup antes de reconciliar as versões.');
  }
  if (draft.catalog.revision === previous.revision) throw new Error('O rascunho já corresponde ao catálogo publicado.');
  const commit = await git('/git/commits/' + parent);
  const ids = new Set(previous.talents.map(t => t.cardId).filter(Boolean));
  const tree = [];
  const catalog = {...draft.catalog,talents:draft.catalog.talents.map(({editableCard,...talent}) => talent)};
  for (const talent of catalog.talents) {
    const id = talent.cardId;
    if (!id) continue;
    if (!/^[\da-f-]{36}$/.test(id)) throw new Error('Uma carta tem identificador inválido.');
    if (ids.has(id)) { ids.delete(id); continue; }
    const image = draft.files[id]?.png;
    if (!image) throw new Error('O PNG de ' + talent.title + ' está indisponível neste navegador.');
    progress('Enviando ' + talent.title + '…');
    const bytes = new Uint8Array(await image.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
    const blob = await git('/git/blobs','POST',{content:btoa(binary),encoding:'base64'});
    tree.push({path:'docs/cartas/' + id + '.png',mode:'100644',type:'blob',sha:blob.sha});
  }
  for (const id of ids) {
    if (/^[\da-f-]{36}$/.test(id)) tree.push({path:'docs/cartas/' + id + '.png',mode:'100644',type:'blob',sha:null});
  }
  tree.push({path:'docs/compendio.json',mode:'100644',type:'blob',content:JSON.stringify(catalog,null,2)+'\n'});
  progress('Criando o commit de publicação…');
  const nextTree = await git('/git/trees','POST',{base_tree:commit.tree.sha,tree});
  const next = await git('/git/commits','POST',{message:'Atualizar compêndio de Niru',parents:[parent],tree:nextTree.sha});
  await git('/git/refs/' + ref,'PATCH',{sha:next.sha,force:false});
  await draftOperation(current => ({...current,baseRevision:catalog.revision}));
  return next.sha;
}

const byId = id => document.getElementById(id);
const dialog = byId('dialog');
const mode = byId('site-mode');
const studio = routePath === 'estudio';
const legacy = routePath === 'arquivo';
const levels = legacy ? [1, 2, 4, 6, 8, 10, 14, 18, 20] : [1, 5, 9, 13, 17];
if (legacy) {
  document.querySelector('.eyebrow').textContent = 'PROMESSAS AO MAR · ARQUIVO';
  document.querySelector('.subtitle').textContent = 'Regras e catálogo da versão anterior.';
  document.querySelectorAll('[data-view="gerais"], [data-view="paths"]').forEach(item => { item.hidden = true; });
  byId('talent-display').hidden = true;
  byId('archive-link').textContent = 'Voltar para a V2';
  byId('archive-link').href = siteBase.href;
}
let data;
const filters = new Set();
let attribute = '';
const collapsedLevels = {talentos:new Set(), gerais:new Set()};
const catalogInputs = {talentos:{query:'', level:''}, gerais:{query:'', level:''}};
let saving = false;
let view = 'talentos';
let showCards = true;
const atelierOrigin = location.origin;
const transferParams = new URLSearchParams(location.search);
const atelierMode = studio ? transferParams.get('atelier') : null;
const embeddedAtelier = Boolean(atelierMode && transferParams.get('embed') === '1' && window.parent !== window);
if (embeddedAtelier) document.body.classList.add('atelier-embedded');
const transferNonce = location.hash.slice(1);
const atelierBridge = (atelierMode === 'send' || atelierMode === 'pick') &&
  /^[a-f0-9-]{36}$/.test(transferNonce) && (embeddedAtelier ? window.parent : window.opener);
function notifyAtelier(type, payload = {}) {
  if (atelierBridge) atelierBridge.postMessage({type, nonce:transferNonce, ...payload}, atelierOrigin);
}

const escape = text => String(text).replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const formatText = text => escape(text)
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\*([^*]+)\*/g, '<em>$1</em>');

function inline(text, allowImages = false) {
  let result = '';
  let start = 0;
  for (const match of text.matchAll(/(!?)\[([^\]\n]*)\]\(((?:https?:\/\/|\/(?!\/))[^\s)]+)\)/g)) {
    const [syntax, image, label, url] = match;
    result += formatText(text.slice(start, match.index));
    if (image && allowImages && /^(?:https:\/\/|\/(?!\/))/.test(url) && !url.includes('\\')) {
      result += '<img src="' + escape(url) + '" alt="' + escape(label) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
    } else if (!image && /^https?:\/\//.test(url)) {
      result += '<a href="' + escape(url) + '" target="_blank" rel="noopener noreferrer">' + formatText(label) + '</a>';
    } else {
      result += escape(syntax);
    }
    start = match.index + syntax.length;
  }
  return result + formatText(text.slice(start));
}

function prose(text, allowImages = false) {
  const renderInline = line => inline(line, allowImages);
  if (!text.trim()) return '<p class="muted">Sem descrição cadastrada.</p>';
  return text.trim().split(/\n\s*\n/).map(block => {
    const lines = block.split('\n');
    if (lines.length > 1 && lines.every(line => /^\|.*\|\s*$/.test(line))) {
      return '<table>' + lines.filter(line => !/^\|[\s:|\-]+$/.test(line))
        .map((line, index) => {
          const tag = index === 0 ? 'th' : 'td';
          return '<tr>' + line.trim().slice(1, -1).split('|')
            .map(cell => '<' + tag + '>' + renderInline(cell.trim()) + '</' + tag + '>').join('') + '</tr>';
        }).join('') + '</table>';
    }
    return lines.map(line => {
      const matches = line.match(/^#{2,6} (.+)/);
      if (matches) return '<h4>' + renderInline(matches[1]) + '</h4>';
      if (/^>\s?/.test(line)) return '<blockquote>' + renderInline(line.replace(/^>\s?/, '')) + '</blockquote>';
      if (line.startsWith('- ')) return '<p class="list-line">' + renderInline(line.slice(2)) + '</p>';
      return '<p>' + renderInline(line) + '</p>';
    }).join('');
  }).join('');
}

async function api(options) {
  const response = await siteRequest(legacy ? '/api/arquivo' : '/api/compendio', options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function render() {
  const editor = studio && data.editor;
  const access = byId('access');
  access.hidden = !studio || editor;
  byId('studio-actions').hidden = !editor || embeddedAtelier;
  mode.hidden = !studio && !data.editor;
  mode.textContent = studio ? 'Versão dos jogadores' : 'Estúdio';
  mode.href = studio ? siteBase.href : new URL('estudio/',siteBase).href;
  const general = view === 'gerais';
  byId('talentos').hidden = view !== 'talentos' && !general;
  byId('catalog-title').textContent = general ? 'Técnicas Gerais' : 'Talentos elementais';
  byId('catalog-help').textContent = general ? 'Escolha um atributo para filtrar.' : 'Escolha os elementos para comparar.';
  byId('new-talent').textContent = general ? 'Adicionar técnica geral' : 'Adicionar talento';
  byId('search-label').textContent = general ? 'Buscar técnica' : 'Buscar talento';
  byId('regras').hidden = view !== 'regras';
  byId('gerais').hidden = view !== 'gerais';
  byId('paths').hidden = view !== 'paths';
  byId('new-talent').hidden = !editor;
  byId('regras').innerHTML = '<h2>Informações dos elementos</h2><div class="rule-grid">' +
    data.elements.map(e => '<article class="rules prose element-notes"><h3 style="color:' + e.color + '">' + e.icon + ' ' +
      escape(e.name) + '</h3>' + prose(e.notes, true) + (editor ? '<button data-notes="' + escape(e.name) +
      '">Editar informações</button>' : '') + '</article>').join('') + '</div>' +
    '<div class="toolbar"><h2>Regras</h2>' +
    (editor ? '<button class="primary" id="edit-rules">Editar regras</button>' : '') +
    '</div><div class="rules prose">' + prose(data.rules) + '</div>';
  if (!legacy) {
    const button = (id, label) => editor ? '<button type="button" class="primary" id="' + id + '">' + label + '</button>' : '';
    byId('gerais').innerHTML = '<details class="rules"><summary>Orientações das Técnicas Gerais</summary>' +
      '<div class="prose">' + prose(data.general) + '</div>' +
      button('edit-general', 'Editar orientações') + '</details>';
    byId('paths').innerHTML = '<div class="toolbar"><h2>Paths e Juramentos</h2>' +
      button('edit-paths', 'Editar seção') + '</div><div class="rules prose">' + prose(data.paths) + '</div>';
    byId('edit-general')?.addEventListener('click', () => editText('general'));
    byId('edit-paths')?.addEventListener('click', () => editText('paths'));
  }
  const select = byId('level');
  const selected = select.value;
  select.innerHTML = '<option value="">Todos os níveis</option>' +
    Array.from(new Set([...levels, ...data.talents.map(t => t.level)])).sort((a,b) => a-b)
      .map(n => '<option value="' + n + '">Nível ' + n + '</option>').join('');
  select.value = selected;

  const group = byId('elements');
  group.setAttribute('aria-label', general ? 'Filtrar atributos' : 'Filtrar elementos');
  const filterButton = (name, label, icon, color, active) =>
    '<button type="button" class="chip" style="--element:' + color + '" data-filter="' + escape(name) +
    '" aria-pressed="' + active + '"><span aria-hidden="true">' + icon + '</span> ' + escape(label) + '</button>';
  const categories = general ? data.attributes : data.elements;
  group.innerHTML = (general ? filterButton('', 'Todos', '', 'var(--gold)', !attribute) : '') +
    categories.map(e => filterButton(e.name, e.name, general ? '' : e.icon, e.color,
      general ? attribute === e.name : filters.has(e.name))).join('') +
    (!general && filters.size ? '<button type="button" data-filter="">Limpar filtros</button>' : '');
  renderGrid();
}

function talentCard(t, label = t.action || 'Ver detalhes', preview = false) {
  const showImage = preview && t.cardId;
  const image = showImage ? '<img class="card-thumbnail" src="' + cardUrl(t.cardId) +
    '" alt="" loading="lazy" decoding="async">' : '';
  return '<button type="button" class="card" data-talent="' + escape(t.id) + '">' + image +
    '<strong>' + escape(t.title) + '</strong><span>' +
    escape(t.kind === 'path' ? 'Path puro · ' + label : label) +
    (t.cardId && !showImage ? ' · Carta' : '') + '</span></button>';
}

function renderGrid() {
  if (!collapsedLevels[view]) return;
  const query = normalize(byId('search').value.trim());
  const level = Number(byId('level').value);
  const general = view === 'gerais';
  const elements = general ? data.attributes.filter(e => !attribute || attribute === e.name)
    : data.elements.filter(e => !filters.size || filters.has(e.name));
  const names = new Set(elements.map(e => e.name));
  const talents = data.talents.filter(t => (t.kind === 'general') === general && names.has(t.element) && (!level || t.level === level)
    && (!query || normalize(t.title + ' ' + t.body + ' ' + t.action + ' ' + (t.traits ?? '')).includes(query)));
  const noun = general ? 'técnica' : 'talento';
  const group = general ? 'atributo' : 'elemento';
  byId('count').textContent = talents.length + ' ' + noun + (talents.length === 1 ? '' : 's') +
    ' · ' + elements.length + ' ' + group + (elements.length === 1 ? '' : 's');
  const shownLevels = level ? [level] : query || legacy
    ? Array.from(new Set(talents.map(t => t.level))).sort((a,b) => a-b) : levels;
  byId('grid').innerHTML = shownLevels.map(n => {
    const expanded = !collapsedLevels[view].has(n);
    const id = 'level-content-' + n;
    return '<section class="level-group"><h3><button type="button" class="level-toggle" data-level-toggle="' +
      n + '" aria-expanded="' + expanded + '" aria-controls="' + id + '"><span aria-hidden="true" class="level-chevron"></span>Nível ' +
      n + '</button></h3><div id="' + id + '" class="level-scroll" tabindex="0" aria-label="Comparação do nível ' + n +
      '"' + (expanded ? '' : ' hidden') + '><div class="level-grid" style="--columns:' +
      elements.length + '">' + elements.map(e => {
        const cards = talents.filter(t => t.level === n && t.element === e.name);
        return '<div class="element-col" style="--element:' + e.color + '"><h4><span aria-hidden="true">' +
          (general ? '' : e.icon) + '</span> ' + escape(e.name) + '</h4>' +
          (cards.length ? '<div class="talent-list">' +
          cards.map(t => talentCard(t, undefined, showCards)).join('') + '</div>' :
          '<p class="empty">' + (general ? 'Nenhuma técnica ' + (query ? 'encontrada' : 'cadastrada') :
            'Nenhum talento ' + (query ? 'encontrado' : 'cadastrado')) + '</p>') + '</div>';
      }).join('') + '</div></div></section>';
  }).join('') ||
    '<p class="empty no-results">' + (general ? 'Nenhuma técnica corresponde aos filtros.' :
      'Nenhum talento corresponde aos filtros.') + '</p>';
}

function openDialog(title, body) {
  byId('dialog-title').textContent = title;
  byId('dialog-body').innerHTML = body;
  byId('dialog-status').textContent = '';
  if (!dialog.open) dialog.showModal();
}

function cardUrl(id) {
  return localImages.get(id) ?? new URL('cartas/' + encodeURIComponent(id) + '.png',siteBase).href;
}

function openTalent(talent) {
  const element = (talent.kind === 'general' ? data.attributes : data.elements).find(e => e.name === talent.element);
  openDialog(talent.title, '<p class="detail-meta" style="color:' + element.color + '">' + escape(element.name) +
    (talent.kind === 'path' ? ' · Path puro' : '') + ' · Nível ' + talent.level + (talent.action ? ' · ' + escape(talent.action) : '') +
    '</p>' + (talent.cardId ? '<figure class="talent-art"><img src="' +
      cardUrl(talent.cardId) + '" alt="Carta de ' + escape(talent.title) +
      '"><figcaption><a href="' + cardUrl(talent.cardId) +
      '" target="_blank" rel="noopener">Abrir em tamanho original</a></figcaption></figure>' : '') +
    (talent.traits ? '<p><strong>Traços</strong> · ' + escape(talent.traits) + '</p>' : '') +
    '<div class="prose">' + prose(talent.body) + '</div>' +
    (studio && data.editor ? '<button class="primary" id="edit-talent">Editar talento</button>' : ''));
  byId('edit-talent')?.addEventListener('click', () => editTalent(talent));
}

function editTalent(talent, general = talent?.kind === 'general', transfer) {
  const categories = general ? data.attributes : data.elements;
  const t = talent ?? {title:'', action:'', body:'', kind:general ? 'general' : 'elemental',
    level: ((view === 'gerais') === general ? Number(byId('level').value) : 0) || 1,
    element: general ? attribute || categories[0].name : filters.size === 1 ? [...filters][0] : categories[0].name};
  const noun = general ? 'técnica geral' : 'talento';
  openDialog((talent ? 'Editar ' : 'Adicionar ') + noun,
    '<form id="editor-form"><fieldset class="card-import"><legend>Carta</legend>' +
    '<label>Importar PNG do Ateliê<input id="card-png" type="file" accept=".png,image/png"></label>' +
    '<p class="muted" id="card-file-status" role="status">' +
    (t.cardId ? 'Carta publicada. Selecione outro PNG para substituí-la.' : 'O PNG do Ateliê preenche os campos da técnica.') +
    '</p><button type="button" id="detach-card"' + (t.cardId ? '' : ' hidden') +
    '>Remover carta do talento</button>' +
    '</fieldset><label>Nome<input name="title" required maxlength="160" value="' + escape(t.title) +
    '"></label><div class="form-row"><label>' + (general ? 'Atributo' : 'Elemento') +
    '<select name="element" required><option value="">Selecione</option>' + categories.map(e =>
      '<option' + (e.name === t.element ? ' selected' : '') + '>' + escape(e.name) + '</option>').join('') +
    '</select></label><label>Nível<select name="level" required><option value="">Escolha um patamar</option>' + levels.map(n =>
      '<option value="' + n + '"' + (t.level === n ? ' selected' : '') + '>' + n + '</option>').join('') +
    '</select></label></div>' + (general ? '' : '<label><span><input type="checkbox" name="pure"' +
      (t.kind === 'path' ? ' checked' : '') + '> Path puro de 9º nível</span></label>') + '<label>Ações<input name="action" maxlength="80" placeholder="Ex. 2 ações" value="' +
    escape(t.action) + '"></label><label>Traços<input name="traits" maxlength="1000" value="' +
    escape(t.traits ?? '') + '"></label><label>Descrição<textarea name="body" maxlength="40000" rows="9">' +
    escape(t.body) + '</textarea></label><div class="form-actions"><button class="primary">Salvar rascunho</button>' +
    (talent ? '<button type="button" class="danger" id="delete-talent">Excluir talento</button>' : '') + '</div></form>');
  const form = byId('editor-form');
  const input = byId('card-png');
  const fileStatus = byId('card-file-status');
  const detachButton = byId('detach-card');
  const submitButton = form.querySelector('button.primary');
  let image;
  let design;
  let detach = false;
  let selection = 0;
  function applyCard(file, metadata, editable) {
    image = file;
    design = editable;
    detach = false;
    detachButton.hidden = false;
    if (!metadata) {
      fileStatus.textContent = 'Imagem anexada. Este PNG não tem texto incorporado.';
      return;
    }
    form.elements.title.value = metadata.title;
    form.elements.body.value = metadata.body;
    if (typeof metadata.action === 'string' && metadata.action.length <= 80) form.elements.action.value = metadata.action;
    if (typeof metadata.traits === 'string' && metadata.traits.length <= 1000) form.elements.traits.value = metadata.traits;
    if (categories.some(e => e.name === metadata.element)) form.elements.element.value = metadata.element;
    else if (editable && general && !talent) form.elements.element.value = '';
    if (!general && typeof metadata.category === 'string' && /^path puro$/i.test(metadata.category.trim())) {
      form.elements.pure.checked = true;
    }
    const level = Number(metadata.level);
    const known = levels.includes(level);
    if (known || metadata.level || !talent) form.elements.level.value = known ? String(level) : '';
    fileStatus.textContent = known ? 'Carta e texto importados. Confira os campos antes de publicar.'
      : 'Carta e texto importados. Confira o patamar da V2 antes de publicar.';
  }
  if (transfer) applyCard(transfer.png, transfer.metadata, transfer.design);
  input.onchange = async () => {
    const request = ++selection;
    const file = input.files[0];
    if (!file) return;
    image = undefined;
    design = undefined;
    submitButton.disabled = true;
    fileStatus.textContent = 'Lendo PNG…';
    try {
      if (file.size > CARD_PNG_LIMIT) throw new Error('O PNG deve ter até 12 MB.');
      const metadata = readCardPng(new Uint8Array(await file.arrayBuffer()));
      if (request !== selection) return;
      applyCard(file, metadata);
    } catch (error) {
      if (request !== selection) return;
      input.value = '';
      fileStatus.textContent = error.message;
    } finally {
      if (request === selection) submitButton.disabled = false;
    }
  };
  if (detachButton) detachButton.onclick = () => {
    selection++;
    input.value = '';
    image = undefined;
    design = undefined;
    detach = true;
    submitButton.disabled = false;
    detachButton.hidden = true;
    fileStatus.textContent = t.cardId ? 'A carta será desvinculada ao salvar.' : 'Nenhuma carta anexada.';
  };
  form.onsubmit = event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.target));
    fields.title = fields.title.trim();
    if (!fields.title) { byId('dialog-status').textContent = 'Informe o nome do talento.'; return; }
    const updated = {...fields, id: talent?.id ?? crypto.randomUUID(), level: Number(fields.level),
      kind: general ? 'general' : fields.pure ? 'path' : 'elemental',
      cardId: detach ? null : t.cardId};
    delete updated.pure;
    if (updated.kind === 'path' && updated.level !== 9) {
      byId('dialog-status').textContent = 'Selecione o nível 9 para um Path puro.';
      return;
    }
    save({...data, talents: talent ? data.talents.map(item => item.id === updated.id ? updated : item)
      : [...data.talents, updated]}, image, updated.id, design);
  };
  byId('delete-talent')?.addEventListener('click', () => {
    openDialog('Excluir talento', '<p>Excluir “' + escape(talent.title) + '” do compêndio dos jogadores?</p>' +
      '<div class="form-actions"><button id="confirm-delete" class="danger">Excluir</button><button id="back-edit">Voltar</button></div>');
    byId('confirm-delete').onclick = () => save({...data, talents: data.talents.filter(item => item.id !== talent.id)});
    byId('back-edit').onclick = () => editTalent(talent);
  });
}

function editText(field = 'rules', element) {
  const labels = {rules:'Editar regras', general:'Editar orientações', paths:'Editar Paths e Juramentos'};
  openDialog(element ? 'Editar ' + element.name : labels[field],
    '<form id="editor-form"><label>Texto em Markdown<textarea name="text" maxlength="100000" rows="16">' +
    escape(element ? element.notes : data[field]) +
    '</textarea></label>' + (element ? '<small>Para exibir uma imagem, use <code>![Descrição](https://endereço-da-imagem)</code>.</small>' : '') +
    '<button class="primary">Salvar rascunho</button></form>');
  byId('editor-form').onsubmit = event => {
    event.preventDefault();
    const value = new FormData(event.target).get('text');
    save(element ? {...data, elements: data.elements.map(e => e.name === element.name ? {...e, notes: value} : e)}
      : {...data, [field]: value});
  };
}

async function save(next, image, talentId, design) {
  if (saving || !studio || !data.editor) return;
  saving = true;
  const buttons = Array.from(dialog.querySelectorAll('button'));
  buttons.forEach(button => button.disabled = true);
  if (byId('card-png')) byId('card-png').disabled = true;
  byId('dialog-status').textContent = 'Salvando…';
  try {
    const body = JSON.stringify(next);
    let options = {method:'PUT', headers:{'Content-Type':'application/json'}, body};
    if (image) {
      const form = new FormData();
      form.append('compendio', body);
      form.append('carta', image);
      form.append('talento', talentId);
      if (design) form.append('projeto', design, 'carta.niru');
      options = {method:'PUT', body:form};
    }
    data = await api(options);
    dialog.close();
    render();
    byId('status').textContent = 'Rascunho salvo.';
    if (image && design && atelierMode === 'send') {
      notifyAtelier('niru-saved', {id:talentId});
      const panel = byId('atelier-transfer');
      panel.innerHTML = '<p role="status">Carta salva no rascunho do compêndio.</p>';
      panel.hidden = !embeddedAtelier;
    }
  } catch (error) {
    byId('dialog-status').textContent = error.message;
  } finally {
    saving = false;
    buttons.forEach(button => button.disabled = false);
    if (byId('card-png')) byId('card-png').disabled = false;
  }
}

document.querySelector('nav').addEventListener('click', event => {
  const button = event.target.closest('[data-view]');
  if (!button || !data) return;
  if (catalogInputs[view]) {
    catalogInputs[view] = {query:byId('search').value, level:byId('level').value};
  }
  view = button.dataset.view;
  if (catalogInputs[view]) {
    byId('search').value = catalogInputs[view].query;
    byId('level').value = catalogInputs[view].level;
  }
  document.querySelectorAll('[data-view]').forEach(tab => {
    tab.classList.toggle('active', tab === button);
    tab.setAttribute('aria-pressed', String(tab === button));
  });
  render();
});
byId('talent-display').onclick = event => {
  const button = event.target.closest('[data-display]');
  if (!button || !data) return;
  const next = button.dataset.display === 'cards';
  if (next === showCards) return;
  showCards = next;
  byId('talent-display').querySelectorAll('[data-display]').forEach(option => {
    option.setAttribute('aria-pressed', String(option === button));
  });
  renderGrid();
};
byId('elements').onclick = event => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  const name = button.dataset.filter;
  if (view === 'gerais') attribute = name;
  else if (!name) filters.clear();
  else if (filters.has(name)) filters.delete(name);
  else filters.add(name);
  render();
  if (name || view === 'gerais') Array.from(byId('elements').querySelectorAll('[data-filter]')).find(item => item.dataset.filter === name)?.focus();
};
function openCard(event) {
  const card = event.target.closest('[data-talent]');
  if (card) openTalent(data.talents.find(t => t.id === card.dataset.talent));
}
byId('grid').onclick = event => {
  const toggle = event.target.closest('[data-level-toggle]');
  if (!toggle) return openCard(event);
  const level = Number(toggle.dataset.levelToggle);
  const collapsed = collapsedLevels[view];
  const expanding = collapsed.delete(level);
  if (!expanding) collapsed.add(level);
  toggle.setAttribute('aria-expanded', String(expanding));
  byId(toggle.getAttribute('aria-controls')).hidden = !expanding;
};
byId('regras').onclick = event => {
  const button = event.target.closest('button');
  if (button && studio && data.editor) editText('rules', data.elements.find(e => e.name === button.dataset.notes));
};
byId('new-talent').onclick = () => editTalent(null, view === 'gerais');
byId('search').oninput = renderGrid;
byId('level').onchange = renderGrid;
byId('close-dialog').onclick = () => dialog.close();
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });

function setupTransferPicker(panel, allowNew, initialId) {
  const talents = [...data.talents].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const picker = panel.querySelector('.transfer-picker');
  picker.innerHTML =
    '<label>Buscar talento<input type="search" placeholder="Nome do talento"></label>' +
    '<div class="transfer-filters"><label>Elemento ou atributo<select class="transfer-group"><option value="">Todos</option></select></label>' +
    '<label>Nível<select class="transfer-level"><option value="">Todos</option></select></label></div>' +
    '<label>Talentos<select id="transfer-target" size="6"></select></label><small role="status"></small>';
  const search = picker.querySelector('input');
  const group = picker.querySelector('.transfer-group');
  const level = picker.querySelector('.transfer-level');
  const list = byId('transfer-target');
  const confirm = byId('transfer-confirm');
  for (const name of [...new Set(talents.map(t => t.element))].sort((a,b) => a.localeCompare(b,'pt-BR'))) {
    group.add(new Option(name, name));
  }
  for (const value of [...new Set(talents.map(t => t.level))].sort((a,b) => a-b)) {
    level.add(new Option(value, value));
  }

  function filter(selected) {
    const query = normalize(search.value.trim());
    const matches = talents.filter(t => (!group.value || t.element === group.value) &&
      (!level.value || String(t.level) === level.value) && normalize(t.title).includes(query));
    list.replaceChildren();
    if (allowNew) list.add(new Option('＋ Criar novo talento', ''));
    for (const t of matches) {
      list.add(new Option(t.title + ' · ' + t.element + ' · Nível ' + t.level +
        (t.editableCard ? ' · Editável' : ''), t.id));
    }
    list.selectedIndex = -1;
    if (selected != null) list.value = selected;
    confirm.disabled = list.selectedIndex < 0;
    picker.querySelector('small').textContent = matches.length === 0 ? 'Nenhum talento encontrado.' :
      matches.length + (matches.length === 1 ? ' talento encontrado.' : ' talentos encontrados.');
  }

  for (const control of [group, level, search]) {
    control.addEventListener(control === search ? 'input' : 'change', () => filter(list.selectedIndex < 0 ? null : list.value));
  }
  list.onchange = () => { confirm.disabled = list.selectedIndex < 0; };
  filter(talents.some(t => t.id === initialId) ? initialId : allowNew ? '' : null);
}

function startAtelierBridge() {
  if (!atelierBridge || !data.editor) return;
  const panel = byId('atelier-transfer');
  panel.hidden = false;
  const validMessage = event => event.origin === atelierOrigin && event.source === atelierBridge &&
    event.data?.nonce === transferNonce;
  if (atelierMode === 'pick') {
    panel.innerHTML = '<h2>Importar para o Ateliê</h2><p>Escolha um talento para carregar no Ateliê.</p>' +
      '<div class="transfer-picker"></div><button type="button" id="transfer-confirm" class="primary">Importar no Ateliê</button>' +
      '<p id="transfer-status" role="status"></p>';
    setupTransferPicker(panel, false);
    const confirm = byId('transfer-confirm');
    const status = byId('transfer-status');
    confirm.onclick = async () => {
      const talent = data.talents.find(t => t.id === byId('transfer-target').value);
      if (!talent) { status.textContent = 'Selecione um talento.'; return; }
      confirm.disabled = true;
      try {
        let design;
        if (talent.editableCard) {
          const response = await siteRequest('/api/projeto-carta/' + encodeURIComponent(talent.cardId));
          if (!response.ok) throw new Error('Não foi possível carregar a carta editável.');
          design = await response.blob();
        }
        notifyAtelier('niru-import', {talent, design});
        status.textContent = 'Confirme a importação na janela do Ateliê.';
      } catch (error) {
        status.textContent = error.message;
      } finally {
        confirm.disabled = false;
      }
    };
    window.addEventListener('message', event => {
      if (validMessage(event) && event.data.type === 'niru-imported') status.textContent = 'Carta importada no Ateliê.';
    });
    return;
  }
  panel.innerHTML = '<h2>Receber carta do Ateliê</h2><p>Aguardando o PNG e a carta editável…</p>';
  window.addEventListener('message', async event => {
    if (!validMessage(event) || event.data.type !== 'niru-card') return;
    try {
      const {png, design, target} = event.data.payload ?? {};
      if (!(png instanceof Blob) || png.size > CARD_PNG_LIMIT || !(design instanceof Blob)) {
        throw new Error('Não foi possível receber a carta. Volte ao Ateliê e tente novamente.');
      }
      const metadata = readCardPng(new Uint8Array(await png.arrayBuffer()));
      if (!metadata) throw new Error('A carta não contém os campos do talento.');
      panel.innerHTML = '<h2>Receber carta do Ateliê</h2><p>' + escape(metadata.title || 'Carta sem título') +
        '</p><div class="transfer-picker"></div><button type="button" id="transfer-confirm" class="primary">Revisar e publicar</button>';
      setupTransferPicker(panel, true, target);
      byId('transfer-confirm').onclick = () => {
        const existing = data.talents.find(t => t.id === byId('transfer-target').value);
        const general = existing ? existing.kind === 'general' : metadata.element === 'Técnica Geral' || /^técnica geral$/i.test(metadata.category ?? '');
        const file = new File([png], 'carta.png', {type:'image/png'});
        editTalent(existing, general, {png:file, metadata, design});
      };
    } catch (error) {
      panel.querySelector('p').textContent = error.message;
    }
  });
  notifyAtelier('niru-ready');
}

byId('publish-cards').onclick = openPublish;
byId('backup-cards').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  byId('status').textContent = 'Preparando backup…';
  try {
    await downloadCardBackup();
    byId('status').textContent = 'Backup preparado.';
  } catch (error) {
    byId('status').textContent = error.message;
  } finally {
    button.disabled = false;
  }
};
byId('status').textContent = 'Carregando compêndio…';
try {
  data = await api();
  byId('status').textContent = '';
  render();
  startAtelierBridge();
} catch (error) {
  byId('status').textContent = error.message;
}
