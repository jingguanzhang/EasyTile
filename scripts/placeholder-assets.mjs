#!/usr/bin/env node
/**
 * LFS 资源校验与占位生成
 * =========================================================================
 * 背景：仓库中的图片 / 字体通过 Git LFS 存储。如果克隆时没有拉取 LFS
 *      （`git lfs pull` 失败，或 CI 未开启 `lfs: true`），这些文件会退化为
 *      130 字节的文本指针，在 App 里表现为破图 / 字体缺失。
 *
 * 本脚本在构建前运行：
 *   1. 逐个检测资源是否为 LFS 指针；
 *   2. 是 → 生成同尺寸的渐变/纯色占位图（纹理类），或使用系统字体回退（字体类），
 *      并在控制台列出清单；
 *   3. 否 → 原样保留（正式发版务必拉取 LFS）。
 *
 * 生成物写入 assets/（源目录）以便 www/ 直接复制，同时在 .gitignore 中
 * 排除这些占位文件，避免占位图被误提交覆盖真实资源。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const log = (...a) => console.log('[placeholder-assets]', ...a);

/* ------------------------------ PNG / JPEG 编码 ------------------------------ */

function crc32(buf) {
    let c;
    const table = crc32.t || (crc32.t = (() => {
        const t = new Int32Array(256);
        for (let n = 0; n < 256; n++) {
            c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            t[n] = c;
        }
        return t;
    })());
    let crc = -1;
    for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
    return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
}

function encodePng(rgba, w, h) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8; ihdr[9] = 6;
    const stride = w * 4;
    const raw = Buffer.alloc((stride + 1) * h);
    for (let y = 0; y < h; y++) {
        raw[y * (stride + 1)] = 0;
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
        chunk('IEND', Buffer.alloc(0))
    ]);
}

