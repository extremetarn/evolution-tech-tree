// 创意工坊界面用得上的那几样的单元测试：node --test tests/*.test.mjs
//
// 界面本身要开着酒馆才看得到，这里测的是它排画用的纯函数（shop-model.mjs）、启用时跟这一局已启用的分支重不重名，
// 以及时代盘的模型认得出哪些是工坊挂上来的节点。数据用插件自带的 data/。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { branchState, checkBranch, contractOf } from '../branch.mjs';
import { indexCatalog, openDirective, settle, workshopRows } from '../engine.mjs';
import { eraBoard } from '../era.mjs';
import { describeBranch, effectLine, listQuery, settingsPatch, when, whereText } from '../shop-model.mjs';
import { DEFAULT_SERVER, admit, retract } from '../workshop.mjs';

const data = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const contract = contractOf(data('catalog.json'), data('tech-tree.json'));

// 一支合格的分支与它的编号；换一个名字就是另一支。
const FIRST = 'a1b2c3d4e5f6';
const SECOND = 'b2c3d4e5f607';
const pkgOf = (name = '试用窑', extra = {}) => ({
    format: 'jinhua-branch', schema: 1,
    meta: { name: '试用分支', summary: '一句话简介。', author: '某作者' },
    lore: [{ keys: ['潮汐历'], text: '以两次满潮之间为一日。' }],
    nodes: [
        { id: 'kiln', name, type: 'tech', era: 'settled', lane: 'TECH', cost: 300, requires: [], effects: { 生产力: '小' }, summary: '烧得更匀。',
            aliases: ['试验窑'], unlock: [{ name: '黄釉', aliases: ['铁釉'], text: '铁做呈色剂的低温釉。' }], ...extra },
        { id: 'kiln2', name: '第二座窑', type: 'tech', era: 'settled', lane: 'TECH', cost: 600, requires: [['kiln'], ['tech_pottery']], effects: { 生产力: '大', 人口增长: '小' }, summary: '烧得更多。' },
    ],
});
const enabled = (id, pkg) => branchState(id, 1, checkBranch(pkg, contract));

test('列表的条件：界面上选的写成接口的参数，不认识的回到默认', () => {
    assert.deepEqual(listQuery({ q: '  驿 ', kind: 'tech', sort: 'downloads', page: 2 }), { q: '驿', kind: 'tech', sort: 'downloads', page: 2 });
    assert.deepEqual(listQuery({ q: '', kind: '别的', sort: '别的', page: 0 }), { q: '', kind: '', sort: 'new', page: 1 });
    assert.deepEqual(listQuery({ page: '三' }), { q: '', kind: '', sort: 'new', page: 1 });
});

test('几处文字：长在哪一段、效果一行、日子', () => {
    assert.equal(whereText([['settled', 4], ['tribal', 1]], contract), '定居（4）、部落');
    assert.equal(whereText([['不认识的时代', 2]], contract), '不认识的时代（2）');
    assert.equal(whereText(undefined, contract), '');
    assert.equal(effectLine({ 生产力: 5, 稳定: 3 }, contract), '生产力 +5%、稳定 +3');
    assert.equal(effectLine({ 生产力: '大' }, contract), '生产力 +10%');
    assert.equal(effectLine({ 不在词表: 1 }, contract), '不在词表 +1');
    assert.equal(effectLine({ 不在词表: '小' }, contract), '不在词表 小');
    assert.equal(effectLine(null, contract), '');
    assert.equal(when(Date.UTC(2026, 11, 8)), '2026-12-08');
    assert.equal(when('不是时间'), '—');
});

test('一支分支排成画得出来的样子：时代与泳道写成名字，前置指得到，毛病照带', () => {
    const shown = describeBranch(pkgOf(), contract);
    assert.equal(shown.kind, 'tech');
    assert.equal(shown.where, '定居（2）');
    assert.deepEqual(shown.problems, []);
    const [kiln, kiln2] = shown.nodes;
    assert.equal(kiln.eraName, '定居');
    assert.equal(kiln.laneName, '科技');
    assert.equal(kiln.effectsText, '生产力 +5%');
    assert.deepEqual(kiln.aliases, ['试验窑']);
    assert.deepEqual(kiln.unlock, [{ name: '黄釉', aliases: ['铁釉'], text: '铁做呈色剂的低温釉。' }]);
    // 前置：分支里的一件、树上原有的一件，都写成名字。
    assert.deepEqual(kiln2.parents, [[{ id: 'kiln', local: true, name: '试用窑' }], [{ id: 'tech_pottery', local: false, name: '制陶术' }]]);
    assert.deepEqual(shown.lore, [{ keys: ['潮汐历'], text: '以两次满潮之间为一日。' }]);
    // 对不上这一版树的：样子照读（认不得的时代留空，界面上不写），毛病一条不少。
    const broken = describeBranch(pkgOf('试用窑', { era: '不认识的时代', cost: 0 }), contract);
    assert.equal(broken.nodes[0].era, '');
    assert.equal(broken.nodes[0].eraName, '');
    assert.equal(broken.where, '定居');
    assert.ok(broken.problems.length >= 2, broken.problems.join(' / '));
    assert.ok(broken.problems.some(line => line.includes('不是这棵树上的时代')));
});

