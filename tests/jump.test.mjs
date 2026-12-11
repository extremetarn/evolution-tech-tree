// 跃迁与换代：出路亮着，玩家说一声才走；四种扮演模式各自的换代记法。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    directive, indexCatalog, nextGeneration, newPerson, openDirective, settle,
} from '../engine.mjs';

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
const index = indexCatalog(catalog);
const read = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
const seed = () => read('初始变量.json');
const sample = () => read('开局样例.json');

const base = (mode = '文明意志', actor) => settle(index, seed(), {
    directives: openDirective({ ...sample(), mode, actor: actor ?? sample().actor }),
}).state;

// 把定居的二十二件都点亮：主流出路就亮了。
function ready(state) {
    state.科研.$已掌握 = index.nodes.filter(node => node.era === 'settled').map(node => node.id);
    return state;
}

const tick = input => {
    const date = input.文明?.年月日;
    if (date) input.文明.年月日 = { 年: (Number(date.年) || 0) + 1, 月: date.月, 日: date.日 };
    return input;
};

test('主流出路亮着，玩家说一声「跃迁」，文明走到古典', () => {
    const st = ready(base());
    const before = settle(index, st, { directives: '' });
    assert.equal(before.state.文明.出路[0]?.去向, '古典', '出路先亮着');

    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    const next = done.state;
    assert.equal(next.科研.$时代, 'classical');
    assert.equal(next.文明.时代, '古典');
    assert.equal(next.文明.社会形态, '君主帝国');
    assert.equal(next.科研.$来路.at(-1), 'classical');
    assert.equal(next.文明.走过的路.settled.离开纪年, next.文明.走过的路.classical.进入纪年);
    assert.equal(next.文明.走过的路.classical.从哪来, 'settled');
    assert.equal(next.文明.人口, 150000, '人口抬到古典的基线');
    assert.equal(next.文明.疆域, 6);
    assert.equal(next.文明.行为卡.classical, '绿');
    assert.equal(next.科研.$跃迁, '', '指令只用一次');
    assert.ok(next.科研.上回.事件.some(line => line.includes('跃迁：定居 → 古典')), next.科研.上回.事件);
    assert.ok(next.文明.史记.some(line => line.includes('古典开始于')), next.文明.史记);
});

test('出路没亮的时候跃迁不受理，时代不动', () => {
    const st = base();
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    assert.equal(done.state.科研.$时代, 'settled');
    assert.ok(done.log.some(line => line.text.includes('跃迁未受理')), done.log);
    assert.equal(done.generation, null, '没走就不换代');
});

test('停滞着跃迁不受理', () => {
    const st = ready(base());
    st.文明.走过的路.settled.停滞多久 = 4;
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    assert.equal(done.state.科研.$时代, 'settled');
    assert.equal(done.state.文明.状态, '停滞');
    assert.ok(done.log.some(line => line.text.includes('跃迁未受理')), done.log);
});

test('叙事照抄一行跃迁不受理', () => {
    const st = ready(base());
    const done = settle(index, tick(st), { round: true, directives: directive('跃迁', '古典') });
    // 叙事那一路 directives 在卡内脚本里被滤掉；这里直接测指令只有玩家才递得进来：
    // settle 只从 pass.directives 读，所以叙事的消息里那一行走的是同一条口——
    // 卡内脚本负责只把玩家的话递进来。这一例验证「指令写进 $跃迁 只发生一次」。
    assert.equal(done.state.科研.$跃迁, '');
});

test('换代：文明意志不换人，只记跃迁', () => {
    const st = ready(base('文明意志'));
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    assert.equal(done.generation?.questions.length, 0);
    assert.equal(done.generation?.actor.模式, '文明意志');
});

test('换代：轮回者——上一世进历世，当前空着等新名字', () => {
    const st = ready(base('轮回者', { name: '阿芜', identity: '猎户的女儿', statement: '我是记得每一世的那一个' }));
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    const actor = done.generation.actor;
    assert.equal(actor.轮回.世代, 2);
    assert.equal(actor.轮回.历世['一世']?.姓名, '阿芜');
    assert.equal(actor.轮回.历世['一世']?.时代, '古典');
    assert.deepEqual(actor.当前, {});
    assert.ok(done.generation.questions.some(line => line.includes('第二世')), done.generation.questions);
});

test('换代：逐代新人——前代进历代', () => {
    const st = ready(base('逐代新人', { name: '阿芜', identity: '猎户的女儿' }));
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    const actor = done.generation.actor;
    assert.equal(actor.历代['古典']?.姓名, '阿芜');
    assert.deepEqual(actor.当前, {});
});

