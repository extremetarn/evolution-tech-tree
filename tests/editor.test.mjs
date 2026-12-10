// 分支编辑器的模型的单元测试：node --test tests/*.test.mjs
//
// 界面（editor.mjs）要开着酒馆才看得到，这里测的是它算的那部分：草稿与分支包怎么换算、从树上的一个节点怎么起头、
// 能选哪些时代、泳道、词条与前置、一条毛病对应表单里的哪一栏。数据用插件自带的 data/。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { LANE_RULES, LIMITS, checkBranch, contractOf, typeOf } from '../branch.mjs';
import { blankDraft, blankNode, check, draftOf, erasFor, lanesFor, locate, nextId, packageOf, parentsFor, seedNode, suggestCost, termsFor } from '../editor-model.mjs';
import { indexCatalog } from '../engine.mjs';

const data = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const catalog = data('catalog.json');
const contract = contractOf(catalog, data('tech-tree.json'));
const index = indexCatalog(catalog);
const eraOf = id => contract.eras.find(era => era.id === id);

// 一支三类都有的分支，核对过的那一份：效果写的是 小、大，别名与触发的词是数组。
const full = {
    format: 'jinhua-branch', schema: 1,
    meta: { name: '试用分支', summary: '一句话简介。', author: '某作者', description: '第一段。\n第二段。', contract: contract.build },
    lore: [{ keys: ['潮汐历', '望汐'], text: '以两次满潮之间为一日。' }],
    nodes: [
        { id: 'school', name: '试用学派', type: 'thought', subtype: '制度', era: 'settled', lane: 'CIVIC', cost: 500, requires: [], effects: { 科研: '大' }, summary: '坐而论道。' },
        { id: 'kiln', name: '试用窑', type: 'tech', era: 'settled', lane: 'TECH', cost: 300, requires: [], effects: { 生产力: '小' }, summary: '烧得更匀。', aliases: ['试验窑'], unlock: [{ name: '黄釉', aliases: ['釉料'], text: '铁做呈色剂的低温釉。' }] },
        { id: 'kiln2', name: '第二座窑', type: 'tech', era: 'settled', lane: 'TECH', cost: 600, requires: [['kiln'], ['tech_pottery']], effects: { 生产力: 10, 人口增长: 5 }, summary: '烧得更多。', entry: '作者写的正文。\n第二段。' },
        { id: 'fin', name: '试用鳍', type: 'part', era: 'protoplasm', lane: 'BLOOD', cost: 30, requires: [['bio_cell']], effects: { 速度: 2 }, summary: '游起来更省力。' },
    ],
};
const checked = checkBranch(full, contract);
assert.deepEqual(checked.problems, []);

