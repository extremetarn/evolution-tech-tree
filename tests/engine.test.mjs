// 规则引擎的单元测试：node --test tests/*.test.mjs
//
// 目录用插件自带的 data/catalog.json；变量树用卡的那一份（项目目录下 02-开场白与向导/）：
// 初始变量是空白的种子，开局样例是一份落笔用的数据，测的是“卡实际带着的数据跑起来是什么样”。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    DESIGNS, OPENING, OWNED, RULES, VERSION, designsOf, designsOk, diff, directive, exitProgress, grownOnBoard, indexCatalog, nodeStates, normalize, openDirective, opening,
    openingData, parseDirectives, parseOpening, parseValue, resolve, scopeNodes, settle, trustMark, trustedBy,
} from '../engine.mjs';

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
const index = indexCatalog(catalog);
const read = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));

// 还没开局的变量树：卡带的那一份空白种子。每次用新的。
const seed = () => read('初始变量.json');
// 开过局的变量树：空白种子照样例落笔（定居、文明意志、茸耳族）。
const base = () => settle(index, seed(), { directives: openDirective(read('开局样例.json')) }).state;

// 叙事时间往后走一年：日子不动，研究就不动，所以走一轮先拨一年。
const tick = input => {
    const date = input.文明?.年月日;
    if (date) input.文明.年月日 = { 年: (Number(date.年) || 0) + 1, 月: date.月, 日: date.日 };
    return input;
};

// 走一轮叙事：把申报写进变量树，再结算。
function round(state, declared = {}, directives = '') {
    const input = base();
    Object.assign(input, structuredClone(state));
    Object.assign(input.科研.申报, structuredClone(declared));
    return settle(index, tick(input), { round: true, directives });
}

// 玩家的一次操作（插件的写入，或玩家消息里的指令），不推进。
function act(state, patch = {}, directives = '') {
    const input = base();
    Object.assign(input, structuredClone(state));
    Object.assign(input.科研, structuredClone(patch));
    return settle(index, input, { directives });
}

const names = items => (Array.isArray(items) ? items : Object.keys(items)).map(item => item.ID ?? item);
const ready = state => names(state.科研.可立项);
const rejected = result => result.log.filter(line => line.level === 'reject').map(line => line.text);
const done = state => state.科研.$已掌握;

test('目录索引', () => {
    assert.equal(index.nodes.length, 992);
    assert.equal(index.byName.size, 992);
    assert.equal(index.build, catalog.build);
    assert.equal(index.byId.get('tech_pottery').laneName, '科技');
    assert.equal(index.byId.get('seam_fire').effects.人口增长, 5);
    assert.equal(index.eras.get('settled').scope.join(','), 'CIVIC,SPECIES,TECH');
    assert.equal(index.acts.get('civilization').name, '文明');
    assert.deepEqual(index.limits, { per_era: 12, per_game: 80, wither_years: 5 });
    assert.equal(VERSION, '0.2.0');
});

test('开局：落笔后的头一次结算什么都不动，可立项是三件接缝', () => {
    const opened = base();
    const first = settle(index, opened);
    assert.deepEqual(ready(first.state), ['seam_fire', 'seam_stone_tools', 'seam_language']);
    assert.deepEqual(first.state.科研.可立项[0], { ID: 'seam_fire', 名称: '用火', 类别: '科技' });
    // 样例里种族有一点感知，侧重是求真：科研产出 400 × (1 + 15%)。
    assert.equal(first.state.文明.资源.科研产出, 460);
    assert.equal(first.state.文明.资源.文化, 350);
    assert.deepEqual(first.state.文明.修正, { 科研: 15, 谍报: 1 });
    assert.deepEqual(first.state.文明.出路, []);
    assert.equal(first.state.科研.$轮, 0);
    assert.match(first.state.科研.$令牌, /^[0-9a-f]{32}$/);
    assert.deepEqual(rejected(first), []);
    // 再结算一次什么都不变：重放是幂等的。
    const again = settle(index, first.state);
    assert.deepEqual(again.state, first.state);
    // 要写回的只有结算记录：落笔那一次留下的那一行清掉了，其余都在落笔时写过。
    assert.deepEqual(diff(opened, first.state).map(write => write.path.join('/')), ['科研/$日志']);
    assert.deepEqual(diff(again.state, settle(index, again.state).state), []);
});

