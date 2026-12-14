// 面板上的跃迁按钮：node --test tests/*.test.mjs
//
// 时代盘的出路与时代树的详情里各有一枚「跃迁」按钮。这里钉住三件事：
// 按钮亮不亮只认规则引擎算出的 lit，两处是同一份；按钮只往输入框里填一行指令，连点几处只留最后点的那一处；
// 把那一行交给规则引擎，文明真走到按钮上写着的时代——26 条普通出路逐条走一遍。
// 面板本身（按钮在真页面上点得到、输入框里真多出那一行）在试跑台里用无头浏览器真点，见 04-组装与校验/sandbox/probe_plugin_mock.py。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { directive, exitProgress, indexCatalog, openDirective, settle } from '../engine.mjs';
import { createEraTree, eraTreeModel } from '../era-tree.mjs';
import { JUMP_KINDS, LEAP_HEAD, drawExit, drawLeapBox, fillLeap, leapViews, leapsTo } from '../jump.mjs';
import { appendDirective, replaceDirective } from '../mvu-link.mjs';

const index = indexCatalog(JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')));
const seed = () => JSON.parse(readFileSync(new URL('../../02-开场白与向导/初始变量.json', import.meta.url), 'utf8'));
const run = (st, pass) => settle(index, st, pass).state;
const result = (st, pass) => settle(index, st, pass);
const texts = done => done.log.map(line => line.text).join('|');
const eraName = id => index.eras.get(id).name;

// 照开局样例落笔之后的一局（定居、文明意志）。
const opened = () => run(seed(), { directives: openDirective(JSON.parse(readFileSync(new URL('../../02-开场白与向导/开局样例.json', import.meta.url), 'utf8'))) });

// 在某个时代的一份变量树：不经开局，直接指明时代、已掌握的东西、社会形态与时代倾向。
function world({ era = 'settled', mastered = [], social, tendency, sprouts } = {}) {
    const st = seed();
    st.文明.时代 = '';
    st.科研.$时代 = era;
    st.科研.$已掌握 = [...mastered];
    if (social) st.文明.社会形态 = social;
    if (tendency) st.文明.时代倾向 = tendency;
    if (sprouts) st.科研.$新枝 = sprouts;
    return st;
}
// 这个时代自己的节点：出路上的家底就是它们。
const own = era => index.nodes.filter(node => node.era === era.id && (era.count_fields ?? era.scope ?? []).includes(node.field) && !node.workshop).map(node => node.id);
// 一个时代里留下的新芽，长成了的。
const sprouts = (era, count) => Object.fromEntries(Array.from({ length: count }, (_, at) => [`枝${at + 1}`, { 名称: `芽${at + 1}`, 类型: '科技', 时代: era, 阶段: '长成', 父节点: 'seam_fire', 花费: 10 }]));
// 结算一遍之后的按钮说明：与面板拿到的是同一条路。
function seen(state) {
    const after = run(state);
    return { after, views: leapViews(index, after, exitProgress(index, after)) };
}
const exitsOf = era => (era.exits ?? []).filter(exit => JUMP_KINDS.includes(exit.kind));
const TRUNK = ['bio_cell', 'bio_multicell', 'bio_bilateral', 'bio_notochord', 'bio_tetrapod'];

// ---------- 亮不亮：只认规则引擎算出的 lit ----------

test('按钮：原生质五件主干都长齐了，出路亮着，按钮上写着去觉醒', () => {
    const { views } = seen(world({ era: 'protoplasm', mastered: TRUNK }));
    assert.deepEqual(views.map(view => [view.label, view.name, view.lit, view.can, view.line, view.why]),
        [['主流', '觉醒', true, true, '【科研台·跃迁】觉醒', '']]);
});

test('按钮：还差一件的时候没有按钮，写着还差什么', () => {
    const four = seen(world({ era: 'protoplasm', mastered: TRUNK.slice(0, 4) })).views[0];
    assert.equal(four.can, false);
    assert.equal(four.why, '还差：掌握这个时代的 100%（现在 4 / 5），掌握里程碑 四足。');
    // 刚开局只带着单细胞：同样说得出现在差在哪。
    const born = seen(world({ era: 'protoplasm' })).views[0];
    assert.equal(born.can, false);
    assert.equal(born.why, '还差：掌握这个时代的 100%（现在 1 / 5），掌握里程碑 四足。');
});

test('按钮：各处说的亮不亮就是规则引擎给每条出路算的 lit，不另算', () => {
    const cases = [
        world({ era: 'protoplasm', mastered: TRUNK }), world({ era: 'protoplasm' }),
        world({ era: 'steampunk', mastered: ['return_electrification', 'opp_aether_ship'] }),
        world({ era: 'industrial', mastered: ['tech_steam_power', 'tech_industrialization', 'tech_military_science'] }),
        world({ era: 'tribal', sprouts: sprouts('tribal', 2) }),
        opened(),
    ];
    let compared = 0;
    for (const state of cases) {
        const { after, views } = seen(state);
        const exits = exitProgress(index, after);
        assert.equal(views.length, exits.length);
        views.forEach((view, at) => {
            assert.equal(view.to, exits[at].to);
            assert.equal(view.lit, exits[at].lit);
            assert.equal(view.can, exits[at].lit && JUMP_KINDS.includes(view.kind), `${view.name} 的 can 与 lit 对不上`);
            compared++;
        });
    }
    assert.equal(compared, 8);
});

test('按钮：时代停着，出路冻着，没有按钮，说的是先破局', () => {
    const st = opened();
    st.科研.$已掌握 = own(index.eras.get('settled'));
    st.文明.走过的路.settled.停滞多久 = 4;
    const { after, views } = seen(st);
    assert.equal(after.文明.状态, '停滞');
    assert.deepEqual(views.map(view => [view.name, view.lit, view.can, view.why]), [['古典', false, false, '时代停着，出路冻着：先破局。']]);
    // 时代树上也没有哪个时代写着「可去」。
    assert.deepEqual([...eraTreeModel(index, after).byId.values()].filter(row => row.open), []);
});

test('按钮：废土的复兴与归零不走跃迁，没有指令行，各说各的规矩', () => {
    const st = world({ era: 'settled', mastered: own(index.eras.get('settled')) });
    st.文明.稳定 = 15;
    st.科研.申报.末日 = '瘟疫';
    const { after, views } = seen(st);
    assert.equal(after.文明.状态, '废土');
    assert.deepEqual(views.map(view => [view.label, view.name, view.can, view.line]), [['复兴', '部落', false, ''], ['归零', '中世纪', false, '']]);
    assert.match(views[0].why, /^废土的出路是复兴，不走跃迁：稳定回到 40/);
    assert.equal(views[1].why, '归零，不走跃迁：推进力连着 3 年压在 30 以下，就退回中世纪。');
    assert.deepEqual([...eraTreeModel(index, after).byId.values()].filter(row => row.open), []);
});

test('按钮：部落要留下三件新芽，差几件说几件', () => {
    assert.equal(seen(world({ era: 'tribal', sprouts: sprouts('tribal', 2) })).views[0].why, '还差：留下至少 3 件新芽（现在 2 件）。');
    assert.equal(seen(world({ era: 'tribal', sprouts: sprouts('tribal', 3) })).views[0].can, true);
});

test('按钮：没亮的出路各自说出要什么——里程碑、岔路、倾向、节点与社会形态', () => {
    const why = (era, kind, state = {}) => seen(world({ era, ...state })).views.find(view => view.kind === kind)?.why;
    assert.equal(why('settled', 'main'), '还差：掌握这个时代的 50%（现在 0 / 22），掌握里程碑 农耕聚落、写作、法典。');
    assert.equal(why('industrial', 'fork'), '还差：掌握「蒸汽」一线的 3 件，还没掌握 电力。');
    assert.equal(why('industrial', 'main'), '还差：掌握这个时代的 50%（现在 0 / 16），掌握里程碑 蒸汽动力、民族主义、城市化。');
    assert.equal(why('modern', 'fork', { mastered: ['tech_steel', 'tech_refining', 'tech_combustion'] }), '还差：掌握「柴油」一线的 3 件，时代倾向以军事为先。',
        '柴油线的三件已经齐了，差的只是时代倾向没以军事为先');
    assert.equal(why('modern', 'fork', { mastered: ['tech_steel', 'tech_refining', 'tech_combustion'], tendency: { 军事: 5 } }), '');
    assert.equal(why('medieval', 'leap', { mastered: ['opp_starfall'] }), '还差：掌握 星坠，社会形态是君主帝国或封建。');
    assert.equal(why('medieval', 'leap', { mastered: ['opp_starfall'], social: '共和' }), '还差：掌握 星坠，社会形态是君主帝国或封建。');
    assert.equal(why('medieval', 'leap', { mastered: ['opp_starfall'], social: '封建' }), '');
    assert.equal(why('steampunk', 'return'), '还差：掌握 电气化。');
    assert.equal(why('awakening', 'main', { mastered: ['bio_cell', 'bio_warmblood'] }), '还差：掌握这个时代的 100%（现在 1 / 5），掌握里程碑 大脑化。');
});

// ---------- 多出口：各走各的 ----------

test('多出口：蒸汽朋克的回归与跨越都亮着，两枚按钮各写各的去处', () => {
    const { after, views } = seen(world({ era: 'steampunk', mastered: ['return_electrification', 'opp_aether_ship'] }));
    assert.deepEqual(views.map(view => [view.label, view.name, view.can, view.line]),
        [['回归', '现代', true, '【科研台·跃迁】现代'], ['跨越', '星际', true, '【科研台·跃迁】星际']]);
    // 时代树上两个去处都写着「可去」。
    const model = eraTreeModel(index, after);
    assert.deepEqual([...model.byId.values()].filter(row => row.open).map(row => row.id).sort(), ['interstellar', 'modern']);
    assert.deepEqual(leapsTo(model.leaps, 'modern').map(view => view.line), ['【科研台·跃迁】现代']);
    assert.deepEqual(leapsTo(model.leaps, 'interstellar').map(view => view.line), ['【科研台·跃迁】星际']);
    assert.deepEqual(leapsTo(model.leaps, 'future'), [], '不是出路要去的地方，没有按钮');

    // 各点各的：哪一行递进去，就到哪一处。
    assert.equal(run(after, { directives: views[0].line }).科研.$时代, 'modern');
    assert.equal(run(after, { directives: views[1].line }).科研.$时代, 'interstellar');
});

test('多出口：只亮一条的时候只有那一枚按钮，另一条写着还差什么', () => {
    const { views } = seen(world({ era: 'steampunk', mastered: ['opp_aether_ship'] }));
    assert.deepEqual(views.map(view => [view.name, view.can, view.why]), [['现代', false, '还差：掌握 电气化。'], ['星际', true, '']]);
    const fork = seen(world({ era: 'industrial', mastered: ['tech_steam_power', 'tech_industrialization', 'tech_military_science'] })).views;
    assert.deepEqual(fork.map(view => [view.name, view.can]), [['现代', false], ['蒸汽朋克', true]]);
});

// ---------- 26 条出路逐条走一遍 ----------

// 照目录里写着的条件，把一条出路点亮：主流点亮自己的家底与里程碑（要留芽的留下芽），岔路点亮它那一线上够数的几件，
// 跨越与回归点亮它要的那几件，该是什么社会形态、什么倾向就摆成什么。
function litWorld(era, exit) {
    const when = exit.when ?? {};
    const mastered = exit.kind === 'main' ? own(era)
        : exit.kind === 'fork' ? index.sides.get(when.side).nodes.slice(0, num(when.count))
            : [...(when.all ?? [])];
    return world({
        era: era.id, mastered,
        social: when.social_any?.[0],
        tendency: when.lead ? { [when.lead]: 9 } : undefined,
        sprouts: era.sprouts ? sprouts(era.id, era.sprouts) : undefined,
    });
}
const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);

