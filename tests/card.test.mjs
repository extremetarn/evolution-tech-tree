// 卡内脚本的单元测试，照 MVU 的次序走一遍：node --test tests/*.test.mjs
//
// 规则引擎的测试直接调 settle，绕过了卡内脚本的两道关口：叙事写的命令先过白名单，结算的结果再经写回清单落回变量树。
// 这两道关口上断掉的线，引擎的测试一条也测不出来——日子拨不动、申报被丢弃、算出来的东西没落下，都是这么漏过去的。
// 所以这里不调 settle，而是把真的脚本正文装起来，照 MVU 的次序走：
//   命令先过预检（白名单）→ 脚本把要结算的那一份交给规则引擎、追加写回 → 命令逐条落到变量树上 → 下一条消息接着上一条落完的样子。
// 落树的规矩照 MVU 的：set 只落在已有的路径上，insert 新建一个键，add 在旧值上加。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as Engine from '../engine.mjs';

const read = url => JSON.parse(readFileSync(url, 'utf8'));
const catalog = read(new URL('../data/catalog.json', import.meta.url));
const seed = () => read(new URL('../../02-开场白与向导/初始变量.json', import.meta.url));
const sample = () => read(new URL('../../02-开场白与向导/开局样例.json', import.meta.url));
const script = readFileSync(new URL('../../03-正则与前端/科研引擎.js', import.meta.url), 'utf8');

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const at = (tree, path) => path.reduce((node, key) => (node == null ? undefined : node[key]), tree);

// 把脚本正文装起来。脚本在酒馆里挂在 MVU 的事件上、向酒馆要聊天记录；这里把它要的东西都递给它。
function load() {
    const chat = [];
    let pass = null;
    const notes = [];
    const quiet = { info: (...rest) => notes.push(rest.map(String).join(' ')), warn: (...rest) => notes.push('警告 ' + rest.map(String).join(' ')), error: (...rest) => notes.push('出错 ' + rest.map(String).join(' ')) };
    const api = new Function('Engine', 'CATALOG', 'eventOn', 'eventEmit', 'getChatMessages', 'getContext', 'window', 'console',
        script + '\nreturn { run, check, pathOf };')(Engine, catalog, (name, listener) => { if (name === 'mag_command_parsed') pass = listener; }, () => {}, () => chat,
        () => ({ chatMetadata: {} }), { parent: null, top: null }, quiet);
    // MVU 递给监听的是整份数据（变量树在它的 stat_data 下），不是变量树本身。
    return { tree: seed(), chat, notes, pass: (tree, list, text) => pass({ stat_data: tree }, list, text), check: api.check, pathOf: api.pathOf };
}

// 命令照 MVU 解析完的样子：路径是 bracket 形式，值是 JSON 文本。
const bracket = path => path.map(key => `["${key}"]`).join('');
const set = (path, value) => ({ type: 'set', args: [bracket(path), JSON.stringify(value)], reason: 'json_patch' });
const add = (path, value) => ({ type: 'add', args: [bracket(path), JSON.stringify(value)], reason: 'json_patch' });

// 照 MVU 的规矩把一条命令落到变量树上：set 只落在已有的路径上，insert 新建一个键，add 在旧值上加。
function land(tree, command, pathOf) {
    const path = pathOf(command);
    if (!path?.length) return;
    const key = path.at(-1);
    const parent = at(tree, path.slice(0, -1));
    const value = Engine.parseValue(command.args.at(-1));
    if (!isObject(parent)) return;
    if (command.type === 'set') { if (key in parent) parent[key] = value; } else if (command.type === 'insert') parent[key] = value;
    else if (command.type === 'add' && typeof parent[key] === 'number' && typeof value === 'number') parent[key] += value;
}