test('研究循环：立项、推进、完成、效果并进产出', () => {
    const first = round(base(), { 立项: ['seam_fire'] });
    assert.deepEqual(first.state.科研.在研, { seam_fire: { 名称: '用火', 类别: '科技', 花费: 250, 进度: 0 } });
    // 这一回刚立项的不推进；科技那条线占着，可立项里只剩市政。
    assert.deepEqual(ready(first.state), ['seam_language']);
    assert.deepEqual(first.state.科研.上回, { 完成: [], 事件: [] });
    assert.equal(first.state.科研.$轮, 1);
    assert.deepEqual(first.state.科研.申报, { 立项: [], 完成: [], 触发: [], 新芽: [], 购买: [], 进化: [], 破局: '', 末日: '', 复兴: '' });

    const second = round(first.state);
    assert.equal(second.state.科研.在研.seam_fire, undefined);
    assert.deepEqual(done(second.state), ['seam_fire']);
    assert.deepEqual(second.state.科研.上回.完成, ['用火']);
    assert.deepEqual(second.state.文明.修正, { 人口增长: 5, 科研: 15, 谍报: 1 });
    assert.deepEqual(ready(second.state), ['seam_stone_tools', 'tech_pottery', 'seam_language']);

    const third = round(second.state, { 立项: ['石器', '语言', 'tech_sailing'] });
    assert.deepEqual(names(third.state.科研.在研), ['seam_stone_tools', 'seam_language']);
    assert.match(rejected(third)[0], /立项「航海术」未受理：前置还没满足/);
    assert.deepEqual(ready(third.state), []);

    const fourth = round(third.state);
    assert.deepEqual(done(fourth.state), ['seam_fire', 'seam_stone_tools', 'seam_language']);
    assert.deepEqual(fourth.state.科研.上回.完成, ['石器', '语言']);
    // 语言的 文化+5% 并进了文化的产出。
    assert.equal(fourth.state.文明.资源.文化, 368);
    assert.equal(fourth.state.文明.资源.科研产出, 460);
    assert.equal(fourth.state.科研.$轮, 4);
});

test('并行：科技与市政各一项', () => {
    const first = round(base(), { 立项: ['seam_fire', 'seam_stone_tools'] });
    assert.deepEqual(names(first.state.科研.在研), ['seam_fire']);
    assert.match(rejected(first)[0], /立项「石器」未受理：科技已经有一项在研/);
});

test('立项的校验', () => {
    const mastered = base();
    mastered.科研.$已掌握 = ['seam_fire'];
    const result = round(mastered, { 立项: ['用火', 'seam_stone_tools', '没有这个东西', 'tech_writing', 'opp_starfall'] });
    assert.deepEqual(rejected(result), [
        '「用火」已经掌握，不必再立项。',
        '立项「没有这个东西」未受理：没有这件东西。',
        '立项「写作」未受理：前置还没满足。',
        '立项「星坠」未受理：不在定居的科技范围里。',
    ]);
    assert.deepEqual(names(result.state.科研.在研), ['seam_stone_tools']);
    // 已经掌握的再立项只是不受理，不重复立项。
    const again = round(mastered, { 立项: ['seam_fire'] });
    assert.deepEqual(rejected(again), ['「用火」已经掌握，不必再立项。']);
    assert.deepEqual(again.state.科研.在研, {});
});