test('草稿与分支包：一支分支读成草稿再写出去，核对下来是同一份', () => {
    const draft = draftOf(full, contract);
    assert.equal(draft.build, contract.build);
    assert.deepEqual(draft.meta, { name: '试用分支', summary: '一句话简介。', author: '某作者', description: '第一段。\n第二段。' });
    // 触发的词与别名在草稿里写成一句话；效果与前置是排好的数组，幅度是小或大。
    assert.deepEqual(draft.lore, [{ keys: '潮汐历、望汐', text: '以两次满潮之间为一日。' }]);
    assert.deepEqual(draft.nodes[0], { ...blankNode('school'), name: '试用学派', type: 'thought', subtype: '制度', era: 'settled', lane: 'CIVIC', cost: '500', effects: [{ term: '科研', size: '大' }, { term: '', size: '小' }], summary: '坐而论道。' });
    assert.deepEqual(draft.nodes[1], {
        ...blankNode('kiln'), name: '试用窑', aliases: '试验窑', era: 'settled', lane: 'TECH', cost: '300', effects: [{ term: '生产力', size: '小' }, { term: '', size: '小' }], summary: '烧得更匀。',
        unlock: [{ name: '黄釉', aliases: '釉料', text: '铁做呈色剂的低温釉。' }],
    });
    // 两项效果、两组前置；幅度是数值的对上词条的大档就是「大」。
    assert.deepEqual([draft.nodes[2].effects, draft.nodes[2].requires, draft.nodes[2].entry], [[{ term: '生产力', size: '大' }, { term: '人口增长', size: '小' }], [['kiln'], ['tech_pottery']], '作者写的正文。\n第二段。']);
    assert.deepEqual([draft.nodes[3].effects, draft.nodes[3].cost], [[{ term: '速度', size: '大' }, { term: '', size: '小' }], '30']);
    // 写出去：与读进来的那一份核对下来一模一样（规范化之后逐项相同）。
    const again = checkBranch(packageOf(draft), contract);
    assert.deepEqual(again.problems, []);
    assert.deepEqual([again.nodes, again.lore, again.meta, again.kind], [checked.nodes, checked.lore, checked.meta, checked.kind]);
    // 服务端核对过的那一份（效果已是数值）也读得进来，写出去还是同一份。
    const settled = { ...full, nodes: checked.nodes };
    assert.deepEqual(checkBranch(packageOf(draftOf(settled, contract)), contract).nodes, checked.nodes);
    // 新写的草稿：作者带着设置里的名字，其余空着。
    assert.deepEqual(blankDraft(contract.build, { author: '某作者' }), { build: contract.build, meta: { name: '', summary: '', author: '某作者', description: '' }, lore: [], nodes: [], serial: 1 });
    // 读不出东西的不炸，给一支空的（目录版本还是照契约写上）。
    assert.deepEqual(draftOf(null, contract), blankDraft(contract.build));
    assert.deepEqual(draftOf({ nodes: ['不是节点', null] }, contract).nodes, []);
});

test('分支包：空着的行不进包，顿号逗号拆成别名与触发的词，小类只有思想才写', () => {
    const draft = draftOf(full, contract);
    // 刚点出来还没写的几行：不算数。
    draft.lore.push({ keys: '', text: '' }, { keys: '  ', text: '   ' });
    draft.nodes[1].unlock.push({ name: '', aliases: '', text: '' });
    const pkg = packageOf(draft);
    assert.equal(pkg.lore.length, 1);
    assert.equal(pkg.nodes[1].unlock.length, 1);
    // 写了一点点的算数：写了名字的条目、写了名字的解锁出来的东西都进包（缺的由核对报出来）。
    draft.lore.push({ keys: '甲、乙，丙;丁 戊', text: '' });
    draft.nodes[1].unlock.push({ name: '新东西', aliases: '别名一、别名二', text: '' });
    const more = packageOf(draft);
    assert.deepEqual(more.lore.at(-1), { keys: ['甲', '乙', '丙', '丁', '戊'], text: '' });
    assert.deepEqual(more.nodes[1].unlock.at(-1), { name: '新东西', aliases: ['别名一', '别名二'], text: '' });
    // 前置里空的组、组里空的编号不进包；效果只写选了词条的那几项。
    draft.nodes[1].requires = [[], ['kiln', ''], ['tech_pottery'], null];
    draft.nodes[1].effects = [{ term: '', size: '大' }, { term: '科研', size: '小' }];
    const shaped = packageOf(draft).nodes[1];
    assert.deepEqual([shaped.requires, shaped.effects], [[['kiln'], ['tech_pottery']], { 科研: '小' }]);
    // 小类：思想的写进去，别的不写；名字与简介首尾的空白去掉；没写的说明、别名、档案正文不占键。
    draft.nodes[0].subtype = '制度';
    draft.nodes[1].subtype = '制度';
    draft.nodes[1].aliases = '';
    const nodes = packageOf(draft).nodes;
    assert.deepEqual([nodes[0].subtype, 'subtype' in nodes[1]], ['制度', false]);
    assert.deepEqual(Object.keys(nodes[1]).sort(), ['cost', 'effects', 'era', 'id', 'lane', 'name', 'requires', 'summary', 'type', 'unlock']);
    assert.equal(packageOf({ ...draft, meta: { ...draft.meta, name: '  窑  ', description: '   ' } }).meta.name, '窑');
    assert.equal('description' in packageOf({ ...draft, meta: { ...draft.meta, description: '   ' } }).meta, false);
    // 没有节点的草稿也写得出包，交给核对去报。
    assert.deepEqual(packageOf(blankDraft(contract.build)).nodes, []);
});