// 一条消息过一遍变量更新：先过预检，再逐条落树。变量树是 MVU 手里那一份，脚本读它、往命令数组里追加。
function turn(h, { role, id, text, commands = [] }) {
    h.chat.push({ role, message_id: id, message: text, is_system: false });
    const list = commands.map(command => ({ ...structuredClone(command) }));
    h.notes.length = 0;
    h.pass(h.tree, list, text);
    for (const command of list) land(h.tree, command, h.pathOf);
    return h.tree;
}
const narrative = (h, id, commands, extra = '') => turn(h, { role: 'assistant', id, text: `<content>这一段历史。${extra}</content>\n<UpdateVariable>…</UpdateVariable>`, commands });
const player = (h, id, text) => turn(h, { role: 'user', id, text });
const plugin = (h, id, commands) => turn(h, { role: 'user', id, text: `<!--jinhua:${h.tree.科研.$令牌}-->\n<JSONPatch>\n…\n</JSONPatch>`, commands });
const note = h => h.notes.join('｜');
const opened = (h, choices, id = 1) => player(h, id, '就这么走。\n' + Engine.openDirective(choices));

const SETTLED = sample();
const CELL = { v: 1, era: 'protoplasm', mode: '文明意志', race: { name: '霜耳族', origin: 'steppe', diet: '杂食' } };
const day = (年, 月 = 1, 日 = 1) => set(['文明', '年月日'], { 年, 月, 日 });

test('落笔：玩家的第一句话带着开局指令，文明、种族与扮演者整支落进变量树', () => {
    const h = load();
    opened(h, SETTLED);
    assert.deepEqual([h.tree.文明.时代, h.tree.科研.$时代, h.tree.文明.幕], ['定居', 'settled', '文明']);
    assert.deepEqual(h.tree.科研.可立项.map(item => item.ID), ['seam_fire', 'seam_stone_tools', 'seam_language']);
    assert.deepEqual([h.tree.文明.推进力, h.tree.文明.状态, h.tree.科研.进化点], [72, '前进', 775]);
    assert.equal(h.tree.种族.名称, '茸耳族');
    assert.equal(h.tree.扮演者.模式, '文明意志');
    assert.match(note(h), /开局落笔；写回 \d+ 项/);
    assert.equal(note(h).includes('丢弃'), false);
});

test('叙事写的日子落得下来：跳几年算几年，读完的日子记给下一回', () => {
    const h = load();
    opened(h, SETTLED);
    narrative(h, 2, [day(1), set(['科研', '申报', '立项'], ['seam_stone_tools'])]);
    assert.deepEqual(h.tree.科研.在研.seam_stone_tools, { 名称: '石器', 类别: '科技', 花费: 250, 进度: 0 });
    assert.deepEqual(h.tree.科研.申报.立项, [], '吃掉的申报清空，不留到下一回');
    assert.deepEqual(h.tree.文明.$上次, { 年: 1, 月: 1, 日: 1 });
    // 一年四百六十点：石器一年做完。头一回没有上一回的日子可比，按一年走，所以从开局算起已经两年。
    narrative(h, 3, [day(2)]);
    assert.ok(h.tree.科研.$已掌握.includes('seam_stone_tools'));
    assert.deepEqual([h.tree.科研.$岁, h.tree.文明.$上次], [2, { 年: 2, 月: 1, 日: 1 }]);
    narrative(h, 4, [day(3), set(['科研', '申报', '立项'], ['tech_sailing'])]);
    // 一次跳过两年：航海术五百点，两年做完。
    narrative(h, 5, [day(5)]);
    assert.equal(h.tree.科研.在研.tech_sailing, undefined);
    assert.ok(h.tree.科研.$已掌握.includes('tech_sailing'));
    assert.deepEqual([h.tree.科研.$岁, h.tree.文明.$上次], [5, { 年: 5, 月: 1, 日: 1 }]);
    assert.ok(h.tree.科研.上回.事件.includes('这一回过去了 2 年。'));
    assert.deepEqual(h.tree.科研.申报, { 立项: [], 完成: [], 触发: [], 新芽: [], 购买: [], 进化: [], 破局: '', 末日: '', 复兴: '' });
    assert.equal(note(h).includes('丢弃'), false, '日子、读数与申报都是白名单里的');
});