test('提升：叙事申报触发，进度按比例补上，一件只提升一次', () => {
    // 石器、采矿业先后研究完成。
    let state = base();
    for (const ref of ['seam_stone_tools', 'tech_mining']) state = round(round(state, { 立项: [ref] }).state).state;
    assert.deepEqual(done(state), ['seam_stone_tools', 'tech_mining']);

    // 铸铜术（800）立项的同一轮就触发了提升：补上四成，这一轮不推进。
    const founded = round(state, { 立项: ['tech_bronze_working'], 触发: ['tech_bronze_working'] });
    assert.equal(founded.state.科研.在研.tech_bronze_working.进度, 320);
    assert.equal(founded.state.科研.在研.tech_bronze_working.已提升, true);
    assert.ok(founded.state.科研.$日志.some(line => line.includes('「铸铜术」的提升成立（击杀3个蛮族单位），进度 +320。')));
    assert.equal(RULES.boostRatio, 0.4);

    // 下一轮推进 460，到 780，还没做完；再申报一次提升不受理。
    const next = round(founded.state, { 触发: ['铸铜术'] });
    assert.equal(next.state.科研.在研.tech_bronze_working.进度, 780);
    assert.match(rejected(next)[0], /触发「铸铜术」未受理：已经提升过一次/);
    assert.ok(done(round(next.state).state).includes('tech_bronze_working'));

    // 没有提升条件的、不在研的，都不受理。
    const busy = round(base(), { 立项: ['seam_fire'] });
    assert.match(rejected(round(busy.state, { 触发: ['seam_fire'] }))[0], /触发「用火」未受理：这一件没有提升条件/);
    assert.match(rejected(round(busy.state, { 触发: ['seam_stone_tools'] }))[0], /触发「石器」未受理：没有这项在研的研究/);
});

test('完成：靠事件取得的东西由叙事申报，研究类的不收', () => {
    const settled = round(base(), { 完成: ['seam_fire'] });
    assert.match(rejected(settled)[0], /完成「用火」未受理：走研究与动工的东西，进度到了才算完成/);

    const medieval = base();
    medieval.文明.时代 = '中世纪';
    Object.assign(medieval.科研, { $时代: 'medieval', $来路: ['settled', 'classical', 'medieval'] });
    const result = round(medieval, { 完成: ['星坠'] });
    assert.deepEqual(rejected(result), []);
    assert.ok(done(result.state).includes('opp_starfall'));
    assert.deepEqual(result.state.科研.上回.完成, ['星坠']);
    assert.ok(result.state.科研.上回.事件.includes('取得「星坠」。'));
});

test('新芽：结构校验', () => {
    const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 稳定: 3 } };
    const good = round(base(), { 新芽: [council] });
    assert.deepEqual(rejected(good), []);
    // 这一轮叙事走了一年，芽是在这一年年尾冒出来的，岁数就从这一年算起。
    assert.deepEqual(good.state.科研.新芽, {
        芽3: {
            类型: '思想', 小类: '制度', 名称: '火塘议会', 父节点: '枝1', 缘起: '两族为水源争执之后', 说明: '各族长老围火塘议事', 效果: { 稳定: 3 }, 提出岁: 1, 提出纪年: '',
        },
    });
    assert.ok(good.state.科研.上回.事件.includes('长出一颗芽：「火塘议会」，等玩家留。'));
    assert.equal(good.state.科研.新芽.芽3.父节点, '枝1');

    const bad = round(base(), {
        新芽: [
            { ...council, 名称: '用火' },
            { ...council, 类型: '神迹' },
        ],
    });
    assert.deepEqual(rejected(bad), [
        '新芽「用火」未入册：名称与树上已有的东西重复。',
        '新芽「火塘议会」未入册：类型只能是 部件、科技、思想 之一。',
    ]);
    assert.deepEqual(rejected(round(base(), { 新芽: [{ ...council, 小类: '别的' }] })), [
        '新芽「火塘议会」未入册：思想类要标小类，只能是哲学发展、学派、制度、艺术、信仰、节庆之一。',
    ]);

    const withFire = base();
    withFire.科研.$已掌握 = ['seam_fire'];
    const more = round(withFire, {
        新芽: [
            { ...council, 父节点: '制陶术' },
            { ...council, 父节点: '用火' },
        ],
    });
    assert.deepEqual(rejected(more), [
        '新芽「火塘议会」未入册：父节点「制陶术」还没有掌握。',
        '新芽「火塘议会」未入册：思想挂不到「用火」下面。',
    ]);
});

