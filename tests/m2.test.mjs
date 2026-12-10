// 建造与造物、推进力与停滞、坠落与复兴的单元测试：node --test tests/*.test.mjs
//
// 这三样都是长程的：一处算错，一局跑到废土或星海才露出来。这里用一小份世界逐个钉住。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { indexCatalog, settle, exitProgress } from '../engine.mjs';
import { eraTreeModel } from '../era-tree.mjs';

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
const index = indexCatalog(catalog);
const seed = () => JSON.parse(readFileSync(new URL('../../02-开场白与向导/初始变量.json', import.meta.url), 'utf8'));

function world({ era = 'settled', mastered = [], stable, open, people = 4000, designs } = {}) {
    const st = seed();
    st.文明.时代 = '';
    st.科研.$时代 = era;
    st.科研.$已掌握 = [...mastered];
    st.文明.人口 = people;
    if (stable !== undefined) st.文明.稳定 = stable;
    if (open !== undefined) st.文明.开放 = open;
    if (designs) st.文明.$设计 = designs;
    return st;
}
const run = (st, pass) => settle(index, st, pass).state;
const round = (st, pass) => settle(index, st, { round: true, ...pass }).state;
const texts = result => result.log.map(line => line.text).join('|');

const WONDER = { a1b2c3d4e5f6: { 类: 'wonder', 名: '金字塔', 效: { 文化: 10 }, 文: '四面的斜面朝着正方位。' } };
const STYLE = { d4e5f6a1b2c3: { 类: 'building', 名: '干栏飞檐' }, c3d4e5f6a1b2: { 类: 'festival', 名: '长冬节', 文: '守岁。' } };

// ---------- 推进力与停滞 ----------

test('推进力：学识、开放、稳定三样合起来，满分一百', () => {
    const steady = run(world({ stable: 50, open: 50 }));
    assert.equal(steady.文明.推进力, 65, '学识 30 + 开放 15 + 稳定 20');
    assert.equal(steady.文明.状态, '前进');
    const low = run(world({ stable: 10, open: 10 }));
    assert.equal(low.文明.推进力, 37, '开放与稳定一起跌下去，推进力跟着跌');
});

test('停滞：连续三轮压在门槛下，时代停住，出路冻结，研究减速', () => {
    const st = world({ stable: 10, open: 10 });
    st.科研.在研 = { seam_language: { 名称: '语言', 类别: '科技', 花费: 3000, 进度: 0 } };
    let moving = run(st);
    assert.equal(moving.文明.状态, '前进', '刚跌下去的还只是滑，不算停');
    moving = round(moving);
    moving = round(moving);
    assert.equal(moving.文明.状态, '前进');
    assert.equal(moving.科研.在研.seam_language.进度, 700, '前两轮照常推进，每轮三百五');
    moving = round(moving);
    assert.equal(moving.文明.状态, '停滞');
    assert.equal(moving.科研.在研.seam_language.进度, 875, '停住之后这一轮只走了一半');
    assert.deepEqual(moving.文明.出路, [], '门槛冻着，出路亮不起来');
    assert.ok(moving.科研.上轮.事件.some(line => line.includes('时代停住了')));
});

test('破局：推进力回到门槛以上，再来一件由头，时代重新往前走', () => {
    let st = world({ stable: 10, open: 10 });
    st.科研.在研 = { seam_language: { 名称: '语言', 类别: '科技', 花费: 3000, 进度: 0 } };
    st = round(round(round(run(st))));
    assert.equal(st.文明.状态, '停滞');

    // 推进力还没回来：破局不受理。
    const early = { ...structuredClone(st), 科研: { ...structuredClone(st.科研), 申报: { ...structuredClone(st.科研.申报), 破局: '一位女王推行的改革' } } };
    const refused = settle(index, early);
    assert.match(texts(refused), /破局未受理：推进力 37 还没回到 40/);
    assert.equal(refused.state.文明.状态, '停滞');

    // 稳定与开放回来了，破局成立。
    const ready = structuredClone(early);
    ready.文明.稳定 = 60;
    ready.文明.开放 = 50;
    const done = settle(index, ready);
    assert.equal(done.state.文明.状态, '前进');
    assert.ok(done.state.科研.上轮.事件.some(line => line.includes('破局：一位女王推行的改革')));
});