test('同样的日子一天一天走：加起来与一次跳过一样多；同一场戏里进度不动', () => {
    const one = load();
    opened(one, SETTLED);
    narrative(one, 2, [day(1), set(['科研', '申报', '立项'], ['seam_stone_tools'])]);
    narrative(one, 3, [day(1, 1, 15)]);
    const many = load();
    opened(many, SETTLED);
    narrative(many, 2, [day(1), set(['科研', '申报', '立项'], ['seam_stone_tools'])]);
    for (let date = 2; date <= 15; date += 1) narrative(many, 2 + date, [day(1, 1, date)]);
    assert.equal(one.tree.科研.在研.seam_stone_tools.进度, 17);
    assert.equal(many.tree.科研.在研.seam_stone_tools.进度, 17, '十四天攒出十七点：一天一天走与一次跳过加起来一样多');
    assert.deepEqual([one.tree.科研.$岁, many.tree.科研.$岁], [1, 1]);
    // 同一场戏：日子不动，进度不动，记一回停时。
    const still = narrative(many, 20, [day(1, 1, 15)]);
    assert.equal(still.科研.在研.seam_stone_tools.进度, 17);
    assert.equal(still.科研.$停时, 1);
});

test('推进力、状态与走过的路落得下来：连着三年压在门槛下，时代停住，破局之后接着走', () => {
    const h = load();
    opened(h, SETTLED);
    narrative(h, 2, [day(2)]);
    assert.deepEqual([h.tree.文明.推进力, h.tree.文明.状态], [72, '前进']);
    // 这一句把稳定与开放都压到底，日子过了两年：推进力按这一回写完的读数重算，不等下一回。
    narrative(h, 3, [set(['文明', '稳定'], 5), set(['文明', '开放'], 5), day(4)]);
    assert.deepEqual([h.tree.文明.稳定, h.tree.文明.开放, h.tree.文明.推进力], [5, 5, 36]);
    assert.equal(h.tree.文明.状态, '前进');
    assert.equal(h.tree.文明.走过的路.settled.停滞多久, 2, '停了多久记在走过的路上，下一回接着数');
    narrative(h, 4, [day(5)]);
    assert.equal(h.tree.文明.状态, '停滞');
    assert.equal(h.tree.文明.走过的路.settled.停滞多久, 3);
    assert.ok(h.tree.科研.上回.事件.some(line => line.startsWith('时代停住了')));
    narrative(h, 5, [day(6)]);
    assert.equal(h.tree.文明.走过的路.settled.停滞多久, 4);
    assert.equal(h.tree.科研.上回.事件.some(line => line.startsWith('时代停住了')), false, '同一次停滞只说一回');
    // 开放与稳定回到门槛之上，再来一件由头：破局受理，走过的路上清零。
    narrative(h, 6, [add(['文明', '稳定'], 55), add(['文明', '开放'], 55), set(['科研', '申报', '破局'], '一场改革'), day(7)]);
    assert.equal(h.tree.文明.状态, '前进');
    assert.equal(h.tree.文明.走过的路.settled.停滞多久, 0);
    assert.ok(h.tree.科研.上回.事件.includes('破局：一场改革。'));
    assert.equal(note(h).includes('丢弃'), false);
});

