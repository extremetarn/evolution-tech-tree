// 叙事时间的单元测试：年月日怎么算成进度、停滞、芽的岁数。node --test tests/*.test.mjs
//
// 酒馆里不重要的剧情会被跳过，所以研究与动工数的是叙事时间，不是回数：跳过十年就是十年，同一场戏里
// 没有时间过去，进度就停着。这里钉住这几件事：跳几年算几年、半年做半年的事、同一天不动并提醒、
// 换历与写倒的日子按一年、没写日子的旧档按一年、停滞按年、芽按年枯、造物按年建。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { diff, indexCatalog, openDirective, settle, spanText } from '../engine.mjs';

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
const index = indexCatalog(catalog);
const read = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
const seed = () => read('初始变量.json');

// 一份定居的小世界：科技每年 400 点、文化 350、生产力 320。已掌握采矿业，青铜器 800 点，两年做得完。
// 年月日、$上次 都摆好；last 传 null 就是「还没记下上一回的日子」，按一年走。
function world({ date = { 年: 1, 月: 1, 日: 1 }, last, stable = 50, open = 50, designs, mastered = ['tech_mining'] } = {}) {
    const st = seed();
    st.文明.时代 = '';
    st.科研.$时代 = 'settled';
    st.文明.人口 = 4000;
    st.文明.稳定 = stable;
    st.文明.开放 = open;
    st.文明.年月日 = date;
    st.文明.$上次 = last === undefined ? date : last;
    st.科研.$已掌握 = [...mastered];
    if (designs) st.文明.$设计 = designs;
    return st;
}
const run = (st, pass) => settle(index, st, pass).state;
const round = (st, pass) => settle(index, st, { round: true, ...pass }).state;
// 叙事把日子写到这一天，再结算。
const at = (st, date) => {
    st.文明.年月日 = date;
    return st;
};

// 立一件青铜：这一回立项，进度要等下一回。立项照叙事走——日子怎么变，岁数就怎么记。
function founding(extra = {}) {
    const st = world(extra);
    st.科研.申报.立项 = ['tech_bronze_working'];
    return round(st);
}
const progress = st => st.科研.在研.tech_bronze_working?.进度 ?? '做完了';
const events = st => st.科研.上回.事件;

// ---------- 岁数怎么算 ----------

test('开局时钟：元年元月元日，岁数从零起', () => {
    const st = run(seed(), { directives: openDirective(read('开局样例.json')) });
    assert.deepEqual(st.文明.年月日, { 年: 1, 月: 1, 日: 1 });
    assert.equal(st.文明.$上次, null, '还没记下上一回的日子：头一回从开局那一天起算');
    assert.equal(st.科研.$岁, 0);
    assert.equal(st.科研.$停时, 0);
    assert.equal(st.科研.上轮, undefined, '旧档里那个按轮计数的字段已经摘掉');
});

test('落笔后的头一回：从开局那一天起算，至少一年', () => {
    const opened = run(seed(), { directives: openDirective(read('开局样例.json')) });
    // 日子没动：照一年走，开场那一段总得往前走一走。
    const still = round(structuredClone(opened));
    assert.equal(still.科研.$岁, 1);
    assert.equal(still.科研.$停时, 0);
    assert.deepEqual(still.文明.$上次, { 年: 1, 月: 1, 日: 1 });
    // 拨了两年就是两年。
    const two = round(at(structuredClone(opened), { 年: 3, 月: 1, 日: 1 }));
    assert.equal(two.科研.$岁, 2);
    assert.ok(events(two).includes('这一回过去了 2 年。'));
    // 一开笔就跨过一亿年（生命萌芽的一段岁月）：照一亿年算，上了亿的照进位说。
    const eon = round(at(structuredClone(opened), { 年: 100000001, 月: 1, 日: 1 }));
    assert.equal(eon.科研.$岁, 100000000);
    assert.ok(events(eon).includes('这一回过去了 1亿 年。'));
    // 头一回就写到别的纪年里去了（年倒回去）：照一年走。
    const back = round(at(structuredClone(opened), { 年: 1, 月: 1, 日: 1 }));
    assert.equal(back.科研.$岁, 1);
    // 头一回过去之后，照上一回读到的日子算：同一回里一天没动就是零。
    const same = round(structuredClone(two));
    assert.equal(same.科研.$岁, 2);
    assert.equal(same.科研.$停时, 1);
});

test('时间的话：一年以上说年，不到一年说月，同一刻说没有时间过去', () => {
    assert.equal(spanText(2), '2 年');
    assert.equal(spanText(2.5), '2.5 年');
    assert.equal(spanText(0.5), '6 个月');
    assert.equal(spanText(0.04), '1 个月');
    assert.equal(spanText(0), '没有时间过去');
});

