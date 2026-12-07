// 工坊分支并进规则引擎的单元测试：node --test tests/*.test.mjs
//
// 索引怎么收工坊的行、变量树里的工坊清单怎么规范化、插件写来的清单收不收、玩家话里的指令怎么增删分支、工坊节点照常立项研究、
// 停用之后清树、出路与开局基线不算它、新芽不往它上面挂。数据用插件自带的 data/，变量树用卡的那一份。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { branchState, checkBranch, contractOf } from '../branch.mjs';
import {
    applyWorkshop, diff, exitProgress, indexCatalog, nodeStates, normalize, openDirective, opening, parseDirectives, parseWorkshop, settle, workshopDirective,
    workshopOk, workshopOf, workshopRows,
} from '../engine.mjs';
import { eraBoard } from '../era.mjs';

const data = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const card = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
const catalog = data('catalog.json');
const contract = contractOf(catalog, data('tech-tree.json'));
const index = indexCatalog(catalog);
const eraIn = (act, lane) => contract.eras.find(era => era.kind === 'main' && era.act === act && (era.scope ?? []).includes(lane)).id;

const seed = () => card('初始变量.json');
const sample = () => card('开局样例.json');
const BEAST = ['bio_ear_1', 'bio_ear_2', 'bio_ear_3', 'bio_tail_1', 'bio_tail_2', 'bio_tail_3'];
const PHILOSOPHY = { name: '雪中不弃', text: '靠互相取暖活下来的民族，相信没有人该被丢在雪里', effect: '稳定' };
const CRAFT = { name: '火种罐', text: '封着火种的陶罐，搬一回家就把火带上' };
const choices = (extra = {}) => ({
    era: 'settled', mode: '文明意志', social: '部落联盟',
    race: { name: '茸耳族', origin: 'steppe', diet: '杂食', parts: BEAST, philosophy: PHILOSOPHY, craft: CRAFT },
    civ: { name: '河阳', home: '河湾', focus: '求真', record: ['三百年前从冰原南下'] },
    ...structuredClone(extra),
});
// 在某个时代落笔。
const openAt = (idx, era, extra = {}) => settle(idx, seed(), { directives: openDirective(choices({ era, ...extra })) }).state;
// 走一轮叙事。
function round(idx, state, declared = {}) {
    const input = structuredClone(state);
    Object.assign(input.科研.申报, structuredClone(declared));
    return settle(idx, input, { round: true });
}
const rejected = result => result.log.filter(line => line.level === 'reject').map(line => line.text);
const ready = state => state.科研.可立项.map(item => item.ID);

// 一支合格的分支：思想一件（市政）、科技两件（后一件以前一件与制陶术为前置）、部件一件（血统线），外加一条自带的条目。
const ID = 'a1b2c3d4e5f6';
const pkg = () => ({
    format: 'jinhua-branch', schema: 1,
    meta: { name: '试用分支', summary: '一句话简介。', author: '某作者' },
    lore: [{ keys: ['潮汐历'], text: '以两次满潮之间为一日。' }],
    nodes: [
        { id: 'school', name: '试用学派', type: 'thought', subtype: '学派', era: 'settled', lane: 'CIVIC', cost: 500, requires: [], effects: { 科研: '大' }, summary: '坐而论道。' },
        { id: 'kiln', name: '试用窑', type: 'tech', era: 'settled', lane: 'TECH', cost: 300, requires: [], effects: { 生产力: '小' }, summary: '烧得更匀。', aliases: ['试验窑'], unlock: [{ name: '黄釉', text: '铁做呈色剂的低温釉。' }] },
        { id: 'kiln2', name: '第二座窑', type: 'tech', era: 'settled', lane: 'TECH', cost: 600, requires: [['kiln'], ['tech_pottery']], effects: { 生产力: '大' }, summary: '烧得更多。' },
        { id: 'fin', name: '试用鳍', type: 'part', era: eraIn('germination', 'BLOOD'), lane: 'BLOOD', cost: 30, requires: [['bio_cell']], effects: { 速度: '小' }, summary: '游起来更省力。' },
    ],
});
const WS = Object.fromEntries(['school', 'kiln', 'kiln2', 'fin'].map(id => [id, `ws-${ID}-${id}`]));
const branch = () => branchState(ID, 3, checkBranch(pkg(), contract));
const overlay = () => ({ [ID]: branch() });
// 一份带着这支分支的变量树。
const withBranch = (state, branches = overlay()) => ({ ...structuredClone(state), 科研: { ...structuredClone(state.科研), $工坊: branches } });
// 带着这一份变量树里启用的分支建的索引。
const grafted = tree => indexCatalog(catalog, workshopRows(tree));

