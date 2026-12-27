// Pure TypeScript ISO/IEC 18004 QR Code Generator (Byte Mode, ECC Level L, Versions 1..20)
// 100% offline, zero external dependencies, zero network calls.

export interface QrMatrixResult {
  version: number;
  size: number;
  modules: boolean[][];
}

interface VersionSpecL {
  version: number;
  totalCodewords: number;
  ecPerBlock: number;
  blocks1: number;
  data1: number;
  blocks2: number;
  data2: number;
}

// ISO/IEC 18004 Table 9 — Error Correction Level L, Versions 1..20 (supports up to 858 UTF-8 bytes)
const VERSION_SPECS_L: readonly VersionSpecL[] = [
  { version: 1, totalCodewords: 26, ecPerBlock: 7, blocks1: 1, data1: 19, blocks2: 0, data2: 0 },
  { version: 2, totalCodewords: 44, ecPerBlock: 10, blocks1: 1, data1: 34, blocks2: 0, data2: 0 },
  { version: 3, totalCodewords: 70, ecPerBlock: 15, blocks1: 1, data1: 55, blocks2: 0, data2: 0 },
  { version: 4, totalCodewords: 100, ecPerBlock: 20, blocks1: 1, data1: 80, blocks2: 0, data2: 0 },
  { version: 5, totalCodewords: 134, ecPerBlock: 26, blocks1: 1, data1: 108, blocks2: 0, data2: 0 },
  { version: 6, totalCodewords: 172, ecPerBlock: 18, blocks1: 2, data1: 68, blocks2: 0, data2: 0 },
  { version: 7, totalCodewords: 196, ecPerBlock: 20, blocks1: 2, data1: 78, blocks2: 0, data2: 0 },
  { version: 8, totalCodewords: 242, ecPerBlock: 24, blocks1: 2, data1: 97, blocks2: 0, data2: 0 },
  { version: 9, totalCodewords: 292, ecPerBlock: 30, blocks1: 2, data1: 116, blocks2: 0, data2: 0 },
  { version: 10, totalCodewords: 346, ecPerBlock: 18, blocks1: 2, data1: 68, blocks2: 2, data2: 69 },
  { version: 11, totalCodewords: 404, ecPerBlock: 20, blocks1: 4, data1: 81, blocks2: 0, data2: 0 },
  { version: 12, totalCodewords: 466, ecPerBlock: 24, blocks1: 2, data1: 92, blocks2: 2, data2: 93 },
  { version: 13, totalCodewords: 532, ecPerBlock: 26, blocks1: 4, data1: 107, blocks2: 0, data2: 0 },
  { version: 14, totalCodewords: 581, ecPerBlock: 30, blocks1: 3, data1: 115, blocks2: 1, data2: 116 },
  { version: 15, totalCodewords: 655, ecPerBlock: 22, blocks1: 5, data1: 87, blocks2: 1, data2: 88 },
  { version: 16, totalCodewords: 733, ecPerBlock: 24, blocks1: 5, data1: 98, blocks2: 1, data2: 99 },
  { version: 17, totalCodewords: 815, ecPerBlock: 28, blocks1: 1, data1: 107, blocks2: 5, data2: 108 },
  { version: 18, totalCodewords: 901, ecPerBlock: 30, blocks1: 5, data1: 120, blocks2: 1, data2: 121 },
  { version: 19, totalCodewords: 991, ecPerBlock: 28, blocks1: 3, data1: 113, blocks2: 4, data2: 114 },
  { version: 20, totalCodewords: 1085, ecPerBlock: 28, blocks1: 3, data1: 107, blocks2: 5, data2: 108 },
];

// ISO/IEC 18004 Annex E — Alignment pattern center coordinates
const ALIGNMENT_CENTERS: Readonly<Record<number, readonly number[]>> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
  11: [6, 30, 54],
  12: [6, 32, 58],
  13: [6, 34, 62],
  14: [6, 26, 46, 66],
  15: [6, 26, 48, 70],
  16: [6, 26, 50, 74],
  17: [6, 30, 54, 78],
  18: [6, 30, 56, 82],
  19: [6, 30, 58, 86],
  20: [6, 34, 62, 90],
};

