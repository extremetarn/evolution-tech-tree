// 时代盘与常驻注入的单元测试：node --test tests/*.test.mjs
//
// 测的是不碰界面的那部分：盘面的模型与摆位、常驻项的文字与条目增删、填进输入框的指令。
// 数据用插件自带的 data/，开局变量用卡的那一份（项目目录下 02-开场白与向导/初始变量.json）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { indexCatalog, openDirective, settle } from '../engine.mjs';
import { CARD, eraBoard } from '../era.mjs';
import { cardBuild } from '../catalog.mjs';
import { appendDirective, owns, patchText } from '../mvu-link.mjs';
import { RESIDENT, RESIDENT_FLAG, changeText, effectText, putResident, residentEntry, residentTexts } from '../resident.mjs';

const read = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const index = indexCatalog(read('catalog.json'));
const details = new Map(read('tech-tree.json').nodes.map(node => [node.id, node]));
// 空白的种子照样例落笔（定居、文明意志、茸耳族）之后的变量树。
const base = () => settle(index, read('../../02-开场白与向导/初始变量.json'), { directives: openDirective(read('../../02-开场白与向导/开局样例.json')) }).state;

// 走一轮叙事，叙事时间往后一年；act 是玩家的一次操作。
function round(state, declared = {}) {
    const input = base();
    Object.assign(input, structuredClone(state));
    Object.assign(input.科研.申报, structuredClone(declared));
    const date = input.文明.年月日;
    if (date) input.文明.年月日 = { 年: (Number(date.年) || 0) + 1, 月: date.月, 日: date.日 };
    return settle(index, input, { round: true }).state;
}
function act(state, patch = {}) {
    const input = base();
    Object.assign(input, structuredClone(state));
    Object.assign(input.科研, structuredClone(patch));
    return settle(index, input).state;
}
const boardOf = state => eraBoard(index, details, state);
const council = { 名称: '火塘议会', 类型: '思想', 小类: '制度', 父节点: '雪中不弃', 说明: '各族长老围火塘议事', 缘起: '两族为水源争执之后', 效果: { 稳定: 3 } };

// 任何两件不重叠，都落在自己那条泳道的带子里。
function assertSpaced(board) {
    for (const [position, first] of board.nodes.entries()) {
        const lane = board.lanes.find(item => item.code === first.lane);
        assert.ok(first.x >= CARD.width / 2 && first.y >= CARD.height / 2, first.id);
        assert.ok(lane && first.y >= lane.y - CARD.height / 2 && first.y + CARD.height / 2 <= lane.y + lane.height, first.id + ' 落在泳道外');
        for (const second of board.nodes.slice(position + 1)) {
            assert.ok(Math.abs(first.x - second.x) >= CARD.width || Math.abs(first.y - second.y) >= CARD.height, `${first.id} 与 ${second.id} 叠在一起`);
        }
    }
    for (const [position, lane] of board.lanes.entries()) {
        assert.ok(position === 0 || lane.y >= board.lanes[position - 1].y + board.lanes[position - 1].height, lane.code + ' 的泳道压到上一条');
    }
}

test('盘面：开局是定居的二十二件，按泳道与深度摆开', () => {
    const board = boardOf(base());
    assert.equal(board.era.id, 'settled');
    assert.equal(board.act, '文明');
    assert.deepEqual(board.lanes.map(lane => [lane.code, lane.name]), [['CIVIC', '市政'], ['TECH', '科技']]);
    assert.equal(board.nodes.length, 22);
    assert.ok(board.nodes.every(node => node.kind === 'node'));
    const byId = Object.fromEntries(board.nodes.map(node => [node.id, node]));
    assert.equal(byId.seam_fire.status, 'ready');
    assert.equal(byId.tech_pottery.status, 'locked');
    assert.ok(byId.tech_pottery.x > byId.seam_fire.x, '制陶术排在用火的后面');
    assert.deepEqual(byId.tech_pottery.requires, [['seam_fire']]);
    assert.equal(byId.seam_language.lane, 'CIVIC');
    assertSpaced(board);
    assert.equal(board.exits.length, 1);
    assert.match(board.detail('tech_pottery').summary, /允许收获/);
    assert.equal(board.detail('没有这件'), undefined);
});

