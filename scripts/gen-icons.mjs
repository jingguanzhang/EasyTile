#!/usr/bin/env node
/**
 * 生成 EasyTile Android 应用图标 / 启动图 / Web 图标
 * =========================================================================
 * 为什么不用 ImageMagick / sharp：
 *   - CI 环境（ubuntu-latest）默认 ImageMagick 不带 librsvg，无法把 SVG 转成 PNG；
 *   - 引入 sharp / canvas 会带来数百 MB 的二进制依赖。
 * 因此这里用纯 Node（仅内置 zlib）实现：
 *   1. 一个极简的抗锯齿光栅器（超采样 + 圆角矩形 + 线段距离场）；
 *   2. 一个 PNG 编码器（RGBA8 + zlib deflate）。
 * 输出：
 *   - android/app/src/main/res/mipmap-XXX/ic_launcher.png（含圆形版本）
 *   - android/app/src/main/res/mipmap-XXX/ic_launcher_foreground.png（自适应图标前景）
 *   - android/app/src/main/res/drawable-XXX/splash.png（启动图，替换 Capacitor 默认图）
 *   - assets/images/app-icon.svg / app.png（Web 端 favicon 与欢迎页）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const WEB_IMG = path.join(ROOT, 'assets', 'images');
const ICON_SRC = path.join(ROOT, 'mobile-config', 'icons');

const BRAND_TOP = [0x3d, 0x6e, 0xe6];
const BRAND_BOTTOM = [0x24, 0x49, 0xa8];
const TILE_WHITE = [0xff, 0xff, 0xff];
const TILE_SOFT = [0xee, 0xf3, 0xfd];
const TILE_ACCENT = [0xc8, 0xd6, 0xf6];
const BG_LIGHT = [0xf3, 0xf4, 0xf7];

const log = (...a) => console.log('[gen-icons]', ...a);

/* ------------------------------ 基础工具 ------------------------------ */

/** 线性插值 */
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

/** 圆角矩形内部判定（signed distance 的近似：返回覆盖程度 0..1，超采样后仍平滑） */
function insideRoundRect(x, y, rx, ry, w, h, r) {
    // 以矩形左上角为原点
    const dx = x - rx;
    const dy = y - ry;
    if (dx < 0 || dy < 0 || dx > w || dy > h) return false;
    const cx = Math.max(r, Math.min(w - r, dx));
    const cy = Math.max(r, Math.min(h - r, dy));
    const ddx = dx - cx;
    const ddy = dy - cy;
    if (ddx === 0 && ddy === 0) return true;
    return (ddx * ddx + ddy * ddy) <= r * r;
}

function insideCircle(x, y, cx, cy, r) {
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= r * r;
}

