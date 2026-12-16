// Read-only ZIP access for very large archives (ZIP64 aware). Only the central directory
// and the requested entry are read from disk; entries are inflated as a stream using the
// browser's built-in DecompressionStream, so the full archive never sits in memory.
const SIG_EOCD = 0x06054b50, SIG_Z64_LOC = 0x07064b50, SIG_Z64_EOCD = 0x06064b50, SIG_CD = 0x02014b50, SIG_LOCAL = 0x04034b50;

async function readBytes(file, start, end) { return new DataView(await file.slice(start, end).arrayBuffer()); }
const u64 = (dv, o) => Number(dv.getBigUint64(o, true));

export async function isZip(file) {
  if (file.size < 22) return false;
  const dv = await readBytes(file, 0, 4);
  return dv.getUint32(0, true) === SIG_LOCAL;
}

export async function readZipDirectory(file) {
  const tailLen = Math.min(file.size, 65535 + 22 + 20);
  const tailStart = file.size - tailLen;
  const tail = await readBytes(file, tailStart, file.size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  if (eocd < 0) throw new Error('This ZIP file appears to be incomplete or damaged.');
  let total = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  if (eocd >= 20 && tail.getUint32(eocd - 20, true) === SIG_Z64_LOC) {
    const z64Off = u64(tail, eocd - 20 + 8);
    const z = await readBytes(file, z64Off, z64Off + 56);
    if (z.getUint32(0, true) !== SIG_Z64_EOCD) throw new Error('Unsupported ZIP64 archive.');
    total = u64(z, 32); cdSize = u64(z, 40); cdOffset = u64(z, 48);
  }
  const cd = await readBytes(file, cdOffset, cdOffset + cdSize);
  const entries = [];
  const utf8 = new TextDecoder('utf-8');
  let p = 0;
  for (let n = 0; n < total && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== SIG_CD) break;
    const flags = cd.getUint16(p + 8, true);
    const method = cd.getUint16(p + 10, true);
    let compSize = cd.getUint32(p + 20, true);
    let size = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), commentLen = cd.getUint16(p + 32, true);
    let offset = cd.getUint32(p + 42, true);
    const nameBytes = new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen);
    const name = utf8.decode(nameBytes);
    // ZIP64 extended information extra field
    let e = p + 46 + nameLen; const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = cd.getUint16(e, true), len = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = u64(cd, q); q += 8; }
        if (compSize === 0xffffffff) { compSize = u64(cd, q); q += 8; }
        if (offset === 0xffffffff) { offset = u64(cd, q); q += 8; }
      }
      e += 4 + len;
    }
    entries.push({ name, method, compSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Choose the main health export XML (not the clinical CDA document). Names can be localised. */
export function pickExportXml(entries) {
  const xml = entries.filter((e) => /\.xml$/i.test(e.name) && !/cda/i.test(e.name) && !e.name.startsWith('__MACOSX') && e.name.split('/').length <= 3);
  const named = xml.find((e) => /(^|\/)export\.xml$/i.test(e.name));
  if (named) return named;
  return xml.sort((a, b) => b.size - a.size)[0] || null;
}

/** Returns {stream, compSize} — stream yields uncompressed bytes. onBytes reports compressed bytes read. */
export async function entryStream(file, entry, onBytes) {
  const lh = await readBytes(file, entry.offset, entry.offset + 30);
  if (lh.getUint32(0, true) !== SIG_LOCAL) throw new Error('Could not read a file inside the ZIP archive.');
  const dataStart = entry.offset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
  let raw = file.slice(dataStart, dataStart + entry.compSize).stream();
  if (onBytes) {
    let read = 0;
    raw = raw.pipeThrough(new TransformStream({ transform(chunk, ctrl) { read += chunk.byteLength; onBytes(read); ctrl.enqueue(chunk); } }));
  }
  if (entry.method === 0) return raw;
  if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('UNSUPPORTED_DECOMPRESSION');
    return raw.pipeThrough(new DecompressionStream('deflate-raw'));
  }
  throw new Error(`Unsupported compression method (${entry.method}).`);
}

export async function readEntryText(file, entry) {
  const stream = await entryStream(file, entry);
  return await new Response(stream).text();
}