test('26 条普通出路逐条：出路一亮按钮就亮，按钮那一行递进去，文明走到按钮上写着的时代', () => {
    const walked = [];
    for (const era of index.eras.values()) {
        for (const exit of exitsOf(era)) {
            const from = `${era.name} → ${eraName(exit.to)}（${exit.kind}）`;
            const { after, views } = seen(litWorld(era, exit));
            assert.equal(after.科研.$时代, era.id, `${from}：局面得站在出发点上`);
            const view = views.find(item => item.kind === exit.kind && item.to === exit.to);
            assert.ok(view?.can, `${from}：出路亮了却没有按钮（${JSON.stringify(views)}）`);
            assert.equal(view.line, directive('跃迁', eraName(exit.to)), `${from}：按钮上写的去处不对`);
            // 同一个时代里，只有这条出路亮着时，时代树上写着「可去」的只有它要去的地方。
            // 时代树上写着「可去」的，与亮着的按钮要去的，是同一批地方。
            const open = [...eraTreeModel(index, after).byId.values()].filter(row => row.open).map(row => row.id).sort();
            assert.deepEqual(open, views.filter(item => item.can).map(item => item.to).sort(), `${from}：时代树上的可去`);
            const done = run(after, { directives: view.line });
            assert.equal(done.科研.$时代, exit.to, `${from}：递进去之后没走到`);
            assert.equal(done.文明.时代, eraName(exit.to));
            assert.ok(done.科研.上回.事件.some(line => line.startsWith(`跃迁：${era.name} → ${eraName(exit.to)}`)), `${from}：${done.科研.上回.事件}`);
            walked.push(`${era.id}→${exit.to}`);
        }
    }
    assert.equal(walked.length, 26, walked.join('、'));
    assert.deepEqual(walked.filter(row => row.endsWith('→interstellar')).length, 5, '去星际的有五条：一次主流、四次跨越');
});