/** 点到线段的距离 */
function distToSegment(px, py, x1, y1, x2, y2) {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const wx = px - x1;
    const wy = py - y1;
    const len2 = vx * vx + vy * vy;
    let t = len2 === 0 ? 0 : (wx * vx + wy * vy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = x1 + t * vx;
    const cy = y1 + t * vy;
    return Math.hypot(px - cx, py - cy);
}

/* ------------------------------ 图标绘制 ------------------------------ */

/**
 * 绘制图标。
 * 采用“先算颜色、再算覆盖度”的顺序，避免在超采样循环中反复混合导致颜色失真。
 * @param {number} size 输出像素
 * @param {{mode?:'full'|'foreground', round?:boolean}} opts
 *   - full：蓝色渐变底板 + 四块瓷砖 + 勾选；
 *   - foreground：仅瓷砖与勾选（自适应图标前景层，透明背景）；
 *   - round：圆形裁剪（ic_launcher_round）
 */
function drawIcon(size, { mode = 'full', round = false } = {}) {
    const SS = 3;
    const n = SS * SS;
    const out = Buffer.alloc(size * size * 4);
    const s = size;

    // 瓷砖布局（与 Web 端 SVG 保持一致的视觉比例）
    const area = s * 0.62;
    const gap = s * 0.045;
    const tw = (area - gap) / 2;
    const ox = (s - area) / 2;
    const oy = (s - area) / 2;
    const rr = s * 0.045;

    const tiles = [
        { x: ox, y: oy, color: TILE_WHITE },
        { x: ox + tw + gap, y: oy, color: mix(TILE_WHITE, TILE_SOFT, 0.55) },
        { x: ox, y: oy + tw + gap, color: mix(TILE_WHITE, TILE_SOFT, 0.55) },
        { x: ox + tw + gap, y: oy + tw + gap, color: TILE_ACCENT }
    ];

    // 勾选几何
    const cx0 = ox + tw + gap + tw * 0.14;
    const cy0 = oy + tw + gap + tw * 0.58;
    const cx1 = ox + tw + gap + tw * 0.40;
    const cy1 = oy + tw + gap + tw * 0.82;
    const cx2 = ox + tw + gap + tw * 0.88;
    const cy2 = oy + tw + gap + tw * 0.20;
    const stroke = s * 0.034;

    for (let py = 0; py < size; py++) {
        for (let px = 0; px < size; px++) {
            let rSum = 0, gSum = 0, bSum = 0, aSum = 0;

            for (let sy = 0; sy < SS; sy++) {
                for (let sx = 0; sx < SS; sx++) {
                    const x = px + (sx + 0.5) / SS;
                    const y = py + (sy + 0.5) / SS;

                    let c = [0, 0, 0];
                    let a = 0;

                    // 1) 底板
                    const inBg = round
                        ? insideCircle(x, y, s / 2, s / 2, s / 2 - 0.5)
                        : insideRoundRect(x, y, 0, 0, s, s, s * 0.22);
                    if (mode === 'full' && inBg) {
                        c = mix(BRAND_TOP, BRAND_BOTTOM, Math.min(1, y / s));
                        a = 1;
                    }

                    // 2) 瓷砖（覆盖在底板上）
                    if (mode === 'foreground' || inBg) {
                        for (const t of tiles) {
                            if (insideRoundRect(x, y, t.x, t.y, tw, tw, rr)) {
                                c = t.color;
                                a = 1;
                                break;
                            }
                        }
                        // 3) 勾选
                        const d = Math.min(
                            distToSegment(x, y, cx0, cy0, cx1, cy1),
                            distToSegment(x, y, cx1, cy1, cx2, cy2)
                        );
                        if (d <= stroke) {
                            c = BRAND_BOTTOM;
                            a = 1;
                        }
                    }

                    rSum += c[0] * a;
                    gSum += c[1] * a;
                    bSum += c[2] * a;
                    aSum += a;
                }
            }

            const idx = (py * size + px) * 4;
            const alpha = aSum / n;
            if (alpha > 0.001) {
                out[idx] = Math.round(rSum / aSum);
                out[idx + 1] = Math.round(gSum / aSum);
                out[idx + 2] = Math.round(bSum / aSum);
                out[idx + 3] = Math.round(alpha * 255);
            }
        }
    }
    return out;
}

/** 启动图：浅色背景 + 居中图标 + 品牌名留白 */
function drawSplash(width, height) {
    const size = Math.min(width, height);
    const iconSize = Math.round(size * 0.26);
    const icon = drawIcon(iconSize, { mode: 'full' });
    const out = Buffer.alloc(width * height * 4);
    const ox = Math.round((width - iconSize) / 2);
    const oy = Math.round((height - iconSize) / 2) - Math.round(size * 0.03);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            out[i] = BG_LIGHT[0];
            out[i + 1] = BG_LIGHT[1];
            out[i + 2] = BG_LIGHT[2];
            out[i + 3] = 255;
        }
    }
    for (let y = 0; y < iconSize; y++) {
        for (let x = 0; x < iconSize; x++) {
            const src = (y * iconSize + x) * 4;
            const a = icon[src + 3] / 255;
            if (a <= 0) continue;
            const tx = ox + x;
            const ty = oy + y;
            if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
            const dst = (ty * width + tx) * 4;
            out[dst] = Math.round(lerp(out[dst], icon[src], a));
            out[dst + 1] = Math.round(lerp(out[dst + 1], icon[src + 1], a));
            out[dst + 2] = Math.round(lerp(out[dst + 2], icon[src + 2], a));
            out[dst + 3] = 255;
        }
    }
    return out;
}