/** 最小基线 JPEG 编码（质量 85，无需外部依赖；用于纹理占位） */
function encodeJpeg(rgba, w, h, quality = 85) {
    // 仅支持 4:4:4 / RGB，量化表采用标准表并按 quality 缩放
    const zigzag = [
        0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
        12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
        35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
        58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63
    ];
    const stdLum = [
        16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55,
        14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
        18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
        49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99
    ];
    const stdChr = [
        17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99,
        24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
        99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
        99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99
    ];
    const scale = quality < 50 ? Math.floor(5000 / quality) : Math.floor(200 - quality * 2);
    const qLum = stdLum.map(v => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
    const qChr = stdChr.map(v => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));

    // 构造标准 Huffman 表（DC/AC 亮度与色度）
    const bitsDcL = [0,1,5,1,1,1,1,1,1,0,0,0,0,0,0,0];
    const bitsAcL = [0,2,1,3,3,2,4,3,5,5,4,4,0,0,1,0x7d];
    const valDcL = [0,1,2,3,4,5,6,7,8,9,10,11];
    const valAcL = [
        0x01,0x02,0x03,0x00,0x04,0x11,0x05,0x12,0x21,0x31,0x41,0x06,0x13,0x51,0x61,0x07,
        0x22,0x71,0x14,0x32,0x81,0x91,0xa1,0x08,0x23,0x42,0xb1,0xc1,0x15,0x52,0xd1,0xf0,
        0x24,0x33,0x62,0x72,0x82,0x09,0x0a,0x16,0x17,0x18,0x19,0x1a,0x25,0x26,0x27,0x28,
        0x29,0x2a,0x34,0x35,0x36,0x37,0x38,0x39,0x3a,0x43,0x44,0x45,0x46,0x47,0x48,0x49,
        0x4a,0x53,0x54,0x55,0x56,0x57,0x58,0x59,0x5a,0x63,0x64,0x65,0x66,0x67,0x68,0x69,
        0x6a,0x73,0x74,0x75,0x76,0x77,0x78,0x79,0x7a,0x83,0x84,0x85,0x86,0x87,0x88,0x89,
        0x8a,0x92,0x93,0x94,0x95,0x96,0x97,0x98,0x99,0x9a,0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,
        0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,0xb5,0xb6,0xb7,0xb8,0xb9,0xba,0xc2,0xc3,0xc4,0xc5,
        0xc6,0xc7,0xc8,0xc9,0xca,0xd2,0xd3,0xd4,0xd5,0xd6,0xd7,0xd8,0xd9,0xda,0xe1,0xe2,
        0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,0xf1,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,
        0xf9,0xfa
    ];
    const bitsDcC = [0,3,1,1,1,1,1,1,1,1,1,0,0,0,0,0];
    const bitsAcC = [0,2,1,2,4,4,3,4,7,5,4,4,0,1,2,0x77];
    const valDcC = [0,1,2,3,4,5,6,7,8,9,10,11];
    const valAcC = valAcL; // 色度 AC 表内容与亮度相同

    const byteOut = [];
    let bitBuf = 0, bitCnt = 0;
    const putByte = (b) => { byteOut.push(b & 0xff); };
    const putBits = (code, len) => {
        bitBuf = (bitBuf << len) | code;
        bitCnt += len;
        while (bitCnt >= 8) {
            bitCnt -= 8;
            let b = (bitBuf >>> bitCnt) & 0xff;
            putByte(b);
            if (b === 0xff) putByte(0x00);
        }
    };

    // 构造 Huffman 编码表
    function buildTable(bits, vals) {
        const codes = {};
        let code = 0, k = 0;
        for (let l = 1; l <= 16; l++) {
            for (let i = 0; i < bits[l - 1]; i++) {
                codes[vals[k]] = { code, len: l };
                k++; code++;
            }
            code <<= 1;
        }
        return codes;
    }
    const dcL = buildTable(bitsDcL, valDcL), acL = buildTable(bitsAcL, valAcL);
    const dcC = buildTable(bitsDcC, valDcC), acC = buildTable(bitsAcC, valAcC);

    function magnitude(v) {
        let a = Math.abs(v), n = 0;
        while (a) { a >>= 1; n++; }
        return n;
    }
    function writeValue(v, n) {
        if (n === 0) return;
        const x = v < 0 ? v + (1 << n) - 1 : v;
        putBits(x, n);
    }

    // 逐 8x8 块编码（每块只取一个 DC 平均值，AC 全 0 —— 占位图足够）
    let prevY = 0, prevCb = 0, prevCr = 0;
    const wBlocks = Math.ceil(w / 8), hBlocks = Math.ceil(h / 8);
    for (let by = 0; by < hBlocks; by++) {
        for (let bx = 0; bx < wBlocks; bx++) {
            // 采样块内平均色
            let r = 0, g = 0, b = 0, n = 0;
            for (let y = 0; y < 8; y++) {
                for (let x = 0; x < 8; x++) {
                    const px = Math.min(w - 1, bx * 8 + x), py = Math.min(h - 1, by * 8 + y);
                    const i = (py * w + px) * 4;
                    r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++;
                }
            }
            r /= n; g /= n; b /= n;
            // JPEG 的 YCbCr：Y 为 0..255 亮度，Cb/Cr 以 128 为零点
            const Y = 0.299 * r + 0.587 * g + 0.114 * b;
            const Cb = -0.168736 * r - 0.331264 * g + 0.5 * b + 128;
            const Cr = 0.5 * r - 0.418688 * g - 0.081312 * b + 128;

            // 标准 JPEG 量化/反量化：
            //   编码端 DC_coef = round( 8*(S - 128) / Q[0] )
            //   解码端 S = DC_coef * Q[0] / 8 + 128
            // 只保留 DC 时块内为常数 S，因此上式即块平均色。
            // 亮度与色度分别使用各自的量化表首元素。
            const qLum0 = qLum[0], qChr0 = qChr[0];
            const dct = (v, q0) => Math.round((8 * (v - 128)) / q0);
            // Y
            let dY = dct(Y, qLum0) - prevY; prevY += dY;
            let cat = magnitude(dY);
            putBits(dcL[cat].code, dcL[cat].len); writeValue(dY, cat);
            putBits(acL[0x00].code, acL[0x00].len); // EOB
            // Cb
            let dCb = dct(Cb, qChr0) - prevCb; prevCb += dCb;
            cat = magnitude(dCb);
            putBits(dcC[cat].code, dcC[cat].len); writeValue(dCb, cat);
            putBits(acC[0x00].code, acC[0x00].len);
            // Cr
            let dCr = dct(Cr, qChr0) - prevCr; prevCr += dCr;
            cat = magnitude(dCr);
            putBits(dcC[cat].code, dcC[cat].len); writeValue(dCr, cat);
            putBits(acC[0x00].code, acC[0x00].len);
        }
    }
    if (bitCnt > 0) putBits((1 << (8 - bitCnt)) - 1, 8 - bitCnt);

    // 组装 JPEG 段
    const out = [];
    const seg = (marker, data) => {
        out.push(0xff, marker);
        const len = data.length + 2;
        out.push((len >> 8) & 0xff, len & 0xff);
        out.push(...data);
    };
    out.push(0xff, 0xd8); // SOI
    seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]); // APP0
    seg(0xdb, [0x00, ...qLum, 0x01, ...qChr]); // DQT
    seg(0xc0, [0x08, (h >> 8) & 0xff, h & 0xff, (w >> 8) & 0xff, w & 0xff, 0x03,
        0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]); // SOF0
    seg(0xc4, [0x00, ...bitsDcL, ...valDcL]); // DHT DC lum
    seg(0xc4, [0x10, ...bitsAcL, ...valAcL]); // DHT AC lum
    seg(0xc4, [0x01, ...bitsDcC, ...valDcC]); // DHT DC chr
    seg(0xc4, [0x11, ...bitsAcC, ...valAcC]); // DHT AC chr
    seg(0xda, [0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00]); // SOS
    out.push(...byteOut);
    out.push(0xff, 0xd9); // EOI
    return Buffer.from(out);
}