test('索引：工坊的行排在目录后面', () => {
    const tree = withBranch(openAt(index, 'settled'));
    const rows = workshopRows(tree);
    assert.equal(rows.length, 4);
    const g = indexCatalog(catalog, rows);
    assert.equal(g.nodes.length, 987 + 4);
    assert.equal(g.nodes.at(-1).id, WS.fin);
    const kiln = g.byId.get(WS.kiln);
    assert.equal(kiln.workshop, true);
    assert.equal(kiln.branch, ID);
    assert.equal(kiln.category, 'tech');
    assert.equal(kiln.summary, '烧得更匀。');
    assert.equal(kiln.entry, '');
    assert.deepEqual(kiln.aliases, ['试验窑']);
    assert.deepEqual(kiln.unlock, [{ name: '黄釉', aliases: [], text: '铁做呈色剂的低温釉。' }]);
    assert.deepEqual(kiln.effects, { 生产力: 5 });
    assert.equal(kiln.mode, 'research');
    assert.equal(kiln.laneName, '科技');
    assert.equal(kiln.meter, '科研产出');
    assert.equal(kiln.tier, null);
    assert.equal(kiln.cost, 300);
    // 目录那一包里同名的键各有各的意思，不因为工坊的行而变。
    assert.equal(kiln.boost, '');
    assert.equal(kiln.part, false);
    assert.equal(kiln.seed, false);
    assert.equal(g.byId.get(WS.school).subtype, '学派');
    assert.equal(g.byId.get(WS.school).laneName, '市政');
    assert.equal(g.byId.get(WS.fin).mode, 'buy');
    assert.deepEqual(g.byId.get(WS.kiln2).requires, [[WS.kiln], ['tech_pottery']]);
    assert.equal(g.byName.get('第二座窑').id, WS.kiln2);
    // 目录里的东西不因为一支分支变样：编号撞上目录的工坊行不收，不是行的东西不收。
    assert.equal(index.nodes.length, 987);
    assert.ok(index.nodes.every(node => !node.workshop));
    const stolen = rows[1].slice();
    stolen[0] = 'tech_pottery';
    const guarded = indexCatalog(catalog, [null, '不是一行', ['太短'], stolen, ...rows]);
    assert.equal(guarded.nodes.length, 987 + 4);
    assert.equal(guarded.byId.get('tech_pottery').workshop, undefined);
    assert.equal(guarded.byId.get('tech_pottery').summary, undefined);
    assert.equal(indexCatalog(catalog, '不是数组').nodes.length, 987);
    assert.deepEqual(workshopRows(undefined), []);
    assert.deepEqual(workshopRows({}), []);
    assert.deepEqual(workshopRows({ 科研: { $工坊: '不是清单' } }), []);
});