/* ------------------------------ PNG 编码 ------------------------------ */

function crc32(buf) {
    let c;
    const table = crc32.table || (crc32.table = (() => {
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
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const body = Buffer.concat([typeBuf, data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
}

/** RGBA8 → PNG buffer */
function encodePng(rgba, width, height) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;   // bit depth
    ihdr[9] = 6;   // color type RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    // 每行前置过滤字节 0
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0;
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
    }
    const idat = zlib.deflateSync(raw, { level: 9 });
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', idat),
        chunk('IEND', Buffer.alloc(0))
    ]);
}

function writePng(file, rgba, w, h) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encodePng(rgba, w, h));
}

/* ------------------------------ SVG（Web 用） ------------------------------ */

const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3d6ee6"/><stop offset="1" stop-color="#2449a8"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="113" fill="url(#bg)"/>
  <rect x="97" y="97" width="146" height="146" rx="23" fill="#ffffff"/>
  <rect x="269" y="97" width="146" height="146" rx="23" fill="#eef3fd"/>
  <rect x="97" y="269" width="146" height="146" rx="23" fill="#eef3fd"/>
  <rect x="269" y="269" width="146" height="146" rx="23" fill="#c8d6f6"/>
  <path d="M303 352 L332 383 L388 296" fill="none" stroke="#2449a8" stroke-width="18"
        stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/* ------------------------------ 主流程 ------------------------------ */

function main() {
    fs.mkdirSync(ICON_SRC, { recursive: true });
    fs.writeFileSync(path.join(ICON_SRC, 'app-icon.svg'), iconSvg);
    fs.mkdirSync(WEB_IMG, { recursive: true });
    fs.writeFileSync(path.join(WEB_IMG, 'app-icon.svg'), iconSvg);

    // Web 端 192/512 PNG（可选，用于 PWA / 文档展示）
    writePng(path.join(WEB_IMG, 'app-icon-192.png'), drawIcon(192, { mode: 'full' }), 192, 192);

    if (!fs.existsSync(RES)) {
        log('未找到 android/ 工程，仅生成 Web 图标（先 npm run cap:sync 生成原生工程）');
        return;
    }

    const launcher = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
    const fg = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

    for (const [d, px] of Object.entries(launcher)) {
        const dir = path.join(RES, `mipmap-${d}`);
        writePng(path.join(dir, 'ic_launcher.png'), drawIcon(px, { mode: 'full' }), px, px);
        writePng(path.join(dir, 'ic_launcher_round.png'), drawIcon(px, { mode: 'full', round: true }), px, px);
        log(`图标 ${d} ${px}px`);
    }

    for (const [d, px] of Object.entries(fg)) {
        const dir = path.join(RES, `mipmap-${d}`);
        writePng(path.join(dir, 'ic_launcher_foreground.png'), drawIcon(px, { mode: 'foreground' }), px, px);
    }

    // 启动图：按 Capacitor 默认尺寸替换，横竖屏各一套
    const splashSizes = {
        'drawable-land-mdpi': [480, 320],
        'drawable-land-hdpi': [800, 480],
        'drawable-land-xhdpi': [1280, 720],
        'drawable-land-xxhdpi': [1600, 960],
        'drawable-land-xxxhdpi': [1920, 1280],
        'drawable-port-mdpi': [320, 480],
        'drawable-port-hdpi': [480, 800],
        'drawable-port-xhdpi': [720, 1280],
        'drawable-port-xxhdpi': [960, 1600],
        'drawable-port-xxxhdpi': [1280, 1920],
        'drawable': [480, 320]
    };
    for (const [dir, [w, h]] of Object.entries(splashSizes)) {
        writePng(path.join(RES, dir, 'splash.png'), drawSplash(w, h), w, h);
    }
    log('启动图已生成');

    // 同步生成 Web 端 app.png（favicon / 欢迎页 logo，替代原 LFS 占位文件）
    writePng(path.join(WEB_IMG, 'app.png'), drawIcon(256, { mode: 'full' }), 256, 256);
    writePng(path.join(ROOT, 'app.png'), drawIcon(256, { mode: 'full' }), 256, 256);
    log('完成');
}

main();