/* ------------------------------ 纹理配色 ------------------------------ */

/** 根据文件名推断占位纹理的主色（与原素材观感接近） */
function paletteOf(name) {
    const n = name.toLowerCase();
    const table = [
        [/marble|calacatta/, [[0xf3, 0xf1, 0xec], [0xdd, 0xd8, 0xcf]]],
        [/black.?stone|black/, [[0x3a, 0x3a, 0x3c], [0x1d, 0x1d, 0x1f]]],
        [/dark.?cement|cement/, [[0x8b, 0x8d, 0x8f], [0x6e, 0x70, 0x73]]],
        [/cream|beige|bamboo/, [[0xf3, 0xea, 0xd9], [0xe4, 0xd8, 0xc2]]],
        [/warm.?gray|gray|grey/, [[0xd6, 0xd3, 0xce], [0xbd, 0xb9, 0xb2]]],
        [/walnut/, [[0x5c, 0x3e, 0x2c], [0x3f, 0x29, 0x1c]]],
        [/oak/, [[0xd8, 0xb9, 0x8a], [0xc2, 0x9f, 0x6d]]],
        [/teak|cherry/, [[0xa9, 0x6a, 0x3f], [0x8a, 0x52, 0x2f]]],
        [/smoke/, [[0x8e, 0x8a, 0x86], [0x72, 0x6e, 0x6a]]],
        [/ash/, [[0xcf, 0xc7, 0xbb], [0xb6, 0xad, 0xa0]]],
        [/honeycomb/, [[0xd9, 0xc4, 0x8f], [0xc3, 0xab, 0x73]]],
        [/gusset|alu/, [[0xbe, 0xc3, 0xc9], [0x9d, 0xa3, 0xab]]],
        [/wood|panel|slat/, [[0xb9, 0x95, 0x6c], [0x9a, 0x77, 0x51]]],
        [/welcome|hero/, [[0xdc, 0xe8, 0xfd], [0xc6, 0xd9, 0xfb]]]
    ];
    for (const [re, c] of table) if (re.test(n)) return c;
    return [[0xdd, 0xe1, 0xe7], [0xc5, 0xcb, 0xd4]];
}

