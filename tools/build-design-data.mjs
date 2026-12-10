// 进化科研台 · 设计器的索引
//
// 写出插件里的舰装索引，并核对五件设计器的底板图都在、尺寸都对：
//   data/ship-index.json                 舰装索引：有哪些舰体、舰装、各自的规格，以及它们的名字（从 ship-model.mjs 与 data/ship-equipment.json 来）
//   assets/blueprints/<设计器>.webp      data/designers.json 里每件设计器的底板图（点位底板，一张 1254×1254 的不透明 WebP）
// 设计与组件的校验（design.mjs）要对着索引核；同步到创意工坊时随 design.mjs 一起拷过去：服务端拿它核对，网页拿它把舰船设计写成读得懂的样子。
// 改了舰装的数据就重跑；测试会核对索引没有过期、底板图没有缺。
//
//   node tools/build-design-data.mjs             重写索引
//   node tools/build-design-data.mjs --check     只核对：索引与现在该有的不一样、底板图缺了或尺寸不对时以非零退出

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { readImage } from '../design.mjs';
import { HULLS } from '../ship-model.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// 底板图的边长（像素）：与舰船设计器的线稿同一个尺寸。
export const BLUEPRINT_SIDE = 1254;

const data = name => join(ROOT, 'data', name);
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const sorted = value => (Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value);
const text = value => JSON.stringify(sorted(value)) + '\n';

// ---------- 舰装索引 ----------

function shipIndex() {
    const equipment = {};
    const names = {};
    for (const part of json(data('ship-equipment.json'))) {
        equipment[part.id] = Object.keys(part.specs ?? {}).sort();
        names[part.id] = part.name;
    }
    return {
        hulls: [...HULLS.keys()].sort(),
        hullNames: Object.fromEntries([...HULLS].map(([id, hull]) => [id, hull.name])),
        categories: ['power', 'weapon', 'armor', 'shield', 'device'],
        equipment,
        names,
    };
}

// ---------- 底板图 ----------

// 每件设计器的底板图：文件在、是 WebP、边长对。返回毛病清单（空数组表示都对）。
export function blueprintProblems(designers = json(data('designers.json'))) {
    const problems = [];
    for (const designer of designers.designers) {
        const image = designer.blueprint?.image;
        if (!image) continue;
        const path = join(ROOT, 'assets', 'blueprints', `${image}.webp`);
        const where = `${designer.name}设计器的底板图 assets/blueprints/${image}.webp`;
        if (!existsSync(path)) {
            problems.push(`${where} 不存在`);
            continue;
        }
        const read = readImage(new Uint8Array(readFileSync(path)));
        if (!read) problems.push(`${where} 认不出是哪一种图`);
        else if (read.type !== 'image/webp') problems.push(`${where} 要是 WebP（现在是 ${read.type}）`);
        else if (read.width !== BLUEPRINT_SIDE || read.height !== BLUEPRINT_SIDE) problems.push(`${where} 的尺寸是 ${read.width}×${read.height}，要是 ${BLUEPRINT_SIDE}×${BLUEPRINT_SIDE}`);
    }
    return problems;
}

function main() {
    const args = new Set(process.argv.slice(2));
    const wanted = { 'ship-index.json': text(shipIndex()) };
    let stale = 0;
    for (const [name, body] of Object.entries(wanted)) {
        const path = data(name);
        const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
        if (current === body) {
            console.log(`没有变：data/${name}`);
            continue;
        }
        if (args.has('--check')) {
            stale++;
            console.log(`过期了：data/${name}（跑 node tools/build-design-data.mjs 重写）`);
            continue;
        }
        writeFileSync(path, body, 'utf8');
        console.log(`已写出：data/${name}（${Buffer.byteLength(body).toLocaleString('en-US')} 字节）`);
    }
    const pictures = blueprintProblems();
    for (const problem of pictures) console.log(`底板图不对：${problem}`);
    if (stale || pictures.length) process.exit(1);
}

// 直接跑这个文件时才写；被测试引进来时只拿 blueprintProblems。
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
