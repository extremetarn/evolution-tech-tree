// 设计器底座的单元测试：node --test tests/*.test.mjs
//
// 自建的部件库与设计库、编入这一局之前的核对、这一局的模块（没开局只动模块，开了局写下快照且只能再编入），种族的样貌。
// 语境取插件自带的真实数据（设计器定义、舰装索引、契约），与服务端核对上传用的是同一份。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as Engine from '../engine.mjs';
import { contractOf } from '../branch.mjs';
import { DESIGN_FORMAT, checkDesign, packageOfDesign } from '../design.mjs';
import { ID_PATTERN, Refused, admit, compiledOf, createDesigner, designerOf, drop, keep, linkRemote, masteredOf, newId, readComponents, readDesigns, recordOf, writeComponents, writeDesigns } from '../designer.mjs';

const read = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const catalog = read('catalog.json');
const context = { contract: contractOf(catalog, read('tech-tree.json')), designers: read('designers.json'), ships: read('ship-index.json') };
const index = Engine.indexCatalog(catalog);
const stored = pkg => packageOfDesign(checkDesign(pkg, context));

const BASE_SLOTS = { base: 'base_earth', frame: 'frame_timber', roof: 'roof_gable' };
const stilt = stored({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '干栏飞檐', summary: '一句话简介。', description: '水边人家的一套做法。', author: '某作者' },
    design: { designer: 'building', slots: BASE_SLOTS, colors: { wall: ['土黄'] }, text: { craft: '竹木为骨。' }, customs: [] },
});
const pyramid = stored({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '金字塔', summary: '一句话简介。', description: '四面的斜面朝着正方位。', author: '某作者' },
    design: { designer: 'wonder', subject: '金字塔', effects: [{ term: '文化', size: '中' }, { term: '生产力', size: '小' }], slots: { form: 'form_stone' } },
});
const sphere = stored({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '戴森球', summary: '一句话简介。', description: '包住整颗恒星的球壳。', author: '某作者' },
    design: { designer: 'megastructure', subject: '戴森球', effects: [{ term: '能量', size: '大' }] },
});
const fox = stored({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '苔原的狐耳', summary: '一句话简介。', author: '某作者' },
    design: { designer: 'species', slots: { ear: 'ear_fox' }, colors: { fur: ['雪白'] }, customs: [] },
});
const PYRAMID = 'a1b2c3d4e5f6';
const SPHERE = 'b2c3d4e5f6a1';

// 一个假的 MVU 接口与模块：快照存在 statData 里，写进去的补丁记在 writes 里。
// opened 为真是开了局的变量树（定居）；假是空白的种子。
function rig({ opened = false, stored: module = { designs: {}, look: {} } } = {}) {
    const blank = { 文明: { 时代: '', $设计: {} }, 种族: { 样貌: {} }, 科研: { $时代: '', $已掌握: [], $新枝: {} } };
    const statData = opened
        ? { 文明: { 时代: '定居', $设计: {} }, 种族: { 样貌: { 体格: '匀称' }, $已掌握: ['bio_ear_1'] }, 科研: { $时代: 'settled', $已掌握: ['tech_masonry'], $新枝: {} } }
        : blank;
    const writes = [];
    const kept = { designs: { ...module.designs }, look: { ...module.look } };
    let synced = 0;
    const link = {
        read: () => ({ data: { statData: undefined, stat_data: statData } }),
        write: async patch => {
            writes.push(patch);
            // 照 JSON Patch 的 add 写进快照：这一份替身只认整份替换与样貌的几格。
            for (const op of patch) {
                if (op.path === '/文明/$设计') statData.文明.$设计 = structuredClone(op.value);
                else if (op.path.startsWith('/种族/样貌/')) statData.种族.样貌[decodeURIComponent(op.path.split('/').pop())] = op.value;
            }
        },
    };
    const service = createDesigner({
        link, context,
        current: () => compiledOf(statData),
        sync: async () => { synced++; },
        chat: {
            stored: () => kept,
            keep: async (id, record) => { kept.designs[id] = structuredClone(record); },
            keepLook: async look => { kept.look = structuredClone(look); },
            drop: async id => { delete kept.designs[id]; },
        },
    });
    return { service, statData, writes, kept, synced: () => synced };
}

const refused = (promise, piece) => assert.rejects(promise, error => error instanceof Refused && error.message.includes(piece));
// 同步就抛的（核对那一段）。
const turnDown = (action, piece) => assert.throws(action, error => error instanceof Refused && error.message.includes(piece));