test('跳两年：两年的进度一次走完，岁数也记两年', () => {
    const founded = founding();
    assert.equal(progress(founded), 0, '这一回刚立项，从下一回算起');
    const two = round(at(founded, { 年: 3, 月: 1, 日: 1 }));
    assert.ok(two.科研.$已掌握.includes('tech_bronze_working'), '每年 400，两年正好八百');
    assert.equal(two.科研.$岁, 2);
    assert.ok(events(two).includes('这一回过去了 2 年。'));
});

test('半年做半年的事：月与日在年下面折算', () => {
    const founded = founding();
    const half = round(at(founded, { 年: 1, 月: 7, 日: 1 }));
    assert.equal(progress(half), 200, '半年 × 每年四百');
    assert.equal(half.科研.$岁, 0.5);
    const days = round(at(half, { 年: 1, 月: 7, 日: 16 }));
    assert.equal(progress(days), 216, '半个月再加十六点');
    const done = round(at(days, { 年: 3, 月: 1, 日: 1 }));
    assert.ok(done.科研.$已掌握.includes('tech_bronze_working'), '凑满八百就做完');
});

test('半个月一次跳过去：十四天按十四天算', () => {
    const founded = founding();
    const jumped = round(at(founded, { 年: 1, 月: 1, 日: 15 }));
    assert.equal(progress(jumped), 15, '每年四百点，十四天是十五点');
});

test('同样的十四天一天一天走：加起来还是那十五点', () => {
    let st = founding();
    for (let day = 2; day <= 15; day += 1) st = round(at(st, { 年: 1, 月: 1, 日: day }));
    assert.equal(progress(st), 15, '分十四次走与一次走完，结果要一样');
});

test('一天也走得动：停时归零，不再判「日子没往前走」', () => {
    const founded = founding();
    assert.equal(founded.科研.$停时, 1, '立项那一回与上一回同一天');
    const next = round(at(founded, { 年: 1, 月: 1, 日: 2 }));
    assert.equal(next.科研.$停时, 0);
    assert.equal(progress(next), 1, '一天一点零九，攒出一个整点');
});

test('同一天仍然不动：停时照记，进度不动', () => {
    const founded = founding();
    const same = round(founded);
    assert.equal(same.科研.$停时, 2);
    assert.equal(progress(same), 0);
});

test('造物跨回合攒着：一天一天建不白建，进度写回变量', () => {
    const designs = { aaaabbbbcccc: { 类: 'wonder', 名: '金字塔', 效: { 文化: 10 } } };
    const first = round(world({ designs }));
    assert.equal(first.文明.造物.金字塔.进度, 0, '编入的那一回先立起来');
    const one = settle(index, at(structuredClone(first), { 年: 1, 月: 1, 日: 2 }), { round: true }).state;
    assert.equal(one.文明.造物.金字塔.进度, 0, '一天不到一点，先攒着');
    const two = settle(index, at(structuredClone(one), { 年: 1, 月: 1, 日: 3 }), { round: true }).state;
    assert.equal(two.文明.造物.金字塔.进度, 1, '两天攒出一点');
    const year = settle(index, at(structuredClone(two), { 年: 2, 月: 1, 日: 3 }), { round: true }).state;
    assert.equal(year.文明.造物.金字塔.进度, 321, '再加一年三百二十');
    assert.ok(diff(two, year).map(item => item.path.join('/')).includes('文明/造物'), '进度要写回变量');
});

test('同一场戏：日子没动，进度就停着', () => {
    const founded = founding({ last: null });
    assert.equal(founded.科研.$岁, 1, '立项那一回走了一年');
    const same = round(founded);
    assert.equal(progress(same), 0);
    assert.equal(same.科研.$岁, 1, '这一回没有时间过去');
    assert.equal(same.科研.$停时, 1);
});

test('连着三回没往前走：提醒一次，不重复唠叨', () => {
    // 立项那一回就没动日子（上一回与这一回同一天），此后也停在这一天。
    const same = { date: { 年: 2, 月: 1, 日: 1 }, last: { 年: 2, 月: 1, 日: 1 } };
    let st = founding(same);
    assert.equal(st.科研.$停时, 1);
    st = round(st);
    assert.equal(st.科研.$停时, 2);
    assert.equal(events(st).some(text => text.startsWith('日子一直没有往前走')), false);
    st = round(st);
    assert.equal(st.科研.$停时, 3);
    assert.ok(events(st).some(text => text.startsWith('日子一直没有往前走')));
    st = round(st);
    assert.equal(st.科研.$停时, 4);
    assert.equal(events(st).some(text => text.startsWith('日子一直没有往前走')), false);
});