test('规范化：变量树里的工坊清单只留合格的', () => {
    assert.deepEqual(normalize(seed()).科研.$工坊, {});
    assert.deepEqual(normalize({}).科研.$工坊, {});
    assert.deepEqual(workshopOf(null), {});
    assert.deepEqual(workshopOf([branch()]), {});
    const good = branch();
    const OTHER = '0f0f0f0f0f0f';
    const messy = {
        [ID]: good,
        'not-an-id': good,
        ffff0000aaaa: { ...structuredClone(good), 名: '字'.repeat(25) },
        '000000000000': { ...structuredClone(good), 版本: 0 },
        [OTHER]: {
            名: '坏行', 版本: 2, 作者: '某作者', 类型: 'tech', 简介: 42, 说明: null, 条目: '不是数组',
            节点: [
                structuredClone(good.节点[1]),
                '不是一行',
                ['太短'],
                ['ws-' + OTHER + '-ok', '好的', 'settled', 'TECH', null, 100, [], { o: 'workshop', e: { 科研: 5, 坏: 'x' }, ws: { w: OTHER, k: 'tech', t: 42, a: ['别名一', 7], d: '不是数组' } }],
                ['ws-' + OTHER + '-bad', '坏的', 'settled', 'TECH', null, -5, [], { o: 'workshop' }],
                ['ws-' + OTHER + '-cost', '没有花费', 'settled', 'TECH', null, '三百', [], { o: 'workshop' }],
            ],
        },
    };
    const clean = workshopOf(messy);
    assert.deepEqual(Object.keys(clean), [ID, OTHER]);
    // 已经合格的那一支原样留着。
    assert.deepEqual(clean[ID], good);
    assert.deepEqual(clean[OTHER], {
        名: '坏行', 版本: 2, 作者: '某作者', 类型: 'tech', 简介: '', 说明: '', 条目: [],
        节点: [['ws-' + OTHER + '-ok', '好的', 'settled', 'TECH', null, 100, [], { o: 'workshop', e: { 科研: 5 }, ws: { w: OTHER, k: 'tech', b: '', a: ['别名一'], t: '', x: '', d: [] } }]],
    });
    assert.deepEqual(normalize({ 科研: { $工坊: messy } }).科研.$工坊, clean);
    // 分支自己带的几样：简介、说明、条目；条目缺了词或正文的不要。
    const lore = { ...structuredClone(good), 简介: '字'.repeat(300), 条目: [{ 键: ['甲甲'], 文: '正文。' }, { 键: [], 文: '没有词。' }, { 键: ['乙乙'], 文: '' }, '不是条目'] };
    assert.deepEqual(workshopOf({ [ID]: lore })[ID], { ...good, 简介: '字'.repeat(200), 条目: [{ 键: ['甲甲'], 文: '正文。' }] });
});

test('收不收：插件写来的清单规范化之后要一模一样', () => {
    assert.equal(workshopOk(overlay()), true);
    assert.equal(workshopOk({}), true);
    for (const bad of [null, undefined, [], 'x', branch(), '不是清单']) assert.equal(workshopOk(bad), false);
    // 键的先后不算毛病。
    assert.equal(workshopOk({ [ID]: Object.fromEntries(Object.entries(branch()).reverse()) }), true);
    // 多出来的键、超长的文字、别的分支的行、没有节点的分支：一律不收。
    assert.equal(workshopOk({ [ID]: { ...branch(), 多余: 1 } }), false);
    const longText = branch();
    longText.节点[0][7].ws.t = '字'.repeat(201);
    assert.equal(workshopOk({ [ID]: longText }), false);
    const foreign = branch();
    foreign.节点[0] = ['ws-0f0f0f0f0f0f-school', ...foreign.节点[0].slice(1)];
    assert.equal(workshopOk({ [ID]: foreign }), false);
    assert.equal(workshopOk({ [ID]: { ...branch(), 节点: [] } }), false);
    assert.equal(workshopOk({ [ID]: branch(), ffff0000aaaa: { ...branch(), 节点: [] } }), false);
    // 上限：启用的分支至多 12 支、节点合计至多 240、整份至多 40 万字。
    const heavy = Array.from({ length: 20 }, (_, n) => ({
        id: 'n' + n, name: '重东西' + n, type: 'tech', era: 'settled', lane: 'TECH', cost: 100, effects: { 科研: '小' }, summary: '重',
        entry: Array.from({ length: 4 }, () => '字'.repeat(200)).join('\n'),
        unlock: Array.from({ length: 8 }, (_, thing) => ({ name: `东西${n}_${thing}`, text: '字'.repeat(300) })),
    }));
    const dozen = Object.fromEntries(Array.from({ length: 12 }, (_, at) => {
        const id = at.toString(16).padStart(12, '0');
        return [id, branchState(id, 1, checkBranch({ ...pkg(), nodes: heavy }, contract))];
    }));
    assert.equal(workshopOk(dozen), false);
    const kept = Object.keys(workshopOf(dozen));
    assert.ok(kept.length >= 1 && kept.length < 12, String(kept.length));
    assert.deepEqual(workshopRows({ 科研: { $工坊: dozen } }).map(row => row[7].ws.w), Array.from({ length: kept.length * 20 }, (_, at) => kept[Math.floor(at / 20)]));
});