test('没亮的一条也不给按钮；把那一行硬递进去，规则引擎不受理，时代不动', () => {
    let refused = 0;
    for (const era of index.eras.values()) {
        if (!exitsOf(era).length) continue;
        // 一样都没掌握的局面：哪条出路都亮不了。
        const { after, views } = seen(world({ era: era.id }));
        assert.ok(views.length >= 1 && views.every(view => !view.can && view.why), `${era.name}：${JSON.stringify(views)}`);
        for (const view of views.filter(item => item.leap)) {
            const done = result(after, { directives: view.line });
            assert.equal(done.state.科研.$时代, era.id, `${era.name} → ${view.name}：没亮却走了`);
            assert.match(texts(done), /跃迁未受理/);
            refused++;
        }
    }
    assert.equal(refused, 26);
});

// ---------- 输入框：只留最后点的那一处 ----------

function box(value = '') {
    return { value, disabled: false, readOnly: false, events: [], dispatchEvent(event) { this.events.push(event.type); } };
}
const view = (name, kind = 'main') => ({ line: `【科研台·跃迁】${name}`, name, kind });

test('输入框：点一枚按钮，指令单独成一行填进去；再点同一枚不再添', () => {
    const input = box();
    assert.equal(fillLeap(input, view('觉醒')), '已把「【科研台·跃迁】觉醒」填进输入框，随你的下一句发出。');
    assert.equal(input.value, '【科研台·跃迁】觉醒');
    assert.equal(fillLeap(input, view('觉醒')), '「【科研台·跃迁】觉醒」已经在输入框里，发出去就动身。');
    assert.equal(input.value, '【科研台·跃迁】觉醒');
    assert.deepEqual(input.events, ['input'], '框没变就不再发 input');
});