test('核对：毛病清单、这支分支的类型、能不能 whole 地启用', () => {
    const whole = check(draftOf(full, contract), contract);
    assert.deepEqual(whole, { problems: [], kind: 'mixed', whole: true });
    const single = check(draftOf({ ...full, nodes: [full.nodes[0]], lore: [] }, contract), contract);
    assert.deepEqual([single.kind, single.whole], ['thought', true]);
    // 什么都没写：名字、简介、作者、至少一个节点。
    const blank = check(blankDraft(contract.build), contract);
    assert.deepEqual(blank.problems, ['分支的名字：还没有写。', '分支的简介：还没有写。', '作者名：还没有写。', '分支：至少要有一个节点。']);
    assert.deepEqual([blank.kind, blank.whole], ['', false]);
    // 有节点但不合格：类型照认，不能启用。
    const broken = draftOf(full, contract);
    broken.nodes[1].name = '制陶术';
    const faulty = check(broken, contract);
    assert.deepEqual([faulty.kind, faulty.whole, faulty.problems], ['mixed', false, ['节点「制陶术」：名字「制陶术」与树上已有的东西重名。']]);
    // 还没有这棵树的契约。
    assert.deepEqual(check(blankDraft(''), null).problems, ['还没有这棵树的契约，核对不了。']);
});

test('编号：新节点用 n1、n2……，不与这支分支里已有的撞', () => {
    const draft = draftOf(full, contract);
    assert.deepEqual(draft.nodes.map(node => node.id), ['school', 'kiln', 'kiln2', 'fin']);
    assert.equal(nextId(draft), 'n5');
    draft.nodes.push(blankNode('n6'));
    assert.equal(nextId(draft), 'n7');
    draft.nodes.splice(0, 5);
    assert.equal(nextId(draft), 'n8');
    // 读进来的分支里已经有叫 n1 的：跳过去。
    assert.equal(nextId({ nodes: [blankNode('n1')], serial: 1 }), 'n2');
    // 号被删掉的节点用过也不要紧：只看现在还有的。
    assert.equal(nextId({ nodes: [], serial: 1 }), 'n1');
    assert.equal(nextId({ nodes: [blankNode('n2'), blankNode('n3')], serial: 1 }), 'n1');
});

