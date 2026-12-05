#!/usr/bin/env node
/**
 * 还原被占位替换的 LFS 资源
 * =========================================================================
 * `npm run www` 会把缺失的 LFS 素材替换成占位图（保证构建不破图）。
 * 这些占位文件不应被提交。提交前执行本脚本，把改动过的素材还原为
 * 仓库中的 LFS 指针状态；之后用 `git lfs pull` 获取真实素材。
 *
 * 用法：
 *   node scripts/restore-placeholders.mjs        # 还原所有占位替换
 *   node scripts/restore-placeholders.mjs --list # 只列出，不改动
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = path.join(ROOT, '.easy-tile-placeholders.json');
const log = (...a) => console.log('[restore-placeholders]', ...a);

if (!fs.existsSync(MANIFEST)) {
    log('没有占位记录，无需还原');
    process.exit(0);
}

let entries = {};
try {
    entries = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
} catch (e) {
    log('占位记录解析失败：' + e.message);
    process.exit(0);
}

const names = Object.keys(entries);
if (!names.length) {
    log('占位记录为空');
    process.exit(0);
}

if (process.argv.includes('--list')) {
    names.forEach((n) => log('占位：' + n));
    process.exit(0);
}

const restore = [];
for (const rel of names) {
    // 只还原“已被替换成真实文件”的素材
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    restore.push(rel);
}

if (!restore.length) {
    log('没有需要还原的文件');
    process.exit(0);
}

try {
    execFileSync('git', ['checkout', '--', ...restore], { cwd: ROOT, stdio: 'inherit' });
    log(`已还原 ${restore.length} 个素材为仓库原始状态`);
    log('如需真实素材，请执行：git lfs pull');
} catch (e) {
    log('还原失败（可能这些文件尚未被 Git 跟踪）：' + e.message);
}

// 清理记录
try { fs.unlinkSync(MANIFEST); } catch (e) { /* 忽略 */ }