// ---------- 坠落与复兴 ----------

const MASTERED = ['seam_fire', 'seam_language', 'seam_stone_tools'];

test('坠落：稳定见底、诱因对得上，才塌；劫后留在原时代，吃一轮重罚', () => {
    const st = world({ mastered: MASTERED, stable: 25 });
    st.科研.申报.末日 = '瘟疫';
    const after = run(st);
    const log = Object.values(after.文明.末日志);
    assert.equal(log.length, 1);
    assert.equal(log[0].坠深, '劫后');
    assert.equal(log[0].废土, '', '劫后不进废土');
    assert.equal(after.文明.时代, '定居', '国家还在');
    assert.equal(after.文明.人口, 3200);
    assert.equal(after.文明.稳定, 5);
});

test('坠落：稳定跌到二十以下就进废土，遗存与失传分好，人口剩两成', () => {
    const st = world({ mastered: MASTERED, stable: 15 });
    st.科研.申报.末日 = '瘟疫';
    const after = run(st);
    const log = Object.values(after.文明.末日志)[0];
    assert.equal(log.坠深, '废土');
    assert.equal(log.废土, 'lost_settlements');
    assert.equal(after.文明.时代, '失落的聚落');
    assert.equal(after.文明.人口, 800, '四千人的两成');
    assert.equal(after.文明.状态, '废土');
    // 崩溃自的二十二件：三件遗存，其余失传；此前的时代照旧在手上。
    assert.deepEqual(after.科研.$遗存, ['seam_fire']);
    assert.equal(after.科研.$失传.length, 19);
    assert.deepEqual(after.科研.$已掌握, [], '定居这一代的东西只剩遗存');
});

test('坠落：稳定还没见底，或者诱因不对，都不受理', () => {
    const calm = world({ mastered: MASTERED, stable: 50 });
    calm.科研.申报.末日 = '瘟疫';
    assert.match(texts(settle(index, calm)), /末日「瘟疫」未受理：稳定还有 50/);

    const wrong = world({ mastered: MASTERED, stable: 15 });
    wrong.科研.申报.末日 = '外星人入侵';
    assert.match(texts(settle(index, wrong)), /末日「外星人入侵」未受理：定居的末日是大洪水、大旱、瘟疫/);
});

test('失传：废土里造不出来，等复兴之后照旧世界的痕迹找回', () => {
    const st = world({ mastered: MASTERED, stable: 15 });
    st.科研.申报.末日 = '瘟疫';
    const crashed = run(st);
    const tryIt = structuredClone(crashed);
    tryIt.科研.申报.立项 = ['seam_language'];
    assert.match(texts(settle(index, tryIt)), /立项「语言」未受理：这件已经失传，废土里造不出来/);
    assert.ok(!crashed.科研.可立项.some(item => item.ID === 'seam_language'), '可立项里也不列');
});