test('结算：科技与思想照常立项、研究、完成', () => {
    const plain = settle(index, seed(), { directives: openDirective(sample()) }).state;
    const g = grafted(withBranch(plain));
    const tree = withBranch(plain);
    const first = settle(g, tree);
    assert.deepEqual(rejected(first), []);
    assert.equal(ready(plain).some(id => id.startsWith('ws-')), false);
    // 进了可立项，按花费排在原来的次序里；前一件没掌握的进不来。
    assert.deepEqual(ready(first.state), ['seam_fire', 'seam_stone_tools', 'seam_language', WS.kiln, WS.school]);
    assert.deepEqual(first.state.科研.可立项.find(item => item.ID === WS.school), { ID: WS.school, 名称: '试用学派', 类别: '市政' });
    assert.deepEqual(first.state.科研.可立项.find(item => item.ID === WS.kiln), { ID: WS.kiln, 名称: '试用窑', 类别: '科技' });

    const founded = round(g, first.state, { 立项: [WS.kiln, WS.school] });
    assert.deepEqual(Object.keys(founded.state.科研.在研), [WS.kiln, WS.school]);
    assert.deepEqual(founded.state.科研.在研[WS.school], { 名称: '试用学派', 类别: '市政', 花费: 500, 进度: 0 });
    // 下一轮：窑做完了（300，每轮 460）；学派 350 / 500。生产力并进了修正。
    const second = round(g, founded.state);
    assert.ok(second.state.科研.$已掌握.includes(WS.kiln));
    assert.equal(second.state.科研.在研[WS.school].进度, 350);
    assert.deepEqual(second.state.科研.上轮.完成, ['试用窑']);
    assert.deepEqual(second.state.文明.修正, { 科研: 15, 生产力: 5, 谍报: 1 });
    // 再一轮：学派也完成，科研 +10% 并进产出：400 × 1.25。
    const third = round(g, second.state);
    assert.ok(third.state.科研.$已掌握.includes(WS.school));
    assert.deepEqual(third.state.文明.修正, { 科研: 25, 生产力: 5, 谍报: 1 });
    assert.equal(third.state.文明.资源.科研产出, 500);
    assert.equal(third.state.文明.资源.文化, 350);
    // 盘上的状态：掌握了的两件是已掌握，前一件没到的是未放开。
    const states = nodeStates(g, third.state);
    assert.equal(states.get(WS.kiln), 'learned');
    assert.equal(states.get(WS.school), 'learned');
    assert.equal(states.get(WS.kiln2), 'locked');
    // 再结算一次什么都不变：重放是幂等的（结算记录每一回另起）。
    const again = settle(g, third.state).state;
    assert.deepEqual({ ...again.科研, $日志: [] }, { ...third.state.科研, $日志: [] });
    assert.deepEqual(again.文明, third.state.文明);
    assert.deepEqual(settle(g, third.state).log, []);
    // 制陶术掌握之后，第二座窑才排得进来（用火 → 制陶术，各研究一轮）。
    assert.equal(ready(third.state).includes(WS.kiln2), false);
    let later = round(g, third.state, { 立项: ['seam_fire'] }).state;
    later = round(g, later).state;
    later = round(g, later, { 立项: ['tech_pottery'] }).state;
    // 制陶术还在研：第二座窑的前置没到。
    assert.deepEqual(rejected(round(g, later, { 立项: [WS.kiln2] })), ['立项「第二座窑」未受理：前置还没满足。']);
    later = round(g, later).state;
    assert.ok(later.科研.$已掌握.includes('tech_pottery'));
    assert.equal(ready(later).includes(WS.kiln2), true);
});