test('末日与复兴：叙事申报了，文明坠进废土，末日志记着这一笔；养回来再申报复兴', () => {
    const h = load();
    opened(h, SETTLED);
    // 稳定还有 63：末日不成立。
    narrative(h, 2, [set(['科研', '申报', '末日'], '大洪水'), day(2)]);
    assert.equal(h.tree.文明.时代, '定居');
    assert.ok(h.tree.科研.$日志.some(line => line.includes('末日「大洪水」未受理：稳定还有 63')));
    // 这一句稳定跌到 20：坠进失落的聚落，人口剩两成。三件遗存一件都还没掌握，所以手里一件也不剩；
    // 定居自己的二十二件里，除了那三件，其余都记成失传。
    narrative(h, 3, [set(['文明', '稳定'], 20), set(['科研', '申报', '末日'], '大洪水'), day(3)]);
    assert.deepEqual([h.tree.文明.时代, h.tree.科研.$时代, h.tree.文明.状态], ['失落的聚落', 'lost_settlements', '废土']);
    assert.deepEqual([h.tree.文明.人口, h.tree.文明.稳定, h.tree.文明.开放], [800, 30, 30]);
    assert.equal(h.tree.文明.末日志['1'].诱因, '大洪水');
    assert.equal(h.tree.文明.末日志['1'].复兴于, '');
    assert.deepEqual([h.tree.科研.$遗存.length, h.tree.科研.$失传.length], [0, 19]);
    // 稳定没回到 40：复兴不受理。
    narrative(h, 4, [set(['文明', '人口'], 4000), set(['文明', '稳定'], 35), set(['科研', '申报', '复兴'], '一件遗存的造法'), day(4)]);
    assert.equal(h.tree.文明.时代, '失落的聚落');
    assert.ok(h.tree.科研.$日志.some(line => line.includes('复兴未受理：稳定要回到 40')));
    narrative(h, 5, [set(['文明', '稳定'], 45), set(['科研', '申报', '复兴'], '一件遗存的造法'), day(5)]);
    assert.deepEqual([h.tree.文明.时代, h.tree.科研.$时代], ['部落', 'tribal']);
    assert.equal(h.tree.文明.末日志['1'].复兴于, '复兴之年');
    assert.equal(h.tree.科研.申报.复兴, '', '用过的申报清空');
});

test('从原生质玩到部落：攒点、买部件、两条出路、定种，每一步都落在变量树上', () => {
    const h = load();
    opened(h, CELL);
    assert.deepEqual([h.tree.种族.$已掌握, h.tree.科研.进化点, h.tree.科研.可购买.map(item => item.ID)], [['bio_cell'], 0, ['bio_multicell']]);
    narrative(h, 2, [day(1500000000), set(['科研', '申报', '进化'], ['进食', '结群'])]);
    assert.deepEqual([h.tree.科研.进化点, h.tree.科研.申报.进化], [75, []], '来由用过了就清空');
    // 下一回没报来由：只攒一段岁月的底数，不把上一回的来由再算一遍。
    narrative(h, 3, [day(2100000000)]);
    assert.equal(h.tree.科研.进化点, 125);
    player(h, 4, '往浅滩去。\n【科研台·购买】多细胞');
    assert.deepEqual([h.tree.科研.进化点, h.tree.种族.$已掌握], [110, ['bio_cell', 'bio_multicell']]);
    assert.deepEqual(h.tree.科研.可购买.map(item => item.ID), ['bio_bilateral']);
    // 叙事替主干申报购买；插件点一下「购买」是带着记号的写入。
    narrative(h, 5, [day(2500000000), set(['科研', '申报', '购买'], ['bio_bilateral']), set(['科研', '申报', '进化'], ['活下来'])]);
    plugin(h, 6, [set(['科研', '申报', '购买'], ['bio_ear_1'])]);
    assert.deepEqual([h.tree.科研.进化点, h.tree.种族.特性], [135, { 攻击: 0, 社交: 0, 生命: 0, 速度: 0, 潜行: 1, 感知: 1 }]);
    assert.deepEqual(h.tree.科研.申报.购买, []);
    assert.equal(note(h).includes('丢弃'), false, '插件经申报写入，带记号');
    for (const ref of ['bio_notochord']) narrative(h, 7, [day(2600000000), set(['科研', '申报', '购买'], [ref]), set(['科研', '申报', '进化'], ['迁到新的地形'])]);
    narrative(h, 8, [day(3000000000), set(['科研', '申报', '购买'], ['bio_tetrapod', 'bio_tail_1']), set(['科研', '申报', '进化'], ['进食'])]);
    assert.deepEqual(h.tree.文明.出路, [{ 去向: '觉醒', 类型: '主流', 进度: 5, 门槛: 5 }]);
    player(h, 9, '上路。\n【科研台·跃迁】觉醒');
    assert.deepEqual([h.tree.文明.时代, h.tree.科研.$时代, h.tree.文明.行为卡], ['觉醒', 'awakening', { awakening: '绿' }]);
    assert.equal(h.tree.文明.走过的路.protoplasm.离开纪年, '');
    let floor = 10;
    for (const ref of ['bio_warmblood', 'bio_hands', 'bio_stereo_vision', 'bio_upright', 'bio_brain']) {
        narrative(h, floor, [day(3000000000 + floor * 100000000), set(['科研', '申报', '购买'], [ref])]);
        assert.ok(h.tree.种族.$已掌握.includes(ref), ref + ' 买下了');
        floor += 1;
    }
    assert.deepEqual(h.tree.文明.出路, [{ 去向: '部落', 类型: '主流', 进度: 5, 门槛: 5 }]);
    player(h, floor, '成族。\n【科研台·跃迁】部落');
    assert.deepEqual([h.tree.文明.时代, h.tree.文明.社会形态, h.tree.文明.人口, h.tree.文明.军力], ['部落', '部落联盟', 300, 8]);
    assert.deepEqual(h.tree.种族.样貌, { 耳: '兽耳', 眼: '圆瞳、普通大小', 角: '无', 尾: '长尾', 翼: '无', 手: '普通的手', 肤纹: '光滑', 体格: '匀称', 色域: '小麦色、栗棕' });
    assert.ok(h.tree.科研.可购买.some(item => item.ID === 'bio_ear_2'), '部落里血统线还买得了');
    // 两段岁月里报来由攒下 75 + 65 + 70 + 60，没报的几回各 50；觉醒五段岁月各 50；主干与路上顺带的三件血统部件共 345。
    assert.equal(h.tree.科研.进化点, 75 + 65 + 70 + 60 + 50 - 15 - 20 - 20 - 25 - 55 + 5 * 50 - 230);
    assert.equal(h.tree.文明.走过的路.protoplasm.离开纪年, '', '走过的路记着两页');
    assert.ok(h.tree.文明.史记.includes('觉醒开始于这一年。'), '史记里添的那一笔落得下来');
});