test('新芽：从种子里长、效果走词表、一次至多两颗', () => {
    const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 稳定: 3 } };
    const seeded = base();
    seeded.科研.$已掌握 = ['civic_code_of_laws'];
    assert.match(rejected(round(seeded, { 新芽: [{ ...council, 父节点: '法典' }] }))[0], /文明时代的新芽要挂在种子或更早的新枝下面/);

    assert.match(rejected(round(base(), { 新芽: [{ ...council, 效果: { 运气: 1 } }] }))[0], /效果要从效果词表里选/);
    assert.match(rejected(round(base(), { 新芽: [{ ...council, 效果: { 感知: 1 } }] }))[0], /效果要从效果词表里选/);
    assert.match(rejected(round(base(), { 新芽: [{ ...council, 效果: { 稳定: 4 } }] }))[0], /效果要从效果词表里选/);
    assert.match(rejected(round(base(), { 新芽: [{ ...council, 效果: { 稳定: 3, 开放: 3, 科研: 5 } }] }))[0], /效果要从效果词表里选/);
    assert.match(rejected(round(base(), { 新芽: [{ ...council, 缘起: '' }] }))[0], /说明与缘起都要写/);

    // 幅度写“小”或“大”也认。
    const sized = round(base(), { 新芽: [{ ...council, 效果: { 科研: '大' } }] });
    assert.deepEqual(sized.state.科研.新芽.芽3.效果, { 科研: 10 });

    const batch = round(base(), { 新芽: [council, { ...council, 名称: '长冬节', 小类: '节庆' }, { ...council, 名称: '驿传' }] });
    assert.deepEqual(Object.values(batch.state.科研.新芽).map(item => item.名称), ['火塘议会', '长冬节']);
    assert.match(rejected(batch)[0], /新芽「驿传」未入册：一次至多递交 2 颗/);
});

test('新芽：留下、研究、长成', () => {
    const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 开放: 3 } };
    const proposed = round(base(), { 新芽: [council] });

    const kept = act(proposed.state, { $操作: [{ 操作: '留芽', 芽: '芽3' }] });
    assert.equal(kept.state.科研.新芽.芽3, undefined);
    assert.equal(kept.state.科研.$新枝.枝3.阶段, '在研');
    assert.equal(kept.state.科研.$新枝.枝3.种子, false);
    assert.equal(kept.state.科研.$新枝.枝3.时代, 'settled');
    // 开局的纪年由叙事在第一段里立下，这时还是空的。
    assert.equal(kept.state.科研.$新枝.枝3.留于纪年, '');
    assert.equal(kept.state.科研.$新枝.枝3.提出岁, undefined);
    assert.deepEqual(kept.state.科研.在研.枝3, { 名称: '火塘议会', 类别: '新枝·思想', 花费: 525, 进度: 0 });
    assert.deepEqual(ready(kept.state), ['seam_fire', 'seam_stone_tools']);
    assert.match(kept.state.科研.$日志.at(-1), /留下「火塘议会」，排进研究/);

    const grown = round(round(kept.state).state).state;
    assert.equal(grown.科研.$新枝.枝3.阶段, '长成');
    assert.equal(grown.科研.在研.枝3, undefined);
    assert.deepEqual(grown.科研.上回.完成, ['火塘议会']);
    assert.equal(grown.文明.开放, 53);
    assert.deepEqual(ready(grown), ['seam_fire', 'seam_stone_tools', 'seam_language']);

    // 丢掉的芽就没了。
    const dropped = act(proposed.state, { $操作: [{ 操作: '弃芽', 芽: '芽3' }] });
    assert.deepEqual(dropped.state.科研.新芽, {});
    assert.match(rejected(act(proposed.state, { $操作: [{ 操作: '留芽', 芽: '芽9' }] }))[0], /留芽「芽9」未受理：没有这颗芽/);
});

test('新芽：市政那条线忙着时先排队，空出来自动立项', () => {
    const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 稳定: 3 } };
    const proposed = round(base(), { 新芽: [council], 立项: ['seam_language'] });
    const kept = act(proposed.state, { $操作: [{ 操作: '留芽', 芽: '芽3' }] });
    assert.equal(kept.state.科研.$新枝.枝3.阶段, '待研');
    assert.equal(kept.state.科研.在研.枝3, undefined);
    assert.deepEqual(names(kept.state.科研.在研), ['seam_language']);

    const freed = round(kept.state);
    assert.equal(freed.state.科研.在研.seam_language, undefined);
    assert.equal(freed.state.科研.$新枝.枝3.阶段, '在研');
    assert.equal(freed.state.科研.在研.枝3.进度, 0);
});