test('部件库与设计库：存、取、换、删；从工坊收进来的记着那边的编号', () => {
    const settings = {};
    assert.deepEqual([readComponents(settings), readDesigns(settings)], [[], []]);
    const id = newId(() => {});
    assert.match(id, ID_PATTERN);
    let list = keep([], id, stilt, { remote: { id: 'c3d4e5f6a1b2', server: 'https://example.invalid' } });
    assert.deepEqual([list.length, list[0].id, list[0].remote.server], [1, id, 'https://example.invalid']);
    // 同一件再存：换内容，不增件；排在最前。
    list = keep(list, 'd4e5f6a1b2c3', pyramid);
    list = keep(list, id, { ...stilt, meta: { ...stilt.meta, name: '改过的' } });
    assert.deepEqual(list.map(item => item.id), [id, 'd4e5f6a1b2c3']);
    writeDesigns(settings, list);
    writeComponents(settings, [{ id, saved: 1, pkg: {} }]);
    assert.deepEqual(readDesigns(settings).map(item => [item.id, item.pkg.meta.name, item.saved > 0]), [[id, '改过的', true], ['d4e5f6a1b2c3', '金字塔', true]]);
    assert.equal(readComponents(settings).length, 1);
    // 存不下的缘由。
    assert.throws(() => keep(list, 'e5f6a1b2c3d4', stilt, { most: 1 }), /至多存 1 件/);
    assert.throws(() => keep(list, id, { pad: 'x'.repeat(2400001) }), /单件作品超过/);
    assert.deepEqual(drop(list, id).map(item => item.id), ['d4e5f6a1b2c3']);
    assert.equal(linkRemote(list, id, { id: 'c3d4e5f6a1b2', server: 'https://example.invalid' })[0].remote.id, 'c3d4e5f6a1b2');
    // 读的时候丢掉不成样子的：编号不对、没有包、重号。
    assert.deepEqual(readDesigns({ jinhuaTechTree: { designs: [{ id: 'x', pkg: {} }, { pkg: {} }, list[0], list[0]] } }).length, 1);
    assert.equal(designerOf(context, 'wonder').name, '奇观');
});

test('写进变量树的那一份：类、名、加成与写进叙事的那一段；种族与舰船不进这一份', () => {
    assert.deepEqual(recordOf(checkDesign(pyramid, context)), {
        类: 'wonder', 名: '金字塔', 效: { 文化: 10, 生产力: 5 }, 文: '四面的斜面朝着正方位。\n主体：石砌巨殿',
    });
    assert.deepEqual(recordOf(checkDesign(stilt, context)), { 类: 'building', 名: '干栏飞檐', 文: '水边人家的一套做法。\n基座：素土台基；构架：榫卯木构；屋顶：坡顶；墙身：土黄；取材与做法：竹木为骨。' });
    assert.equal(recordOf(checkDesign(fox, context)), null);
    // 已掌握的节点：科研与种族两支，连长成的新枝。
    const statData = { 科研: { $已掌握: ['tech_masonry'], $新枝: { 枝1: { 阶段: '长成' }, 枝2: { 阶段: '在研' } } }, 种族: { $已掌握: ['bio_ear_1'] } };
    assert.deepEqual([...masteredOf(statData)].sort(), ['bio_ear_1', 'tech_masonry', '枝1']);
});

test('编入之前的核对：不合格的、门槛没过的、这一局件数到上限的都编不进；星海的词条在文明幕只提醒', async () => {
    const mastered = new Set(['tech_masonry']);
    assert.deepEqual(admit(stilt, { context, mastered }).warnings, []);
    assert.deepEqual(admit(pyramid, { context, mastered }).warnings, []);
    // 不合格：整体说明没写。
    turnDown(() => admit({ ...pyramid, meta: { ...pyramid.meta, description: '' } }, { context, mastered }), '这件设计不合格');
    // 门槛：金字塔要「砌砖」（主体的样子与题目都要它）。
    turnDown(() => admit(pyramid, { context, mastered: new Set() }), '「金字塔」还编不进这一局：「石砌巨殿」要「砌砖」；题目「金字塔」要「砌砖」。');
    // 件数：这一局的奇观至多 6 件。
    const full = Object.fromEntries(Array.from({ length: 6 }, (_, at) => [at.toString(16).padStart(12, '0'), { 类: 'wonder', 名: `奇观${at}` }]));
    turnDown(() => admit(pyramid, { context, mastered, current: full }), '这一局的奇观已到上限（6 件）');
    // 星海的词条在文明幕不起作用：提醒，不拦。
    const scope = Engine.bonusScope(index, { 科研: { $时代: 'settled', $来路: ['settled'] }, 文明: {} });
    assert.equal(scope, 'civil');
    const sky = new Set(['tech_masonry', 'dyson_sphere']);
    assert.deepEqual(admit(sphere, { context, mastered: sky, scope: 'civil' }).warnings, ['「能量」要到星海幕才起作用，这一局现在是文明幕。']);
    assert.deepEqual(admit(sphere, { context, mastered: sky, scope: 'stars' }).warnings, []);
    assert.equal(Engine.bonusScope(index, {}), '');
    assert.equal(Engine.bonusScope(index, { 科研: { $时代: 'interstellar', $来路: ['interstellar'] } }), 'stars');
    assert.equal(Engine.termLive(index, '文化', 'stars'), true);
    assert.equal(Engine.termLive(index, '能量', 'civil'), false);
    assert.equal(Engine.termLive(index, '稳定', 'civil'), false);
});