test('部件：不走研究，靠叙事申报取得', () => {
    const tribal = openAt(index, 'tribal');
    const g = grafted(withBranch(tribal));
    assert.equal(ready(tribal).includes(WS.fin), false);
    assert.deepEqual(rejected(round(g, withBranch(tribal), { 立项: [WS.fin] })), ['立项「试用鳍」未受理：这一件靠事件取得，不走研究。']);
    const bought = round(g, withBranch(tribal), { 完成: [WS.fin] });
    assert.deepEqual(rejected(bought), []);
    assert.ok(bought.state.科研.$已掌握.includes(WS.fin));
    assert.deepEqual(bought.state.科研.上轮.完成, ['试用鳍']);
    // 定种之后部件长在种族泳道上；换了时代，生命萌芽的那件就不在范围里了。
    const settled = settle(index, seed(), { directives: openDirective(sample()) }).state;
    const both = checkBranch({
        ...pkg(),
        nodes: [...pkg().nodes, { id: 'gene', name: '试用光合皮', type: 'part', era: 'settled', lane: 'SPECIES', cost: 60, requires: [], effects: { 生命: '小' }, summary: '晒晒太阳就不饿。' }],
    }, contract);
    assert.deepEqual(both.problems, []);
    const gene = `ws-${ID}-gene`;
    const tree2 = withBranch(settled, { [ID]: branchState(ID, 1, both) });
    const g2 = grafted(tree2);
    assert.equal(ready(settle(g2, tree2).state).includes(WS.fin), false);
    assert.deepEqual(rejected(round(g2, tree2, { 完成: [gene, WS.fin] })), ['完成「试用鳍」未受理：不在定居的范围里。']);
    assert.ok(round(g2, tree2, { 完成: [gene] }).state.科研.$已掌握.includes(gene));
    // 分支内以前一件部件为前置的，前一件没取得就不收。
    const chain = branchState(ID, 1, checkBranch({ ...pkg(), nodes: [pkg().nodes[3], { ...pkg().nodes[3], id: 'fin2', name: '第二片鳍', requires: [['fin']] }] }, contract));
    const g3 = grafted(withBranch(tribal, { [ID]: chain }));
    assert.deepEqual(rejected(round(g3, withBranch(tribal, { [ID]: chain }), { 完成: [`ws-${ID}-fin2`] })), ['完成「第二片鳍」未受理：前置还没满足。']);
    // 前一件取得了，后一件就收。
    const chainTree = round(g3, withBranch(tribal, { [ID]: chain }), { 完成: [WS.fin] }).state;
    assert.ok(round(g3, chainTree, { 完成: [`ws-${ID}-fin2`] }).state.科研.$已掌握.includes(`ws-${ID}-fin2`));
});

test('出路与开局基线不算工坊', () => {
    const settled = settle(index, seed(), { directives: openDirective(sample()) }).state;
    const tree = withBranch(settled);
    const shape = idx => exitProgress(idx, tree).map(exit => [exit.label, exit.done, exit.total, exit.lit]);
    assert.ok(shape(index).length > 0);
    assert.deepEqual(shape(grafted(tree)), shape(index));
    for (const era of ['tribal', 'settled', 'classical', 'medieval', 'modern', 'interstellar']) {
        const here = opening(index, seed(), choices({ era }));
        const there = opening(grafted(withBranch(seed())), seed(), choices({ era }));
        assert.deepEqual(there.errors, []);
        assert.deepEqual(there.state.科研.$已掌握, here.state.科研.$已掌握, era);
        assert.deepEqual(there.state.科研.$遗存, here.state.科研.$遗存, era);
        assert.deepEqual(there.facts, { ...here.facts, research: there.facts.research }, era);
    }
    // 开局不挑工坊的部件。
    const picking = opening(grafted(withBranch(seed())), seed(), choices({ era: 'tribal', race: { ...choices().race, parts: [...BEAST, WS.fin] } }));
    assert.ok(picking.errors.includes('「试用鳍」不是亚人进化路线上挑得走的部件。'));
    // 带着分支落笔：落笔之后那支分支还在，它的节点进得了可立项。
    const opened = settle(grafted(withBranch(seed())), withBranch(seed()), { directives: openDirective(sample()) });
    assert.deepEqual(rejected(opened), []);
    assert.deepEqual(opened.state.科研.$工坊, overlay());
    assert.equal(ready(opened.state).includes(WS.kiln), true);
});