test('新芽：没人留的芽过五年就枯；在册有上限', () => {
    const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 稳定: 3 } };
    let state = round(base(), { 新芽: [council] }).state;
    for (let count = 0; count < 4; count++) state = round(state).state;
    assert.ok(state.科研.新芽.芽3);
    state = round(state).state;
    assert.equal(state.科研.新芽.芽3, undefined);
    assert.ok(state.科研.上回.事件.includes('「火塘议会」没人留，枯了。'));

    const crowded = base();
    for (let item = 0; item < 12; item++) crowded.科研.$新枝[`枝${item + 2}`] = { ...crowded.科研.$新枝.枝1, 名称: `旧枝${item}`, 时代: 'settled' };
    assert.match(rejected(round(crowded, { 新芽: [council] }))[0], /这个时代在册的新枝已到上限（12 件）/);
});

test('指令与信任记号', () => {
    const message = '去河边看看。\n【科研台·立项】seam_fire\n【科研台·留芽】芽1 \n【科研台·弃芽】芽3';
    assert.deepEqual(parseDirectives(message), [{ kind: '立项', ref: 'seam_fire' }, { kind: '留芽', ref: '芽1' }, { kind: '弃芽', ref: '芽3' }]);
    assert.equal(directive('立项', 'seam_fire'), '【科研台·立项】seam_fire');
    assert.deepEqual(parseDirectives('这句话里【科研台·立项】seam_fire 没有单独成行'), []);

    const byDirective = act(base(), {}, '【科研台·立项】seam_fire');
    assert.deepEqual(names(byDirective.state.科研.在研), ['seam_fire']);
    assert.equal(byDirective.state.科研.$轮, 0);
    // 同一件再立项一次是空操作，不推进也不报错。
    const twice = act(byDirective.state, { 申报: { 立项: ['seam_fire'], 完成: [], 触发: [], 新芽: [] } });
    assert.deepEqual(rejected(twice), []);
    assert.equal(twice.state.科研.在研.seam_fire.进度, 0);

    assert.equal(trustedBy(`<JSONPatch>[]</JSONPatch>${trustMark('abc')}`, 'abc'), true);
    assert.equal(trustedBy(trustMark('abc'), 'abd'), false);
    assert.equal(trustedBy('', ''), false);
});

test('节点状态与出路', () => {
    let states = nodeStates(index, base());
    assert.equal(states.get('seam_fire'), 'ready');
    assert.equal(states.get('tech_pottery'), 'locked');
    assert.equal(states.get('bio_ear_1'), 'learned');
    assert.equal(states.get('opp_starfall'), 'locked');
    let progress = exitProgress(index, base());
    assert.deepEqual(progress, [{ to: 'classical', kind: 'main', name: '古典', lit: false, done: 0, total: 22, label: '主流', grants: '', keeps_social: false, marks: [] }]);

    const first = round(base(), { 立项: ['seam_fire'] });
    assert.equal(nodeStates(index, first.state).get('seam_fire'), 'active');

    // 定居的二十二件都掌握了，出路亮起。
    const all = base();
    all.科研.$已掌握 = index.nodes.filter(node => node.era === 'settled').map(node => node.id);
    progress = exitProgress(index, all);
    assert.equal(progress[0].lit, true);
    assert.equal(progress[0].done, 22);
    const settled = settle(index, all);
    assert.deepEqual(settled.state.文明.出路, [{ 去向: '古典', 类型: '主流', 进度: 22, 门槛: 22 }]);
    // 少一件里程碑就不亮。
    all.科研.$已掌握 = all.科研.$已掌握.filter(id => id !== 'tech_writing');
    assert.equal(exitProgress(index, all)[0].lit, false);

    const medieval = base();
    Object.assign(medieval.科研, { $时代: 'medieval', $来路: ['settled', 'classical', 'medieval'] });
    assert.equal(nodeStates(index, medieval).get('opp_starfall'), 'event');
    // 中世纪里还能补定居时代落下的。
    assert.ok(ready(settle(index, medieval).state).includes('seam_fire'));
});