test('白名单：叙事写不得的那些丢弃并记账，写得的都收', () => {
    const h = load();
    opened(h, SETTLED);
    narrative(h, 2, [
        set(['科研', '在研'], {}), set(['科研', '$已掌握'], ['seam_fire']), set(['文明', '推进力'], 99), set(['文明', '状态'], '停滞'),
        set(['科研', '申报', '末日'], ['大洪水']), set(['文明', '年月日'], { 年: '三' }), add(['文明', '年月日'], 1), set(['科研', '申报', '立项'], 'seam_fire'),
        set(['扮演者', '自我之问', '自我陈述'], '改写'),
    ]);
    const log = h.tree.科研.$日志.join('\n');
    for (const why of ['这一段由脚本维护，叙事不能写', '文明下这一项叙事不能写', '申报要写成一段话', '年月日要写成', '年月日只能整项写', '申报要写成数组', '自我陈述只有玩家能改']) {
        assert.ok(log.includes(why), why);
    }
    assert.equal(h.tree.文明.推进力, 72);
    assert.deepEqual(h.tree.科研.申报.立项, []);
    // 写得的：读数、纪年、日子、三段话与两个新列表。
    narrative(h, 3, [add(['文明', '稳定'], -5), set(['文明', '纪年'], '定居历二年'), day(2, 3), set(['科研', '申报', '进化'], ['进食']), set(['科研', '申报', '购买'], []), set(['文明', '年月日'], null)]);
    assert.equal(note(h).includes('丢弃'), false);
    assert.deepEqual([h.tree.文明.稳定, h.tree.文明.纪年, h.tree.文明.年月日], [58, '定居历二年', null]);
    // 插件只递得了列表：想替叙事说一段话，不收。
    plugin(h, 4, [set(['科研', '申报', '末日'], '大洪水'), set(['科研', '申报', '购买'], ['没有这件']), set(['文明', '稳定'], 1)]);
    assert.equal(h.tree.文明.稳定, 58);
    assert.ok(h.tree.科研.$日志.some(line => line.includes('列表里混进了别的东西')));
    assert.ok(h.tree.科研.$日志.some(line => line.includes('插件只经')));
});