test('输入框：连点 A→B→A，框里只剩最后点的 A，不会留着 B', () => {
    const input = box();
    fillLeap(input, view('现代'));
    assert.equal(fillLeap(input, view('星际')), '已改去「星际」：原先填的「【科研台·跃迁】现代」那一行换掉了，指令在输入框里，随你的下一句发出。');
    assert.equal(input.value, '【科研台·跃迁】星际');
    assert.equal(fillLeap(input, view('现代')), '已改去「现代」：原先填的「【科研台·跃迁】星际」那一行换掉了，指令在输入框里，随你的下一句发出。');
    assert.equal(input.value, '【科研台·跃迁】现代');
    assert.equal(input.value.split('\n').filter(line => line.startsWith(LEAP_HEAD)).length, 1);
});

test('输入框：最后点的那一处交给规则引擎，到的就是它，不是上一回点的', () => {
    const { after, views } = seen(world({ era: 'steampunk', mastered: ['return_electrification', 'opp_aether_ship'] }));
    const [back, forth] = views;
    const input = box('先把手头的活收一收。');
    for (const target of [back, forth, back]) fillLeap(input, target);
    assert.equal(input.value, '先把手头的活收一收。\n【科研台·跃迁】现代');
    assert.equal(run(after, { directives: input.value }).科研.$时代, 'modern');

    // 规则引擎在一堆指令里只认最后那一行跃迁：旧的两行要是都留在框里，走的就是上一回点的那一处。
    const stale = result(after, { directives: `${back.line}\n${forth.line}` });
    assert.equal(stale.state.科研.$时代, 'interstellar');
});