test('叙事写的数值被夹回范围；旧写法的二元组也认', () => {
    const input = base();
    input.文明.稳定 = 150;
    input.文明.时代倾向.军事 = -3;
    const result = settle(index, input);
    assert.equal(result.state.文明.稳定, 100);
    assert.equal(result.state.文明.时代倾向.军事, 0);
    const paths = diff(input, result.state).map(write => write.path.join('/'));
    assert.ok(paths.includes('文明/稳定'));
    assert.ok(paths.includes('文明/时代倾向/军事'));

    const legacy = base();
    legacy.文明.稳定 = [70, '秩序与人心'];
    legacy.科研.$已掌握 = [['seam_fire'], '已掌握'];
    legacy.科研.上回 = { 完成: ['用火', '石器'], 事件: [] };
    const old = settle(index, legacy);
    assert.equal(old.state.文明.稳定, 70);
    assert.deepEqual(old.state.科研.$已掌握, ['seam_fire']);
    assert.deepEqual(old.state.科研.上回.完成, ['用火', '石器']);
    assert.deepEqual(normalize({}).科研.申报, { 立项: [], 完成: [], 触发: [], 新芽: [], 购买: [], 进化: [], 破局: '', 末日: '', 复兴: '' });
});

test('只读的界面：解析当前时代、时代范围、盘上的新枝', () => {
    const opened = base();
    const { tree, era } = resolve(index, opened);
    assert.equal(era.id, 'settled');
    assert.equal(tree.科研.$时代, 'settled');
    // 只解析不结算：记号原样，没有任何要写回的改动。
    assert.equal(tree.科研.$令牌, opened.科研.$令牌);
    assert.deepEqual(diff(opened, tree), []);
    const scope = scopeNodes(index, tree).map(node => node.id);
    assert.equal(scope.length, 22);
    assert.ok(scope.includes('seam_fire') && !scope.includes(index.nodes.find(node => node.era === 'classical').id));
    assert.deepEqual(scopeNodes(index, resolve(index, base()).tree).at(0).requires, []);

    // 来路上走过的主流时代的东西仍在范围里。
    const medieval = base();
    Object.assign(medieval.科研, { $时代: 'medieval', $来路: ['settled', 'classical', 'medieval'] });
    const later = scopeNodes(index, resolve(index, medieval).tree).map(node => node.id);
    assert.ok(later.includes('seam_fire') && later.includes('opp_starfall'));

    // 开局那颗新枝是部落时代留下的、已经长成：不算定居这一盘上的。
    assert.deepEqual(grownOnBoard(index, tree, era), []);
    const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 稳定: 3 } };
    const kept = act(round(base(), { 新芽: [council] }).state, { $操作: [{ 操作: '留芽', 芽: '芽3' }] });
    assert.deepEqual(grownOnBoard(index, kept.state, era).map(item => [item.id, item.lane, item.status]), [['枝3', 'CIVIC', 'active']]);
    // 市政那条线忙着：留下的先排队。
    const queued = act(round(base(), { 新芽: [council], 立项: ['seam_language'] }).state, { $操作: [{ 操作: '留芽', 芽: '芽3' }] });
    assert.deepEqual(grownOnBoard(index, queued.state, era).map(item => item.status), ['queued']);
    // 读不出时代时什么都不画。
    assert.deepEqual(scopeNodes(index, normalize({})), []);
    assert.deepEqual(grownOnBoard(index, tree, undefined), []);
});

test('读值与引擎维护的路径', () => {
    assert.equal(parseValue('{"a":[1,2]}').a[1], 2);
    assert.equal(parseValue("['a', 'b']")[0], 'a');
    assert.equal(parseValue('not json'), undefined);
    assert.equal(parseValue(42), 42);
    assert.ok(OWNED.some(path => path.join('/') === '科研/$已掌握'));
    assert.ok(!OWNED.some(path => path.includes('$new')));
});