test('盘面：留下的新枝画在来路的旁边', () => {
    const kept = act(round(base(), { 新芽: [council] }), { $操作: [{ 操作: '留芽', 芽: '芽3' }] });
    const board = boardOf(kept);
    const byId = Object.fromEntries(board.nodes.map(node => [node.id, node]));
    assert.equal(board.nodes.length, 24);
    assert.equal(byId.枝3.kind, 'grown');
    assert.equal(byId.枝3.lane, 'CIVIC');
    assert.equal(byId.枝3.status, 'active');
    assert.deepEqual(byId.枝3.requires, [['来路·枝1']]);
    assert.equal(byId.来路·枝1.kind, 'context');
    assert.equal(byId.来路·枝1.name, '雪中不弃');
    assert.ok(byId.枝3.x > byId.来路·枝1.x, '新枝排在来路的后面');
    assert.equal(board.detail('来路·枝1'), undefined);
    assertSpaced(board);
    // 新芽还没留下时不进盘面。
    assert.equal(boardOf(round(base(), { 新芽: [council] })).nodes.length, 22);
});

test('盘面：读不出时代时是空的', () => {
    const board = eraBoard(index, details, {});
    assert.equal(board.era, null);
    assert.deepEqual(board.nodes, []);
    assert.deepEqual(board.exits, []);
});