// GF(256) arithmetic with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function reedSolomonDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = gfMul(result[j]!, root);
      if (j + 1 < degree) {
        result[j] = (result[j] ?? 0) ^ (result[j + 1] ?? 0);
      }
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function reedSolomonRemainder(data: Uint8Array, divisor: Uint8Array): Uint8Array {
  const result = new Uint8Array(divisor.length);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i]! ^ result[0]!;
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let j = 0; j < divisor.length; j += 1) {
      result[j] = (result[j] ?? 0) ^ gfMul(divisor[j]!, factor);
    }
  }
  return result;
}

function selectVersionSpec(byteLength: number): VersionSpecL {
  for (const spec of VERSION_SPECS_L) {
    const dataCodewords = spec.blocks1 * spec.data1 + spec.blocks2 * spec.data2;
    const countBits = spec.version <= 9 ? 8 : 16;
    const headerBits = 4 + countBits;
    const capacityBytes = Math.floor((dataCodewords * 8 - headerBits) / 8);
    if (byteLength <= capacityBytes) {
      return spec;
    }
  }
  throw new Error(
    `QRコード生成の最大容量（858バイト）を超過しました（入力: ${byteLength}バイト）。`,
  );
}

function buildDataCodewords(bytes: Uint8Array, spec: VersionSpecL): Uint8Array {
  const totalDataCodewords = spec.blocks1 * spec.data1 + spec.blocks2 * spec.data2;
  const bits: number[] = [];

  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for V1..9, 16 bits for V10..26
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i]!, 8);
  }

  // Terminator (up to 4 zero bits)
  const capacityBits = totalDataCodewords * 8;
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminatorLen);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  // Pad bytes alternating 0xEC, 0x11
  let padByte = 0xec;
  while (bits.length < capacityBits) {
    pushBits(padByte, 8);
    padByte = padByte === 0xec ? 0x11 : 0xec;
  }

  const out = new Uint8Array(totalDataCodewords);
  for (let i = 0; i < totalDataCodewords; i += 1) {
    let b = 0;
    for (let bit = 0; bit < 8; bit += 1) {
      b = (b << 1) | (bits[i * 8 + bit] ?? 0);
    }
    out[i] = b;
  }
  return out;
}

function interleaveWithEcc(data: Uint8Array, spec: VersionSpecL): Uint8Array {
  const divisor = reedSolomonDivisor(spec.ecPerBlock);
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];

  let offset = 0;
  for (let b = 0; b < spec.blocks1; b += 1) {
    const slice = data.subarray(offset, offset + spec.data1);
    dataBlocks.push(slice);
    eccBlocks.push(reedSolomonRemainder(slice, divisor));
    offset += spec.data1;
  }
  for (let b = 0; b < spec.blocks2; b += 1) {
    const slice = data.subarray(offset, offset + spec.data2);
    dataBlocks.push(slice);
    eccBlocks.push(reedSolomonRemainder(slice, divisor));
    offset += spec.data2;
  }

  const maxDataLen = Math.max(spec.data1, spec.data2);
  const out = new Uint8Array(spec.totalCodewords);
  let idx = 0;

  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        out[idx++] = block[i]!;
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const block of eccBlocks) {
      out[idx++] = block[i]!;
    }
  }

  return out;
}

function drawFunctionPatterns(
  version: number,
  size: number,
  modules: boolean[][],
  isFunction: boolean[][],
): void {
  const setFn = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    modules[y]![x] = dark;
    isFunction[y]![x] = true;
  };

  // Timing patterns
  for (let i = 0; i < size; i += 1) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Finder patterns + separators
  const drawFinder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) {
          setFn(x, y, dist !== 2 && dist !== 4);
        }
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version] ?? [];
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (isCorner) continue;
      const cx = centers[i]!;
      const cy = centers[j]!;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFn(cx + dx, cy + dy, dist !== 1);
        }
      }
    }
  }

  // Reserve format info areas (populated after mask selection)
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFn(8, i, false);
      setFn(i, 8, false);
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    setFn(8, i, false);
    setFn(i, 8, false);
  }
  // Dark module
  setFn(8, size - 8, true);

  // Version information (Versions 7+)
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i += 1) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  }
}