test('输入框：草稿与别的指令原样留着，位置也不动', () => {
    const input = box('我们往北走。\n【科研台·跃迁】星际\n【科研台·购买】bio_claw_1\n第二段。');
    fillLeap(input, view('现代'));
    assert.equal(input.value, '我们往北走。\n【科研台·跃迁】现代\n【科研台·购买】bio_claw_1\n第二段。');
    // 其余几种指令的追加不受影响：同一份不重复填。
    assert.equal(appendDirective(input, '【科研台·立项】tech_flight'), true);
    assert.equal(appendDirective(input, '【科研台·立项】tech_flight'), false);
    assert.equal(input.value, '我们往北走。\n【科研台·跃迁】现代\n【科研台·购买】bio_claw_1\n第二段。\n【科研台·立项】tech_flight');
});

test('输入框：玩家自己敲的那一行（前后带着空格）也算旧选择，被新选的换掉', () => {
    const input = box('话。\n 【科研台·跃迁】觉醒 \n尾。');
    fillLeap(input, view('部落'));
    assert.equal(input.value, '话。\n【科研台·跃迁】部落\n尾。');
    // 框里有两行旧选择（手敲的与按钮填的）也都摘掉，只留新选的，落在头一行原来的位置。
    const twice = box('【科研台·跃迁】古典\n中间的话\n【科研台·跃迁】中世纪');
    assert.equal(replaceDirective(twice, ['【科研台·跃迁】文艺复兴'], LEAP_HEAD), true);
    assert.equal(twice.value, '【科研台·跃迁】文艺复兴\n中间的话');
});

test('输入框：空框、只有空行的框，指令都单独成一行', () => {
    assert.equal(replaceDirective(box(), ['【科研台·跃迁】古典'], LEAP_HEAD), true);
    const spaced = box('话。\n\n  \n');
    replaceDirective(spaced, ['【科研台·跃迁】古典'], LEAP_HEAD);
    assert.equal(spaced.value, '话。\n【科研台·跃迁】古典');
    assert.equal(replaceDirective(box('【科研台·跃迁】古典'), ['【科研台·跃迁】古典'], LEAP_HEAD), false);
});

test('输入框：不可编辑时报错，不替玩家改框', () => {
    for (const locked of [{ disabled: true }, { readOnly: true }]) {
        const input = { ...box('原话'), ...locked };
        assert.throws(() => fillLeap(input, view('古典')), /不可编辑/);
        assert.equal(input.value, '原话');
    }
    assert.throws(() => fillLeap(null, view('古典')), /不可编辑/);
});

// ---------- 画出来 ----------