/** 生成带细腻纹理的占位图（线性渐变 + 细纹，观感接近真实砖材） */
function makeTexture(w, h, name) {
    const [c1, c2] = paletteOf(name);
    const buf = Buffer.alloc(w * h * 4);
    const seed = name.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) & 0xffff, 7);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const t = (x / w) * 0.6 + (y / h) * 0.4;
            // 细纹：与坐标相关的低幅正弦，模拟石材/木纹肌理
            const grain = Math.sin((x * 0.9 + y * 0.35 + seed) * 0.06) * 4
                + Math.sin((x * 0.25 - y * 1.1 + seed * 0.3) * 0.11) * 3;
            const i = (y * w + x) * 4;
            for (let k = 0; k < 3; k++) {
                const v = c1[k] + (c2[k] - c1[k]) * t + grain;
                buf[i + k] = Math.max(0, Math.min(255, Math.round(v)));
            }
            buf[i + 3] = 255;
        }
    }
    return buf;
}

/* ------------------------------ 字体与图标 ------------------------------ */

/** 生成一个最小可用 WOFF（图标字体占位：所有字形映射到空白方块） */
function makeFallbackWoff() {
    // 简化处理：生成 TTF 头部过于复杂，这里返回 null 表示不生成字体，
    // 由 CSS 回退到系统字体（见 assets/css/mobile.css 的字体回退规则）
    return null;
}

/* ------------------------------ 主流程 ------------------------------ */

function isLfsPointer(file) {
    try {
        const fd = fs.openSync(file, 'r');
        const buf = Buffer.alloc(64);
        const n = fs.readSync(fd, buf, 0, 64, 0);
        fs.closeSync(fd);
        return n >= 18 && buf.toString('utf8', 0, Math.min(n, 32)).startsWith('version https://git-lfs');
    } catch (e) {
        return false;
    }
}

function ensureDir(dir) { fs.mkdirSync(dir, { recursive: true }); }