function drawFormatBits(
  size: number,
  mask: number,
  modules: boolean[][],
): void {
  // Error Correction Level L format indicator = 01 (binary)
  const data = (0b01 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;

  for (let i = 0; i <= 5; i += 1) {
    modules[i]![8] = ((bits >>> i) & 1) !== 0;
  }
  modules[7]![8] = ((bits >>> 6) & 1) !== 0;
  modules[8]![8] = ((bits >>> 7) & 1) !== 0;
  modules[8]![7] = ((bits >>> 8) & 1) !== 0;
  for (let i = 9; i < 15; i += 1) {
    modules[8]![14 - i] = ((bits >>> i) & 1) !== 0;
  }

  for (let i = 0; i < 8; i += 1) {
    modules[8]![size - 1 - i] = ((bits >>> i) & 1) !== 0;
  }
  for (let i = 8; i < 15; i += 1) {
    modules[size - 15 + i]![8] = ((bits >>> i) & 1) !== 0;
  }
  modules[size - 8]![8] = true;
}

function drawCodewords(
  codewords: Uint8Array,
  size: number,
  modules: boolean[][],
  isFunction: boolean[][],
): void {
  let bitIdx = 0;
  const totalBits = codewords.length * 8;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunction[y]![x]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1) !== 0;
            bitIdx += 1;
          }
          modules[y]![x] = dark;
        }
      }
    }
  }
}

function applyMask(
  mask: number,
  size: number,
  modules: boolean[][],
  isFunction: boolean[][],
): void {
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (isFunction[y]![x]) continue;
      let invert = false;
      switch (mask) {
        case 0:
          invert = (x + y) % 2 === 0;
          break;
        case 1:
          invert = y % 2 === 0;
          break;
        case 2:
          invert = x % 3 === 0;
          break;
        case 3:
          invert = (x + y) % 3 === 0;
          break;
        case 4:
          invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
          break;
        case 5:
          invert = ((x * y) % 2) + ((x * y) % 3) === 0;
          break;
        case 6:
          invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
          break;
        case 7:
          invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
          break;
      }
      if (invert) {
        modules[y]![x] = !modules[y]![x];
      }
    }
  }
}

function computePenalty(size: number, modules: boolean[][]): number {
  let penalty = 0;

  // Rule 1: Adjacent modules in row/column in same color (5+)
  for (let y = 0; y < size; y += 1) {
    let runColor = modules[y]![0]!;
    let runLen = 1;
    for (let x = 1; x < size; x += 1) {
      if (modules[y]![x] === runColor) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        runColor = modules[y]![x]!;
        runLen = 1;
      }
    }
  }
  for (let x = 0; x < size; x += 1) {
    let runColor = modules[0]![x]!;
    let runLen = 1;
    for (let y = 1; y < size; y += 1) {
      if (modules[y]![x] === runColor) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        runColor = modules[y]![x]!;
        runLen = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks of same color
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const c = modules[y]![x];
      if (
        c === modules[y]![x + 1] &&
        c === modules[y + 1]![x] &&
        c === modules[y + 1]![x + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 4: Dark module balance
  let darkCount = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (modules[y]![x]) darkCount += 1;
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

export function generateQrMatrix(text: string): QrMatrixResult {
  const bytes = new TextEncoder().encode(text);
  const spec = selectVersionSpec(bytes.length);
  const size = spec.version * 4 + 17;

  const data = buildDataCodewords(bytes, spec);
  const codewords = interleaveWithEcc(data, spec);

  const baseModules: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );

  drawFunctionPatterns(spec.version, size, baseModules, isFunction);
  drawCodewords(codewords, size, baseModules, isFunction);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules = baseModules;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseModules.map((row) => [...row]);
    applyMask(mask, size, candidate, isFunction);
    drawFormatBits(size, mask, candidate);
    const pen = computePenalty(size, candidate);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  // Ensure format bits match bestMask
  drawFormatBits(size, bestMask, bestModules);

  return {
    version: spec.version,
    size,
    modules: bestModules,
  };
}

export function qrMatrixToSvgPath(matrix: QrMatrixResult, quietZone: number = 4): {
  viewBoxSize: number;
  pathData: string;
} {
  const parts: string[] = [];
  for (let y = 0; y < matrix.size; y += 1) {
    const row = matrix.modules[y]!;
    let x = 0;
    while (x < matrix.size) {
      if (!row[x]) {
        x += 1;
        continue;
      }
      const startX = x;
      while (x < matrix.size && row[x]) {
        x += 1;
      }
      const runWidth = x - startX;
      parts.push(`M${startX + quietZone},${y + quietZone}h${runWidth}v1h-${runWidth}z`);
    }
  }
  return {
    viewBoxSize: matrix.size + quietZone * 2,
    pathData: parts.join(''),
  };
}
