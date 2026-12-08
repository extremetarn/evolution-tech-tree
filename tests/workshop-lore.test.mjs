// 工坊条目与常驻注入的单元测试：node --test tests/*.test.mjs
//
// 启用的分支在知识书里该有哪些条目、正文长什么样（与树上的科技档案、详情档案同一个架子）；条目怎么按标记认回旧的那一条；
// 「当前科研」怎么写分支的节点。数据用插件自带的 data/，变量树用卡的那一份。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { branchState, checkBranch, contractOf } from '../branch.mjs';
import { indexCatalog, normalize, openDirective, settle, workshopRows } from '../engine.mjs';
import { RESIDENT_FLAG, clearResident, putResident, residentTexts, researchText } from '../resident.mjs';
import { WORKSHOP_FLAG, clearWorkshop, putWorkshop, workshopEntries, workshopEntry } from '../workshop-lore.mjs';

const data = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const card = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
const catalog = data('catalog.json');
const contract = contractOf(catalog, data('tech-tree.json'));
assert.deepEqual(contract, data('contract.json'), '插件自带的契约与此刻重新生成的应是同一份');
const index = indexCatalog(catalog);
const eraIn = (act, lane) => contract.eras.find(era => era.kind === 'main' && era.act === act && (era.scope ?? []).includes(lane)).id;

const ID = 'a1b2c3d4e5f6';
const WS = Object.fromEntries(['school', 'kiln', 'kiln2', 'fin', 'gene'].map(id => [id, `ws-${ID}-${id}`]));
const pkg = {
    format: 'jinhua-branch', schema: 1,
    meta: { name: '试用分支', summary: '一句话简介。', author: '某作者' },
    lore: [{ keys: ['潮汐历', '望汐'], text: '以两次满潮之间为一日。' }],
    nodes: [
        { id: 'school', name: '试用学派', type: 'thought', subtype: '制度', era: 'settled', lane: 'CIVIC', cost: 500, requires: [], effects: { 科研: '大' }, summary: '坐而论道。' },
        { id: 'kiln', name: '试用窑', type: 'tech', era: 'settled', lane: 'TECH', cost: 300, requires: [], effects: { 生产力: '小' }, summary: '烧得更匀。', aliases: ['试验窑'], unlock: [{ name: '黄釉', aliases: ['釉料'], text: '铁做呈色剂的低温釉。' }] },
        { id: 'kiln2', name: '第二座窑', type: 'tech', era: 'settled', lane: 'TECH', cost: 6000, requires: [['kiln'], ['tech_pottery']], effects: { 科研: '大' }, summary: '烧得更多。', entry: '作者写的正文。\n第二段。' },
        { id: 'fin', name: '试用鳍', type: 'part', era: eraIn('germination', 'BLOOD'), lane: 'BLOOD', cost: 30, requires: [['bio_cell']], effects: { 速度: '小' }, summary: '游起来更省力。', aliases: ['试鳍'] },
        { id: 'gene', name: '试用光合皮', type: 'part', era: eraIn('stars', 'SPECIES'), lane: 'SPECIES', cost: 400, requires: [], effects: { 生命: '大' }, summary: '晒晒太阳就不饿。', unlock: [{ name: '光合膜', text: '皮下的一层膜，见了光就合成糖。' }] },
    ],
};
const checked = checkBranch(pkg, contract);
assert.deepEqual(checked.problems, []);

// 在某个时代落笔，再带上这支分支。
const seed = () => card('初始变量.json');
const openAt = (era, sample = card('开局样例.json')) => settle(index, seed(), { directives: openDirective(sample) }).state;
const withBranch = state => {
    const tree = structuredClone(state);
    tree.科研.$工坊 = { [ID]: branchState(ID, 3, checked) };
    return tree;
};
const plain = openAt('settled');
const tree = withBranch(plain);
const g = indexCatalog(catalog, workshopRows(tree));
// 带着分支结算过一回的变量树：可立项等派生字段里已经有了工坊的节点。
const live = settle(g, tree).state;
const RESEARCH = '获取方式：研究，立项后每轮累计进度';
const BUY = '获取方式：购买，花进化点长出，即时生效';
const idKey = id => `/(?<![A-Za-z0-9_])${id}(?![A-Za-z0-9_])/i`;
const byFlag = (entries, flag) => entries.find(entry => entry[WORKSHOP_FLAG] === flag);