test('复兴：人口与稳定回到门槛、手里有钥匙，才回得去', () => {
    const st = world({ mastered: MASTERED, stable: 15 });
    st.科研.申报.末日 = '瘟疫';
    const crashed = run(st);

    const thin = structuredClone(crashed);
    thin.文明.稳定 = 40;
    thin.文明.人口 = 700;
    thin.科研.申报.复兴 = '找到一处完整的图书馆';
    assert.match(texts(settle(index, thin)), /复兴未受理：人口要回到坠落时的 4000/);

    const ready = structuredClone(crashed);
    ready.文明.稳定 = 40;
    ready.文明.人口 = 4000;
    ready.科研.申报.复兴 = '找到一处完整的图书馆';
    const back = settle(index, ready);
    assert.equal(back.state.文明.时代, '部落', '复兴回到坠落起点的前一个主流时代');
    assert.equal(back.state.科研.$时代, 'tribal');
    assert.equal(Object.values(back.state.文明.末日志)[0].复兴于, '复兴之年');
    // 走回定居，失传的东西回到范围里，按四折找回。
    const again = structuredClone(back.state);
    again.科研.$时代 = 'settled';
    again.科研.申报.立项 = ['seam_language'];
    const restart = settle(index, again);
    assert.ok(restart.state.科研.在研.seam_language, texts(restart));
    assert.equal(restart.state.科研.在研.seam_language.花费, 120, '三百的四折');
});

test('归零：废土里止不住跌的，坠深从废土翻成归零，复兴只回得到中世纪', () => {
    const st = world({ mastered: MASTERED, stable: 15 });
    st.科研.申报.末日 = '瘟疫';
    const crashed = run(st);
    assert.equal(Object.values(crashed.文明.末日志)[0].坠深, '废土');

    // 稳定与开放跌到底：推进力压在 30，连着三轮起不来。
    const sinking = structuredClone(crashed);
    sinking.文明.稳定 = 0;
    sinking.文明.开放 = 0;
    assert.equal(run(sinking).文明.推进力, 30);
    let moving = run(sinking);
    assert.equal(Object.values(moving.文明.末日志)[0].坠深, '废土', '刚跌下去还不算');
    moving = round(round(round(moving)));
    const log = Object.values(moving.文明.末日志)[0];
    assert.equal(log.坠深, '归零');
    assert.equal(log.逆向工程, true, '带着遗存');
    assert.ok(moving.科研.上轮.事件.some(line => line.includes('坠到了归零')));

    // 复兴：人口与稳定回来，也只回得到中世纪。
    const ready = structuredClone(moving);
    ready.文明.稳定 = 40;
    ready.文明.人口 = 4000;
    ready.科研.申报.复兴 = '一个还记得名字的老人';
    assert.equal(settle(index, ready).state.文明.时代, '中世纪');
});

test('归零：稳定一次就跌到十以下，一坠到底；把遗存全造回来才算逆向工程', () => {
    const st = world({ mastered: MASTERED, stable: 5 });
    st.科研.申报.末日 = '瘟疫';
    const crashed = run(st);
    const log = Object.values(crashed.文明.末日志)[0];
    assert.equal(log.坠深, '归零');
    assert.equal(log.逆向工程, true, '带着遗存，可以做逆向工程');

    const plain = structuredClone(crashed);
    plain.文明.稳定 = 40;
    plain.文明.人口 = 4000;
    plain.科研.申报.复兴 = '地窖里翻出祖上的图纸';
    const medieval = settle(index, plain);
    assert.equal(medieval.state.文明.时代, '中世纪');

    const undone = structuredClone(crashed);
    undone.文明.稳定 = 40;
    undone.文明.人口 = 4000;
    undone.科研.$已掌握 = [...undone.科研.$遗存];
    undone.科研.申报.复兴 = '地窖里翻出祖上的图纸';
    const back = settle(index, undone);
    assert.equal(back.state.文明.时代, '部落', '遗存全造回来，一步回到坠落前');
});

// ---------- 建造与造物 ----------

test('造物：奇观编入之后要建，建成之前不加成，建成之后才并进修正', () => {
    let st = run(world({ designs: WONDER }));
    assert.deepEqual(st.文明.造物.金字塔, { 类别: 'wonder', 解锁节点: '', 状态: '在建', 进度: 0, 花费: 2560, 建成纪年: '' });
    assert.equal(st.文明.修正.文化, undefined, '还在建，加成先不那么算');
    for (let at = 0; at < 7; at++) st = round(st);
    assert.equal(st.文明.造物.金字塔.状态, '在建');
    assert.equal(st.文明.造物.金字塔.进度, 7 * 320);
    st = round(st);
    assert.equal(st.文明.造物.金字塔.状态, '建成');
    assert.equal(st.文明.修正.文化, 10);
    assert.ok(st.科研.上轮.完成.includes('金字塔'));
});