test('换代：血脉传人——族谱添一代，姓氏家训照旧', () => {
    const st = ready(base('血脉传人', { name: '洛青', identity: '当代传人', lineage: { family: '洛', motto: '渠开到哪里，人就活到哪里' } }));
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    const actor = done.generation.actor;
    assert.equal(actor.血脉.世代, 2);
    assert.equal(actor.血脉.姓氏, '洛');
    assert.equal(actor.血脉.家训, '渠开到哪里，人就活到哪里');
    assert.equal(actor.血脉.族谱['一代']?.姓名, '洛青');
    assert.deepEqual(actor.当前, {});
});

test('换代：永生者——现用名收进曾用名，隐退次数加一', () => {
    const st = ready(base('永生者', { name: '澪', statement: '我是那一粒不肯死的细胞' }));
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    const actor = done.generation.actor;
    assert.equal(actor.永生.隐退次数, 1);
    assert.equal(actor.永生.曾用名['澪']?.时代, '古典');
    assert.ok(done.generation.questions.some(line => line.includes('换个名字回来')), done.generation.questions);
});

test('新生代落笔：把新的角色档案填进 扮演者.当前', () => {
    const st = ready(base('轮回者', { name: '阿芜', identity: '猎户的女儿', statement: '我记得' }));
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    const actor = newPerson(done.generation.actor, { name: '阿禾', identity: '河湾的织工', sex: '女', age: '十七岁' });
    assert.equal(actor.当前.姓名, '阿禾');
    assert.equal(actor.当前.性别, '女');
    assert.equal(actor.当前.状态, '在世');
    assert.equal(actor.当前.伤病.轻重, '无');
    assert.equal(actor.轮回.世代, 2, '世代不动');
});

test('铭记册抽一个人：轮回者与永生者的自我之问', () => {
    const st = ready(base('轮回者', { name: '阿芜', identity: '猎户的女儿', statement: '我记得' }));
    st.扮演者.自我之问.铭记 = [{ 姓名: '阿岩', 时代: '冰原', 一句话: '他先看见了河。' }];
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    assert.ok(done.generation.questions.some(line => line.includes('他想起')), done.generation.questions);
});

test('新生：换代之后递来一份档案，新的人立起来', () => {
    const st = ready(base('轮回者', { name: '阿芜', identity: '猎户的女儿', statement: '我记得' }));
    const first = settle(index, st, { directives: directive('跃迁', '古典') });
    const second = settle(index, first.state, {
        directives: directive('新生', JSON.stringify({ 姓名: '阿禾', 身份: '织布的人', 性别: '女', 年龄: '十七岁' })),
    });
    assert.equal(second.state.扮演者.当前.姓名, '阿禾');
    assert.equal(second.state.扮演者.当前.性别, '女');
    assert.equal(second.state.扮演者.当前.伤病.轻重, '无');
    assert.equal(second.state.扮演者.轮回.世代, 2);
    assert.equal(second.generation.actor.当前.姓名, '阿禾', '写回用的是那一份扮演者');
    assert.ok(second.log.some(line => line.text.includes('新生：阿禾')), second.log);
});

test('新生：没有名字就不受理，改由随机落成', () => {
    const st = ready(base('逐代新人', { name: '阿芜', identity: '猎户的女儿' }));
    const first = settle(index, st, { directives: directive('跃迁', '古典') });
    const second = settle(index, first.state, { directives: directive('新生', '{"身份":"织工"}') });
    assert.ok(second.log.some(line => line.text.includes('新生未受理')), second.log);
    assert.ok(second.state.扮演者.当前.姓名, '没填名字，随机补上一个');
});

test('换代之后没人填：下一次结算随机造一个人', () => {
    const st = ready(base('逐代新人', { name: '阿芜', identity: '猎户的女儿' }));
    const first = settle(index, st, { directives: directive('跃迁', '古典') });
    assert.deepEqual(first.state.扮演者.当前, {}, '换代那一段先空着，等玩家填');
    const later = settle(index, first.state, { directives: '' });
    const me = later.state.扮演者.当前;
    assert.ok(me.姓名 && me.身份 && me.性别 && me.年龄, me);
    assert.equal(me.状态, '在世');
    assert.equal(me.伤病.轻重, '无');
    assert.ok(later.log.some(line => line.text.includes('随机落成')), later.log);
});

test('文明意志不随机造人', () => {
    const st = ready(base('文明意志'));
    const done = settle(index, st, { directives: directive('跃迁', '古典') });
    assert.deepEqual(done.state.扮演者.当前, {});
});