test('常驻项的文字', () => {
    assert.equal(effectText({ 稳定: 3, 科研: 5, 开放: -2 }, index), '稳定 +3、科研 +5%、开放 -2');
    assert.equal(effectText({}, index), '');
    assert.equal(effectText(null, index), '');
    // 按点加的词条不带百分号：盘上的概况与常驻条目写的是同一份。
    assert.equal(changeText(index, '谍报', 1), '+1');
    assert.equal(changeText(index, '军力', 12), '+12');
    assert.equal(changeText(index, '科研', 15), '+15%');

    const opening = residentTexts(index, details, settle(index, base()).state);
    // 常驻三项；启用了工坊分支的局也不多出来——分支的节点在「当前科研」里与树上的节点同一个写法。
    assert.deepEqual(Object.keys(opening), ['当前科研', '种族与文化']);
    // 头一行之外先报这个时代的处境：推进力、门槛、走不走得动。
    assert.match(opening['当前科研'], /^【当前科研】（[^\n]*）\n定居｜推进力 \d+／门槛 40｜前进｜纪年 未定（从开局算起 0 年）\n在研：无\n可立项：\n- 用火〔seam_fire〕（科技）：把火种留在营地/);
    assert.match(opening['当前科研'], /\n- 石器〔seam_stone_tools〕（科技）：打制石器/);
    assert.match(opening['当前科研'], /\n上回：没有值得记的事\n至此 纪年未定，从开局算起 0 年。$/);
    assert.match(opening['种族与文化'], /^【种族与文化】.*\n茸耳族｜温带森林｜杂食：/);
    // 样貌是整张种族卡：挑定的耳朵，加上没进化的槽位各自的默认样子。
    assert.match(opening['种族与文化'], /\n样貌：耳＝兽耳，眼＝圆瞳、普通大小，角＝无，尾＝无，翼＝无，手＝普通的手，肤纹＝光滑，体格＝匀称，色域＝常见的人间色\n/);
    assert.match(opening['种族与文化'], /\n特性：潜行 1，感知 1\n/);
    assert.match(opening['种族与文化'], /\n独门技艺：\n- 火种罐：封着火种的陶罐，搬一回家就把火带上\n/);
    assert.match(opening['种族与文化'], /\n哲学：靠互相取暖活下来的民族/);
    assert.match(opening['种族与文化'], /\n思想与制度：\n- 雪中不弃（哲学发展）：靠互相取暖活下来的民族，相信没有人该被丢在雪里（稳定 \+3）$/);

    // 编入这一局的设计：建筑与节日列在「种族与文化」里，各一行；奇观与巨构另有一项「奇观与巨构」，每件一行写着加成。
    // 没编入的设计时这一项不列（上面只有两项）。
    assert.deepEqual(RESIDENT.map(item => [item.name, item.order]), [['当前科研', 930], ['种族与文化', 931], ['奇观与巨构', 932]]);
    const designed = structuredClone(base());
    designed.文明.$设计 = {
        a1b2c3d4e5f6: { 类: 'wonder', 名: '金字塔', 效: { 文化: 10, 生产力: 5 }, 文: '四面的斜面朝着正方位。\n主体：石砌巨殿' },
        b2c3d4e5f6a1: { 类: 'building', 名: '干栏飞檐', 文: '水边人家的一套做法。\n基座：吊脚高架；取材与做法：竹木为骨。' },
        c3d4e5f6a1b2: { 类: 'festival', 名: '长冬节', 文: '时日：冬至前后；习俗：围着火吃一顿。' },
        d4e5f6a1b2c3: { 类: 'megastructure', 名: '戴森球', 效: { 能量: 20 } },
    };
    const withDesigns = residentTexts(index, details, designed);
    assert.deepEqual(Object.keys(withDesigns), ['当前科研', '种族与文化', '奇观与巨构']);
    assert.equal(withDesigns['奇观与巨构'], '【奇观与巨构】（这一局立起来的，随叙事时间更新）\n- 金字塔（奇观）未动工：文化 +10%、生产力 +5%\n- 戴森球（巨构）未动工：能量 +20%');
    assert.match(withDesigns['种族与文化'], /\n建筑：\n- 干栏飞檐：水边人家的一套做法。 基座：吊脚高架；取材与做法：竹木为骨。\n节日：\n- 长冬节：时日：冬至前后；习俗：围着火吃一顿。$/);

    // 在研的带上提升条件；做完的进上一轮的成果。
    let state = base();
    for (const ref of ['seam_stone_tools', 'tech_mining']) state = round(round(state, { 立项: [ref] }));
    assert.match(residentTexts(index, details, state)['当前科研'], /上回：完成「采矿业」/);
    state = round(state, { 立项: ['tech_bronze_working'] });
    const mining = residentTexts(index, details, state)['当前科研'];
    assert.match(mining, /- 铸铜术〔tech_bronze_working〕（科技）｜0 \/ 800｜提升条件：击杀3个蛮族单位｜/);
    assert.match(mining, /上回：没有值得记的事\n至此 纪年未定，从开局算起 5 年。$/);
    // 超过十二件的：多出的逐个列名字，不折成「另有几件」。
    const crowded = structuredClone(state);
    crowded.科研.可立项 = Array.from({ length: 15 }, (_, at) => ({ ID: 'x' + at, 名称: '东西' + at, 类别: '科技' }));
    crowded.科研.$新枝 = Object.fromEntries(Array.from({ length: 14 }, (_, at) => ['枝' + (at + 1), { ...council, 名称: '制度' + at, 阶段: '长成' }]));
    const full = residentTexts(index, details, crowded);
    assert.match(full['当前科研'], /\n- 东西11〔x11〕（科技）\n- 其余只列名字：东西12、东西13、东西14。\n上回：/);
    assert.match(full['种族与文化'], /\n- 制度11（制度）：各族长老围火塘议事（稳定 \+3）\n- 其余只列名字：制度12、制度13。$/);
    assert.doesNotMatch(full['当前科研'] + full['种族与文化'], /另有/);
    assert.deepEqual(residentTexts(index, details, {}), {});
    assert.deepEqual(residentTexts(index, details, null), {});
});

