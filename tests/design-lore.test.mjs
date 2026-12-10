// 设计的条目的单元测试：node --test tests/*.test.mjs
//
// 编入这一局的奇观与巨构在知识书里该有哪些条目、正文长什么样；条目怎么按标记认回旧的那一条；与分支的条目、常驻项各归各。
// 数据用插件自带的 data/，变量树用卡的那一份。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { indexCatalog, normalize, openDirective, settle } from '../engine.mjs';
import { RESIDENT_FLAG, clearResident, putResident } from '../resident.mjs';
import { WORKSHOP_FLAG, clearWorkshop, putWorkshop, workshopEntry } from '../workshop-lore.mjs';
import { DESIGN_FLAG, designEntries, designEntry } from '../design-lore.mjs';

const data = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const card = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
const index = indexCatalog(data('catalog.json'));
const opened = settle(index, card('初始变量.json'), { directives: openDirective(card('开局样例.json')) }).state;

const PYRAMID = 'a1b2c3d4e5f6';
const SPHERE = 'b2c3d4e5f6a1';
// 开了局的变量树，编入几件设计。
const withDesigns = extra => {
    const tree = structuredClone(opened);
    tree.文明.$设计 = extra;
    return normalize(tree);
};
const full = withDesigns({
    [PYRAMID]: { 类: 'wonder', 名: '金字塔', 效: { 文化: 10, 生产力: 5 }, 文: '四面的斜面朝着正方位。\n主体：石砌巨殿' },
    [SPHERE]: { 类: 'megastructure', 名: '戴森球', 效: { 能量: 20 }, 文: '包住整颗恒星的球壳。' },
    c3d4e5f6a1b2: { 类: 'building', 名: '干栏飞檐', 文: '水边人家的一套做法。\n基座：吊脚高架' },
    d4e5f6a1b2c3: { 类: 'festival', 名: '长冬节', 文: '时日：冬至前后' },
});

test('条目：奇观与巨构每件一条，写到它的名字时带进来；建筑与节日不另立条目', () => {
    assert.deepEqual(designEntries(index, full), [
        {
            [DESIGN_FLAG]: `设计·${PYRAMID}`, comment: '奇观 · 金字塔', keys: ['金字塔'], order: 5, scan: 2,
            content: '<detail>\n【奇观｜金字塔】\n加成：文化+10%、生产力+5%。\n四面的斜面朝着正方位。\n主体：石砌巨殿\n</detail>',
        },
        {
            [DESIGN_FLAG]: `设计·${SPHERE}`, comment: '巨构 · 戴森球', keys: ['戴森球'], order: 5, scan: 2,
            content: '<detail>\n【巨构｜戴森球】\n加成：能量+20%。\n包住整颗恒星的球壳。\n</detail>',
        },
    ]);
    // 没有编入、读不出时代、不成样子的：都没有条目。
    assert.deepEqual(designEntries(index, withDesigns({})), []);
    assert.deepEqual(designEntries(index, null), []);
    assert.deepEqual(designEntries(index, {}), []);
    assert.deepEqual(designEntries(index, withDesigns({ x: { 类: 'wonder' } })), []);
    assert.deepEqual(designEntries(index, withDesigns({ [PYRAMID]: { 类: 'palace', 名: '宫殿' } })), []);
    assert.equal(designEntry({ [WORKSHOP_FLAG]: '档案·x' }), '');
    assert.equal(designEntry(null), '');
});

test('知识书：按标记认回旧条目，变了才改，撤了就删；与分支的条目、常驻项各归各', () => {
    const entries = designEntries(index, full);
    const template = { uid: 0, key: [], keysecondary: [], comment: '', content: '', constant: false, order: 100, disable: false, position: 0 };
    const other = { uid: 0, key: ['别人的'], comment: '别人的条目', content: '原样' };
    const book = { entries: { 0: structuredClone(other) } };
    const uids = () => Object.values(book.entries).map(entry => entry.uid).sort((a, b) => a - b);
    const mine = flag => Object.values(book.entries).filter(entry => designEntry(entry) === flag);
    assert.equal(putWorkshop(book, template, entries, DESIGN_FLAG), true);
    assert.deepEqual(uids(), [0, 1, 2]);
    // 每条都是绿灯：不常驻，写到它的名字才带进来，不参与递归。
    const pyramid = mine(`设计·${PYRAMID}`)[0];
    assert.deepEqual([pyramid.constant, pyramid.scanDepth, pyramid.order, pyramid.preventRecursion, pyramid.excludeRecursion, pyramid.ignoreBudget, pyramid.addMemo, pyramid.disable],
        [false, 2, 5, true, true, false, true, false]);
    // 原样再放一遍：什么都不动。
    assert.equal(putWorkshop(book, template, entries, DESIGN_FLAG), false);
    // 同一件改了加成与描述：只改那一条，编号不动；另一件撤了，条目删掉。
    const uid = pyramid.uid;
    const fewer = designEntries(index, withDesigns({ [PYRAMID]: { 类: 'wonder', 名: '金字塔', 效: { 文化: 20 }, 文: '改过的。' } }));
    assert.equal(putWorkshop(book, template, fewer, DESIGN_FLAG), true);
    assert.deepEqual([uids(), mine(`设计·${PYRAMID}`).length, book.entries[uid].content],
        [[0, uid], 1, '<detail>\n【奇观｜金字塔】\n加成：文化+20%。\n改过的。\n</detail>']);
    assert.equal(book.entries[0].content, '原样');

    // 三种条目放在同一本书里：互相不认、互相不删。
    putResident(book, template, { 当前科研: '甲', 奇观与巨构: '乙' });
    putWorkshop(book, template, [{ [WORKSHOP_FLAG]: '档案·x', comment: '科技档案 · 科技 · 某物', keys: ['某物'], content: '正文', order: 100, scan: 1 }]);
    const all = Object.values(book.entries);
    const resident = all.filter(entry => entry[RESIDENT_FLAG]);
    const branch = all.filter(entry => entry[WORKSHOP_FLAG]);
    assert.deepEqual([resident.length, branch.length, all.length], [2, 1, 5]);
    assert.ok(resident.every(entry => designEntry(entry) === '' && workshopEntry(entry) === ''));
    assert.ok(branch.every(entry => designEntry(entry) === ''));
    assert.ok(mine(`设计·${PYRAMID}`).every(entry => workshopEntry(entry) === '' && !entry[RESIDENT_FLAG]));
    const live = flag => Object.values(book.entries).filter(entry => entry[flag]).length;
    // 分支的那一段默认还是认分支的标记：只摘分支的，设计与常驻的不动。
    assert.equal(clearWorkshop(book), true);
    assert.deepEqual([live(WORKSHOP_FLAG), live(DESIGN_FLAG), live(RESIDENT_FLAG)], [0, 1, 2]);
    // 摘设计的：只摘设计的。
    assert.equal(clearWorkshop(book, DESIGN_FLAG), true);
    assert.equal(clearWorkshop(book, DESIGN_FLAG), false);
    assert.deepEqual([live(DESIGN_FLAG), live(RESIDENT_FLAG)], [0, 2]);
    assert.equal(clearResident(book), true);
    assert.deepEqual(uids(), [0]);
    assert.deepEqual(book.entries[0], other);
});
