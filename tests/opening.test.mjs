// 开局的单元测试：node --test tests/*.test.mjs
//
// 落笔的三段都在这里过：向导要画的表、开局指令的读法、照一份数据算出来的开局状态（含校验与各个时代的基线）。
// 数据用插件自带的 data/，变量树用卡的那一份空白种子（项目目录下 02-开场白与向导/初始变量.json）。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { OPENING, indexCatalog, openDirective, opening, openingData, parseDirectives, parseOpening, settle } from '../engine.mjs';

const index = indexCatalog(JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')));
const read = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
const seed = () => read('初始变量.json');
const sample = () => read('开局样例.json');
const data = openingData(index);

const BEAST = ['bio_ear_1', 'bio_ear_2', 'bio_ear_3', 'bio_tail_1', 'bio_tail_2', 'bio_tail_3'];
const PHILOSOPHY = { name: '雪中不弃', text: '靠互相取暖活下来的民族，相信没有人该被丢在雪里', effect: '稳定' };
const CRAFT = { name: '火种罐', text: '封着火种的陶罐，搬一回家就把火带上' };
// 一份各页都填齐了的数据；每个用例只改它关心的那一项。
function choices(extra = {}) {
    return {
        era: 'settled', mode: '文明意志', social: '部落联盟',
        race: { name: '茸耳族', origin: 'steppe', diet: '杂食', parts: BEAST, philosophy: PHILOSOPHY, craft: CRAFT },
        civ: { name: '河阳', home: '河湾', focus: '求真', record: ['三百年前从冰原南下'] },
        ...structuredClone(extra),
    };
}
const race = extra => ({ origin: 'steppe', diet: '杂食', parts: BEAST, philosophy: PHILOSOPHY, craft: CRAFT, ...extra });

// 只算不落：返回校验出的毛病（空数组是落成了）。
const faults = extra => opening(index, seed(), choices(extra)).errors;
// 落在玩家的一条消息上。
const open = extra => settle(index, seed(), { directives: openDirective(choices(extra)) });

test('开局指令：单独成行才算，读不出来与没有是两回事', () => {
    assert.equal(parseOpening('就这么办。'), undefined);
    assert.equal(parseOpening('这句话里【科研台·开局】{"era":"settled"} 没有单独成行'), undefined);
    // 起了头就读到底：读不出来的是 null，没有的是 undefined。
    assert.equal(parseOpening('【科研台·开局】不是 JSON'), null);
    assert.equal(parseOpening('【科研台·开局】{"era":'), null);
    assert.equal(parseOpening('【科研台·开局】[1, 2]'), null);
    assert.deepEqual(parseOpening('走。\n【科研台·开局】{"era":"settled"}\n【科研台·立项】seam_fire'), { era: 'settled' });
    assert.deepEqual(parseOpening('【科研台·开局】  {"时代":"定居","名字":"有 空格"}  '), { 时代: '定居', 名字: '有 空格' });
    assert.deepEqual(parseOpening('【科研台·开局】{"era":"settled"}\r\n后面还有一行'), { era: 'settled' }, 'Windows 换行也认');
    // 写出来的指令自己读得回来。
    const line = openDirective(sample());
    assert.ok(line.startsWith('【科研台·开局】{"v":1,"era":"settled"'));
    assert.equal(line.includes('\n'), false, '指令压在一行里');
    assert.deepEqual(parseOpening(line), sample());
});

test('还没开局的变量树：没有开局指令就原样交回，连记号也不生成', () => {
    const blank = settle(index, seed());
    assert.deepEqual(blank.log, []);
    assert.equal(blank.opening, null);
    assert.equal(blank.state.科研.$令牌, '');
    assert.equal(blank.state.科研.$日志.length, 0);
    assert.equal(blank.state.科研.$时代, '');
    assert.equal(blank.state.文明.时代, '');
    assert.deepEqual(settle(index, seed(), { round: true }).log, []);
    // 时代写着却认不得，是数据对不上：记一笔，别的不动。
    const lost = seed();
    lost.科研.$时代 = 'atantis';
    const unreadable = settle(index, lost);
    assert.deepEqual(unreadable.log, [{ level: 'reject', text: '读不出当前的时代（atantis），这一次没有结算科研。' }]);
    assert.equal(unreadable.opening, null);
    assert.equal(unreadable.state.科研.$令牌, '');
});

test('落笔：定居、文明意志、茸耳族的一局', () => {
    const made = opening(index, seed(), sample());
    assert.deepEqual(made.errors, []);
    const { 文明, 种族, 科研 } = made.state;

    assert.equal(文明.幕, '文明');
    assert.equal(文明.时代, '定居');
    assert.equal(文明.社会形态, '部落联盟');
    assert.equal(文明.名称, '');
    assert.equal(文明.家园, '河湾');
    assert.equal(文明.起始侧重, '求真');
    assert.equal(文明.哲学, '靠互相取暖活下来的民族，相信没有人该被丢在雪里');
    assert.equal(文明.纪年, '');
    assert.deepEqual(文明.史记, []);
    assert.deepEqual([文明.人口, 文明.疆域, 文明.稳定, 文明.开放, 文明.军力], [4000, 1, 63, 50, 10]);
    assert.deepEqual(文明.时代倾向, { 军事: 0, 经济: 0, 外交: 0, 文化: 0, 科技: 3, 信仰: 0 });
    // 样例里种族有一点感知、侧重求真：科研 +15%；哲学给稳定 +3。
    assert.deepEqual(文明.修正, { 科研: 15, 谍报: 1 });
    assert.deepEqual(文明.资源, { 科研产出: 460, 文化: 350, 生产力: 320, 食物: 40 });
    assert.deepEqual(文明.出路, []);

    assert.equal(种族.名称, '茸耳族');
    assert.equal(种族.起源环境, '温带森林');
    assert.equal(种族.食性, '杂食');
    assert.equal(种族.模板, '');
    assert.deepEqual(种族.特性, { 攻击: 0, 社交: 0, 生命: 0, 速度: 0, 潜行: 1, 感知: 1 });
    assert.deepEqual(种族.样貌, {
        耳: '兽耳', 眼: '圆瞳、普通大小', 角: '无', 尾: '无', 翼: '无', 手: '普通的手', 肤纹: '光滑', 体格: '匀称', 色域: '常见的人间色',
    });
    assert.deepEqual(种族.种子, ['bio_ear_1', '枝1', '枝2']);
    assert.equal(种族.$已掌握.length, 11, '进化的主干十节，加上挑中的一件');

    assert.deepEqual(科研.$已掌握, []);
    assert.deepEqual([科研.$遗存, 科研.$失传], [[], []]);
    assert.equal(科研.$时代, 'settled');
    assert.deepEqual(科研.$来路, ['protoplasm', 'awakening', 'tribal', 'settled']);
    assert.equal(科研.$轮, 0);
    assert.match(科研.$令牌, /^[0-9a-f]{32}$/);
    assert.deepEqual([科研.在研, 科研.新芽], [{}, {}]);
    assert.deepEqual(科研.可立项.map(item => item.ID), ['seam_fire', 'seam_stone_tools', 'seam_language']);
    // 定种之后主干与血统线都不在范围里：没有买得了的部件。开局没用完的进化点带进这一局。
    assert.deepEqual(科研.可购买, []);
    assert.equal(科研.进化点, OPENING.points - 25);
    assert.deepEqual(科研.$新枝.枝1, {
        类型: '思想', 小类: '哲学发展', 名称: '雪中不弃', 父节点: 'bio_ear_1', 缘起: '第一个长冬，族里把最后一点柴火留给了最弱的病人',
        说明: '靠互相取暖活下来的民族，相信没有人该被丢在雪里', 效果: { 稳定: 3 }, 留于纪年: '开局之前', 时代: 'tribal', 种子: true, 阶段: '长成', 花费: 0,
    });
    assert.deepEqual(科研.$新枝.枝2, {
        类型: '科技', 小类: '', 名称: '火种罐', 父节点: 'bio_hands', 缘起: '跟着河湾迁徙的那些年',
        说明: '封着火种的陶罐，搬一回家就把火带上', 效果: {}, 留于纪年: '开局之前', 时代: 'tribal', 种子: true, 阶段: '长成', 花费: 0,
    });

    // 给向导预览用的概要：开局的数值、产出与修正，和手上已有的东西。
    assert.deepEqual(made.facts, {
        era: 'settled', eraName: '定居', act: '文明', kind: 'main', mode: '文明意志', social: '部落联盟',
        origin: '温带森林', template: '', focus: '求真', lead: '科技', points: 25, pointsMax: OPENING.points, pointsLeft: OPENING.points - 25,
        abilities: { 攻击: 0, 社交: 0, 生命: 0, 速度: 0, 潜行: 1, 感知: 1 },
        looks: 种族.样貌, palette: '毛色：栗棕、浅褐、灰褐；发色：黑、深棕、栗、亚麻、赤褐；瞳色：深棕、榛、墨绿、灰；肤色：白皙、浅褐、小麦',
        kept: 0, relics: 0, lost: 0, line: ['原生质', '觉醒', '部落', '定居'], seeds: ['雪中不弃', '火种罐'],
        numbers: { 人口: 4000, 疆域: 1, 稳定: 63, 开放: 50, 军力: 10 },
        resources: { 科研产出: 460, 文化: 350, 生产力: 320, 食物: 40 }, bonus: { 科研: 15, 谍报: 1 },
        research: { count: 3, sample: ['用火', '石器', '语言'] },
    });
    // 空白种子里带着的扮演者那一支被原样接过来，再按模式填。
    assert.equal(made.actor.模式, '文明意志');
    assert.deepEqual(made.actor.当前, {});
    assert.deepEqual(made.actor.自我之问, seed().扮演者.自我之问);
    assert.deepEqual(made.actor.血脉, seed().扮演者.血脉);
});

test('结算开局指令：落在玩家的一条消息上；同一条再放一遍不受理，也不重落', () => {
    const first = open();
    assert.equal(first.opening.模式, '文明意志');
    assert.equal(first.state.文明.时代, '定居');
    assert.deepEqual(first.log, [{ level: 'info', text: '开局：定居，文明意志。' }]);
    assert.deepEqual(first.state.科研.$日志, ['[记] 开局：定居，文明意志。']);
    assert.equal(first.state.科研.$轮, 0);

    // 落过笔的变量树上再放一遍：记一笔，别的不动。
    const again = settle(index, first.state, { directives: openDirective(sample()) });
    assert.equal(again.opening, null);
    assert.deepEqual(again.log, [{ level: 'info', text: '已经开过局，这一条开局指令不受理。' }]);
    assert.deepEqual({ ...again.state, 科研: { ...again.state.科研, $日志: [] } }, { ...first.state, 科研: { ...first.state.科研, $日志: [] } });
    assert.deepEqual(again.state.科研.$日志, ['[记] 已经开过局，这一条开局指令不受理。']);
    // 没带指令的结算，连这一笔也不记。
    assert.deepEqual(settle(index, first.state).log, []);
    // 开过局之后，玩家的话里带着一条写坏了的开局指令：同样只是不受理。
    assert.deepEqual(settle(index, first.state, { directives: '【科研台·开局】{"era":' }).log, [{ level: 'info', text: '已经开过局，这一条开局指令不受理。' }]);

    // 读不出来的指令：记一笔，变量树还是空白的种子。
    const broken = settle(index, seed(), { directives: '【科研台·开局】{"era":' });
    assert.match(broken.log[0].text, /开局指令读不出来/);
    assert.equal(broken.state.文明.时代, '');
    // 数据里有不对的：一条条都指出来，变量树还是空白的种子。
    const wrong = settle(index, seed(), { directives: openDirective({ era: 'settled', mode: '神仙' }) });
    assert.deepEqual(wrong.log.map(line => line.text), [
        '开局未受理：扮演模式是五种里的一种。', '开局未受理：要选一个起源环境。', '开局未受理：食性是草食、肉食、杂食之一。',
        '开局未受理：要写一句哲学：给它起个名字，写下这句话。', '开局未受理：要写下头一样造物：给它起个名字，写一句话。', '开局未受理：起始侧重是六种里的一种。',
    ]);
    assert.equal(wrong.state.文明.时代, '');
});

test('校验：哪一项不对就指到哪一项，变量树不动', () => {
    assert.match(faults({ era: 'atlantis' }).join('|'), /没有选开局的时代/);
    assert.match(faults({ era: undefined }).join('|'), /没有选开局的时代/);
    assert.match(faults({ mode: '神仙' }).join('|'), /扮演模式是五种里的一种/);
    assert.match(faults({ race: { origin: 'sea', diet: '杂食', parts: BEAST, philosophy: PHILOSOPHY, craft: CRAFT } }).join('|'), /要选一个起源环境/);
    assert.match(faults({ race: race({ diet: '石头' }) }).join('|'), /食性是草食、肉食、杂食之一/);
    assert.match(faults({ race: race({ name: '一'.repeat(25) }) }).join('|'), /种族的名字至多 24 个字/);
    assert.match(faults({ race: race({ template: '巨人' }) }).join('|'), /没有这个种族模板/);
    assert.match(faults({ race: race({ template: 'fin_ears' }) }).join('|'), /种族模板「鳍耳」长在暖海礁域，与选的起源环境对不上/);
    assert.deepEqual(faults({ race: race({ origin: 'reef', template: 'fin_ears' }) }), [], '模板长在自己的环境里就行，不要求照模板点部件');
    assert.match(faults({ social: '帝国联盟' }).join('|'), /社会形态要是部落联盟/);
    assert.match(faults({ civ: { focus: '尚武好战' } }).join('|'), /起始侧重是六种里的一种/);
    assert.match(faults({ civ: { focus: '求真', record: ['一', '二', '三', '四'] } }).join('|'), /过往的几件事至多三条/);
    assert.match(faults({ civ: { focus: '求真', record: ['长'.repeat(61)] } }).join('|'), /每条至多 60 个字/);
    assert.match(faults({ civ: { name: '名字'.repeat(13), focus: '求真' } }).join('|'), /文明名与家园名各至多 24 个字/);
    // 一次把所有的毛病都列出来。
    assert.equal(faults({ mode: '神仙', social: '帝国联盟' }).length, 2);
    const broken = opening(index, seed(), choices({ mode: '神仙' }));
    assert.equal(broken.actor, undefined);
    assert.equal(broken.facts, undefined);
    assert.equal(broken.state.文明.时代, '');
    // 每一条毛病都带着是哪一栏：向导据此指回要改的那一页。
    assert.deepEqual(broken.fields, ['mode']);
    const tagged = opening(index, seed(), choices({ mode: '神仙', race: race({ origin: 'sea', diet: '石头', parts: ['bio_ear_2'], look: { 鼻子: 'x' }, philosophy: undefined, craft: undefined }) }));
    assert.deepEqual(tagged.fields, ['mode', 'race.origin', 'race.diet', 'race.parts', 'race.look', 'race.philosophy', 'race.craft']);
});

test('校验：捏种族的部件', () => {
    const parts = list => race({ parts: list });
    assert.match(faults({ race: parts(['seam_fire']) }).join('|'), /「用火」不是亚人进化路线上挑得走的部件/);
    assert.match(faults({ race: parts(['bio_brain']) }).join('|'), /「大脑化」不是亚人进化路线上挑得走的部件/);
    assert.match(faults({ race: parts(['没有这一件']) }).join('|'), /「没有这一件」不是亚人进化路线上挑得走的部件/);
    assert.match(faults({ race: parts(['bio_ear_2']) }).join('|'), /「动耳」要先把「灵耳」演化出来/);
    assert.match(faults({ race: parts(['bio_adapt_gill']) }).join('|'), /「水下呼吸」不是温带草原的环境特化/);
    assert.deepEqual(faults({ race: parts(['bio_adapt_runner']) }), []);
    // 点数：草原上耳线、腿线八折，兽耳模板 450 点；再加疾风之足是 550。
    assert.equal(opening(index, seed(), choices({ race: parts([...BEAST, 'bio_adapt_runner']) })).facts.points, 550);
    assert.equal(opening(index, seed(), choices({ race: race({ origin: 'forest', parts: BEAST }) })).facts.points, 500);
    const many = [...BEAST, 'bio_adapt_runner', 'bio_eye_1', 'bio_eye_2', 'bio_eye_3', 'bio_horn_1', 'bio_horn_2', 'bio_horn_3'];
    assert.match(faults({ race: parts(many) }).join('|'), /挑部件花了 1050 点进化点，开局只有 800 点/);
    assert.match(faults({ race: race({ look: { 鼻子: '塌鼻子' } }) }).join('|'), /样貌的「鼻子」写得不对/);
    assert.match(faults({ race: race({ look: { 耳: '长'.repeat(61) } }) }).join('|'), /样貌的「耳」写得不对/);
    assert.match(faults({ race: race({ look: { 耳: '   ' } }) }).join('|'), /样貌的「耳」写得不对/);

    // 挑定什么样子就记什么；没挑的取进化得最远的那一种的本名。
    const webbed = ['bio_ear_1', 'bio_web_1', 'bio_web_2'];
    const looks = (list, look) => opening(index, seed(), choices({ race: race({ parts: list, look }) })).state.种族.样貌;
    assert.equal(looks(webbed, { 耳: '鳍耳' }).耳, '鳍耳');
    assert.equal(looks(webbed, {}).耳, '鳍耳');
    assert.equal(looks(webbed, { 耳: '兽耳' }).耳, '兽耳');
    assert.equal(looks(['bio_ear_1'], {}).耳, '兽耳', '选项列表取本名');
    assert.equal(looks(['bio_wing_1', 'bio_wing_2'], {}).翼, '羽翼', '羽翼、蝠翼、龙翼任选：没挑就取头一个');
    assert.equal(looks(['bio_skin_1'], {}).肤纹, '胎纹');
    assert.equal(looks(['bio_skin_1', 'bio_skin_2', 'bio_skin_3'], {}).肤纹, '厚毛', '硬鳞还是厚毛，随起源环境');
    assert.equal(looks(['bio_skin_1', 'bio_skin_2', 'bio_skin_3'], {}).色域, '小麦色、栗棕', '色域跟着起源环境');
    assert.equal(opening(index, seed(), choices({ race: race({ origin: 'volcano', parts: ['bio_skin_1', 'bio_skin_2', 'bio_skin_3'] }) })).state.种族.样貌.肤纹, '硬鳞');
    assert.equal(looks(['bio_voice_1', 'bio_voice_2'], {}).声香, '体香');
    assert.equal(looks(['bio_eye_1', 'bio_eye_2'], {}).眼, '竖瞳');
    assert.equal(looks(['bio_leg_1'], {}).体格, '长腿');
    assert.equal(looks(['bio_leg_1'], { 体格: '高而瘦长' }).体格, '高而瘦长');
});

test('校验：过往履历、哲学与种子', () => {
    assert.match(faults({ race: race({ philosophy: undefined }) }).join('|'), /要写一句哲学/);
    assert.match(faults({ race: race({ philosophy: { name: '用火', text: '火是大家的' } }) }).join('|'), /哲学「用火」和树上已有的东西重名/);
    assert.match(faults({ race: race({ philosophy: { text: '火是大家的' } }) }).join('|'), /哲学要起个名字/);
    assert.match(faults({ race: race({ philosophy: { name: '长'.repeat(121) } }) }).join('|'), /哲学要写一句话/);
    assert.match(faults({ race: race({ philosophy: { ...PHILOSOPHY, note: '长'.repeat(61) } }) }).join('|'), /哲学的来历至多 60 个字/);
    assert.match(faults({ race: race({ philosophy: { ...PHILOSOPHY, effect: '运气' } }) }).join('|'), /「运气」不在效果词表里/);
    assert.match(faults({ race: race({ philosophy: { ...PHILOSOPHY, effect: '感知' } }) }).join('|'), /哲学的效果要从文明层的词条里选/);
    assert.deepEqual(faults({ race: race({ philosophy: { ...PHILOSOPHY, effect: '科研' } }) }), []);
    assert.match(faults({ race: race({ craft: undefined }) }).join('|'), /要写下头一样造物/);
    assert.match(faults({ race: race({ craft: { name: '火种罐' } }) }).join('|'), /头一样造物要写一句话/);
    assert.match(faults({ race: race({ craft: { ...CRAFT, name: '雪中不弃' } }) }).join('|'), /头一样造物「雪中不弃」和树上已有的东西重名/);
    const custom = { name: '长冬节', text: '最长的那一夜全族守着火塘到天亮' };
    assert.deepEqual(faults({ race: race({ custom }) }), []);
    const three = opening(index, seed(), choices({ race: race({ custom }) }));
    assert.deepEqual(Object.values(three.state.科研.$新枝).map(item => [item.名称, item.类型, item.小类, item.父节点]),
        [['雪中不弃', '思想', '哲学发展', 'bio_ear_1'], ['火种罐', '科技', '', 'bio_hands'], ['长冬节', '思想', '节庆', 'bio_brain']]);
    assert.deepEqual(three.state.种族.种子, [...BEAST, '枝1', '枝2', '枝3']);
    // 一件部件也没挑的（人类）：哲学挂在大脑化下面；各支都是零。
    const human = opening(index, seed(), choices({ race: race({ origin: 'forest', parts: [], custom }) }));
    assert.equal(human.state.科研.$新枝.枝1.父节点, 'bio_brain');
    assert.deepEqual(human.facts.abilities, { 攻击: 0, 社交: 0, 生命: 0, 速度: 0, 潜行: 0, 感知: 0 });
    assert.deepEqual([human.state.文明.稳定, human.state.文明.军力, human.state.文明.修正], [63, 10, { 科研: 10 }]);
    // 兽耳模板的全套：社交 5、感知 4、速度 2、潜行 1。攻击折进军力、社交折进稳定，其余折成修正。
    const beast = open();
    assert.deepEqual([beast.state.文明.稳定, beast.state.文明.军力, beast.state.文明.修正, beast.state.文明.资源],
        [73, 10, { 科研: 30, 生产力: 10, 谍报: 1 }, { 科研产出: 520, 文化: 350, 生产力: 352, 食物: 40 }]);
});

test('校验：角色页按扮演模式要的东西', () => {
    const actor = { name: '阿芜', identity: '猎户的女儿', statement: '我是记得每一世的那一个' };
    assert.match(faults({ mode: '轮回者' }).join('|'), /轮回者要有名字、第一句自我陈述，和第一世的出身/);
    assert.match(faults({ mode: '轮回者', actor: { ...actor, identity: '' } }).join('|'), /轮回者要有名字、第一句自我陈述，和第一世的出身/);
    // 称号不在开局定：开局数据里带了也不认，不算毛病，也不落进变量。
    assert.deepEqual(faults({ mode: '轮回者', actor: { ...actor, stance: '先知', 称号: '史官' } }), []);
    assert.match(faults({ mode: '永生者' }).join('|'), /永生者要有名字和第一句自我陈述/);
    assert.match(faults({ mode: '逐代新人' }).join('|'), /首位角色要有名字/);
    assert.match(faults({ mode: '血脉传人' }).join('|'), /血脉传人要有姓氏、家训，和首代传人的名字/);
    assert.match(faults({ mode: '血脉传人', actor: { name: '洛青', lineage: { family: '洛' } } }).join('|'), /血脉传人要有姓氏、家训，和首代传人的名字/);
    assert.match(faults({ mode: '文明意志', actor: { name: '长'.repeat(41) } }).join('|'), /角色档案的「姓名」至多 40 个字/);
    assert.match(faults({ mode: '永生者', actor: { ...actor, statement: '长'.repeat(121) } }).join('|'), /自我陈述至多 120 个字/);
    assert.match(faults({ mode: '血脉传人', actor: { name: '洛青', lineage: { family: '洛', motto: '家'.repeat(61) } } }).join('|'), /姓氏至多 24 个字，家训至多 60 个字/);

    const blank = seed().扮演者;
    const reincarnated = open({ mode: '轮回者', actor }).opening;
    assert.equal(reincarnated.模式, '轮回者');
    assert.deepEqual(reincarnated.当前, {
        姓名: '阿芜', 称谓: '', 身份: '猎户的女儿', 性别: '', 年龄: '', 特长: '',
        伤病: { 轻重: '无', 明细: [] }, 状态: '在世',
    });
    assert.deepEqual(reincarnated.轮回, { 世代: 1, 历世: {} });
    assert.equal(reincarnated.自我之问.自我陈述, '我是记得每一世的那一个');
    // 开局时没有称号：四项都是空的，空着就是凡人。
    assert.deepEqual([reincarnated.自我之问.称号, reincarnated.自我之问.称号由来, reincarnated.自我之问.拒斥的称号, reincarnated.自我之问.历代称号], ['', '', [], []]);
    assert.equal(reincarnated.自我之问.疏离, blank.自我之问.疏离);
    assert.deepEqual(reincarnated.永生, blank.永生);

    const immortal = open({ mode: '永生者', actor: { name: '澪', statement: '我是那一粒不肯死的细胞' } }).opening;
    assert.deepEqual(immortal.永生, { 本名: '澪', 现用名: '澪', 隐退次数: 0, 曾用名: {} });
    assert.equal(immortal.自我之问.称号, '');
    assert.deepEqual(immortal.轮回, blank.轮回);
    const heir = open({ mode: '血脉传人', actor: { name: '洛青', title: '长女', skill: '相马', lineage: { family: '洛', motto: '火不灭，家不散' } } }).opening;
    assert.deepEqual(heir.血脉, { ...blank.血脉, 姓氏: '洛', 家训: '火不灭，家不散', 世代: 1 });
    assert.deepEqual([heir.当前.姓名, heir.当前.称谓, heir.当前.特长], ['洛青', '长女', '相马']);
    assert.equal(heir.自我之问.自我陈述, '');
    assert.deepEqual([heir.轮回, heir.永生, heir.历代], [blank.轮回, blank.永生, blank.历代]);
});

test('称号：开局没有，叙事给的与玩家要的才成立，拒斥过的不再给', () => {
    // 开了一局的轮回者：变量树里带着落笔时写好的扮演者。
    const play = (mode = '轮回者') => {
        const made = open({ mode, actor: { name: '阿芜', identity: '猎户的女儿', statement: '我是记得每一世的那一个' } });
        return { ...made.state, 扮演者: made.opening };
    };
    const wear = (tree, ...fields) => {
        const worn = structuredClone(tree);
        Object.assign(worn.扮演者.自我之问, ...fields);
        return worn;
    };
    const EMPTY = { 称号: '', 称号由来: '', 拒斥的称号: [], 历代称号: [], changed: false };
    const notes = pass => settle(index, play(), pass).log.map(line => `[${line.level}] ${line.text}`);

    // 叙事什么都没写：什么都没变。
    assert.deepEqual(settle(index, play(), {}).questions, EMPTY);
    assert.deepEqual(settle(index, play(), { titles: { 称号: '', 称号由来: '', 拒斥的称号: [] } }).questions, EMPTY);

    // 叙事给一顶：称号与由来一起成立。
    const PROPHET = { 称号: '先知', 称号由来: '三回洪水，都是他先开口的河谷活了下来' };
    const given = settle(index, play(), { titles: PROPHET });
    assert.deepEqual(given.questions, { ...PROPHET, 拒斥的称号: [], 历代称号: [], changed: true });
    assert.ok(given.log.some(line => line.text === '称号：文明称你为「先知」。'));
    // 原样再写一遍不算改动。
    assert.deepEqual(settle(index, wear(play(), PROPHET), { titles: PROPHET }).questions, { ...EMPTY, ...PROPHET, changed: false });

    // 换一顶：旧的连同时代进历代称号。
    const HISTORIAN = { 称号: '史官', 称号由来: '部落里的事从此由他记' };
    const changed = settle(index, wear(play(), PROPHET), { titles: HISTORIAN });
    assert.deepEqual(changed.questions, { ...HISTORIAN, 拒斥的称号: [], 历代称号: ['先知（定居）'], changed: true });

    // 叙事替玩家摘掉：称号与由来清空，那一顶记进拒斥的名单，旧的一顶进历代称号。
    const refused = settle(index, wear(play(), HISTORIAN), { titles: { 称号: '', 拒斥的称号: ['史官'] } });
    assert.deepEqual(refused.questions, { 称号: '', 称号由来: '', 拒斥的称号: ['史官'], 历代称号: ['史官（定居）'], changed: true });
    // 拒斥过的不再给；名单只添不删，叙事划不掉。
    const refusing = wear(play(), { 拒斥的称号: ['史官'] });
    assert.deepEqual(settle(index, refusing, { titles: { 称号: '史官' } }).questions, { ...EMPTY, 拒斥的称号: ['史官'] });
    assert.deepEqual(settle(index, refusing, { titles: { 拒斥的称号: [] } }).questions, { ...EMPTY, 拒斥的称号: ['史官'] });
    assert.ok(settle(index, refusing, { titles: { 称号: '史官' } }).log.some(line => line.level === 'reject' && line.text === '「史官」被玩家拒斥过，不再给。'));

    // 写得不对的都不受理：认不得的称号、没有称号却有由来、由来太长、不是文字、叙事写历代称号。
    assert.deepEqual(settle(index, play(), { titles: { 称号: '神仙' } }).questions, EMPTY);
    assert.deepEqual(settle(index, play(), { titles: { 称号由来: '平白无故' } }).questions, EMPTY);
    assert.deepEqual(settle(index, wear(play(), PROPHET), { titles: { 称号由来: '长'.repeat(121) } }).questions, { ...EMPTY, ...PROPHET });
    assert.deepEqual(settle(index, wear(play(), PROPHET), { titles: { 称号由来: 7, 称号: { 名: '史官' } } }).questions, { ...EMPTY, ...PROPHET });
    assert.deepEqual(settle(index, play(), { titles: { 历代称号: ['神谕（部落）'] } }).questions, EMPTY);
    assert.deepEqual(notes({ titles: { 称号: '神仙', 称号由来: '平白无故', 历代称号: ['神谕（部落）'] } }), [
        '[reject] 历代称号由脚本记，叙事不能写。',
        '[reject] 「神仙」不是一个称号：神谕、先知、影子、史官之一，或者空。',
        '[reject] 没有称号，就没有称号由来。',
    ]);
    assert.deepEqual(notes({ titles: { 称号由来: 7, 拒斥的称号: '史官' } }), ['[reject] 拒斥的称号要写成数组。', '[reject] 称号由来要写成文字。']);

    // 玩家的话里单独一行指令：要一顶。
    assert.deepEqual(parseDirectives('我要那个名号。\n【科研台·称号】史官 \n再往下说'), [{ kind: '称号', ref: '史官' }]);
    const claimed = settle(index, play(), { directives: '【科研台·称号】史官' });
    assert.deepEqual(claimed.questions, { 称号: '史官', 称号由来: '', 拒斥的称号: [], 历代称号: [], changed: true });
    assert.deepEqual(claimed.log.filter(line => line.text.startsWith('称号：')), [{ level: 'info', text: '称号：玩家要「史官」这个称号。' }]);
    assert.deepEqual(claimed.state.科研.$操作, [], '这一条不进插件的收件箱');
    // 要回拒斥过的那一顶：从名单里划掉。
    assert.deepEqual(settle(index, refusing, { directives: '【科研台·称号】史官' }).questions,
        { 称号: '史官', 称号由来: '', 拒斥的称号: [], 历代称号: [], changed: true });

    // 不要了：称号摘掉，那一顶进拒斥的名单，旧的一顶进历代称号。
    for (const word of ['无', '凡人', '没有']) {
        assert.deepEqual(settle(index, wear(play(), PROPHET), { directives: `【科研台·称号】${word}` }).questions,
            { 称号: '', 称号由来: '', 拒斥的称号: ['先知'], 历代称号: ['先知（定居）'], changed: true });
    }
    assert.deepEqual(settle(index, play(), { directives: '【科研台·称号】无' }).log, [{ level: 'info', text: '本来就没有称号。' }]);
    assert.deepEqual(settle(index, play(), { directives: '【科研台·称号】无' }).questions, EMPTY);
    assert.deepEqual(settle(index, play(), { directives: '【科研台·称号】神仙' }).questions, EMPTY);
    assert.ok(settle(index, play(), { directives: '【科研台·称号】神仙' }).log.some(line => line.text === '「神仙」不是一个称号：神谕、先知、影子、史官之一，或者写“无”。'));

    // 称号是轮回者与永生者的那条线：别的模式下叙事写、玩家要，都不受理。
    const untitled = settle(index, play('逐代新人'), { titles: PROPHET, directives: '【科研台·称号】先知' });
    assert.deepEqual(untitled.questions, EMPTY);
    assert.deepEqual(untitled.log.map(line => [line.level, line.text]),
        Array.from({ length: 2 }, () => ['reject', '这种扮演模式（逐代新人）没有称号：称号是轮回者与永生者的那条线。']));
    assert.equal(settle(index, play('永生者'), { directives: '【科研台·称号】影子' }).questions.称号, '影子');

    // 还没开局：没有称号这回事，返回里也不带这一支。
    assert.equal(settle(index, seed(), { titles: PROPHET, directives: '【科研台·称号】先知' }).questions, undefined);
});

test('开局基线：部落及之后的主流时代，此前各个时代的节点都算掌握', () => {
    const kept = era => open({ era }).state.科研.$已掌握;
    assert.deepEqual(['tribal', 'settled', 'classical', 'medieval', 'renaissance', 'industrial', 'modern', 'atomic', 'information', 'future'].map(era => kept(era).length),
        [0, 0, 22, 37, 52, 68, 84, 101, 114, 132]);
    // 星际连同启航的起步图；飞升是整棵写下来的树，只是歧路上的东西不算。
    assert.equal(kept('launch').length, 144);
    assert.ok(kept('interstellar').includes('hyper_drive_1'));
    assert.equal(kept('interstellar').length, 173);
    // 飞升是这一局的终点，不能从那里开局。
    assert.match(faults({ era: 'ascension' }).join('|'), /飞升是这一局的终点，不能从那里开局/);

    const classical = open({ era: 'classical', civ: { focus: '崇文' } });
    // 定居的二十二件并进修正：人口增长、生产力、文化各 +5%，食物 +10%；感知 4 点折成科研 +20%、速度 2 点折成生产力 +10%，
    // 侧重崇文再给文化 +10%。
    assert.deepEqual(classical.state.文明.修正, { 人口增长: 5, 生产力: 15, 文化: 15, 食物: 10, 科研: 20, 谍报: 1 });
    assert.deepEqual(classical.state.文明.资源, { 科研产出: 660, 文化: 518, 生产力: 506, 食物: 1650 });
    assert.deepEqual(classical.state.科研.可立项.map(item => item.ID), ['civic_drama_poetry', 'civic_games_recreation', 'civic_political_philosophy',
        'tech_celestial_navigation', 'tech_currency', 'tech_horseback_riding', 'tech_iron_working', 'tech_engineering', 'tech_shipbuilding']);
    assert.deepEqual([classical.state.文明.人口, classical.state.文明.疆域, classical.state.文明.军力], [150000, 6, 20]);
    assert.deepEqual(classical.state.文明.时代倾向, { 军事: 0, 经济: 0, 外交: 0, 文化: 3, 科技: 0, 信仰: 0 });
    assert.deepEqual(classical.state.科研.$来路, ['protoplasm', 'awakening', 'tribal', 'settled', 'classical']);

    const tribal = open({ era: 'tribal' });
    assert.deepEqual([tribal.state.文明.人口, tribal.state.文明.疆域, tribal.state.文明.军力], [300, 1, 8]);
    assert.equal(tribal.state.文明.社会形态, '部落联盟');
    assert.deepEqual(tribal.state.文明.资源, { 食物: 20, 文化: 20, 科研产出: 15, 生产力: 10 });
    assert.deepEqual(tribal.state.科研.可立项, []);
    // 部落开局可以不写头一样造物：那是部落的头几轮里长出来的东西。
    assert.deepEqual(faults({ era: 'tribal', race: race({ craft: undefined }) }), []);

    // 起始侧重：尚武加军力，睦邻加开放与稳定，虔信加稳定。
    const numbers = focus => { const { 人口, 疆域, 军力, 稳定, 开放, 修正 } = open({ era: 'settled', civ: { focus } }).state.文明; return { 人口, 疆域, 军力, 稳定, 开放, 修正 }; };
    assert.deepEqual(numbers('尚武'), { 人口: 4000, 疆域: 1, 军力: 20, 稳定: 73, 开放: 50, 修正: { 科研: 20, 生产力: 20, 谍报: 1 } });
    assert.deepEqual(numbers('睦邻'), { 人口: 4000, 疆域: 1, 军力: 10, 稳定: 78, 开放: 60, 修正: { 科研: 20, 生产力: 10, 谍报: 1 } });
    assert.deepEqual(numbers('虔信'), { 人口: 4000, 疆域: 1, 军力: 10, 稳定: 83, 开放: 50, 修正: { 科研: 20, 生产力: 10, 信仰: 10, 谍报: 1 } });
    // 社会形态可以另选。
    assert.equal(open({ social: '城邦' }).state.文明.社会形态, '城邦');
});

test('开局基线：歧路停在分岔处，社会形态是它自己的底色', () => {
    const punk = open({ era: 'steampunk', social: '共和', civ: { focus: '重商' } });
    assert.equal(punk.state.科研.$已掌握.length, 84);
    assert.ok(!punk.state.科研.$已掌握.includes('tech_electricity'), '电力之前是蒸汽朋克');
    assert.ok(!punk.state.科研.$已掌握.includes('punk_difference_engine'), '歧路自己的东西要在这里研究');
    assert.ok(punk.state.科研.可立项.some(item => item.ID === 'punk_difference_engine'));
    assert.equal(punk.state.文明.社会形态, '君主帝国');
    assert.deepEqual(punk.state.科研.$来路.slice(-2), ['industrial', 'steampunk']);
    assert.deepEqual([punk.state.文明.人口, punk.state.文明.疆域, punk.state.文明.军力], [30000000, 30, 45]);
    assert.deepEqual(punk.state.文明.修正, { 人口增长: 5, 生产力: 15, 文化: 5, 食物: 15, 科研: 20, 谍报: 1, 经济指数: 15 });
    assert.deepEqual(punk.state.文明.资源, { 科研产出: 4020, 文化: 3570, 生产力: 3082, 食物: 345000 });
    assert.equal(punk.state.文明.开放, 60);
});

test('开局基线：废土按崩溃自的时代给，再分成照常可用、遗存与失传', () => {
    const dark = open({ era: 'dark_age' });
    assert.equal(dark.state.科研.$已掌握.length, 21);
    assert.deepEqual(dark.state.科研.$遗存, ['tech_construction', 'tech_engineering', 'civic_code_of_laws']);
    assert.equal(dark.state.科研.$失传.length, 13);
    assert.ok(dark.state.科研.$失传.every(id => index.byId.get(id).era === 'classical'));
    assert.ok(!dark.state.科研.$已掌握.includes('civic_code_of_laws'), '成了遗存的那一件不再照常可用');
    assert.deepEqual(dark.state.科研.$来路, ['protoplasm', 'awakening', 'tribal', 'settled', 'classical', 'dark_age']);
    // 崩溃前的四百人打两折，六个聚落剩两个，军力减半；稳定与开放见底，再按哲学、侧重与特性加减。
    assert.deepEqual([dark.state.文明.人口, dark.state.文明.疆域, dark.state.文明.稳定, dark.state.文明.开放, dark.state.文明.军力], [30000, 2, 43, 30, 10]);
    assert.deepEqual(dark.state.文明.资源, { 科研产出: 195, 文化: 158, 生产力: 138, 食物: 330 });
    assert.deepEqual(dark.state.科研.可立项.map(item => item.ID), ['waste_clean_water', 'waste_scavenging', 'waste_caravan', 'waste_shelter', 'waste_militia']);

    // 歧路之后崩溃的：崩溃自的是那条歧路；机遇从来不在手上，谈不上失传。
    const rust = open({ era: 'rust_smoke' });
    assert.deepEqual([rust.state.科研.$已掌握.length, rust.state.科研.$遗存.length, rust.state.科研.$失传.length], [82, 3, 3]);
    assert.deepEqual(rust.state.科研.$失传, ['punk_difference_engine', 'punk_airship', 'punk_clockwork_servant']);
    assert.ok(!rust.state.科研.$失传.includes('opp_aether_ship'), '机遇从来不在手上，谈不上失传');
    assert.deepEqual(rust.state.科研.$来路.slice(-2), ['steampunk', 'rust_smoke']);

    const stars = open({ era: 'shattered_stars' });
    assert.deepEqual([stars.state.科研.$已掌握.length, stars.state.科研.$遗存.length, stars.state.科研.$失传.length], [171, 3, 732]);
    // 三项研究都在的废土在星海那边：种族能力与侧重折成研究、矿物，不折成科研、生产力。
    assert.deepEqual(stars.state.文明.修正, { 人口增长: 5, 生产力: 10, 文化: 10, 食物: 15, 研究: 30, 矿物: 10, 凝聚力: 5, 经济指数: 5 });
    assert.deepEqual(stars.state.文明.资源, { 物理研究: 390, 社会研究: 390, 工程研究: 390, 能量: 378, 矿物: 336, 合金: 320, 凝聚力: 115 });
    assert.equal(stars.state.文明.人口, 20000000000);
    assert.deepEqual(stars.state.科研.$来路.slice(-2), ['interstellar', 'shattered_stars']);

    // 星海开局：侧重落在星海的词条上——重商给能量，崇文给凝聚力；睦邻与虔信的几点稳定照给。
    const sky = focus => open({ era: 'interstellar', civ: { focus } }).state.文明;
    assert.deepEqual([sky('重商').修正, sky('崇文').修正, sky('睦邻').修正], [
        { 人口增长: 5, 生产力: 10, 文化: 10, 食物: 15, 研究: 20, 矿物: 10, 能量: 10, 凝聚力: 5, 经济指数: 5 },
        { 人口增长: 5, 生产力: 10, 文化: 10, 食物: 15, 研究: 20, 矿物: 10, 凝聚力: 15, 经济指数: 5 },
        { 人口增长: 5, 生产力: 10, 文化: 10, 食物: 15, 研究: 20, 矿物: 10, 凝聚力: 5, 经济指数: 5 },
    ]);
    // 稳定：60 起算，社交 5 点折 10，哲学给 3，睦邻再给 5。
    assert.deepEqual([sky('重商').开放, sky('睦邻').稳定, sky('重商').资源], [60, 78, { 物理研究: 960, 社会研究: 960, 工程研究: 960, 能量: 1035, 矿物: 840, 合金: 800, 凝聚力: 299 }]);
    assert.deepEqual(sky('尚武').时代倾向, { 军事: 3, 经济: 0, 外交: 0, 文化: 0, 科技: 0, 信仰: 0 });
});

test('开局基线：原生质与觉醒，样子是演化出来的', () => {
    const cell = open({ era: 'protoplasm', mode: '永生者', actor: { name: '澪', statement: '我是那一粒不肯死的细胞' },
        race: { name: '', origin: 'tundra', diet: '杂食', template: 'longlived' } });
    assert.deepEqual(cell.log.filter(line => line.level === 'reject'), []);
    const { 文明, 种族, 科研 } = cell.state;
    // 单细胞是起点：开局就在了，不必买。别的都还要花进化点长出来，从零攒起。
    assert.deepEqual(种族.$已掌握, ['bio_cell']);
    assert.deepEqual(科研.可购买.map(item => item.ID), ['bio_multicell']);
    assert.equal(科研.进化点, 0);
    assert.deepEqual(种族.样貌, {});
    assert.equal(种族.模板, '长寿');
    assert.equal(种族.种子.length, 0);
    assert.equal(文明.社会形态, '');
    assert.equal(文明.起始侧重, '');
    assert.equal(文明.哲学, '');
    assert.deepEqual(Object.values(科研.$新枝), []);
    assert.deepEqual(科研.$来路, ['protoplasm']);
    assert.equal(cell.opening.永生.本名, '澪');

    const awake = open({ era: 'awakening', mode: '文明意志', race: { origin: 'reef', diet: '肉食' } });
    assert.equal(awake.state.种族.$已掌握.length, 5, '觉醒开局：主干的前五节');
    assert.equal(awake.state.种族.$已掌握.at(-1), 'bio_tetrapod');

    // 这两幕开局不挑部件、不定种、不写履历与文明设定。
    const early = extra => choices({ era: 'awakening', mode: '文明意志', race: { origin: 'reef', diet: '肉食', ...extra } });
    assert.match(opening(index, seed(), early({ parts: ['bio_ear_1'] })).errors.join('|'), /开局不挑部件/);
    assert.match(opening(index, seed(), early({ look: { 耳: '兽耳' } })).errors.join('|'), /开局不定种/);
    assert.deepEqual(opening(index, seed(), early({ philosophy: PHILOSOPHY, look: undefined })).errors, []);
});

test('给向导的表', () => {
    assert.equal(data.eras.length, 27, '能开局的二十七个时代；飞升不在其中');
    assert.equal(data.bloodlines.length, 12);
    assert.deepEqual(data.modes, ['轮回者', '永生者', '逐代新人', '血脉传人', '文明意志']);
    assert.deepEqual(data.titles, ['神谕', '先知', '影子', '史官'], '给向导的角色页列一遍；称号不在开局选');
    assert.deepEqual(data.focuses, ['尚武', '重商', '崇文', '求真', '虔信', '睦邻']);
    assert.deepEqual(data.focusDetails.find(item => item.name === '睦邻'), { name: '睦邻', lead: '外交', points: { 开放: 10, 稳定: 5 }, bonus: {} });
    assert.deepEqual(data.focusDetails.find(item => item.name === '尚武'), { name: '尚武', lead: '军事', points: { 军力: 10 }, bonus: { 生产力: 10 } });
    assert.deepEqual([data.traitTerms[0], data.starTerms], [{ ability: '感知', rate: 5, terms: { civil: '科研', stars: '研究' } },
        { 科研: '研究', 生产力: '矿物', 经济指数: '能量', 文化: '凝聚力', 信仰: '凝聚力' }]);
    assert.deepEqual(data.exitKinds, { main: '主流', fork: '歧路', leap: '跨越', return: '回归', revival: '复兴', zeroing: '归零' });
    assert.deepEqual(data.traitPoints, { 攻击: { key: '军力', per: 3 }, 社交: { key: '稳定', per: 2 } });
    assert.deepEqual(data.abilities, ['攻击', '社交', '生命', '速度', '潜行', '感知']);
    assert.deepEqual(data.diets, ['草食', '肉食', '杂食']);
    assert.equal(data.points, 800);
    assert.equal(data.discount, 0.8);
    assert.equal(data.origins.length, 11);
    assert.equal(data.templates.length, 6);
    assert.equal(data.adaptations.length, 11);
    assert.equal(data.slots.length, 10);
    assert.ok(data.effects.every(term => term.small > 0));
    const settled = data.eras.find(era => era.id === 'settled');
    assert.deepEqual([settled.name, settled.act, settled.kind, settled.social, settled.kept], ['定居', 'civilization', 'main', '部落联盟', 0]);
    assert.deepEqual([settled.from, settled.milestones, settled.exits], [
        [{ id: 'tribal', name: '部落' }],
        [{ id: 'seam_farming', name: '农耕聚落' }, { id: 'tech_writing', name: '写作' }, { id: 'civic_code_of_laws', name: '法典' }],
        [{ to: 'classical', name: '古典', kind: 'main' }],
    ]);
    assert.deepEqual([settled.baseline, settled.line], [{ 科研产出: 400, 文化: 350, 生产力: 320 }, ['原生质', '觉醒', '部落', '定居']]);
    const steam = data.eras.find(era => era.id === 'steampunk');
    assert.deepEqual([steam.kind, steam.from, steam.exits.map(exit => exit.kind)], ['punk', [{ id: 'industrial', name: '工业' }], ['return', 'leap']]);
    const dark = data.eras.find(era => era.id === 'dark_age');
    assert.deepEqual([dark.kept, dark.relics, dark.lost, dark.relicNames, dark.line.at(-1)], [21, 3, 13, ['建造', '工程', '法典'], '黑暗时代']);
    // 废土的来路带着崩溃自的时代：开局的基线按它给。
    assert.deepEqual(data.eras.find(era => era.id === 'rust_smoke').from.map(item => item.id), ['industrial', 'steampunk']);
    const ear = data.bloodlines.find(line => line.id === 'ear');
    assert.deepEqual(ear.tiers.map(tier => [tier.id, tier.tier, tier.cost]), [['bio_ear_1', 1, 25], ['bio_ear_2', 2, 75], ['bio_ear_3', 3, 150]]);
    assert.deepEqual(ear.tiers[0].effects, { 感知: 1, 潜行: 1 });
    assert.deepEqual(data.slots.find(slot => slot.id === 'ear').styles.map(style => style.name), ['兽耳（狐耳、猫耳、兔耳、鹿耳、犬耳、熊耳任选）', '鳍耳', '大耳廓']);
    const skin = data.slots.find(slot => slot.id === 'skin').styles;
    assert.deepEqual([skin.find(style => style.name === '硬鳞').environments.length, skin.find(style => style.name === '厚毛').environments.length], [6, 5]);
    // 样式带着编号与本名；名字本身要玩家补一句描述的，标出来。写着任选的带子样式；槽外的附加特征另有一张表，买到就画、不占槽。
    const styles = data.slots.flatMap(slot => slot.styles);
    assert.deepEqual(data.slots.find(slot => slot.id === 'ear').styles[0], {
        id: 'ear_beast', name: '兽耳（狐耳、猫耳、兔耳、鹿耳、犬耳、熊耳任选）', base: '兽耳', describe: false, requires: 'bio_ear_1', environments: [],
        options: [{ id: 'ear_fox', name: '狐耳' }, { id: 'ear_cat', name: '猫耳' }, { id: 'ear_rabbit', name: '兔耳' },
            { id: 'ear_deer', name: '鹿耳' }, { id: 'ear_dog', name: '犬耳' }, { id: 'ear_bear', name: '熊耳' }],
    });
    assert.ok(styles.every(style => Array.isArray(style.options)), '子样式一律给成清单，没写任选的是空清单');
    assert.deepEqual(styles.filter(style => style.options.length).map(style => [style.id, style.options]), [
        ['ear_beast', [{ id: 'ear_fox', name: '狐耳' }, { id: 'ear_cat', name: '猫耳' }, { id: 'ear_rabbit', name: '兔耳' }, { id: 'ear_deer', name: '鹿耳' },
            { id: 'ear_dog', name: '犬耳' }, { id: 'ear_bear', name: '熊耳' }]],
        ['wing_true', [{ id: 'wing_feather', name: '羽翼' }, { id: 'wing_bat', name: '蝠翼' }, { id: 'wing_dragon', name: '龙翼' }]],
    ]);
    assert.equal(new Set([...styles, ...styles.flatMap(style => style.options || [])].map(style => style.id)).size, 36, '样式与子样式的编号全表不重');
    assert.ok(styles.every(style => style.id.startsWith(data.slots.find(slot => slot.styles.includes(style)).id + '_')), '样式的编号以所属外观槽的编号起头');
    assert.deepEqual(data.extras, [
        { id: 'hand_web', name: '蹼指', on: 'hand', requires: 'bio_web_1' },
        { id: 'neck_gill', name: '颈侧鳃裂', on: 'neck', requires: 'bio_adapt_gill' },
        { id: 'head_plumage', name: '彩羽', on: 'head', requires: 'bio_adapt_plumage' },
    ]);
    assert.deepEqual([skin[0].base, skin[0].describe, skin[1].base, skin[1].describe, skin[2].base, skin[2].describe], ['胎纹', true, '细鳞', true, '硬鳞', false]);
    assert.deepEqual(data.origins.find(item => item.id === 'steppe'), {
        id: 'steppe', name: '温带草原', image: '风吹过的草海', cheap: ['leg', 'ear'], adaptation: 'bio_adapt_runner', tone: '小麦色、栗棕', lean: '畜牧与骑射', skin_third: '厚毛',
    });
    // 整张表取得下、装得进消息：向导隔着窗口拿到的就是这一份。
    assert.deepEqual(JSON.parse(JSON.stringify(data)), data);
});
