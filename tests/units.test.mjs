// 量纲与每轮产出的单元测试：node --test tests/*.test.mjs
//
// 三件事在这里过：词表的单位与基数、每轮产出的算法（含幕内换名）、以及靠合金建起来的巨构与史前幕的口粮。
// 目录用插件自带的 data/catalog.json，变量树用卡的那一份空白种子。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { countText, indexCatalog, settle } from '../engine.mjs';

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
const index = indexCatalog(catalog);
const seed = () => JSON.parse(readFileSync(new URL('../../02-开场白与向导/初始变量.json', import.meta.url), 'utf8'));

function world({ era = 'interstellar', mastered = [], focus, designs, sprouts } = {}) {
    const st = seed();
    st.文明.时代 = '';
    st.科研.$时代 = era;
    st.科研.$已掌握 = [...mastered];
    if (focus) st.文明.起始侧重 = focus;
    if (designs) st.文明.$设计 = designs;
    if (sprouts) st.科研.新芽 = sprouts;
    return st;
}
const run = (st, pass) => settle(index, st, pass).state;
const round = (st, pass) => settle(index, st, { round: true, ...pass }).state;

test('词表：每条都有单位与基数，百分比都写明了乘在谁身上', () => {
    const terms = catalog.vocabulary.terms;
    assert.equal(terms.length, 23);
    for (const term of terms) {
        assert.equal(typeof term.unit, 'string', term.name);
        assert.ok(Object.hasOwn(term, 'base'), term.name);
        if (term.kind !== '百分比') continue;
        const bases = Object.values(term.base ?? {}).flat().filter(Boolean);
        assert.ok(bases.length, `${term.name} 是百分比却没人可乘`);
    }
    // 星海那四条产出都得有基线，不然奇观巨构的加成又空转。
    for (const name of ['能量', '矿物', '合金', '凝聚力']) {
        assert.ok(index.terms.get(name)?.base?.stars, name);
        const eras = catalog.eras.filter(era => era.baseline?.[name]);
        assert.ok(eras.length >= 3, `${name} 没有基线`);
    }
});

test('资源：星海四条产出照基线出，合金没加成时就是原数', () => {
    const st = run(world({ mastered: ['mega_engineering'] }));
    assert.deepEqual(Object.keys(st.文明.资源).sort(), ['合金', '凝聚力', '工程研究', '物理研究', '社会研究', '能量', '矿物'].sort());
    assert.equal(st.文明.资源.合金, 800);
    assert.equal(st.文明.资源.物理研究, 800);
});

test('资源：巨构给的合金加成真的乘在合金产出上', () => {
    const bare = run(world({ mastered: ['mega_engineering'] }));
    const made = run(world({ mastered: ['mega_engineering'], designs: { mega00000001: { 类: 'megastructure', 名: '试作环', 效: { 合金: 10 } } } }));
    // 编入之后先要建，建之前不加成。
    assert.equal(made.文明.造物.试作环.状态, '在建');
    assert.equal(made.文明.修正.合金, undefined);
    assert.equal(bare.文明.修正.合金, undefined);
    // 建成之后合金产出跟着涨一成。
    const built = { ...structuredClone(made), 文明: { ...structuredClone(made.文明) } };
    built.文明.造物.试作环 = { ...made.文明.造物.试作环, 状态: '建成', 进度: made.文明.造物.试作环.花费 };
    const after = run(built);
    assert.equal(after.文明.修正.合金, 10);
    assert.equal(after.文明.资源.合金, 880);
});

test('资源：文明层的加成到了星海换成那边的叫法，几条一起抬同一样产出', () => {
    // 求真把科研抬成研究；经济指数在星海打到能量上。
    const keen = run(world({ mastered: [], focus: '求真' }));
    assert.equal(keen.文明.资源.物理研究, 880);
    const trading = run(world({ mastered: [], focus: '重商' }));
    assert.equal(trading.文明.修正.能量, 10, '重商的经济指数到了星海就是能量');
    assert.equal(trading.文明.资源.能量, 990);
    // 崇文把文化抬成凝聚力：文化在星海乘凝聚力。
    const arts = run(world({ mastered: [], focus: '崇文' }));
    assert.equal(arts.文明.资源.凝聚力, 286);
});

test('资源：文明幕的食物按人头现算，一万人的文明每轮一百份', () => {
    const st = seed();
    st.科研.$时代 = 'settled';
    st.文明.时代 = '';
    st.文明.人口 = 10_000;
    const made = run(st);
    assert.equal(made.文明.资源.食物, 100);
});

test('资源：史前幕三样都摆得出来，进化点不算每轮产出', () => {
    const st = run(world({ era: 'tribal' }));
    assert.deepEqual(st.文明.资源, { 食物: 20, 文化: 20, 科研产出: 15, 生产力: 10 });
    assert.ok(!('进化点' in st.文明.资源));
});