test('停用：树上已经没有的工坊节点从这一局里移除', () => {
    const settled = settle(index, seed(), { directives: openDirective(sample()) }).state;
    const g = grafted(withBranch(settled));
    let state = settle(g, withBranch(settled)).state;
    state = round(g, round(g, round(g, state, { 立项: [WS.kiln, WS.school] }).state).state).state;
    assert.ok(state.科研.$已掌握.includes(WS.kiln) && state.科研.$已掌握.includes(WS.school));
    state.科研.在研[WS.kiln2] = { 名称: '第二座窑', 类别: '科技', 花费: 600, 进度: 100 };
    state.科研.$已掌握.push('tech_from_the_future');
    // 停用这支分支：变量树里的清单里不再有它。
    const off = structuredClone(state);
    off.科研.$工坊 = {};
    const disabled = settle(grafted(off), off);
    assert.deepEqual(disabled.state.科研.$已掌握.filter(id => id.startsWith('ws-')), []);
    assert.equal(disabled.state.科研.在研[WS.kiln2], undefined);
    assert.ok(disabled.state.科研.$已掌握.includes('tech_from_the_future'), '树上原有的编号不动');
    assert.deepEqual(disabled.state.文明.修正, { 科研: 15, 谍报: 1 });
    assert.equal(disabled.state.文明.资源.科研产出, 460);
    assert.equal(ready(disabled.state).some(id => id.startsWith('ws-')), false);
    assert.deepEqual(disabled.log, [{ level: 'info', text: '有 3 件东西已经不在树上了（停用的工坊分支），从这一局里移除。' }]);
    // 清掉的东西在写回的清单里；工坊清单本身引擎不写——它是插件写进变量树的。
    const paths = diff(state, disabled.state).map(write => write.path.join('/')).sort();
    assert.deepEqual(paths, ['科研/在研', '科研/$已掌握', '科研/$日志', '文明/修正', '文明/资源'].sort());
    // 没停用的不记这一笔。
    assert.deepEqual(settle(g, state).log, []);
});

test('新芽不往工坊节点上挂；名字不与工坊的重复', () => {
    const settled = settle(index, seed(), { directives: openDirective(sample()) }).state;
    const g = grafted(withBranch(settled));
    let state = settle(g, withBranch(settled)).state;
    state = round(g, round(g, round(g, state, { 立项: [WS.school] }).state).state).state;
    assert.ok(state.科研.$已掌握.includes(WS.school));
    const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 稳定: 3 } };
    assert.deepEqual(rejected(round(g, state, { 新芽: [{ ...council, 父节点: WS.school }, { ...council, 名称: '试用学派' }] })), [
        '新芽「火塘议会」未入册：思想挂不到「试用学派」下面。',
        '新芽「试用学派」未入册：名称与树上已有的东西重复。',
    ]);
    assert.deepEqual(rejected(round(g, state, { 新芽: [{ ...council, 名称: '大窑', 父节点: WS.kiln }] })), ['新芽「大窑」未入册：父节点「试用窑」还没有掌握。']);
});

