// Cuts a model file down to what the game reads of it (M9.15, `cutGlb.ts`): positions, triangles and a flat colour for
// each, of the materials or meshes named (all of them if none is). No normals and no pictures. A file cut down is a
// changed file: `public/items/LICENSE.md` says so, with the SHA-256 of the file it came from.
//
//   node tools/cutModel.mjs <from.glb> <to.glb> "<title, author, licence>" [material or mesh ...]
//
// Node's own modules only (Node 22.18 or newer, which reads TypeScript).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { cutGlb, readGlb } from './cutGlb.ts';

/** A PNG's pixels: 8 bits a channel, with or without alpha, not interlaced. Anything else is refused. */
function readPng(bytes) {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = file.readUInt32BE(16);
  const height = file.readUInt32BE(20);
  const channels = { 2: 3, 6: 4 }[file[25]];
  if (file.toString('latin1', 1, 4) !== 'PNG' || file[24] !== 8 || !channels || file[28] !== 0) throw new Error('Only a plain 8-bit PNG is read here');
  const packed = [];
  for (let at = 8; at < file.length; at += 12 + file.readUInt32BE(at)) {
    if (file.toString('latin1', at + 4, at + 8) === 'IDAT') packed.push(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)));
  }
  const rows = inflateSync(Buffer.concat(packed));
  const stride = width * channels;
  const lines = new Uint8Array(stride * height);
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    const filter = rows[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const k = y * stride + x;
      const left = x >= channels ? lines[k - channels] : 0;
      const up = y > 0 ? lines[k - stride] : 0;
      const corner = x >= channels && y > 0 ? lines[k - stride - channels] : 0;
      const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
      const guess = [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter];
      lines[k] = rows[y * (stride + 1) + 1 + x] + guess;
      data[(y * width + Math.floor(x / channels)) * 4 + (x % channels)] = lines[k];
    }
  }
  return { width, height, data };
}

const [from, to, credit, ...keep] = process.argv.slice(2);
if (!from || !to || !credit) {
  console.error('node tools/cutModel.mjs <from.glb> <to.glb> "<title, author, licence>" [material or mesh ...]');
  process.exit(1);
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const file = readFileSync(from);
const cut = cutGlb(file, { keep, credit, read: readPng });
writeFileSync(to, cut);
const { json } = readGlb(cut);
const triangles = json.meshes[0].primitives.reduce((sum, { indices }) => sum + json.accessors[indices].count / 3, 0);
console.log(`from ${file.length} bytes, ${sha256(file)}`);
console.log(`to   ${cut.length} bytes, ${sha256(cut)}, ${triangles} triangles`);