test('早先的局：变量树里还没有进化点、可购买与上一回的日子，头一回结算就建出来', () => {
    const h = load();
    delete h.tree.科研.进化点;
    delete h.tree.科研.可购买;
    delete h.tree.文明.$上次;
    delete h.tree.文明.走过的路;
    delete h.tree.科研.$零头;
    delete h.tree.科研.申报.购买;
    delete h.tree.科研.申报.进化;
    opened(h, CELL);
    narrative(h, 2, [day(1500000000), set(['科研', '申报', '进化'], ['进食'])]);
    assert.deepEqual([h.tree.科研.进化点, h.tree.科研.可购买.map(item => item.ID), h.tree.文明.$上次], [60, ['bio_multicell'], { 年: 1500000000, 月: 1, 日: 1 }]);
    assert.deepEqual(h.tree.科研.申报.进化, []);
    player(h, 3, '【科研台·购买】多细胞');
    assert.deepEqual(h.tree.种族.$已掌握, ['bio_cell', 'bio_multicell']);
});

test('早先的局停在原生质、手上什么都没有：头一回结算就补上单细胞，多细胞跟着买得了', () => {
    const h = load();
    // 从前落笔留下的变量树：时代开着，种族名下没有已掌握，也没有进化点。
    h.tree.科研.$时代 = 'protoplasm';
    h.tree.文明.时代 = '原生质';
    h.tree.文明.幕 = '生命萌芽';
    h.tree.文明.年月日 = { 年: 1, 月: 1, 日: 1 };
    delete h.tree.种族.$已掌握;
    delete h.tree.科研.进化点;
    delete h.tree.科研.可购买;
    narrative(h, 1, [day(1500000000), set(['科研', '申报', '进化'], ['进食'])]);
    assert.deepEqual([h.tree.种族.$已掌握, h.tree.科研.进化点], [['bio_cell'], 60]);
    assert.deepEqual(h.tree.科研.可购买.map(item => item.ID), ['bio_multicell']);
    assert.equal(h.tree.科研.$岁, 1500000000 - 1);
    player(h, 2, '【科研台·购买】多细胞');
    assert.deepEqual([h.tree.种族.$已掌握, h.tree.科研.进化点], [['bio_cell', 'bio_multicell'], 45]);
});

test('同一条消息重放一遍，落完的样子不变', () => {
    const run = () => {
        const h = load();
        opened(h, SETTLED);
        narrative(h, 2, [day(1), set(['科研', '申报', '立项'], ['seam_stone_tools'])]);
        const before = structuredClone(h.tree);
        const commands = [day(3), add(['文明', '稳定'], -35), set(['科研', '申报', '末日'], '大洪水')];
        narrative(h, 3, commands);
        // 重放：从同一条消息之前的样子再走一遍同样的命令。
        const again = load();
        again.tree = before;
        again.chat.splice(0, again.chat.length, ...h.chat.slice(0, -1));
        narrative(again, 3, commands);
        return [h.tree, again.tree];
    };
    const [first, second] = run();
    assert.deepEqual(second, first);
    // 稳定跌到 28：劫后留在原时代，稳定再扣 20，人口与军力剩八成。
    assert.deepEqual([first.文明.时代, first.文明.稳定, first.文明.人口, first.文明.军力, first.科研.$岁], ['定居', 8, 3200, 8, 3]);
    assert.deepEqual(first.文明.末日志['1'], { 崩溃自: 'settled', 诱因: '大洪水', 废土: '', 坠深: '劫后', 人口: 4000, 逆向工程: false, 复兴于: '' });
});