test('指令：玩家话里的一行启停工坊分支，内容取自这段会话存下来的那一份', () => {
    const line = workshopDirective('启用', ID);
    assert.equal(line, `【科研台·工坊】启用 ${ID}`);
    assert.equal(workshopDirective('停用', ID), `【科研台·工坊】停用 ${ID}`);
    assert.deepEqual(parseWorkshop(`就这么办。\n${line}\n【科研台·工坊】停用 ${ID}\n【科研台·工坊】停用 ABC\n【科研台·工坊】启用 ${ID}0\n【科研台·工坊】换掉 ${ID}`), [
        { op: '启用', id: ID },
        { op: '停用', id: ID },
    ]);
    assert.deepEqual(parseWorkshop(undefined), []);
    assert.deepEqual(parseWorkshop(''), []);
    // 别的指令认不出工坊这一行，工坊的也认不出别的。
    assert.deepEqual(parseDirectives(line), []);
    assert.deepEqual(parseWorkshop(`【科研台·立项】${ID}\n【科研台·开局】{}`), []);

    const settled = settle(index, seed(), { directives: openDirective(sample()) }).state;
    const OTHER = '0f0f0f0f0f0f';
    const holding = ($工坊) => ({ ...structuredClone(settled), 科研: { ...structuredClone(settled.科研), $工坊 } });
    const known = { [ID]: branch() };
    // 启用：内容从存下来的那一份取，进了清单；记下的几笔排在结算记录最前面。
    const first = applyWorkshop(settled, [{ op: '启用', id: ID }], known);
    assert.deepEqual([first.list, first.notes], [overlay(), [{ level: 'info', text: '工坊：启用「试用分支」（第 3 版，4 个节点）。' }]]);
    assert.equal(ready(settle(grafted(holding(first.list)), holding(first.list)).state).includes(WS.kiln), true);
    assert.equal(settle(index, settled, { notes: first.notes }).state.科研.$日志[0], '[记] 工坊：启用「试用分支」（第 3 版，4 个节点）。');
    // 原样再办一遍：清单不变，仍记一笔（这一行是玩家的意思）。存下来的内容换了版本，就换上新的。
    const again = applyWorkshop(holding(first.list), [{ op: '启用', id: ID }], known);
    assert.deepEqual([again.list, again.notes], [overlay(), first.notes]);
    const newer = applyWorkshop(holding(first.list), [{ op: '启用', id: ID }], { [ID]: branchState(ID, 4, checkBranch(pkg(), contract)) });
    assert.deepEqual([newer.list[ID].版本, newer.notes], [4, [{ level: 'info', text: '工坊：启用「试用分支」（第 4 版，4 个节点）。' }]]);
    // 没有存下内容的：不受理，记下缘由，清单原样。
    const missing = { level: 'reject', text: `工坊分支「${OTHER}」未受理：这段会话里没有存下它的内容，到创意工坊里重新启用。` };
    assert.deepEqual(applyWorkshop(settled, [{ op: '启用', id: OTHER }], known), { list: {}, notes: [missing] });
    assert.deepEqual(applyWorkshop(holding(first.list), [{ op: '启用', id: OTHER }], known), { list: first.list, notes: [missing] });
    assert.deepEqual(applyWorkshop(settled, [{ op: '启用', id: ID }]), { list: {}, notes: [{ ...missing, text: missing.text.replace(OTHER, ID) }] });
    // 存下来的内容不成样子：一样不受理。
    assert.deepEqual(applyWorkshop(settled, [{ op: '启用', id: ID }], { [ID]: { 名: '坏的' } }).notes, [{ ...missing, text: missing.text.replace(OTHER, ID) }]);
    // 停用：从清单里拿掉，记一笔；本来就没有的不记。
    assert.deepEqual(applyWorkshop(holding(overlay()), [{ op: '停用', id: ID }, { op: '停用', id: OTHER }]), { list: {}, notes: [{ level: 'info', text: '工坊：停用「试用分支」。' }] });
    // 同一条话里先停后启：还在。
    assert.deepEqual(applyWorkshop(holding(overlay()), [{ op: '停用', id: ID }, { op: '启用', id: ID }], known).list, overlay());
    // 装满了：第 13 支不受理。
    const full = {};
    for (let at = 0; at < 12; at++) full[at.toString(16).padStart(12, '0')] = branchState(at.toString(16).padStart(12, '0'), 1, checkBranch(pkg(), contract));
    assert.equal(workshopOk(full), true);
    const crowded = applyWorkshop(holding(full), [{ op: '启用', id: ID }], known);
    assert.deepEqual([crowded.list, crowded.notes], [full, [{ level: 'reject', text: '工坊分支「试用分支」未受理：这一局的工坊分支已经满了（至多 12 支、240 个节点、40 万字）。' }]]);
    // 不动传进来的变量树；没有指令时原样交回。
    const untouched = holding(overlay());
    const copy = structuredClone(untouched);
    assert.deepEqual(applyWorkshop(untouched, [], known), { list: overlay(), notes: [] });
    assert.deepEqual(applyWorkshop(untouched, undefined, known), { list: overlay(), notes: [] });
    applyWorkshop(untouched, [{ op: '停用', id: ID }], known);
    assert.deepEqual(untouched, copy);
});

test('时代盘：工坊的节点画在它的泳道上，出路照树上原有的算', () => {
    const settled = settle(index, seed(), { directives: openDirective(sample()) }).state;
    const tree = withBranch(settled);
    const board = eraBoard(grafted(tree), new Map(), tree);
    const mine = board.nodes.filter(node => node.id.startsWith('ws-'));
    assert.deepEqual(mine.map(node => [node.id, node.lane, node.status, node.cost]), [
        [WS.school, 'CIVIC', 'ready', 500],
        [WS.kiln, 'TECH', 'ready', 300],
        [WS.kiln2, 'TECH', 'locked', 600],
    ].sort((a, b) => a[1].localeCompare(b[1]) || a[3] - b[3]));
    assert.equal(board.nodes.length, eraBoard(index, new Map(), tree).nodes.length + 3);
    assert.deepEqual(board.exits, exitProgress(index, tree));
});