test('起头：从树上的一个节点长出来的头一个节点，类型、时代、泳道、前置、花费都替它想好', () => {
    const draft = blankDraft(contract.build, { author: '某作者' });
    // 科技上的节点：科技，放在眼下的时代、同一条泳道，前置是它，花费是那条泳道基准产出的一倍半。
    const kiln = seedNode(draft, index.byId.get('seam_fire'), 'settled', contract);
    assert.deepEqual([kiln.id, kiln.type, kiln.subtype, kiln.era, kiln.lane, kiln.requires, kiln.cost, kiln.name], ['n1', 'tech', '', 'settled', 'TECH', [['seam_fire']], '600', '']);
    // 市政上的节点：思想，小类留给写的人挑。
    const school = seedNode(draft, index.byId.get('seam_language'), 'settled', contract);
    assert.deepEqual([school.id, school.type, school.subtype, school.lane, school.requires, school.cost], ['n2', 'thought', '', 'CIVIC', [['seam_language']], '525']);
    // 进化路线上的节点：部件。眼下的时代有种族泳道就放在眼下；血线上的泳道在那个时代的范围里就沿用。
    const fin = seedNode(draft, index.byId.get('bio_ear_1'), 'settled', contract);
    assert.deepEqual([fin.id, fin.type, fin.era, fin.lane, fin.requires, fin.cost], ['n3', 'part', 'settled', 'SPECIES', [['bio_ear_1']], '30']);
    const early = seedNode(draft, index.byId.get('bio_ear_1'), 'protoplasm', contract);
    assert.deepEqual([early.id, early.era, early.lane, early.requires], ['n4', 'protoplasm', 'BLOOD', [['bio_ear_1']]]);
    // 眼下的时代放不下这一类：放到那个节点自己的时代。
    const far = seedNode(draft, index.byId.get('tech_pottery'), 'protoplasm', contract);
    assert.deepEqual([far.id, far.era, far.lane, far.requires, far.cost], ['n5', 'settled', 'TECH', [['tech_pottery']], '600']);
    // 星海：泳道跟着那个节点走，花费看那条泳道的基准。
    const star = index.nodes.find(node => node.field === 'P' && node.era === 'interstellar' && !node.workshop);
    const physics = seedNode(draft, star, 'interstellar', contract);
    assert.deepEqual([physics.type, physics.era, physics.lane, physics.requires, physics.cost], ['tech', 'interstellar', 'P', [[star.id]], '1200']);
    // 不是能当前置的那一类（机遇、武备、乐舞这一类长出来的新芽）：没有前置，类型照就近的算。
    const luck = index.nodes.find(node => node.field === 'LUCK' && !node.workshop);
    assert.deepEqual([typeOf(luck), seedNode(draft, luck, luck.era, contract).requires], ['tech', []]);
    // 不从树上挑：给一个空白的节点，什么都没替它想。
    assert.deepEqual(seedNode(blankDraft(), null, 'settled', contract), blankNode('n1'));
    assert.deepEqual(seedNode(draft, null, 'settled', contract), blankNode('n8'));
    // 起好头的这一支：写上名字、简介与词条就合格。
    const made = blankDraft(contract.build, { author: '某作者' });
    const node = seedNode(made, index.byId.get('seam_fire'), 'settled', contract);
    Object.assign(node, { name: '龙窑', summary: '烧得更透。', effects: [{ term: '生产力', size: '小' }] });
    made.nodes.push(node);
    Object.assign(made.meta, { name: '河阳的窑', summary: '几座自己的窑。' });
    assert.deepEqual(check(made, contract), { problems: [], kind: 'tech', whole: true });
});