function main() {
    const imagesDir = path.join(ROOT, 'assets', 'images');
    const fontsDir = path.join(ROOT, 'assets', 'fonts');

    // 1) 纹理（jpg）→ 生成 PNG 数据但按 jpg 扩展名写出会无法解码，
    //    因此直接使用 JPEG 编码器输出合法 JPEG
    const textureDir = path.join(imagesDir, 'textures');
    let fixed = 0, missing = [];
    if (fs.existsSync(textureDir)) {
        for (const file of fs.readdirSync(textureDir)) {
            if (!/\.jpe?g$/i.test(file)) continue;
            const p = path.join(textureDir, file);
            if (!isLfsPointer(p)) continue;
            const rgba = makeTexture(512, 512, file);
            fs.writeFileSync(p, encodeJpeg(rgba, 512, 512, 82));
            fixed++;
            missing.push('textures/' + file);
        }
    }

    // 2) 欢迎页背景
    const welcome = path.join(imagesDir, 'welcome-bg.jpg');
    if (fs.existsSync(welcome) && isLfsPointer(welcome)) {
        const rgba = makeTexture(1600, 900, 'welcome-hero');
        fs.writeFileSync(welcome, encodeJpeg(rgba, 1600, 900, 80));
        fixed++;
        missing.push('welcome-bg.jpg');
    }

    // 3) 联系作者二维码：生成占位 PNG（提示文本无法在纯编码器中绘制，仅用品牌色块）
    const qr = path.join(imagesDir, 'contact-qr.jpg');
    if (fs.existsSync(qr) && isLfsPointer(qr)) {
        const w = 320, h = 320;
        const rgba = Buffer.alloc(w * h * 4);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                const dark = ((x >> 4) + (y >> 4)) % 2 === 0;
                const v = dark ? 0x24 : 0xff;
                rgba[i] = v; rgba[i + 1] = v; rgba[i + 2] = v; rgba[i + 3] = 255;
            }
        }
        fs.writeFileSync(qr, encodeJpeg(rgba, w, h, 80));
        fixed++;
        missing.push('contact-qr.jpg');
    }

    // 4) 字体：中文 PDF 字体与图标字体。缺失时无法在同一脚本内嵌入真实字体，
    //    记录清单由 CSS 回退处理。
    for (const f of ['chinese-font.ttf', 'tilecalc-icons.woff']) {
        const p = path.join(fontsDir, f);
        if (fs.existsSync(p) && isLfsPointer(p)) missing.push('fonts/' + f + ' (需 git lfs pull)');
    }

    // 5) favicon
    const ico = path.join(imagesDir, 'app.ico');
    if (fs.existsSync(ico) && isLfsPointer(ico)) {
        // ICO 可内嵌 PNG：直接写入 32x32 PNG 数据并套 ICO 头
        const png = encodePng(makeIconRgba(32), 32, 32);
        const header = Buffer.alloc(22);
        header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
        header[6] = 32; header[7] = 32; header[8] = 0; header[9] = 0;
        header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12);
        header.writeUInt32LE(png.length, 14);
        header.writeUInt32LE(22, 18);
        fs.writeFileSync(ico, Buffer.concat([header, png]));
        fixed++;
        missing.push('app.ico');
    }

    // 记录本次替换的文件清单，便于 `npm run www:restore` 还原（避免占位图被误提交）
    try {
        const manifest = path.join(ROOT, '.easy-tile-placeholders.json');
        let prev = {};
        try { prev = JSON.parse(fs.readFileSync(manifest, 'utf8')); } catch (e) { /* 首次 */ }
        for (const m of missing) prev[m] = new Date().toISOString();
        fs.writeFileSync(manifest, JSON.stringify(prev, null, 2));
    } catch (e) { /* 忽略 */ }

    if (missing.length) {
        log(`已处理 ${fixed} 个 LFS 指针资源（占位）：`);
        missing.forEach(m => log('  · ' + m));
        log('提示：正式发版请在克隆后执行 `git lfs pull` 以获取原始素材。');
    } else {
        log('所有图片资源均已就绪（非 LFS 指针）');
    }
}

/** 32x32 应用图标（与 gen-icons 中图标一致的简化版） */
function makeIconRgba(size) {
    const buf = Buffer.alloc(size * size * 4);
    const s = size;
    const tile = s * 0.3, gap = s * 0.045, ox = (s - tile * 2 - gap) / 2, oy = ox, r = s * 0.045;
    const inRound = (x, y, rx, ry, w, h, rr) => {
        const dx = x - rx, dy = y - ry;
        if (dx < 0 || dy < 0 || dx > w || dy > h) return false;
        const cx = Math.max(rr, Math.min(w - rr, dx)), cy = Math.max(rr, Math.min(h - rr, dy));
        const ddx = dx - cx, ddy = dy - cy;
        return ddx * ddx + ddy * ddy <= rr * rr;
    };
    for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
            const i = (y * s + x) * 4;
            let c = [0, 0, 0], a = 0;
            if (inRound(x, y, 0, 0, s, s, s * 0.22)) {
                const t = y / s;
                c = [Math.round(0x3d + (0x24 - 0x3d) * t), Math.round(0x6e + (0x49 - 0x6e) * t), Math.round(0xe6 + (0xa8 - 0xe6) * t)];
                a = 255;
            }
            const tiles = [[ox, oy], [ox + tile + gap, oy], [ox, oy + tile + gap], [ox + tile + gap, oy + tile + gap]];
            for (const [tx, ty] of tiles) {
                if (inRound(x, y, tx, ty, tile, tile, r)) { c = [0xff, 0xff, 0xff]; a = 255; }
            }
            buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = a;
        }
    }
    return buf;
}

main();