test('口粮：史前幕留一颗芽要十份，二十份口粮一轮只够两颗', () => {
    const sprout = name => ({ 类型: '思想', 小类: '制度', 名称: name, 父节点: 'bio_cell', 缘起: '试', 说明: '试', 效果: { 稳定: 3 }, 提出岁: 0 });
    const st = world({ era: 'tribal', sprouts: { 芽1: sprout('火塘议会'), 芽2: sprout('长冬节'), 芽3: sprout('航海学堂') } });
    const after = settle(index, st, { directives: '【科研台·留芽】芽1\n【科研台·留芽】芽2\n【科研台·留芽】芽3' });
    const made = after.state;
    assert.deepEqual(Object.keys(made.科研.$新枝).sort(), ['枝1', '枝2']);
    assert.match(after.log.map(line => line.text).join('|'), /口粮只剩 0 点，留一颗要 10 点/);
    assert.equal(made.科研.新芽.芽3.名称, '航海学堂', '没留成的芽还在');

    // 文明幕不拿口粮换：同样的三颗芽，到了定居就都留得下。
    const later = world({ era: 'settled', sprouts: { 芽1: sprout('火塘议会'), 芽2: sprout('长冬节'), 芽3: sprout('航海学堂') } });
    assert.equal(Object.keys(settle(index, later, { directives: '【科研台·留芽】芽1\n【科研台·留芽】芽2\n【科研台·留芽】芽3' }).state.科研.$新枝).length, 3);

    // 生命萌芽幕还没有口粮这一档：不拿食物卡它。
    const cell = world({ era: 'protoplasm', sprouts: { 芽1: sprout('火塘议会'), 芽2: sprout('长冬节'), 芽3: sprout('航海学堂') } });
    const early = settle(index, cell, { directives: '【科研台·留芽】芽1\n【科研台·留芽】芽2\n【科研台·留芽】芽3' });
    assert.equal(Object.keys(early.state.科研.$新枝).length, 3);
    assert.ok(!early.log.some(line => line.text.includes('口粮')));
});

test('部件的芽花进化点：五十点，不拿口粮换；不够就留不下，芽还在', () => {
    const part = name => ({ 类型: '部件', 小类: '', 名称: name, 父节点: 'bio_cell', 缘起: '试', 说明: '试', 效果: { 攻击: 1 }, 提出岁: 0 });
    const sprouts = { 芽1: part('硬壳'), 芽2: part('长爪') };
    const broke = world({ era: 'tribal', sprouts });
    const refused = settle(index, broke, { directives: '【科研台·留芽】芽1' });
    assert.deepEqual(refused.state.科研.$新枝, {});
    assert.equal(refused.state.科研.新芽.芽1.名称, '硬壳', '没留成的芽还在');
    assert.deepEqual(refused.log.map(line => line.text), ['留芽「硬壳」未受理：留下这件部件要 50 点进化点，手上只有 0 点。']);
    assert.ok(!refused.log.some(line => line.text.includes('口粮')), '部件不谈口粮');

    // 手上有九十点：留得下第一件，花掉五十；第二件就不够了。
    const rich = world({ era: 'tribal', sprouts });
    rich.科研.进化点 = 90;
    const kept = settle(index, rich, { directives: '【科研台·留芽】芽1\n【科研台·留芽】芽2' });
    assert.deepEqual(Object.keys(kept.state.科研.$新枝), ['枝1']);
    assert.equal(kept.state.科研.$新枝.枝1.阶段, '长成');
    assert.equal(kept.state.科研.进化点, 40);
    assert.match(kept.log.map(line => line.text).join('|'), /留下部件「硬壳」，花 50 点进化点/);
});

test('巨构：星级时代的巨构能立项，靠合金一轮一轮建起来', () => {
    const st = run(world({ mastered: ['mega_engineering'] }));
    assert.ok(st.科研.可立项.some(item => item.ID === 'gigastructural_constructs'));
    const began = settle(index, st, { directives: '【科研台·立项】gigastructural_constructs' });
    assert.match(began.log.map(line => line.text).join('|'), /动工「超级巨构工程资质」/);
    assert.equal(began.state.科研.在研.gigastructural_constructs.花费, 10000);

    let moving = began.state;
    let rounds = 0;
    while (moving.科研.在研.gigastructural_constructs && rounds < 40) {
        moving = round(moving);
        rounds += 1;
    }
    // 一万合金，每轮八百：十二轮多一点，第十三轮落成。
    assert.equal(rounds, 13);
    assert.ok(moving.科研.$已掌握.includes('gigastructural_constructs'));
    assert.deepEqual(moving.科研.上回.完成, ['超级巨构工程资质']);
});

test('巨构：不能靠叙事申报凭空完成', () => {
    const st = run(world({ mastered: ['mega_engineering'] }));
    st.科研.申报.完成 = ['gigastructural_constructs'];
    const claim = settle(index, st);
    assert.match(claim.log.map(line => line.text).join('|'), /走研究与动工的东西，进度到了才算完成/);
    assert.ok(!claim.state.科研.$已掌握.includes('gigastructural_constructs'));
});

test('大数：人口按万与亿进位，顶栏不挂十五位数', () => {
    assert.equal(countText(300), '300');
    assert.equal(countText(4000), '4000');
    assert.equal(countText(150000), '15万');
    assert.equal(countText(3000000), '300万');
    assert.equal(countText(30000000), '3000万');
    assert.equal(countText(400000000), '4亿');
    assert.equal(countText(100000000000), '1000亿');
    assert.equal(countText(150000000), '1.5亿');
});