test('选项：能挂东西的时代、一类节点在某时代放哪、能选哪些词条、树上哪些节点能当前置', () => {
    // 飞升是终点，不在里头；歧路与废土的时代都在。
    const eras = erasFor(contract);
    assert.equal(eras.length, contract.eras.length - 1);
    assert.equal(eras.some(era => era.kind === 'ascension'), false);
    assert.deepEqual(eras.map(era => era.id).slice(0, 5), ['protoplasm', 'awakening', 'tribal', 'settled', 'lost_settlements']);
    assert.deepEqual(erasFor(null), []);
    // 泳道：照 branch.mjs 的规矩。
    assert.deepEqual(lanesFor('part', eraOf('protoplasm')), ['BLOOD']);
    assert.deepEqual(lanesFor('part', eraOf('tribal')), ['BLOOD', 'SPECIES']);
    assert.deepEqual(lanesFor('part', eraOf('settled')), ['SPECIES']);
    assert.deepEqual(lanesFor('tech', eraOf('tribal')), []);
    assert.deepEqual(lanesFor('tech', eraOf('settled')), ['TECH']);
    assert.deepEqual(lanesFor('tech', eraOf('interstellar')), ['E', 'ME', 'P', 'S']);
    assert.deepEqual(lanesFor('tech', eraOf('steampunk')), ['STEAM', 'TECH']);
    assert.deepEqual(lanesFor('tech', eraOf('dieselpunk')), ['DIESEL', 'TECH']);
    assert.deepEqual(lanesFor('tech', eraOf('lost_settlements')), ['WASTE']);
    assert.deepEqual(lanesFor('thought', eraOf('settled')), ['CIVIC']);
    assert.deepEqual(lanesFor('thought', eraOf('interstellar')), ['S']);
    assert.deepEqual(lanesFor('thought', eraOf('protoplasm')), []);
    assert.deepEqual([lanesFor('tech', null), lanesFor('别的', eraOf('settled'))], [[], []]);
    // 规矩的清单与核对用的是同一份：核对的几条泳道、几幕都从它来。
    assert.deepEqual(LANE_RULES.tech.lanes, ['TECH', 'STEAM', 'DIESEL', 'ATOMIC', 'CYBER', 'WASTE', 'P', 'S', 'E', 'ME']);
    // 词条：部件取六项能力，其余看所在的幕。
    assert.deepEqual(termsFor('part', eraOf('interstellar'), contract).map(term => term.name), ['攻击', '社交', '生命', '速度', '潜行', '感知']);
    assert.equal(termsFor('tech', eraOf('settled'), contract).length, 12);
    assert.ok(termsFor('tech', eraOf('settled'), contract).every(term => term.scope === 'civil'));
    assert.deepEqual(termsFor('thought', eraOf('interstellar'), contract).map(term => term.name), ['能量', '矿物', '合金', '研究', '凝聚力']);
    assert.equal(termsFor('thought', eraOf('protoplasm'), contract).length, 12);
    assert.deepEqual(termsFor('tech', eraOf('settled'), null), []);
    // 前置：部件要进化路线上的；科技要研究类的泳道；思想要市政或社会学。给的是树上的编号、名字与泳道。
    const parts = parentsFor('part', contract);
    assert.deepEqual(parts.map(item => item.id), contract.evolution);
    assert.deepEqual(parts[0], { id: 'bio_cell', name: '单细胞', lane: 'TRUNK' });
    const techs = parentsFor('tech', contract);
    assert.ok(techs.length > 0 && techs.every(item => LANE_RULES.tech.lanes.includes(item.lane)));
    assert.equal(techs.length, Object.values(contract.nodes).filter(([, lane]) => LANE_RULES.tech.lanes.includes(lane)).length);
    assert.ok(parentsFor('thought', contract).every(item => ['CIVIC', 'S'].includes(item.lane)));
    assert.equal(parentsFor('thought', contract).some(item => item.id === 'seam_language'), true);
    assert.deepEqual(parentsFor('别的', contract), []);
    assert.deepEqual(parentsFor('tech', null), []);
    // 一个树上的节点长出哪一类最顺。
    assert.equal(typeOf(index.byId.get('seam_fire')), 'tech');
    assert.equal(typeOf(index.byId.get('seam_language')), 'thought');
    assert.equal(typeOf(index.byId.get('bio_ear_1')), 'part');
    assert.equal(typeOf(index.byId.get('bio_cell')), 'part');
    assert.equal(typeOf({ field: 'ADAPT' }), 'part');
    assert.equal(typeOf({ field: 'P' }), 'tech');
    assert.equal(typeOf({ field: 'LUCK' }), 'tech');
    assert.equal(typeOf({}), 'tech');
});

test('花费：部件三十点进化点，其余是那条泳道在这个时代每年基准产出的一倍半', () => {
    assert.equal(suggestCost({ type: 'part', era: 'settled', lane: 'SPECIES' }, contract), 30);
    assert.equal(suggestCost({ type: 'tech', era: 'settled', lane: 'TECH' }, contract), 600);
    assert.equal(suggestCost({ type: 'thought', era: 'settled', lane: 'CIVIC' }, contract), 525);
    assert.equal(suggestCost({ type: 'tech', era: 'interstellar', lane: 'S' }, contract), 1200);
    // 没有时代、没有泳道：按 250 算；至多到上限。
    assert.equal(suggestCost({ type: 'tech', era: '', lane: '' }, contract), 375);
    assert.equal(suggestCost({ type: 'tech', era: 'future', lane: 'TECH' }, contract), Math.round(7500 * 1.5));
    assert.equal(suggestCost({ type: 'tech', era: 'future', lane: 'TECH' }, { ...contract, eras: [{ id: 'future', baseline: { 科研产出: 1e9 } }] }), LIMITS.cost);
    assert.equal(suggestCost({ type: 'tech' }, null), 375);
});