test('编入这一局：没开局只动模块；开了局写下快照、对齐知识书，之后只能再编入', async () => {
    const early = rig();
    const first = await early.service.adopt(pyramid, { id: PYRAMID, mastered: new Set(['tech_masonry']), scope: '' });
    assert.deepEqual([first.record.名, first.warnings, early.writes.length, early.kept.designs[PYRAMID].效], ['金字塔', [], 0, { 文化: 10, 生产力: 5 }]);
    await early.service.adopt(stilt, { id: 'c3d4e5f6a1b2', mastered: new Set(), scope: '' });
    assert.deepEqual(Object.keys(early.kept.designs), [PYRAMID, 'c3d4e5f6a1b2']);
    // 没开局取得下来。
    await early.service.remove(PYRAMID);
    assert.deepEqual(Object.keys(early.kept.designs), ['c3d4e5f6a1b2']);
    assert.equal(await early.service.merge(), false);

    const live = rig({ opened: true });
    const done = await live.service.adopt(pyramid, { id: PYRAMID, mastered: new Set(['tech_masonry']), scope: 'civil' });
    assert.deepEqual([done.warnings, live.writes, live.synced()], [[], [[{ op: 'add', path: '/文明/$设计', value: { [PYRAMID]: done.record } }]], 1]);
    assert.deepEqual(compiledOf(live.statData), { [PYRAMID]: done.record });
    // 快照里已经有了：再兜底不重写。
    assert.equal(await live.service.merge(), false);
    // 开了局取不下。
    await refused(live.service.remove(PYRAMID), '开了局只能再编入');
    // 删楼之后快照里没有了：模块里还在，兜底补着并进去。
    live.statData.文明.$设计 = {};
    assert.equal(await live.service.merge(), true);
    assert.equal(live.writes.length, 2);
});

test('编入这一局：写不进去不算失败，这一件已经在模块里', async () => {
    const live = rig({ opened: true });
    live.service = createDesigner({
        link: { read: () => ({ data: { stat_data: live.statData } }), write: async () => { throw new Error('最新一条消息上没有本卡的变量快照。'); } },
        context, current: () => compiledOf(live.statData), sync: async () => {},
        chat: { stored: () => live.kept, keep: async (id, record) => { live.kept.designs[id] = record; } },
    });
    const done = await live.service.adopt(stilt, { id: 'c3d4e5f6a1b2', mastered: new Set(), scope: 'civil' });
    assert.equal(done.warnings.length, 1);
    assert.match(done.warnings[0], /没有本卡的变量快照/);
    assert.ok(live.kept.designs['c3d4e5f6a1b2']);
    // 同一份不反复试；打开面板再来一回（retry）才再试。
    assert.equal(await live.service.merge(), false);
});

test('种族的设计：样貌记进模块，开了局当下就写进快照的几格；没写到的格不动', async () => {
    const early = rig();
    const first = await early.service.adopt(fox, { id: SPHERE, mastered: new Set(['bio_ear_1']), scope: '' });
    assert.deepEqual([first.look, early.writes.length], [{ 耳: '狐耳', 色域: '毛色雪白' }, 0]);
    await early.service.unlook();
    assert.deepEqual(early.kept.look, {});

    const live = rig({ opened: true });
    const done = await live.service.adopt(fox, { id: SPHERE, mastered: new Set(['bio_ear_1']), scope: 'civil' });
    assert.deepEqual([done.warnings, live.writes, live.statData.种族.样貌], [[], [
        [{ op: 'add', path: '/种族/样貌/' + encodeURIComponent('耳'), value: '狐耳' }, { op: 'add', path: '/种族/样貌/' + encodeURIComponent('色域'), value: '毛色雪白' }],
    ], { 体格: '匀称', 耳: '狐耳', 色域: '毛色雪白' }]);
    // 门槛没过（没买到兽耳）编不进。
    await refused(rig({ opened: true }).service.adopt(fox, { id: SPHERE, mastered: new Set(), scope: 'civil' }), '「苔原的狐耳」还编不进这一局');
    await refused(live.service.unlook(), '开了局的样貌收不回');
    // 没有编号的编不进。
    await refused(rig().service.adopt(stilt, { id: '不是编号', mastered: new Set(), scope: '' }), '没有编号');
});