test('造物：建筑与节日是风物，不兴土木；星海的巨构设计吃合金', () => {
    const styled = run(world({ designs: STYLE }));
    assert.deepEqual(styled.文明.造物, {});

    const star = run(world({ era: 'interstellar', mastered: ['mega_engineering'], designs: { b2c3d4e5f6a1: { 类: 'megastructure', 名: '戴森球', 效: { 能量: 20 } } } }));
    assert.equal(star.文明.造物.戴森球.花费, 9600, '十二轮 × 每轮八百合金');
});

test('造物：建成的东西跟着树上的巨构一起记进文明造了什么', () => {
    let st = run(world({ era: 'interstellar', mastered: ['mega_engineering'] }));
    st.科研.申报.立项 = ['gigastructural_constructs'];
    st = run(st);
    for (let at = 0; at < 13 && st.科研.在研.gigastructural_constructs; at++) st = round(st);
    assert.deepEqual(st.文明.造物['超级巨构工程资质'], {
        类别: 'megastructure', 解锁节点: 'gigastructural_constructs', 状态: '建成', 进度: 10000, 花费: 10000, 建成纪年: '',
    });
});

// ---------- 时代树 ----------

test('时代树：废土里的复兴与归零各写着真去处，不是「previous」', () => {
    const st = world({ mastered: MASTERED, stable: 15 });
    st.科研.申报.末日 = '瘟疫';
    const crashed = run(st);
    const exits = exitProgress(index, crashed).map(exit => [exit.kind, exit.to, exit.name]);
    assert.deepEqual(exits, [['revival', 'tribal', '部落'], ['zeroing', 'medieval', '中世纪']]);
});

test('时代树：现在的、走过的、坠落的方向、复兴的去处各是各的', () => {
    const st = world({ mastered: MASTERED, stable: 15 });
    st.科研.申报.末日 = '瘟疫';
    const crashed = run(st);
    const model = eraTreeModel(index, crashed);
    assert.deepEqual(model.acts.map(act => act.id), ['germination', 'prehistory', 'civilization', 'stars', 'ascension', 'wasteland']);
    const row = id => model.byId.get(id);
    assert.equal(row('lost_settlements').now, true);
    assert.equal(row('lost_settlements').revive, false, '自己不是复兴的去处');
    assert.equal(row('tribal').revive, true, '坠落起点的前一个主流时代标作复兴的去处');
    assert.equal(row('settled').walked, true, '落过笔的时代是走过的');
    assert.equal(row('classical').now, false);
    // 还在原时代时：坠向的那一个废土另色标出。
    const before = eraTreeModel(index, world({ mastered: MASTERED, stable: 15 }));
    assert.equal(before.byId.get('lost_settlements').doom, true);
    assert.equal(before.byId.get('settled').now, true);
});

test('时代树：出路亮着的那个时代写着「可去」，停住时一个也不亮', () => {
    const era = index.eras.get('settled');
    const own = index.nodes.filter(node => node.era === 'settled' && (era.count_fields ?? era.scope ?? []).includes(node.field) && !node.workshop);
    const ready = run(world({ mastered: own.map(node => node.id) }));
    assert.equal(ready.文明.状态, '前进');
    const model = eraTreeModel(index, ready);
    assert.equal(model.byId.get('classical').open, true);
    assert.equal(model.byId.get('settled').open, false, '自己不算可去');

    // 停住的时代：出路冻着，一个也不亮。
    const frozen = structuredClone(ready);
    frozen.文明.状态 = '停滞';
    assert.equal(eraTreeModel(index, frozen).byId.get('classical').open, false);
});