test('条目：每个节点一条科技档案，每样东西一条详情档案，分支自带的也照详情档案写', () => {
    const entries = workshopEntries(g, normalize(tree));
    assert.deepEqual(entries.map(entry => entry[WORKSHOP_FLAG]).sort(), [
        `档案·${WS.fin}`, `档案·${WS.gene}`, `档案·${WS.kiln}`, `档案·${WS.kiln2}`, `档案·${WS.school}`, `详情·${WS.gene}·0`, `详情·${WS.kiln}·0`, `自带·${ID}·0`,
    ].sort());
    // 叙事眼里没有「工坊」这两个字：条目的正文、备注与树上的是同一副架子。
    assert.ok(entries.every(entry => !entry.content.includes('工坊') && !entry.comment.includes('工坊')));
    // 节点档案：同科技档案的架子（释义、时代与泳道、前置、基准花费、获取方式、效果、解锁、后继），写到名字、别名或编号时带进来。
    const kiln = byFlag(entries, `档案·${WS.kiln}`);
    assert.equal(kiln.comment, '科技档案 · 科技 · 试用窑');
    assert.deepEqual(kiln.keys, [idKey(WS.kiln), '试用窑', '试验窑']);
    assert.deepEqual([kiln.order, kiln.scan], [100, 1]);
    assert.equal(kiln.content, [
        '<tech_archive>',
        `【科技档案 试用窑｜${WS.kiln}】`,
        '释义：烧得更匀。',
        '科技 · 定居。',
        '没有前置节点，另核对阶位门或获取方式。',
        '基准花费 300。',
        RESEARCH,
        '效果：生产力+5%',
        '解锁：黄釉',
        `后继：第二座窑〔${WS.kiln2}〕。任选关系以后继节点的前置式为准。`,
        '</tech_archive>',
    ].join('\n'));
    // 作者写了档案正文的：正文就是他写的那一段。
    assert.equal(byFlag(entries, `档案·${WS.kiln2}`).content,
        `<tech_archive>\n【科技档案 第二座窑｜${WS.kiln2}】\n作者写的正文。\n第二段。\n</tech_archive>`);
    // 外层的那对标签按泳道来，与树上同一条泳道的节点同一对。
    const school = byFlag(entries, `档案·${WS.school}`);
    assert.deepEqual([school.comment, school.content.split('\n')[0]], ['科技档案 · 市政 · 试用学派', '<civic_archive>']);
    assert.deepEqual(school.content.split('\n').slice(2, -1), ['释义：坐而论道。', '市政·制度 · 定居。', '没有前置节点，另核对阶位门或获取方式。', '基准花费 500。', RESEARCH, '效果：科研+10%']);
    // 部件：进化点、购买，前置写着树上那一件的名字。
    const fin = byFlag(entries, `档案·${WS.fin}`);
    assert.deepEqual(fin.keys, [idKey(WS.fin), '试用鳍', '试鳍']);
    assert.deepEqual([fin.content.split('\n')[0], ...fin.content.split('\n').slice(2, -1)], ['<bloodline_archive>', '释义：游起来更省力。', '血统线 · 原生质。', '前置：单细胞。', '基准花费 30。', BUY, '效果：速度+1']);
    const gene = byFlag(entries, `档案·${WS.gene}`);
    assert.deepEqual(gene.content.split('\n').slice(2, -1), ['释义：晒晒太阳就不饿。', '种族 · 启航。', '没有前置节点，另核对阶位门或获取方式。', '基准花费 400。', BUY, '效果：生命+2', '解锁：光合膜']);
    // 详解：同详情档案的架子，幕与时代跟着节点走；别名另起一行。
    const glaze = byFlag(entries, `详情·${WS.kiln}·0`);
    assert.deepEqual([glaze.comment, glaze.keys, glaze.order, glaze.scan], ['详情档案 · 黄釉', ['黄釉', '釉料'], 5, 2]);
    assert.equal(glaze.content, `<detail>\n【详情档案 黄釉】\n文明 · 定居。\n铁做呈色剂的低温釉。\n解锁自｜试用窑〔${WS.kiln}〕。\n别名｜釉料。\n</detail>`);
    assert.equal(byFlag(entries, `详情·${WS.gene}·0`).content, `<detail>\n【详情档案 光合膜】\n星海 · 启航。\n皮下的一层膜，见了光就合成糖。\n解锁自｜试用光合皮〔${WS.gene}〕。\n</detail>`);
    // 分支自带的条目：照详情档案写，写到作者指定的词时带进来。
    const own = byFlag(entries, `自带·${ID}·0`);
    assert.deepEqual([own.comment, own.keys, own.order, own.scan, own.content],
        ['详情档案 · 潮汐历', ['潮汐历', '望汐'], 5, 2, '<detail>\n【详情档案 潮汐历】\n以两次满潮之间为一日。\n</detail>']);
    // 没有启用分支，就没有条目。
    assert.deepEqual(workshopEntries(index, normalize(plain)), []);
    assert.deepEqual(workshopEntries(index, normalize(seed())), []);
});

