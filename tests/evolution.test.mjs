// 进化点与购买的单元测试：node --test tests/*.test.mjs
//
// 从原生质开局一路玩到部落，钉住这条路上的每一环：单细胞是起点、日子往前走就攒进化点、买部件扣点与折扣、
// 六项能力跟着部件重算、出路亮了才能走、走出生命萌芽时定种。数据用插件自带的 data/，变量树用卡的那一份空白种子。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { EVOLUTION, diff, indexCatalog, nodeStates, openDirective, parseDirectives, settle } from '../engine.mjs';

const index = indexCatalog(JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')));
const read = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
const seed = () => read('初始变量.json');

// 草原上的一族：腿线与耳线便宜（八折），环境特化是疾风之足。
const PHILOSOPHY = { name: '雪中不弃', text: '靠互相取暖活下来的民族，相信没有人该被丢在雪里', effect: '稳定' };
const CRAFT = { name: '火种罐', text: '封着火种的陶罐，搬一回家就把火带上' };
const choices = (era = 'protoplasm', extra = {}) => ({
    era, mode: '文明意志',
    race: { name: '霜耳族', origin: 'steppe', diet: '杂食', ...(era === 'protoplasm' || era === 'awakening' ? {} : { parts: ['bio_ear_1'], philosophy: PHILOSOPHY, ...(era === 'tribal' ? {} : { craft: CRAFT }) }) },
    civ: { name: '河阳', home: '河湾', focus: '求真', record: [] },
    social: '部落联盟',
    ...structuredClone(extra),
});
const open = (era = 'protoplasm', extra) => settle(index, seed(), { directives: openDirective(choices(era, extra)) });
const lines = result => result.log.map(line => line.text);
const refused = result => result.log.filter(line => line.level === 'reject').map(line => line.text);

// 走一段岁月：叙事把日子往前拨一亿年（生命萌芽的尺度），带着这一回的申报。
function age(state, declared = {}, years = 100_000_000) {
    const input = structuredClone(state);
    Object.assign(input.科研.申报, structuredClone(declared));
    input.文明.年月日 = { 年: input.文明.年月日.年 + years, 月: 1, 日: 1 };
    return settle(index, input, { round: true });
}
// 玩家的话里带着几行购买指令（或别的指令）：不推进时间，只受理指令。
const told = (state, directives) => settle(index, state, { directives });
const buy = (state, refs) => told(state, refs.map(id => `【科研台·购买】${id}`).join('\n'));
const points = state => state.科研.进化点;
const owned = state => state.种族.$已掌握;
const traits = state => state.种族.特性;
const sells = state => state.科研.可购买.map(item => `${item.ID}:${item.花费}`);

test('原生质开局：单细胞已经在了，多细胞列在可购买里，进化点从零攒起', () => {
    const made = open();
    assert.deepEqual(refused(made), []);
    const cell = made.state;
    assert.deepEqual(owned(cell), ['bio_cell'], '单细胞是起点，不必买');
    assert.deepEqual(cell.科研.可购买, [{ ID: 'bio_multicell', 名称: '多细胞', 类别: '主干', 花费: 15 }]);
    assert.equal(points(cell), 0);
    assert.deepEqual(cell.科研.可立项, []);
    assert.deepEqual(cell.文明.出路, []);
    const states = nodeStates(index, cell);
    assert.deepEqual(
        ['bio_cell', 'bio_multicell', 'bio_bilateral', 'bio_ear_1', 'bio_adapt_runner', 'bio_adapt_drought'].map(id => states.get(id)),
        ['learned', 'buy', 'locked', 'locked', 'locked', 'locked'],
    );
});

test('哪一朝开局，单细胞都是亮着的', () => {
    for (const era of ['protoplasm', 'awakening', 'tribal', 'settled', 'classical', 'interstellar']) {
        const made = open(era);
        assert.deepEqual(refused(made), [], era);
        assert.ok(owned(made.state).includes('bio_cell'), era);
        assert.equal(nodeStates(index, made.state).get('bio_cell'), 'learned', era);
    }
    // 觉醒开局到前五节，部落及之后十节全在。
    assert.equal(owned(open('awakening').state).length, 5);
    assert.equal(owned(open('tribal').state).length, 11, '十节主干，加上挑中的一件');
});

test('开局没用完的进化点带进这一局；文明与星海里物种定了型，不再攒', () => {
    // 草原的种族挑了灵耳：原价 25，八折 20。剩下来的带进这一局。
    assert.equal(points(open('tribal').state), 780);
    assert.equal(points(open('settled').state), 780);
    assert.equal(points(open('interstellar').state), 780);
    // 原生质与觉醒没有部件可挑：从零攒起。
    assert.equal(points(open('protoplasm').state), 0);
    assert.equal(points(open('awakening').state), 0);

    const settled = open('settled').state;
    const input = structuredClone(settled);
    input.文明.年月日 = { 年: 41, 月: 1, 日: 1 };
    input.科研.申报.进化 = ['进食', '活下来'];
    const later = settle(index, input, { round: true }).state;
    assert.equal(points(later), 780, '文明幕不攒，报了来由也不攒');
    assert.deepEqual(later.科研.上回.事件, ['这一回过去了 40 年。'], '日子照拨过的记，从开局那一天起算');
    // 定种之后主干与血统线不在范围里：没有买得了的部件。
    assert.deepEqual(settled.科研.可购买, []);
});

test('攒点：日子往前走就攒，报了来由再加；同一场戏不攒，停住的时代减半', () => {
    const cell = open().state;
    const first = age(cell);
    assert.equal(points(first.state), EVOLUTION.base.germination);
    // 头一回从开局那一天起算：一开笔就跨过一亿年，照一亿年记。
    assert.equal(first.state.科研.$岁, 100000000);
    assert.deepEqual(first.state.科研.上回.事件, ['攒下 50 点进化点，手上有 50 点。', '这一回过去了 1亿 年。']);
    // 来由报几样加几样，重复的只算一次。
    const fed = age(first.state, { 进化: ['进食', '结群', '进食'] }).state;
    assert.equal(points(fed), 50 + 50 + EVOLUTION.sources.进食 + EVOLUTION.sources.结群);
    assert.ok(fed.科研.上回.事件.includes('攒下 75 点进化点（进食、结群），手上有 125 点。'));
    assert.ok(fed.科研.上回.事件.includes('这一回过去了 1亿 年。'), '上了亿年的照进位说');
    // 报了表里没有的来由：那一样不算，说一声四样是哪四样。
    const odd = age(fed, { 进化: ['打仗'] }).state;
    assert.equal(points(odd), 175);
    assert.deepEqual(odd.科研.上回.事件, ['攒下 50 点进化点，手上有 175 点。', '进化点的来由只有进食、活下来、结群、迁到新的地形四样。', '这一回过去了 1亿 年。']);
    // 同一场戏：日子没动，进化点不攒，来由也不算。
    const same = settle(index, { ...structuredClone(odd), 科研: { ...structuredClone(odd.科研), 申报: { ...structuredClone(odd.科研.申报), 进化: ['进食'] } } }, { round: true }).state;
    assert.equal(points(same), 175);
    assert.deepEqual(same.科研.上回.事件, []);
    // 只受理指令的哪一回（玩家的操作、插件的写入）不攒。
    assert.equal(points(told(odd, '去湖边。').state), 175);

    // 推进力压在门槛下的时代停住了：一段岁月上亿年，一开笔就压够了年头，时代停住，进化点减半。
    const low = structuredClone(cell);
    low.文明.稳定 = 0;
    low.文明.开放 = 0;
    const stalled = age(low).state;
    assert.equal(stalled.文明.状态, '停滞');
    assert.equal(points(stalled), 25);
    assert.ok(stalled.科研.上回.事件.some(line => line.startsWith('时代停住了')));
    // 连着几回日子不动（上一回读到的日子已经记下，这一回还写同一天），提醒一声演化也要时间。
    let still = structuredClone(open().state);
    still.科研.$停时 = 2;
    still.文明.$上次 = { ...still.文明.年月日 };
    const quiet = settle(index, still, { round: true }).state;
    assert.equal(quiet.科研.$停时, 3);
    assert.deepEqual(quiet.科研.上回.事件, ['日子一直没有往前走：演化也要时间，进化点攒不起来。该把年月日往前拨一拨了。']);
});

test('早先的局里没有单细胞：哪一回结算都补上，写回里带着这一笔', () => {
    const old = seed();
    old.科研.$时代 = 'protoplasm';
    old.文明.时代 = '原生质';
    old.文明.幕 = '生命萌芽';
    old.种族.起源环境 = '温带草原';
    const healed = settle(index, old).state;
    assert.deepEqual(owned(healed), ['bio_cell']);
    assert.deepEqual(sells(healed), ['bio_multicell:15']);
    assert.equal(nodeStates(index, healed).get('bio_cell'), 'learned');
    // 已经有了的不重复补；开局时给了的，这里不动。
    assert.deepEqual(owned(settle(index, structuredClone(healed)).state), ['bio_cell']);
    assert.deepEqual(owned(open('settled').state).filter(id => id === 'bio_cell'), ['bio_cell']);
    // 写回里带着这一笔：种族的已掌握是从头建出来的。
    assert.ok(diff(old, healed).some(item => item.path.join('/') === '种族/$已掌握'), diff(old, healed).map(item => item.path.join('/')));
});

test('购买：玩家的一行指令，扣点、长出部件；便宜的血统线八折，认编号也认名字', () => {
    const started = age(open().state).state;
    const bought = buy(started, ['多细胞']);
    assert.deepEqual(lines(bought), ['买下「多细胞」，花 15 点进化点。']);
    assert.deepEqual(owned(bought.state), ['bio_cell', 'bio_multicell']);
    assert.equal(points(bought.state), 35);
    // 玩家的指令这一回不推进时间，但长出了什么要给叙事看见。
    assert.deepEqual(bought.state.科研.上回.完成, ['多细胞']);
    assert.ok(bought.state.科研.上回.事件.includes('长出了「多细胞」，花掉 15 点进化点，手上还有 35 点。'));
    assert.deepEqual(parseDirectives('往浅滩去。\n【科研台·购买】多细胞\n【科研台·立项】seam_fire'), [{ kind: '购买', ref: '多细胞' }, { kind: '立项', ref: 'seam_fire' }]);
    // 已经长在身上的不再收钱，也不记一笔。
    const again = buy(bought.state, ['bio_multicell']);
    assert.deepEqual(again.log, []);
    assert.equal(points(again.state), 35);
    assert.deepEqual(again.state.科研.上回, bought.state.科研.上回);

    const shaped = buy(age(bought.state).state, ['两侧对称']).state;
    assert.equal(points(shaped), 65);
    // 草原的种族：耳线八折，眼线照原价；脊索是主干。按价钱排，同价的按树上的先后。
    assert.deepEqual(sells(shaped), ['bio_ear_1:20', 'bio_notochord:25', 'bio_eye_1:25']);
    const ears = buy(shaped, ['灵耳']).state;
    assert.equal(points(ears), 45);
    assert.deepEqual(traits(ears), { 攻击: 0, 社交: 0, 生命: 0, 速度: 0, 潜行: 1, 感知: 1 }, '六项能力是各部件能力之和');
});

test('买不了的：钱不够、前置没到、别家的环境特化、不是买来的东西——各说各的缘由，钱一分不动', () => {
    const cell = open().state;
    const broke = buy(cell, ['bio_multicell']);
    assert.deepEqual(lines(broke), ['购买「多细胞」未受理：要 15 点进化点，手上只有 0 点。']);
    assert.deepEqual(owned(broke.state), ['bio_cell']);
    assert.equal(points(broke.state), 0);

    const rich = age(age(cell).state).state;
    const no = buy(rich, ['bio_tetrapod', 'bio_claw_1', 'bio_adapt_gill', '没有这件', 'bio_cell']);
    assert.deepEqual(lines(no), [
        '购买「四足」未受理：前置还没满足。',
        '购买「利爪」未受理：前置还没满足。',
        '购买「水下呼吸」未受理：这是暖海礁域的环境特化，温带草原的种族买的是「疾风之足」。',
        '购买「没有这件」未受理：没有这件东西。',
    ]);
    assert.equal(points(no.state), 100);
    assert.deepEqual(owned(no.state), ['bio_cell']);
    // 环境特化要在四足之后：自家的那一条，前置没到时说的是前置。
    assert.deepEqual(lines(buy(rich, ['bio_adapt_runner'])), ['购买「疾风之足」未受理：前置还没满足。']);
    // 别的时代的东西不在范围里。
    assert.deepEqual(lines(buy(rich, ['bio_adapt_drought'])), ['购买「耐旱」未受理：不在原生质的范围里。']);

    // 定居的一局：研究与事件的东西不花进化点，不在这个时代范围里的也买不了。
    const settled = open('settled').state;
    assert.deepEqual(lines(told(settled, '【科研台·购买】seam_fire')), ['购买「用火」未受理：这一件走研究与动工，进度到了才算完成，不花进化点。']);
    assert.deepEqual(lines(told(settled, '【科研台·购买】bio_ear_2')), ['购买「动耳」未受理：不在定居的范围里。']);
    assert.equal(points(settled), 780);
});

test('叙事申报：完成一件部件当购买受理，钱照扣；申报购买也认；钱不够的不受理', () => {
    // 第一段岁月 50 点，买多细胞剩 35；第二段报了进食、结群，攒到 110，买两侧对称剩 90。
    let st = buy(age(open().state).state, ['bio_multicell']).state;
    st = buy(age(st, { 进化: ['进食', '结群'] }).state, ['bio_bilateral']).state;
    assert.equal(points(st), 90);
    // 第三段：完成灵耳（当购买）、购买夜视。
    const told2 = age(st, { 完成: ['bio_ear_1'], 购买: ['bio_eye_1'] });
    assert.deepEqual(refused(told2), []);
    assert.deepEqual(owned(told2.state), ['bio_cell', 'bio_multicell', 'bio_bilateral', 'bio_ear_1', 'bio_eye_1']);
    assert.equal(points(told2.state), 90 + 50 - 20 - 25);
    assert.deepEqual(told2.state.科研.上回.完成, ['灵耳', '夜视']);
    // 钱不够的不受理，东西不长：停住的时代一段岁月只攒 25 点，买下脊索就见底了，后面两件买不了。
    const poor = structuredClone(told2.state);
    poor.科研.进化点 = 0;
    poor.文明.稳定 = 0;
    poor.文明.开放 = 0;
    assert.deepEqual(lines(age(poor, { 完成: ['脊索'], 购买: ['胎纹', '角芽'] })), [
        '买下「脊索」，花 25 点进化点。',
        '购买「胎纹」未受理：要 25 点进化点，手上只有 0 点。',
        '购买「角芽」未受理：要 25 点进化点，手上只有 0 点。',
    ]);
    assert.ok(!owned(poor).includes('bio_skin_1'));
});

test('一路走通：原生质买齐主干 → 觉醒 → 买齐主干 → 部落定种', () => {
    let st = open().state;
    // 原生质：四段岁月。第一回 50 点，买多细胞。
    st = buy(age(st).state, ['bio_multicell']).state;
    assert.equal(points(st), 35);
    // 进食、结群：+75。两侧对称、灵耳（八折）、夜视。
    st = buy(age(st, { 进化: ['进食', '结群'] }).state, ['bio_bilateral', 'bio_ear_1', 'bio_eye_1']).state;
    assert.deepEqual([points(st), traits(st)], [45, { 攻击: 0, 社交: 0, 生命: 0, 速度: 0, 潜行: 1, 感知: 2 }]);
    // 迁到新的地形：+70。脊索；出路还没亮（四足没买）。
    st = buy(age(st, { 进化: ['迁到新的地形'] }).state, ['bio_notochord']).state;
    assert.equal(points(st), 90);
    assert.deepEqual(st.文明.出路, []);
    // 活下来：+65。四足、平衡尾；出路亮了。
    st = buy(age(st, { 进化: ['活下来'] }).state, ['bio_tetrapod', 'bio_tail_1']).state;
    assert.equal(points(st), 100);
    assert.deepEqual(st.文明.出路, [{ 去向: '觉醒', 类型: '主流', 进度: 5, 门槛: 5 }]);
    // 没亮的时候走不了；亮了由玩家说一声。
    assert.match(lines(told(open().state, '【科研台·跃迁】觉醒'))[0], /^跃迁未受理：没有叫「觉醒」的亮着的出路。/);

    const woke = told(st, '【科研台·跃迁】觉醒');
    assert.deepEqual(lines(woke), ['跃迁：原生质 → 觉醒。']);
    st = woke.state;
    assert.equal(st.科研.$时代, 'awakening');
    assert.deepEqual(st.文明.出路, []);
    assert.ok(sells(st).includes('bio_warmblood:35'), '前一幕没买完的血统线，这一幕照旧买得了');
    assert.equal(st.文明.军力, 0, '生命萌芽里还没有军力');

    // 觉醒：恒温 35、攀握的手 40、立体视觉 45、直立 50、大脑化 60，一共 230；路上顺带买了疾风之足、长腿、利爪。
    st = buy(age(st, { 进化: ['进食'] }).state, ['bio_warmblood']).state;
    assert.equal(points(st), 125);
    st = buy(age(st, { 进化: ['结群', '活下来'] }).state, ['bio_hands', 'bio_adapt_runner']).state;
    assert.deepEqual([points(st), traits(st).速度], [65, 3]);
    st = buy(age(st, { 进化: ['进食', '迁到新的地形'] }).state, ['bio_stereo_vision', 'bio_mind_1']).state;
    assert.equal(points(st), 100, '敏思要大脑化：没受理，钱没扣');
    st = buy(age(st, { 进化: ['进食', '活下来'] }).state, ['bio_upright', 'bio_leg_1']).state;
    assert.equal(points(st), 105);
    st = buy(age(st, { 进化: ['结群'] }).state, ['bio_brain', 'bio_claw_1']).state;
    assert.deepEqual([points(st), traits(st)], [85, { 攻击: 1, 社交: 0, 生命: 0, 速度: 4, 潜行: 1, 感知: 2 }]);
    assert.deepEqual(st.文明.出路, [{ 去向: '部落', 类型: '主流', 进度: 5, 门槛: 5 }]);

    // 走进部落：定种。攻击折进军力（8 + 1×3），社交折进稳定；样貌按长成的特征填上。
    const settledIn = told(st, '【科研台·跃迁】部落');
    assert.deepEqual(lines(settledIn), ['跃迁：觉醒 → 部落。']);
    st = settledIn.state;
    assert.equal(st.科研.$时代, 'tribal');
    assert.equal(st.文明.社会形态, '部落联盟');
    assert.equal(st.文明.人口, 300);
    assert.deepEqual([st.文明.军力, st.文明.稳定], [11, 60]);
    assert.deepEqual(st.种族.样貌, {
        耳: '兽耳', 眼: '大眼', 角: '无', 尾: '长尾', 翼: '无', 手: '爪形的指甲', 肤纹: '光滑', 体格: '长腿', 色域: '小麦色、栗棕',
    });
    assert.deepEqual(st.种族.种子, [], '一路买下来的部件都是种子，记在种族的已掌握里');
    // 部落里血统线还买得了，进化点照攒；这时长出来的攻击与社交，买下的那一刻就折算。
    assert.ok(sells(st).includes('bio_ear_2:60'));
    const before = age(st, { 进化: ['进食'] }).state;
    assert.equal(points(before), 145);
    st = buy(before, ['bio_horn_1']).state;
    assert.deepEqual([points(st), traits(st).攻击, st.文明.军力], [120, 2, 14]);
    assert.ok(st.科研.上回.事件.includes('长出了「角芽」，花掉 25 点进化点，手上还有 120 点。'));
});

test('定种之后再离开一次，不重复折算；样貌填过了就不再动', () => {
    let st = open().state;
    // 只买主干就走向部落：什么部件都没多长。
    for (const ref of ['bio_multicell', 'bio_bilateral', 'bio_notochord', 'bio_tetrapod', 'bio_warmblood', 'bio_hands', 'bio_stereo_vision', 'bio_upright', 'bio_brain']) {
        st = buy(age(st).state, [ref]).state;
        if (index.byId.get(ref).id === 'bio_tetrapod') st = told(st, '【科研台·跃迁】觉醒').state;
    }
    st = told(st, '【科研台·跃迁】部落').state;
    assert.deepEqual([st.文明.军力, st.文明.稳定], [8, 60]);
    // 一条线都没点：就是人类的样子。
    assert.deepEqual(st.种族.样貌, {
        耳: '人耳', 眼: '圆瞳、普通大小', 角: '无', 尾: '无', 翼: '无', 手: '普通的手', 肤纹: '光滑', 体格: '匀称', 色域: '小麦色、栗棕',
    });
    // 叙事与设计器改过的样貌，往后的结算原样留着。
    const touched = structuredClone(st);
    touched.种族.样貌.耳 = '绒耳';
    assert.equal(settle(index, touched).state.种族.样貌.耳, '绒耳');
    // 重新结算同一步（重放、换 swipe）：折算过的不再折一遍。
    const again = settle(index, { ...structuredClone(st), 科研: { ...structuredClone(st.科研), $跃迁: '定居' } });
    assert.equal(again.state.文明.军力, 8);
});

test('写回：进化点、可购买、种族的已掌握、六项能力与样貌，变了才写', () => {
    const cell = open().state;
    const same = settle(index, structuredClone(cell));
    assert.deepEqual(diff(cell, same.state).filter(write => /^(科研\/(进化点|可购买)|种族)/.test(write.path.join('/'))), []);
    const aged = age(cell);
    assert.deepEqual(diff(cell, aged.state).map(write => write.path.join('/')), ['文明/$上次', '科研/上回', '科研/进化点', '科研/$轮', '科研/$岁', '科研/$日志']);
    const bought = buy(aged.state, ['bio_multicell', 'bio_ear_1']);
    const paths = diff(aged.state, bought.state).map(write => write.path.join('/'));
    assert.deepEqual(paths, ['科研/上回', '科研/可购买', '科研/进化点', '科研/$日志', '种族/$已掌握'], '灵耳要两侧对称：没受理，六项能力没变，也就不写');
    const shaped = buy(age(bought.state).state, ['bio_bilateral']).state;
    assert.deepEqual(diff(shaped, buy(shaped, ['bio_ear_1']).state).map(write => write.path.join('/')), ['科研/上回', '科研/可购买', '科研/进化点', '科研/$日志', '种族/$已掌握', '种族/特性']);
});

test('列在可购买里的，钱够就买得下；没列的，买的时候一定有缘由', () => {
    // 同一局走到底，每一回核对：可购买与购买是同一套规矩，不分叉。
    let st = open().state;
    const check = state => {
        const rich = structuredClone(state);
        rich.科研.进化点 = 100000;
        for (const item of state.科研.可购买) {
            const one = settle(index, { ...structuredClone(rich), 科研: { ...structuredClone(rich.科研), 申报: { ...structuredClone(rich.科研.申报), 购买: [item.ID] } } });
            assert.deepEqual(refused(one), [], item.ID);
            assert.ok(owned(one.state).includes(item.ID), item.ID);
            assert.equal(points(one.state), 100000 - item.花费, item.ID);
        }
        for (const node of index.nodes) {
            if (node.mode !== 'buy' || state.科研.可购买.some(item => item.ID === node.id) || owned(state).includes(node.id)) continue;
            const one = settle(index, { ...structuredClone(rich), 科研: { ...structuredClone(rich.科研), 申报: { ...structuredClone(rich.科研.申报), 购买: [node.id] } } });
            assert.equal(refused(one).length, 1, `${node.id} 没列在可购买里，购买却不被拦`);
        }
    };
    check(st);
    for (const ref of ['bio_multicell', 'bio_bilateral', 'bio_ear_1', 'bio_notochord', 'bio_tetrapod', 'bio_claw_1', 'bio_skin_1']) {
        st = buy(age(st, { 进化: ['进食', '结群'] }).state, [ref]).state;
        check(st);
    }
    st = told(st, '【科研台·跃迁】觉醒').state;
    check(st);
    for (const ref of ['bio_warmblood', 'bio_hands', 'bio_stereo_vision', 'bio_upright', 'bio_brain', 'bio_mind_1', 'bio_mind_2', 'bio_leg_1', 'bio_wing_1']) {
        st = buy(age(st, { 进化: ['活下来'] }).state, [ref]).state;
        check(st);
    }
    st = told(st, '【科研台·跃迁】部落').state;
    check(st);
    assert.equal(st.科研.$时代, 'tribal');
    assert.ok(owned(st).includes('bio_mind_2'), '共感挂在敏思下面，买到大脑化之后才买得下');
    assert.equal(refused(buy(st, ['bio_mind_2'])).length, 0, '重放同一条购买：已经长在身上，不收钱也不报错');
});