// 够画出路与时代树详情用的元素桩：记得标签、文字、类名、属性、子节点与点击处理。
function el(tag, text = '', className = '') {
    return {
        tag, text, className, children: [], dataset: {}, attrs: {}, handlers: {}, type: '',
        get textContent() { return this.text + this.children.map(child => child.textContent).join(''); },
        append(...items) { this.children.push(...items.filter(Boolean)); },
        replaceChildren() { this.children = []; },
        setAttribute(name, value) { this.attrs[name] = value; },
        addEventListener(name, handler) { (this.handlers[name] ??= []).push(handler); },
        click() { for (const handler of this.handlers.click ?? []) handler({ currentTarget: this }); },
    };
}
const all = (node, accept) => [...node.children.flatMap(child => all(child, accept)), ...(accept(node) ? [node] : [])];
const one = (node, accept) => all(node, accept)[0];
const blocksOf = node => all(node, item => item.className?.startsWith('jh-leap-box'));
const buttonIn = node => one(node, item => item.tag === 'button');

// 画一棵时代树：时代的格子挂在树面上，点开的详情在旁边；press 是去点树面上某一个时代，返回点开之后详情里的东西。
function treeOn(side, after, leap = () => assert.fail('这一例不该点到按钮')) {
    const mount = el('div');
    createEraTree({ element: el, leap }).draw(mount, side, index, after);
    const chip = id => one(mount, item => item.dataset.era === id);
    return {
        chip,
        press(id) { chip(id).click(); return side.children; },
    };
}

test('画出路：亮着的那条带一枚跃迁按钮，点了就把这一条交出去；没亮的只有说明', () => {
    const host = el('div');
    const { views } = seen(world({ era: 'industrial', mastered: ['tech_steam_power', 'tech_industrialization', 'tech_military_science'] }));
    const chosen = [];
    for (const item of views) drawExit(host, item, { element: el, leap: target => chosen.push(target) });
    const [main, fork] = host.children;
    assert.equal(main.className, 'jh-exit is-main');
    assert.equal(fork.className, 'jh-exit is-fork is-lit');
    assert.equal(one(main, node => node.className === 'jh-exit-count').text, '3 / 16');
    assert.match(one(main, node => node.className === 'jh-exit-why').text, /^还差：掌握这个时代的 50%/);
    assert.equal(one(main, node => node.tag === 'button'), undefined, '没亮的不给按钮');
    assert.equal(one(fork, node => node.className === 'jh-exit-count').text, '已亮', '岔路不摆时代的件数，只说亮了');
    const go = one(fork, node => node.className === 'jh-primary jh-leap');
    assert.equal(go.tag, 'button');
    assert.equal(go.type, 'button');
    assert.equal(go.text, '跃迁至蒸汽朋克');
    assert.equal(go.dataset.era, 'steampunk');
    assert.match(go.attrs['aria-label'], /把「【科研台·跃迁】蒸汽朋克」填进输入框/);
    go.click();
    assert.deepEqual(chosen.map(target => target.line), ['【科研台·跃迁】蒸汽朋克']);
    assert.equal(one(fork, node => node.className === 'jh-exit-why').text, '换时代，当前的人跟着换代。指令填进输入框，由你发出。');
});

test('画出路：废土的复兴与归零画出来，都没有按钮', () => {
    const host = el('div');
    const st = world({ era: 'settled', mastered: own(index.eras.get('settled')) });
    st.文明.稳定 = 15;
    st.科研.申报.末日 = '瘟疫';
    const chosen = [];
    for (const item of seen(st).views) drawExit(host, item, { element: el, leap: target => chosen.push(target) });
    assert.deepEqual(host.children.map(node => node.className), ['jh-exit is-revival', 'jh-exit is-zeroing']);
    assert.equal(all(host, node => node.tag === 'button').length, 0);
    assert.match(host.children[0].children.at(-1).text, /^废土的出路是复兴/);
    assert.equal(chosen.length, 0);
});