test('换历：年倒回去按一年走，不当成零', () => {
    const st = founding({ date: { 年: 5, 月: 3, 日: 1 }, last: { 年: 5, 月: 1, 日: 1 } });
    const back = round(at(st, { 年: 2, 月: 6, 日: 1 }));
    assert.equal(progress(back), 400, '写到另一个纪年里去了，照一年算');
});

test('旧档没写日子：还是照着回数一年一年过，不冻住', () => {
    const st = founding({ date: null, last: null });
    assert.equal(st.文明.年月日, null);
    const next = round(st);
    assert.equal(progress(next), 400);
    assert.equal(next.科研.$岁, 2, '立项那一回一年，这一回又一年');
    assert.equal(next.文明.年月日, null);
});

test('月日写歪了夹回来：月最多十二月，日最多三十日', () => {
    const founded = founding();
    const odd = round(at(founded, { 年: 1, 月: 13, 日: 40 }));
    assert.deepEqual(odd.文明.年月日, { 年: 1, 月: 12, 日: 30 });
    assert.equal(odd.科研.$岁, 1);
});

// ---------- 停滞按年 ----------

test('停滞按年：连着三年压在门槛下才停住，停住那一回就减半', () => {
    const st = founding({ stable: 10, open: 10, last: null });
    assert.equal(st.文明.推进力, 37);
    assert.equal(st.文明.状态, '前进');
    assert.equal(st.文明.走过的路.settled.停滞多久, 1);
    const stopped = round(at(st, { 年: 3, 月: 1, 日: 1 }));
    assert.equal(stopped.文明.走过的路.settled.停滞多久, 3);
    assert.equal(stopped.文明.状态, '停滞');
    assert.ok(events(stopped).some(text => text.startsWith('时代停住了')));
    assert.equal(progress(stopped), 400, '两年 × 每年四百 × 停滞减半');
});

test('还没到三年：照样往前走', () => {
    const st = founding({ stable: 10, open: 10, date: { 年: 3, 月: 1, 日: 1 }, last: { 年: 1, 月: 1, 日: 1 } });
    assert.equal(st.文明.走过的路.settled.停滞多久, 2);
    assert.equal(st.文明.状态, '前进');
});

// ---------- 芽按年枯 ----------

const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 稳定: 3 } };
const BRANCH = { 类型: '思想', 小类: '制度', 名称: '雪中不弃', 父节点: '', 缘起: '', 说明: '', 效果: {}, 留于纪年: '', 时代: 'settled', 阶段: '长成', 花费: 0 };

test('芽按年枯：没人留的芽过五年就枯，新冒出来的芽从这一刻起算', () => {
    let st = world({ last: null });
    st.科研.$新枝 = { 枝1: { ...BRANCH } };
    st.科研.申报.新芽 = [council];
    st = round(st);
    const sprout = Object.values(st.科研.新芽)[0];
    assert.equal(sprout.提出岁, 1, '这一回走了一年，芽是在年尾冒出来的');
    const alive = round(at(st, { 年: 5, 月: 7, 日: 1 }));
    assert.ok(Object.keys(alive.科研.新芽).length, '四年半还没到期限');
    const dead = round(at(alive, { 年: 6, 月: 1, 日: 1 }));
    assert.equal(Object.keys(dead.科研.新芽).length, 0);
    assert.ok(events(dead).includes('「火塘议会」没人留，枯了。'));
});

test('跳得再远，也不牵连这一刻刚冒出来的芽', () => {
    const st = world({ date: { 年: 1, 月: 1, 日: 1 }, last: { 年: 1, 月: 1, 日: 1 } });
    st.科研.$新枝 = { 枝1: { ...BRANCH } };
    st.科研.申报.新芽 = [council];
    const far = round(at(st, { 年: 20, 月: 1, 日: 1 }));
    assert.equal(Object.keys(far.科研.新芽).length, 1);
    assert.equal(Object.values(far.科研.新芽)[0].提出岁, 19);
});

// ---------- 造物按年 ----------

const WONDER = { a1b2c3d4e5f6: { 类: 'wonder', 名: '金字塔', 效: { 文化: 10 }, 文: '四面的斜面朝着正方位。' } };

test('造物按年：奇观八年工期，跳四年建一半', () => {
    let st = run(world({ designs: WONDER }));
    assert.deepEqual(st.文明.造物.金字塔, { 类别: 'wonder', 解锁节点: '', 状态: '在建', 进度: 0, 花费: 2560, 建成纪年: '' });
    st = round(at(st, { 年: 5, 月: 1, 日: 1 }));
    assert.equal(st.文明.造物.金字塔.进度, 1280, '四年 × 每年三百二');
    assert.equal(st.文明.造物.金字塔.状态, '在建');
    st = round(at(st, { 年: 9, 月: 1, 日: 1 }));
    assert.equal(st.文明.造物.金字塔.状态, '建成');
    assert.equal(st.文明.修正.文化, 10);
});
