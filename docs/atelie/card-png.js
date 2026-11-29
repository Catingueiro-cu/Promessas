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

async function embedCardMetadata(blob, metadata) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const end = [...pngChunks(bytes)].at(-1).start;
  // Keyword terminator, compression flag and method, empty language and translated keyword.
  const payload = new TextEncoder().encode(CARD_PNG_KEYWORD + '\0\0\0\0\0' + JSON.stringify(metadata));
  const chunk = new Uint8Array(12 + payload.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length);
  chunk.set([105, 84, 88, 116], 4);
  chunk.set(payload, 8);
  view.setUint32(chunk.length - 4, pngCrc(chunk.subarray(4, -4)));
  return new Blob([bytes.subarray(0, end), chunk, bytes.subarray(end)], {type:'image/png'});
}