test('设计：编入这一局的奇观与巨构的加成并进修正；文明层的词条到了星海幕换名，星海的词条在文明幕不起作用', () => {
    const list = {
        a1b2c3d4e5f6: { 类: 'wonder', 名: '金字塔', 效: { 文化: 10, 生产力: 5, 人口增长: 5 }, 文: '四面的斜面朝着正方位。' },
        b2c3d4e5f6a1: { 类: 'megastructure', 名: '戴森球', 效: { 能量: 20, 研究: 10, 凝聚力: 5 } },
        c3d4e5f6a1b2: { 类: 'festival', 名: '长冬节', 文: '雪原上围着篝火守过一年里最长的一夜。' },
        d4e5f6a1b2c3: { 类: 'building', 名: '干栏飞檐' },
    };
    assert.deepEqual(designsOf(list), list);
    assert.equal(designsOk(list), true);
    // 不合格的各人不收：类不对、编号不合写法、名字空着、写了加成却一条也不合格、文字不是字。
    assert.deepEqual(designsOf({
        vehicle: { 类: 'vehicle', 名: '载具' },
        A1B2C3D4E5F6: { 类: 'wonder', 名: '大写' },
        e5f6a1b2c3d4: { 类: 'wonder', 名: '  ' },
        f6a1b2c3d4e5: { 类: 'wonder', 名: '空加成', 效: { 文化: '大' } },
        a6b6c6d6e6f6: { 类: 'wonder', 名: '坏加成', 效: { 文化: 0, 生产力: -5 } },
        badbadbadbad: { 类: 'wonder', 名: '文字不是字', 文: 7 },
    }), {});
    assert.equal(designsOk({ ...list, f6a1b2c3d4e5: { 类: 'wonder', 名: '空加成', 效: {} } }), false);
    // 合格的那几条留下，文字至多 2400 字；件数有上限。
    assert.deepEqual(designsOf({ e5f6a1b2c3d4: { 类: 'wonder', 名: '半截', 效: { 文化: 10, 科研: 'x' }, 文: 'x'.repeat(2500) } }),
        { e5f6a1b2c3d4: { 类: 'wonder', 名: '半截', 效: { 文化: 10 }, 文: 'x'.repeat(2400) } });
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, at) => [at.toString(16).padStart(12, '0'), { 类: 'wonder', 名: `奇观${at}` }]));
    assert.equal(Object.keys(designsOf(many)).length, DESIGNS.count);
    assert.deepEqual(designsOf(null), {});

    // 文明幕：奇观与巨构编入之后先要建，建之前不加成；建筑与节日是风物，不兴土木，也不设造物。
    const opened = base();
    const withDesigns = { ...structuredClone(opened), 文明: { ...structuredClone(opened.文明), $设计: list } };
    const civil = settle(index, withDesigns).state;
    assert.deepEqual(civil.文明.修正, { 科研: 15, 谍报: 1 });
    assert.deepEqual(Object.keys(civil.文明.造物).sort(), ['戴森球', '金字塔'].sort());
    assert.deepEqual(Object.values(civil.文明.造物).map(item => item.状态), ['在建', '在建']);
    assert.equal(civil.文明.资源.文化, 350);
    assert.deepEqual(settle(index, civil).state, civil, '重放是幂等的');

    // 建成之后加成照算：文明层的词条照算（产出与增速都看得到），星海的词条在文明幕不起作用。
    const built = { ...structuredClone(civil), 文明: { ...structuredClone(civil.文明), 造物: {} } };
    for (const [name, made] of Object.entries(civil.文明.造物)) {
        built.文明.造物[name] = { ...made, 状态: '建成', 进度: made.花费 };
    }
    const done = settle(index, built).state;
    assert.deepEqual(done.文明.修正, { 科研: 15, 谍报: 1, 文化: 10, 生产力: 5, 人口增长: 5 });
    assert.equal(done.文明.资源.文化, 385);
    // 星海幕：文化并进凝聚力、生产力叫矿物，能量、研究、凝聚力照算；换不了的（人口增长）照原名算。
    // 这一份开局数据里原先的科研与谍报是种族能力折出来的，星海幕里感知折成研究（15），潜行没有对应的词条。
    const stars = settle(index, { ...structuredClone(built), 科研: { ...built.科研, $时代: 'interstellar' } }).state;
    assert.deepEqual(stars.文明.修正, { 人口增长: 5, 研究: 25, 矿物: 5, 凝聚力: 15, 能量: 20 });
    assert.equal(stars.文明.资源.物理研究, 1000);
});