test('知识书：按标记认回旧条目，变了才改，停了就删，别人的不动', () => {
    const entries = workshopEntries(g, normalize(tree));
    const template = { uid: 0, key: [], keysecondary: [], comment: '', content: '', constant: false, order: 100, disable: false, position: 0 };
    const other = { uid: 0, key: ['别人的'], comment: '别人的条目', content: '原样' };
    const book = { entries: { 0: structuredClone(other) } };
    const uids = () => Object.keys(book.entries).map(Number).sort((a, b) => a - b);
    assert.equal(putWorkshop(book, template, entries), true);
    assert.equal(Object.keys(book.entries).length, entries.length + 1);
    // 每条都是绿灯：不常驻，写到触发的词才带进来，不参与递归。
    const made = Object.values(book.entries).find(entry => entry[WORKSHOP_FLAG] === `详情·${WS.kiln}·0`);
    assert.deepEqual([made.constant, made.scanDepth, made.order, made.preventRecursion, made.excludeRecursion, made.ignoreBudget, made.addMemo, made.disable],
        [false, 2, 5, true, true, false, true, false]);
    assert.deepEqual(uids(), Array.from({ length: entries.length + 1 }, (_, at) => at));
    assert.deepEqual(book.entries[0], other);
    // 原样再放一遍：什么都不动。
    assert.equal(putWorkshop(book, template, entries), false);
    // 正文与触发的词变了：只改那一条，编号不动。
    const kilnUid = Object.values(book.entries).find(entry => entry[WORKSHOP_FLAG] === `档案·${WS.kiln}`).uid;
    const changed = entries.map(entry => (entry[WORKSHOP_FLAG] === `档案·${WS.kiln}`
        ? { ...entry, comment: '改了名字', content: entry.content.replace('烧得更匀', '烧得更透'), keys: [...entry.keys, '新别名'] } : entry));
    assert.equal(putWorkshop(book, template, changed), true);
    assert.equal(book.entries[kilnUid][WORKSHOP_FLAG], `档案·${WS.kiln}`);
    assert.deepEqual([book.entries[kilnUid].comment, book.entries[kilnUid].key.at(-1), book.entries[kilnUid].content.includes('烧得更透')], ['改了名字', '新别名', true]);
    // 两次之间别人动过书：编号顺延，不占别人的。
    book.entries[500] = { uid: 500, key: ['又一条'], comment: '又一条', content: '原样' };
    const added = putWorkshop(book, template, [...changed, { [WORKSHOP_FLAG]: '自带·别的分支·0', comment: '详情档案 · 词', keys: ['词'], content: '正文', order: 5, scan: 2 }]);
    assert.equal(added, true);
    assert.equal(book.entries[entries.length + 1][WORKSHOP_FLAG], '自带·别的分支·0');
    // 这一回没有的条目删掉，别人的不动。
    const fewer = changed.filter(entry => !entry[WORKSHOP_FLAG].startsWith(`档案·${WS.fin}`));
    assert.equal(putWorkshop(book, template, fewer), true);
    assert.equal(Object.values(book.entries).some(entry => entry[WORKSHOP_FLAG] === `档案·${WS.fin}`), false);
    assert.equal(Object.values(book.entries).some(entry => entry[WORKSHOP_FLAG] === '自带·别的分支·0'), false);
    assert.deepEqual([book.entries[0], book.entries[500]], [other, book.entries[500]]);
    // 常驻条目与工坊条目各归各：互相不认、互相不删。
    putResident(book, template, { 当前科研: '甲' });
    const resident = Object.values(book.entries).find(entry => entry[RESIDENT_FLAG] === '当前科研');
    assert.equal(workshopEntry(resident), '');
    assert.equal(clearWorkshop(book), true);
    assert.equal(clearWorkshop(book), false);
    assert.deepEqual(uids(), [0, 500, resident.uid].sort((a, b) => a - b));
    assert.equal(clearResident(book), true);
    assert.deepEqual(uids(), [0, 500]);
    assert.deepEqual([book.entries[0], book.entries[500].comment], [other, '又一条']);
});