test('毛病指到哪一栏：对着真核对出来的毛病，一条一条对回表单', () => {
    const messy = {
        build: contract.build,
        meta: { name: '', summary: '', author: '', description: '' },
        // 头一条全空着：不进包，毛病里的序号要跳过它。
        lore: [{ keys: '', text: '' }, { keys: '', text: '只有正文' }],
        nodes: [
            { ...blankNode('kiln'), name: '制陶术', era: 'settled', lane: 'TECH', cost: '300', effects: [{ term: '生产力', size: '小' }], summary: '烧得更匀。' },
            { ...blankNode('kilnb'), name: '第二座窑', era: '现在', effects: [{ term: '不在词表', size: '小' }], unlock: [{ name: '黄釉', text: '' }, { name: '黑釉', aliases: '墨', text: '铁做呈色剂的高温釉。' }] },
            { ...blankNode('n3'), name: '学派乙', type: 'thought', era: 'settled', lane: 'LUCK', cost: '300', effects: [{ term: '速度', size: '小' }], requires: [['bio_cell'], ['没有这个']], summary: 'x' },
            blankNode('n4'),
            // 编号重复：核对到这一条就停，这一节点不再多报。
            blankNode('kiln'),
        ],
        serial: 6,
    };
    const { problems } = check(messy, contract);
    const spot = prefix => {
        const problem = problems.find(line => line.startsWith(prefix));
        assert.ok(problem, `没有这样的毛病：${prefix}\n${problems.join('\n')}`);
        const { area, index, field, thing } = locate(problem, messy);
        return [area, index, field, thing ?? -1];
    };
    assert.deepEqual(spot('分支的名字'), ['meta', -1, 'name', -1]);
    assert.deepEqual(spot('分支的简介'), ['meta', -1, 'summary', -1]);
    assert.deepEqual(spot('作者名'), ['meta', -1, 'author', -1]);
    assert.deepEqual(spot('第 1 条自带的条目：'), ['lore', 1, 'keys', -1]);
    assert.deepEqual(spot('节点「制陶术」：名字'), ['node', 0, 'name', -1]);
    assert.deepEqual(spot('节点「第二座窑」：「现在」'), ['node', 1, 'era', -1]);
    assert.deepEqual(spot('第 5 个节点（kiln）：编号'), ['node', 4, 'id', -1]);
    assert.deepEqual(spot('节点「第二座窑」：研究量'), ['node', 1, 'cost', -1]);
    assert.deepEqual(spot('节点「第二座窑」：「不在词表」'), ['node', 1, 'effect', -1]);
    assert.deepEqual(spot('节点「第二座窑」的释义'), ['node', 1, 'summary', -1]);
    assert.deepEqual(spot('节点「第二座窑」解锁的第 1 样的详解'), ['node', 1, 'text', 0]);
    assert.deepEqual(spot('「黑釉」：别名「墨」太短'), ['node', 1, 'aliases', 1]);
    assert.deepEqual(spot('节点「学派乙」：思想要标小类'), ['node', 2, 'subtype', -1]);
    assert.deepEqual(spot('节点「学派乙」：「机遇（LUCK）」'), ['node', 2, 'lane', -1]);
    assert.deepEqual(spot('节点「学派乙」：「速度」'), ['node', 2, 'effect', -1]);
    assert.deepEqual(spot('节点「学派乙」：「单细胞」'), ['node', 2, 'require', -1]);
    assert.deepEqual(spot('节点「学派乙」：前置「没有这个」'), ['node', 2, 'require', -1]);
    // 没有名字的节点：毛病里写第几个，对回草稿里第几个。
    assert.deepEqual(spot('第 4 个节点的名字'), ['node', 3, 'name', -1]);
    assert.deepEqual(spot('第 4 个节点的释义'), ['node', 3, 'summary', -1]);
    assert.deepEqual(spot('第 4 个节点：研究量'), ['node', 3, 'cost', -1]);
    assert.deepEqual(spot('第 4 个节点：效果'), ['node', 3, 'effect', -1]);
    assert.deepEqual(spot('第 4 个节点：「」不是这棵树上的时代'), ['node', 3, 'era', -1]);
    // 其余的写法：整支分支的、编号的、档案正文的、解锁出来的东西重名的、自带条目的正文、分支的说明。
    const draft = draftOf(full, contract);
    const at = problem => { const { area, index, field, thing } = locate(problem, draft); return [area, index, field, thing ?? -1]; };
    assert.deepEqual(at('分支：至少要有一个节点。'), ['node', -1, 'list', -1]);
    assert.deepEqual(at('分支：至多 60 个节点，现在 61 个。'), ['node', -1, 'list', -1]);
    assert.deepEqual(at('第 2 个节点（kiln）：编号只能是 1 到 32 位小写字母、数字与下划线。'), ['node', 1, 'id', -1]);
    assert.deepEqual(at('节点「第二座窑」的档案正文：每一段至多 200 个字，第 2 段太长。'), ['node', 2, 'entry', -1]);
    assert.deepEqual(at('节点「试用窑」解锁的第 1 样的名字：还没有写。'), ['node', 1, 'name', 0]);
    assert.deepEqual(at('「黄釉」别名的第 1 个：还没有写。'), ['node', 1, 'aliases', 0]);
    assert.deepEqual(at('节点「试用窑」解锁的第 1 样：要写成对象：名字、它是什么。'), ['node', 1, 'name', 0]);
    assert.deepEqual(at('第 1 条自带的条目的正文：还没有写。'), ['lore', 0, 'text', -1]);
    assert.deepEqual(at('第 1 条自带的条目的第 2 个词：还没有写。'), ['lore', 0, 'keys', -1]);
    assert.deepEqual(at('「黄釉」：在这一支分支里重复。'), ['node', 1, 'name', 0]);
    assert.deepEqual(at('「黄釉」：别名「釉」太短：至少两个字，不然一写到就带进来。'), ['node', 1, 'aliases', 0]);
    assert.deepEqual(at('「黄釉」：与树上已有的东西重名。'), ['node', 1, 'name', 0]);
    assert.deepEqual(at('节点「试用窑」：别名「试」太短：至少两个字，不然一写到就带进来。'), ['node', 1, 'aliases', -1]);
    assert.deepEqual(at('节点「试用窑」：「凯尔特」不在定居的科技范围里。'), ['node', 1, 'lane', -1]);
    assert.deepEqual(at('节点「第二座窑」：科技类的节点要放在文明、星海、废土三幕。'), ['node', 2, 'era', -1]);
    assert.deepEqual(at('节点「试用窑」：类型只能是 科技（tech）、进化部件（part）、思想（thought）之一。'), ['node', 1, 'type', -1]);
    assert.deepEqual(at('节点「试用窑」：效果要从效果词表里选一到两项。'), ['node', 1, 'effect', -1]);
    assert.deepEqual(at('节点「试用窑」：「生产力」的幅度只能写 小 或 大。'), ['node', 1, 'effect', -1]);
    assert.deepEqual(at('节点「第二座窑」：解锁出来的东西至多 8 样。'), ['node', 2, 'unlock', -1]);
    assert.deepEqual(at('分支的说明：合计至多 1500 个字，现在 1501 个。'), ['meta', -1, 'description', -1]);
    assert.deepEqual(at('这不是一支工坊分支：缺少格式标记。'), ['meta', -1, 'name', -1]);
    assert.deepEqual(at('分支的格式版本是 2，这一版只认 1。'), ['meta', -1, 'name', -1]);
    // 认不出来的毛病：退到这一支的名字上。
    assert.deepEqual(at('随便一句话'), ['meta', -1, 'name', -1]);
});