test('常驻项的条目：建、改、删；没变就不动', () => {
    const template = { uid: 0, key: [], keysecondary: [], comment: '', content: '', constant: false, order: 100, enabled: true };
    const book = { entries: { 7: { uid: 7, comment: '别人的条目', content: '原样' } } };
    const texts = { 当前科研: 'A', 种族与文化: 'B' };
    assert.equal(putResident(book, template, texts), true);
    const mine = Object.values(book.entries).filter(entry => residentEntry(entry));
    assert.deepEqual(mine.map(entry => [residentEntry(entry), entry.uid, entry.content, entry.constant, entry.ignoreBudget, entry.order, entry.enabled]),
        [['当前科研', 0, 'A', true, true, 930, true], ['种族与文化', 1, 'B', true, true, 931, true]]);
    assert.equal(residentEntry(book.entries[7]), '');
    assert.equal(book.entries[7].content, '原样');
    assert.equal(putResident(book, template, texts), false);
    assert.equal(putResident(book, template, { ...texts, 当前科研: 'A2' }), true);
    assert.equal(book.entries[0].content, 'A2');
    assert.equal(book.entries[1].content, 'B');
    assert.equal(putResident(book, template, {}), true);
    assert.deepEqual(Object.keys(book.entries), ['7']);
});

test('与 MVU 的接口里不碰界面的部分', () => {
    assert.equal(owns({ 文明: {}, 科研: {} }), true);
    assert.equal(owns({}), false);
    assert.equal(owns({ 文明: {}, 科研: [] }), false);
    assert.equal(owns(null), false);
    assert.equal(patchText([{ op: 'replace', path: '/科研/申报/立项', value: ['seam_fire'] }], 'abc'),
        '<!--jinhua:abc-->\n<JSONPatch>\n[{"op":"replace","path":"/科研/申报/立项","value":["seam_fire"]}]\n</JSONPatch>');
    assert.equal(patchText([], ''), '<JSONPatch>\n[]\n</JSONPatch>');

    const input = { value: '', events: [], dispatchEvent(event) { this.events.push(event.type); } };
    const line = '【科研台·立项】seam_fire';
    assert.equal(appendDirective(input, line), true);
    assert.equal(input.value, line);
    input.value = '去河边看看。';
    assert.equal(appendDirective(input, line), true);
    assert.equal(input.value, '去河边看看。\n' + line);
    assert.equal(appendDirective(input, line), false);
    assert.deepEqual(input.events, ['input', 'input']);
    assert.throws(() => appendDirective({ ...input, disabled: true }, line), /不可编辑/);
    assert.throws(() => appendDirective(null, line), /不可编辑/);

    // 指令行打头、说明跟在后面：整份各自成行；输入框里已经有这份指令的指令行，整份不再填。
    const note = '（立项说明：接下来让它经由合理的过程被点亮就好。）';
    input.value = '';
    assert.equal(appendDirective(input, [line, note]), true);
    assert.equal(input.value, line + '\n' + note);
    assert.equal(appendDirective(input, [line, note]), false);
    assert.equal(input.value, line + '\n' + note);
    assert.deepEqual(input.events, ['input', 'input', 'input']);
});

test('卡内脚本带的目录版本', () => {
    const script = content => ({ characterId: 3, characters: [, , , { data: { extensions: { tavern_helper: { scripts: [{ name: '库导入', content: 'import …' }, { name: '科研引擎', content }] } } } }] });
    assert.equal(cardBuild(script('const CATALOG = {"schema":2,"acts":[],"build":"8034e09f795a"};')), '8034e09f795a');
    assert.equal(cardBuild(script('const CATALOG = {"schema":2};')), '');
    assert.equal(cardBuild({ characterId: 0, characters: [] }), '');
    assert.equal(cardBuild({}), '');
});