test('设置：写得对的存得下，写得不对的说出缘由', () => {
    assert.deepEqual(settingsPatch({ server: ' https://example.com/workshop/ ', name: ' 某作者 ', key: 'a'.repeat(48) }),
        { server: 'https://example.com/workshop', name: '某作者', key: 'a'.repeat(48) });
    assert.deepEqual(settingsPatch({ server: DEFAULT_SERVER, name: 'x'.repeat(40), key: '' }), { server: DEFAULT_SERVER, name: 'x'.repeat(24), key: '' });
    assert.throws(() => settingsPatch({ server: '不是一个网址' }), /完整网址/);
    assert.throws(() => settingsPatch({ server: 'ftp://example.com' }), /只认 http 与 https/);
    assert.throws(() => settingsPatch({ server: DEFAULT_SERVER, key: '太短' }), /48 位/);
});

test('启用：跟这一局已经启用的分支重名的不能一起启用', () => {
    const current = { [FIRST]: enabled(FIRST, pkgOf()) };
    // 一点不重名的照常启用。
    const other = pkgOf('河阳窑');
    Object.assign(other.meta, { name: '另一支' });
    other.lore = [];
    other.nodes[0].aliases = [];
    other.nodes[0].unlock = [];
    other.nodes[1].name = '河阳第二窑';
    assert.deepEqual(admit(other, { id: SECOND, contract, current }).warnings, []);
    // 节点的名字重了。
    const clash = () => admit(pkgOf(), { id: SECOND, contract, current });
    assert.throws(clash, error => error.problems.some(line => line.includes('节点「试用窑」的「试用窑」') && line.includes('「试用分支」')));
    // 别名、解锁出来的东西、自带条目的触发词，各算一处。
    const alias = pkgOf('河阳窑');
    Object.assign(alias.meta, { name: '另一支' });
    alias.nodes[0].aliases = ['试验窑'];
    alias.nodes[0].unlock = [];
    alias.lore = [];
    alias.nodes[1].name = '河阳第二窑';
    assert.throws(() => admit(alias, { id: SECOND, contract, current }), error => error.problems.length === 1 && error.problems[0].includes('「试验窑」'));
    const thing = pkgOf('河阳窑');
    Object.assign(thing.meta, { name: '另一支' });
    thing.nodes[0].aliases = [];
    thing.nodes[0].unlock = [{ name: '铁釉', text: '换了一个说法的釉。' }];
    thing.lore = [];
    thing.nodes[1].name = '河阳第二窑';
    assert.throws(() => admit(thing, { id: SECOND, contract, current }), error => error.problems.length === 1 && error.problems[0].includes('「铁釉」'));
    const lore = pkgOf('河阳窑');
    Object.assign(lore.meta, { name: '另一支' });
    lore.nodes[0].aliases = [];
    lore.nodes[0].unlock = [];
    lore.nodes[1].name = '河阳第二窑';
    assert.throws(() => admit(lore, { id: SECOND, contract, current }), error => error.problems.length === 1 && error.problems[0].includes('自带的条目的「潮汐历」'));
    // 给同一支传新版本不算重名；停用之后再启用另一支也不算。
    assert.deepEqual(admit(pkgOf(), { id: FIRST, version: 2, contract, current }).warnings, ['这一局里已经有这一支，换成了第 2 版。']);
    assert.deepEqual(admit(pkgOf(), { id: SECOND, contract, current: retract(current, FIRST) }).warnings, []);
});

test('时代盘的模型：工坊挂上来的节点认得出是工坊的，树上原有的不是', () => {
    const catalog = data('catalog.json');
    const base = indexCatalog(catalog);
    const card = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
    let state = settle(base, card('初始变量.json'), { directives: openDirective(card('开局样例.json')) }).state;
    const plain = eraBoard(base, null, state);
    assert.ok(plain.nodes.length > 0 && plain.nodes.every(node => node.workshop === false));
    state = { ...structuredClone(state), 科研: { ...structuredClone(state.科研), $工坊: { [FIRST]: enabled(FIRST, pkgOf()) } } };
    const index = indexCatalog(catalog, workshopRows(state));
    const board = eraBoard(index, null, state);
    assert.deepEqual(board.nodes.filter(node => node.workshop).map(node => node.id), [`ws-${FIRST}-kiln`, `ws-${FIRST}-kiln2`]);
    assert.ok(board.nodes.filter(node => !node.workshop).every(node => !node.id.startsWith('ws-')));
    // 档案用的那几样都在索引的节点上。
    const node = index.byId.get(`ws-${FIRST}-kiln`);
    assert.equal(node.summary, '烧得更匀。');
    assert.deepEqual(node.aliases, ['试验窑']);
    assert.deepEqual(node.unlock, [{ name: '黄釉', aliases: ['铁釉'], text: '铁做呈色剂的低温釉。' }]);
    assert.equal(node.category, 'tech');
    assert.equal(node.entry, '');
    assert.equal(node.branch, FIRST);
});
