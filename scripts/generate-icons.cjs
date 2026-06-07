const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const outputDir = path.join(__dirname, "..", "assets");
fs.mkdirSync(outputDir, { recursive: true });

const crcTable = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  crcTable[index] = value >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type);
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length, 0);
  typeBuffer.copy(result, 4);
  data.copy(result, 8);
  result.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 8 + data.length);
  return result;
}

function png(width, height, pixels) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    pixels.copy(raw, row + 1, y * width * 4, (y + 1) * width * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function render(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const set = (x, y, color) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const offset = (Math.floor(y) * size + Math.floor(x)) * 4;
    pixels[offset] = color[0];
    pixels[offset + 1] = color[1];
    pixels[offset + 2] = color[2];
    pixels[offset + 3] = color[3] ?? 255;
  };
  const scale = size / 256;
  const radius = 56 * scale;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.max(radius - x, 0, x - (size - radius - 1));
      const dy = Math.max(radius - y, 0, y - (size - radius - 1));
      if (dx * dx + dy * dy > radius * radius) continue;
      const t = (x + y) / (size * 2);
      set(x, y, [Math.round(65 + 38 * t), Math.round(124 - 25 * t), Math.round(246 - 8 * t), 255]);
    }
  }
  const drawLine = (x0, y0, x1, y1, width, color) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let step = 0; step <= steps; step += 1) {
      const x = x0 + ((x1 - x0) * step) / steps;
      const y = y0 + ((y1 - y0) * step) / steps;
      for (let oy = -width; oy <= width; oy += 1) {
        for (let ox = -width; ox <= width; ox += 1) {
          if (ox * ox + oy * oy <= width * width) set(x + ox, y + oy, color);
        }
      }
    }
  };
  const white = [245, 249, 255, 255];
  const s = scale;
  drawLine(52 * s, 83 * s, 82 * s, 180 * s, 8 * s, white);
  drawLine(82 * s, 180 * s, 122 * s, 111 * s, 8 * s, white);
  drawLine(122 * s, 111 * s, 161 * s, 180 * s, 8 * s, white);
  drawLine(161 * s, 180 * s, 191 * s, 83 * s, 8 * s, white);
  drawLine(190 * s, 49 * s, 190 * s, 77 * s, 5 * s, white);
  drawLine(176 * s, 63 * s, 204 * s, 63 * s, 5 * s, white);
  return png(size, size, pixels);
}

function bitmap(width, height, paint) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixels = Buffer.alloc(rowSize * height);
  const set = (x, y, color) => {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const offset = (height - 1 - y) * rowSize + x * 3;
    pixels[offset] = color[2];
    pixels[offset + 1] = color[1];
    pixels[offset + 2] = color[0];
  };
  const line = (x0, y0, x1, y1, thickness, color) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let step = 0; step <= steps; step += 1) {
      const x = x0 + ((x1 - x0) * step) / Math.max(steps, 1);
      const y = y0 + ((y1 - y0) * step) / Math.max(steps, 1);
      for (let oy = -thickness; oy <= thickness; oy += 1) {
        for (let ox = -thickness; ox <= thickness; ox += 1) {
          if (ox * ox + oy * oy <= thickness * thickness) set(x + ox, y + oy, color);
        }
      }
    }
  };
  paint({ set, line });
  const header = Buffer.alloc(54);
  header.write("BM", 0);
  header.writeUInt32LE(54 + pixels.length, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(width, 18);
  header.writeInt32LE(height, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  header.writeUInt32LE(pixels.length, 34);
  return Buffer.concat([header, pixels]);
}

function installerArtwork(width, height, compact = false) {
  return bitmap(width, height, ({ set, line }) => {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const glow = Math.max(0, 1 - Math.hypot(x - width * 0.62, y - height * 0.2) / (width * 1.1));
        set(x, y, [
          Math.round(8 + glow * 35),
          Math.round(20 + glow * 52),
          Math.round(37 + glow * 95),
        ]);
      }
    }
    const centerX = compact ? 34 : width / 2;
    const centerY = compact ? height / 2 : height * 0.39;
    const scale = compact ? 0.24 : 0.46;
    const white = [232, 241, 255];
    line(centerX - 55 * scale, centerY - 46 * scale, centerX - 27 * scale, centerY + 47 * scale, 5 * scale, white);
    line(centerX - 27 * scale, centerY + 47 * scale, centerX, centerY - 13 * scale, 5 * scale, white);
    line(centerX, centerY - 13 * scale, centerX + 28 * scale, centerY + 47 * scale, 5 * scale, white);
    line(centerX + 28 * scale, centerY + 47 * scale, centerX + 55 * scale, centerY - 46 * scale, 5 * scale, white);
    line(centerX + 52 * scale, centerY - 69 * scale, centerX + 52 * scale, centerY - 49 * scale, 3 * scale, white);
    line(centerX + 42 * scale, centerY - 59 * scale, centerX + 62 * scale, centerY - 59 * scale, 3 * scale, white);
    if (!compact) {
      const accent = [88, 143, 255];
      line(22, height * 0.72, width - 22, height * 0.72, 1, accent);
      line(38, height * 0.78, width - 38, height * 0.78, 1, [83, 95, 211]);
      for (let index = 0; index < 5; index += 1) {
        const x = 34 + index * 24;
        line(x, height * 0.72, x, height * 0.78, 1, accent);
      }
    }
  });
}

const tray = render(32);
const appIcon = render(256);
const appIcon512 = render(512);
fs.writeFileSync(path.join(outputDir, "wencore-tray.png"), tray);
fs.writeFileSync(path.join(outputDir, "wencore-icon.png"), appIcon);
fs.writeFileSync(path.join(outputDir, "wencore-icon-512.png"), appIcon512);
fs.writeFileSync(path.join(outputDir, "installer-sidebar.bmp"), installerArtwork(164, 314));
fs.writeFileSync(path.join(outputDir, "installer-header.bmp"), installerArtwork(150, 57, true));

const icnsChunk = Buffer.alloc(8);
icnsChunk.write("ic09", 0);
icnsChunk.writeUInt32BE(8 + appIcon512.length, 4);
const icnsHeader = Buffer.alloc(8);
icnsHeader.write("icns", 0);
icnsHeader.writeUInt32BE(16 + appIcon512.length, 4);
fs.writeFileSync(path.join(outputDir, "wencore-icon.icns"), Buffer.concat([icnsHeader, icnsChunk, appIcon512]));

const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(0, 0);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(1, 4);
icoHeader.writeUInt16LE(1, 10);
icoHeader.writeUInt16LE(32, 12);
icoHeader.writeUInt32LE(appIcon.length, 14);
icoHeader.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(outputDir, "wencore-icon.ico"), Buffer.concat([icoHeader, appIcon]));