test('常驻：启用了分支的局也只有两项，分支的节点在「当前科研」里与树上的节点同一个写法', () => {
    // 没有启用分支、还没开局的局。
    assert.deepEqual(Object.keys(residentTexts(index, new Map(), plain)), ['当前科研', '种族与文化']);
    assert.deepEqual(residentTexts(index, new Map(), seed()), {});
    // 启用了分支：不另列，常驻还是那两项，正文里没有「工坊」。
    const ready = residentTexts(g, new Map(), live);
    assert.deepEqual(Object.keys(ready), ['当前科研', '种族与文化']);
    assert.ok(Object.values(ready).every(text => !text.includes('工坊')));
    // 当前科研里，分支节点的释义取自分支里写的那一句，与树上的节点同一行写法。
    assert.deepEqual(researchText(live, g, new Map()).split('\n').filter(line => line.startsWith('- 试用')), [
        `- 试用窑〔${WS.kiln}〕（科技）：烧得更匀。`,
        `- 试用学派〔${WS.school}〕（市政）：坐而论道。`,
    ]);
    // 学派在研：与树上的在研项目一样带着进度与释义。
    const later = normalize(live);
    later.科研.在研[WS.school] = { 名称: '试用学派', 类别: '市政', 花费: 500, 进度: 100 };
    assert.ok(researchText(later, g, new Map()).includes(`- 试用学派〔${WS.school}〕（市政）｜100 / 500｜坐而论道。`));
    // 支数多的分支：与树上的节点一起按花费排在可立项里，至多列十二件、其余只列名字。
    const many = { ...pkg, nodes: Array.from({ length: 34 }, (_, at) => ({
        id: 'n' + at, name: '重东西' + at, type: 'tech', era: 'settled', lane: 'TECH', cost: 3000 + at, effects: { 科研: '小' }, summary: '重',
    })) };
    const crowded = normalize(plain);
    crowded.科研.$工坊 = { [ID]: branchState(ID, 1, checkBranch(many, contract)) };
    const g3 = indexCatalog(catalog, workshopRows(crowded));
    const lines = researchText(settle(g3, crowded).state, g3, new Map()).split('\n');
    // 树上便宜的接缝三件排在前面，之后九件分支的；再往后只列名字。
    assert.deepEqual(lines.filter(line => line.startsWith('- ')).slice(0, 4).map(line => line.split('〔')[0]), ['- 用火', '- 石器', '- 语言', '- 重东西0']);
    assert.equal(lines.filter(line => line.startsWith('- 重东西')).length, 9);
    assert.ok(lines.some(line => line.startsWith('- 其余只列名字：') && line.includes('重东西33')), lines.join('\n'));
});