test('时代树：点开亮着出路要去的地方，详情里带同一枚按钮；没亮的只说明，不相干的时代什么也不加', () => {
    const side = el('aside');
    const { after } = seen(world({ era: 'steampunk', mastered: ['opp_aether_ship'] }));
    const chosen = [];
    const tree = treeOn(side, after, target => chosen.push(target));
    assert.match(tree.chip('interstellar').textContent, /可去/);
    assert.doesNotMatch(tree.chip('modern').textContent, /可去/);

    // 切换目标后，跃迁操作紧跟标题，详情回到开头。
    side.scrollTop = 100;
    let block = tree.press('interstellar')[1];
    assert.equal(side.scrollTop, 0);
    assert.equal(block.className, 'jh-leap-box is-lit');
    assert.equal(one(block, node => node.className === 'jh-leap-route').text, '跨越 → 星际');
    const go = buttonIn(block);
    assert.equal(go.className, 'jh-primary jh-leap');
    assert.equal(go.text, '跃迁到星际');
    assert.equal(one(block, node => node.className === 'jh-exit-why').text, '换时代，当前的人跟着换代。指令填进输入框，由你发出。');
    go.click();
    assert.deepEqual(chosen.map(target => [target.to, target.line]), [['interstellar', '【科研台·跃迁】星际']]);

    // 出路通到、却没亮：同一块没有按钮，写还差什么。
    tree.press('modern');
    block = blocksOf(side)[0];
    assert.equal(block.className, 'jh-leap-box');
    assert.equal(buttonIn(block), undefined);
    assert.equal(one(block, node => node.className === 'jh-exit-why').text, '还差：掌握 电气化。');

    // 相干不上的时代：不加那一块。
    tree.press('future');
    assert.equal(blocksOf(side).length, 0);
    assert.equal(chosen.length, 1);
});

test('时代树：停住的时代点开出路要去的地方，只有先破局那一句话', () => {
    const st = opened();
    st.科研.$已掌握 = own(index.eras.get('settled'));
    st.文明.走过的路.settled.停滞多久 = 4;
    const side = el('aside');
    treeOn(side, run(st)).press('classical');
    const block = blocksOf(side)[0];
    assert.equal(block.className, 'jh-leap-box');
    assert.equal(buttonIn(block), undefined);
    assert.equal(one(block, node => node.className === 'jh-exit-why').text, '时代停着，出路冻着：先破局。');
});

test('时代树：还没亮的出路要去的地方只有还差什么；现在所在的与不相干的时代什么也不加', () => {
    const side = el('aside');
    const { after } = seen(opened());
    const tree = treeOn(side, after);
    tree.press('classical');
    const block = blocksOf(side)[0];
    assert.equal(block.className, 'jh-leap-box');
    assert.equal(buttonIn(block), undefined);
    assert.match(one(block, node => node.className === 'jh-exit-why').text, /^还差：掌握这个时代的 50%/);
    for (const id of ['settled', 'medieval', 'interstellar']) {
        tree.press(id);
        assert.equal(blocksOf(side).length, 0, id);
    }
    assert.deepEqual(leapsTo(eraTreeModel(index, after).leaps, 'classical').map(view => view.can), [false]);
});

// 两处走的是同一个口：时代盘把盘上算好的出路传进去，时代树把规则引擎算出来的出路传进去；按钮的回调也是同一个。
test('接线：时代盘与时代树传给按钮说明的是同一份出路、同一个回调', () => {
    const board = readFileSync(new URL('../board.mjs', import.meta.url), 'utf8');
    const tree = readFileSync(new URL('../era-tree.mjs', import.meta.url), 'utf8');
    assert.match(board, /leapViews\(index, tree, model\.exits\)/);
    assert.match(board, /createEraTree\(\{ element, leap \}\)/);
    assert.match(board, /import \{ drawExit, fillLeap, leapViews \} from '\.\/jump\.mjs'/);
    assert.match(tree, /const progress = exitProgress\(index, tree\);\s*const leaps = leapViews\(index, tree, progress\);/);
    assert.match(tree, /for \(const view of leapsTo\(last\.leaps, chosen\)\) drawLeapBox\(side, view, \{ element, leap \}\)/);
});
