// Last-Line Deduper: keep the last copy of every distinct line, in the
// order of those last occurrences, byte-exactly.
//
// The input buffer is walked backwards line by line. The first time a
// line is met from the end is its last occurrence, so it is kept; any
// later meeting (earlier in the file) is a duplicate and is dropped.
// Kept lines are moved together in place at the end of the buffer, so
// the answer is one subarray of the input and needs no second buffer:
// the kept bytes never overwrite a line that has not been read yet,
// because together they are no longer than the suffix already read.
//
// One open-addressing table holds the kept lines as pairs of 32-bit
// words side by side, so a probe reads one cache line: the line's
// hash, and its place in the compacted suffix with its length packed
// into the top bits. A zero hash word marks an empty slot. The table
// is sized from the file size up front and doubles past 80% full, so
// a file of almost all distinct lines still fits without the table
// being rebuilt more than once or twice.
//
// Each line is hashed while the backward walk passes over its bytes,
// with a multiply-xor step whose large odd multiplier spreads even
// two- and three-byte lines over the whole table; the length is
// folded in at the end. A hash match is always confirmed by comparing
// every byte, so lines crafted to collide under a usual 32-bit hash
// cannot change the answer.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

let name = "";
for (const entry of readdirSync(inDir)) {
  if (entry.endsWith(".in")) {
    name = entry;
    break;
  }
}
const outPath = outDir + "/" + name.slice(0, -3) + ".out";
let buf = readFileSync(inDir + "/" + name);
const n = buf.length;

if (n === 0 || buf.indexOf(10) === n - 1) {
  // Empty, or a single line: the input is its own answer.
  writeFileSync(outPath, buf);
} else {
  if (buf[n - 1] !== 10) {
    // The brief promises a final LF; add one if it is missing so the
    // in-place compaction below always has room for it.
    const grown = Buffer.allocUnsafe(n + 1);
    buf.copy(grown);
    grown[n] = 10;
    buf = grown;
  }
  const size = buf.length;

  let cap = 1024;
  const target = size / 14;
  while (cap < target && cap < 1048576) cap <<= 1;
  let mask = cap - 1;
  let pmask = cap * 2 - 1;
  let limit = cap * 0.8;
  let table = new Int32Array(cap * 2);
  let count = 0;

  let write = size;
  let pos = size - 1; // index of the LF ending the current line
  while (pos >= 0) {
    // Walk to the LF before this line, hashing its bytes on the way.
    let h = 0;
    let i = pos - 1;
    while (i >= 0 && buf[i] !== 10) {
      h = Math.imul(h ^ buf[i], 0x01000193);
      i--;
    }
    const start = i + 1;
    const len = pos - start;
    h ^= len;
    if (h === 0) h = 1; // zero marks an empty slot

    let p = (h & mask) * 2;
    let slot = table[p];
    let duplicate = false;
    while (slot !== 0) {
      if (slot === h && (len >= 63 || (table[p + 1] >>> 26) === len)) {
        const kept = table[p + 1] & 0x3ffffff;
        let j = 0;
        while (j < len && buf[start + j] === buf[kept + j]) j++;
        if (j === len && (len < 63 || buf[kept + len] === 10)) {
          duplicate = true;
          break;
        }
      }
      p = (p + 2) & pmask;
      slot = table[p];
    }

    if (!duplicate) {
      write -= len + 1;
      if (len <= 8) {
        // Short lines are copied byte by byte, last byte first,
        // because the destination is at or after the source.
        buf[write + len] = 10;
        if (len >= 8) buf[write + 7] = buf[start + 7];
        if (len >= 7) buf[write + 6] = buf[start + 6];
        if (len >= 6) buf[write + 5] = buf[start + 5];
        if (len >= 5) buf[write + 4] = buf[start + 4];
        if (len >= 4) buf[write + 3] = buf[start + 3];
        if (len >= 3) buf[write + 2] = buf[start + 2];
        if (len >= 2) buf[write + 1] = buf[start + 1];
        if (len >= 1) buf[write] = buf[start];
      } else if (len < 64) {
        for (let j = len; j >= 0; j--) buf[write + j] = buf[start + j];
      } else {
        buf.copyWithin(write, start, pos + 1);
      }
      table[p] = h;
      table[p + 1] = write | ((len < 63 ? len : 63) << 26);
      count++;
      if (count > limit) {
        const old = table;
        cap <<= 1;
        mask = cap - 1;
        pmask = cap * 2 - 1;
        limit = cap * 0.8;
        table = new Int32Array(cap * 2);
        for (let k = 0; k < old.length; k += 2) {
          if (old[k] === 0) continue;
          let t = (old[k] & mask) * 2;
          while (table[t] !== 0) t = (t + 2) & pmask;
          table[t] = old[k];
          table[t + 1] = old[k + 1];
        }
      }
    }
    pos = i;
  }

  writeFileSync(outPath, buf.subarray(write));
}
