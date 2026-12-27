export interface Ole2Stream {
  name: string;
  size: number;
  bytes: Uint8Array;
}

const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;

/**
 * Pure-TypeScript MS-CFB / OLE2 Compound Binary File reader.
 * Reassembles fragmented 512-byte / 4096-byte sectors into contiguous streams
 * so real Windows BarTender (.btw) streams & zlib blocks decode cleanly without sector splits.
 */
export function readOle2Streams(buffer: ArrayBuffer): Ole2Stream[] {
  if (buffer.byteLength < 512) return [];
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Check OLE2 magic: D0 CF 11 E0 A1 B1 1A E1
  if (
    bytes[0] !== 0xd0 ||
    bytes[1] !== 0xcf ||
    bytes[2] !== 0x11 ||
    bytes[3] !== 0xe0 ||
    bytes[4] !== 0xa1 ||
    bytes[5] !== 0xb1 ||
    bytes[6] !== 0x1a ||
    bytes[7] !== 0xe1
  ) {
    return [];
  }

  try {
    const sectorShift = view.getUint16(0x1e, true);
    const miniSectorShift = view.getUint16(0x20, true);
    if (sectorShift < 7 || sectorShift > 14 || miniSectorShift < 4 || miniSectorShift > 10) {
      return [];
    }

    const sectorSize = 1 << sectorShift;
    const miniSectorSize = 1 << miniSectorShift;
    const firstDirSector = view.getUint32(0x30, true);
    const miniCutoff = view.getUint32(0x38, true) || 4096;
    const firstMiniFatSector = view.getUint32(0x3c, true);
    const firstDifatSector = view.getUint32(0x44, true);

    const sectorOffset = (secId: number) => (secId + 1) * sectorSize;
    const maxSectors = Math.floor(buffer.byteLength / sectorSize);

    // 1. Collect FAT sector IDs from header DIFAT (109 entries at 0x4C) + DIFAT chain
    const fatSectorIds: number[] = [];
    for (let i = 0; i < 109; i++) {
      const id = view.getUint32(0x4c + i * 4, true);
      if (id !== FREESECT && id !== ENDOFCHAIN && id < maxSectors) {
        fatSectorIds.push(id);
      }
    }

    let difatSec = firstDifatSector;
    let difatGuard = 0;
    const entriesPerSector = sectorSize / 4;
    while (
      difatSec !== ENDOFCHAIN &&
      difatSec !== FREESECT &&
      difatSec < maxSectors &&
      difatGuard++ < 256
    ) {
      const off = sectorOffset(difatSec);
      if (off + sectorSize > buffer.byteLength) break;
      for (let i = 0; i < entriesPerSector - 1; i++) {
        const id = view.getUint32(off + i * 4, true);
        if (id !== FREESECT && id !== ENDOFCHAIN && id < maxSectors) {
          fatSectorIds.push(id);
        }
      }
      difatSec = view.getUint32(off + (entriesPerSector - 1) * 4, true);
    }

    // 2. Build FAT table
    const fat: number[] = [];
    for (const fSec of fatSectorIds) {
      const off = sectorOffset(fSec);
      if (off + sectorSize > buffer.byteLength) continue;
      for (let i = 0; i < entriesPerSector; i++) {
        fat.push(view.getUint32(off + i * 4, true));
      }
    }

    const readChain = (startSec: number, expectedSize?: number): Uint8Array => {
      const chunks: Uint8Array[] = [];
      let sec = startSec;
      let total = 0;
      const visited = new Set<number>();

      while (
        sec !== ENDOFCHAIN &&
        sec !== FREESECT &&
        sec !== FATSECT &&
        sec !== DIFSECT &&
        sec < maxSectors &&
        !visited.has(sec) &&
        visited.size < 16384
      ) {
        visited.add(sec);
        const off = sectorOffset(sec);
        if (off + sectorSize > buffer.byteLength) {
          const rem = buffer.byteLength - off;
          if (rem > 0) {
            chunks.push(bytes.subarray(off, off + rem));
            total += rem;
          }
          break;
        }
        chunks.push(bytes.subarray(off, off + sectorSize));
        total += sectorSize;
        if (expectedSize !== undefined && total >= expectedSize) break;
        sec = fat[sec] ?? ENDOFCHAIN;
      }

      const finalSize = expectedSize !== undefined ? Math.min(total, expectedSize) : total;
      const out = new Uint8Array(finalSize);
      let pos = 0;
      for (const c of chunks) {
        const take = Math.min(c.length, finalSize - pos);
        if (take <= 0) break;
        out.set(c.subarray(0, take), pos);
        pos += take;
      }
      return out;
    };

    // 3. Read Directory stream
    const dirBytes = readChain(firstDirSector);
    const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
    const dirCount = Math.floor(dirBytes.byteLength / 128);

    // 4. Read Mini-FAT & Root Entry mini-stream container
    const miniFatBytes =
      firstMiniFatSector !== ENDOFCHAIN && firstMiniFatSector !== FREESECT
        ? readChain(firstMiniFatSector)
        : new Uint8Array(0);
    const miniFatView = new DataView(
      miniFatBytes.buffer,
      miniFatBytes.byteOffset,
      miniFatBytes.byteLength
    );
    const miniFat: number[] = [];
    for (let i = 0; i + 4 <= miniFatBytes.byteLength; i += 4) {
      miniFat.push(miniFatView.getUint32(i, true));
    }

    let rootMiniStream: Uint8Array = new Uint8Array(0);
    const entries: { name: string; type: number; startSec: number; size: number }[] = [];

    for (let idx = 0; idx < dirCount; idx++) {
      const base = idx * 128;
      const nameLen = dirView.getUint16(base + 0x40, true);
      const objType = dirBytes[base + 0x42];
      if (objType === 0 || nameLen < 2 || nameLen > 64) continue;

      let name = '';
      for (let j = 0; j < nameLen - 2; j += 2) {
        const ch = dirView.getUint16(base + j, true);
        if (ch !== 0) name += String.fromCharCode(ch);
      }

      const startSec = dirView.getUint32(base + 0x74, true);
      const sizeLow = dirView.getUint32(base + 0x78, true);

      if (objType === 5 && idx === 0) {
        // Root Entry holds the mini-stream
        rootMiniStream = readChain(startSec, sizeLow);
      } else if (objType === 2 && sizeLow > 0 && sizeLow < 32 * 1024 * 1024) {
        entries.push({ name, type: objType, startSec, size: sizeLow });
      }
    }

    const readMiniChain = (startMiniSec: number, size: number): Uint8Array => {
      const out = new Uint8Array(size);
      let sec = startMiniSec;
      let pos = 0;
      const visited = new Set<number>();

      while (
        sec !== ENDOFCHAIN &&
        sec !== FREESECT &&
        pos < size &&
        !visited.has(sec) &&
        visited.size < 8192
      ) {
        visited.add(sec);
        const off = sec * miniSectorSize;
        if (off >= rootMiniStream.length) break;
        const take = Math.min(miniSectorSize, size - pos, rootMiniStream.length - off);
        out.set(rootMiniStream.subarray(off, off + take), pos);
        pos += take;
        sec = miniFat[sec] ?? ENDOFCHAIN;
      }
      return out;
    };

    const streams: Ole2Stream[] = [];
    for (const e of entries) {
      const streamBytes =
        e.size < miniCutoff && rootMiniStream.length > 0
          ? readMiniChain(e.startSec, e.size)
          : readChain(e.startSec, e.size);

      if (streamBytes.length > 0) {
        streams.push({
          name: e.name,
          size: streamBytes.length,
          bytes: streamBytes,
        });
      }
    }

    return streams;
  } catch (err) {
    console.warn('OLE2 parsing fallback:', err);
    return [];
  }
}
