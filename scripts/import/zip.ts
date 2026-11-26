/**
 * Minimal zip reader for .xlsx files (no dependency): reads the central directory, then each
 * entry (stored or deflated) with Node's zlib. Refuses zip64, encrypted entries, and anything
 * that would inflate past a size cap, so a hostile file can't exhaust memory. Checks each entry's
 * CRC-32.
 */
import { crc32, inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** Generous for a training spreadsheet; a zip bomb stops here. */
export const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

function findEndOfCentralDirectory(buf: Buffer): number {
  // The record is 22 bytes plus a comment of at most 65535 bytes.
  const stop = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= stop; i--) {
    if (buf.readUInt32LE(i) === EOCD) return i;
  }
  throw new ZipError("This isn't an .xlsx file (no zip directory found).");
}

/** Every file in the zip, by name. */
export function readZip(buf: Buffer): Map<string, Buffer> {
  if (buf.length < 22) throw new ZipError("This isn't an .xlsx file (too short).");
  const eocd = findEndOfCentralDirectory(buf);
  const count = buf.readUInt16LE(eocd + 10);
  const size = buf.readUInt32LE(eocd + 12);
  let offset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    throw new ZipError('Zip64 files are not supported.');
  }
  const files = new Map<string, Buffer>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== CENTRAL) {
      throw new ZipError('The zip directory is damaged.');
    }
    const flags = buf.readUInt16LE(offset + 8);
    const method = buf.readUInt16LE(offset + 10);
    const crc = buf.readUInt32LE(offset + 16);
    const compressed = buf.readUInt32LE(offset + 20);
    const uncompressed = buf.readUInt32LE(offset + 24);
    const nameLength = buf.readUInt16LE(offset + 28);
    const extraLength = buf.readUInt16LE(offset + 30);
    const commentLength = buf.readUInt16LE(offset + 32);
    const local = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    offset += 46 + nameLength + extraLength + commentLength;

    if (flags & 0x1) throw new ZipError('Encrypted files are not supported.');
    if (uncompressed > MAX_ENTRY_BYTES || (total += uncompressed) > MAX_TOTAL_BYTES) {
      throw new ZipError('The file is too large to import.');
    }
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== LOCAL) {
      throw new ZipError('The zip file is damaged.');
    }
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + compressed);
    if (raw.length !== compressed) throw new ZipError('The zip file is cut short.');
    let data: Buffer;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) {
      data = inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
    } else throw new ZipError(`Unsupported zip compression (method ${String(method)}).`);
    if (data.length !== uncompressed || crc32(data) !== crc) {
      throw new ZipError(`The zip entry ${name} is damaged (size or checksum mismatch).`);
    }
    if (!name.endsWith('/')) files.set(name, data);
  }
  return files;
}
