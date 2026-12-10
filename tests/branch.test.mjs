// 工坊分支的单元测试：node --test tests/*.test.mjs
//
// 分支包的格式、逐项校验、入树的写法。契约从插件自带的 data/catalog.json 与 data/tech-tree.json 生成，
// 与服务端核对上传用的是同一份。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BRANCH_FORMAT, CONTRACT_FORMAT, ID_PATTERN, LIMITS, branchState, checkBranch, contractOf } from '../branch.mjs';

const read = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const catalog = read('catalog.json');
const contract = contractOf(catalog, read('tech-tree.json'));
// 某一幕里带着某条泳道的主流时代。
const eraIn = (act, lane) => contract.eras.find(era => era.kind === 'main' && era.act === act && (era.scope ?? []).includes(lane)).id;

// 一支三种类型都有的分支；每个用例只改它关心的那一处。
const part = (extra = {}) => ({
    id: 'fin', name: '试用鳍', type: 'part', era: eraIn('germination', 'BLOOD'), lane: 'BLOOD', cost: 30,
    requires: [['bio_cell']], effects: { 速度: '小' }, summary: '游起来更省力。', aliases: ['试鳍'],
    unlock: [{ name: '浅水', text: '齐腰深的缓水，鳍在这里最省力。' }], ...extra,
});
const tech = (extra = {}) => ({
    id: 'kiln', name: '试用窑', type: 'tech', era: eraIn('civilization', 'TECH'), lane: 'TECH', cost: 300,
    requires: [], effects: { 生产力: '小' }, summary: '烧得更匀。', ...extra,
});
const thought = (extra = {}) => ({
    id: 'school', name: '试用学派', type: 'thought', subtype: '学派', era: eraIn('civilization', 'CIVIC'), lane: 'CIVIC', cost: 500,
    requires: [['civic_code_of_laws']], effects: { 科研: '大' }, summary: '坐而论道。', ...extra,
});
const pack = (nodes, meta = {}, lore) => ({
    format: BRANCH_FORMAT, schema: 1, ...(lore === undefined ? {} : { lore }),
    meta: { name: '试用分支', summary: '一句话简介。', author: '某作者', ...meta }, nodes,
});
const check = (pkg, tree = contract) => checkBranch(pkg, tree);
const problems = (pkg, tree) => check(pkg, tree).problems;
const says = (list, piece) => list.some(text => text.includes(piece));
// 只有一处毛病、且就是这一句。
const only = (pkg, piece) => assert.deepEqual(problems(pkg), Array.isArray(piece) ? piece : ['节点「试用窑」：' + piece]);
const KILN = '节点「试用窑」：';
const SPOT = '节点「试用窑」解锁的第 1 样';

test('契约：从卡内目录与全树摘出对外承诺的形状', () => {
    assert.equal(contract.format, CONTRACT_FORMAT);
    assert.equal(contract.schema, 1);
    assert.equal(contract.build, catalog.build);
    assert.equal(Object.keys(contract.nodes).length, 992);
    assert.equal(contract.evolution.length, 57);
    assert.deepEqual(contract.subtypes, ['哲学发展', '学派', '制度', '艺术', '信仰', '节庆']);
    assert.equal(contract.terms.length, 23);
    assert.deepEqual(contract.nodes.tech_pottery, ['制陶术', 'TECH']);
    assert.ok(contract.eras.every(era => ['id', 'name', 'act', 'kind', 'scope'].every(key => key in era)));
    // 树上已有的东西：节点的名字，与节点解锁出来的每一样的名字（括号里的类别不算）。
    for (const name of ['采矿业', '农田', '世界树之兰', '粮仓', '大浴场', '棚屋', '晶体首制与母岩制造及培育工艺', '熟食']) assert.ok(contract.reserved.includes(name), name);
    assert.ok(contract.reserved.length > 2000, String(contract.reserved.length));
    assert.equal(new Set(contract.reserved).size, contract.reserved.length);
    assert.deepEqual(contractOf({ nodes: [['a', '甲', 'e', 'TECH', null, 1, [], { o: 'evolution' }]], build: 'abc' }, { nodes: [{ unlock: '乙（建筑）、丙（奇观）、丁' }, { unlock: '' }] }), {
        format: CONTRACT_FORMAT, schema: 1, build: 'abc', acts: [], eras: [], lanes: {}, terms: [], subtypes: [],
        nodes: { a: ['甲', 'TECH'] }, evolution: ['a'], reserved: ['丙', '乙', '丁', '甲'].sort(),
    });
    assert.deepEqual(contractOf({}), { format: CONTRACT_FORMAT, schema: 1, build: '', acts: [], eras: [], lanes: {}, terms: [], subtypes: [], nodes: {}, evolution: [], reserved: [] });
});

test('分支的编号：12 位小写字母数字', () => {
    for (const id of ['a1b2c3d4e5f6', '000000000000', 'abcdefabcdef']) assert.ok(ID_PATTERN.test(id), id);
    for (const id of ['', 'A1B2C3D4E5F6', 'a1b2c3d4e5f', 'a1b2c3d4e5f6g', 'a1b2c3d4e5f-', 'a1b2c3d4e5 贴', '00000000000 ']) assert.equal(ID_PATTERN.test(id), false, id);
});

test('合格的分支：三类节点各一个', () => {
    const { problems: faults, nodes, kind, meta, lore } = check(pack([part(), tech(), thought()]));
    assert.deepEqual(faults, []);
    assert.equal(kind, 'mixed');
    assert.deepEqual(meta, { name: '试用分支', summary: '一句话简介。', description: '', author: '某作者', contract: '' });
    assert.deepEqual(lore, []);
    assert.deepEqual(nodes[0], {
        id: 'fin', name: '试用鳍', type: 'part', subtype: '', era: eraIn('germination', 'BLOOD'), lane: 'BLOOD', cost: 30,
        requires: [['bio_cell']], effects: { 速度: 1 }, summary: '游起来更省力。', aliases: ['试鳍'], entry: '',
        unlock: [{ name: '浅水', aliases: [], text: '齐腰深的缓水，鳍在这里最省力。' }],
    });
    assert.deepEqual(nodes[1], {
        id: 'kiln', name: '试用窑', type: 'tech', subtype: '', era: eraIn('civilization', 'TECH'), lane: 'TECH', cost: 300,
        requires: [], effects: { 生产力: 5 }, summary: '烧得更匀。', aliases: [], entry: '', unlock: [],
    });
    // 效果的幅度换成了词表给的数值。
    assert.deepEqual(nodes[2], {
        id: 'school', name: '试用学派', type: 'thought', subtype: '学派', era: eraIn('civilization', 'CIVIC'), lane: 'CIVIC', cost: 500,
        requires: [['civic_code_of_laws']], effects: { 科研: 10 }, summary: '坐而论道。', aliases: [], entry: '', unlock: [],
    });
    assert.equal(check(pack([tech()])).kind, 'tech');
    assert.equal(check(pack([part(), { ...part(), id: 'fin2', name: '试用鳃' }])).kind, 'part');
    assert.equal(check(pack([thought()])).kind, 'thought');
});

test('挂得对地方：星海、废土、朋克、种族泳道', () => {
    assert.deepEqual(problems(pack([
        tech({ id: 'sail', name: '试用太阳帆', era: eraIn('stars', 'E'), lane: 'E', cost: 9000, effects: { 研究: '小' } }),
        tech({ id: 'still', name: '试用蒸馏器', era: 'lost_settlements', lane: 'WASTE', cost: 120, effects: { 食物: '小' } }),
        tech({ id: 'brass', name: '试用黄铜臂', era: 'steampunk', lane: 'STEAM', cost: 3000, effects: { 生产力: '大' } }),
        part({ id: 'gill', name: '试用鳃', era: eraIn('prehistory', 'SPECIES'), lane: 'SPECIES', cost: 60 }),
        // 定种之后部件只长在种族泳道上；星海里思想归社会学。
        part({ id: 'gene', name: '试用光合皮', era: eraIn('stars', 'SPECIES'), lane: 'SPECIES', cost: 400, requires: [], effects: { 生命: '大' }, unlock: [] }),
        thought({ id: 'creed', name: '试用星海信条', era: eraIn('stars', 'S'), lane: 'S', cost: 9000, requires: [['global_standards_recognition']], effects: { 凝聚力: '小' } }),
    ])), []);
    // 效果词条分三栏：星海取星海那一栏。
    assert.deepEqual(problems(pack([tech({ id: 'sail', name: '试用太阳帆', era: eraIn('stars', 'E'), lane: 'E', cost: 9000, effects: { 科研: '小' } })])), [
        '节点「试用太阳帆」：「科研」要换成一栏的词条：这里取星海的。',
    ]);
});

test('格式标记：不是分支、版本不对、没有契约', () => {
    assert.deepEqual(problems(null), ['这不是一支工坊分支：缺少格式标记。']);
    assert.deepEqual(problems({ schema: 1, nodes: [tech()] }), ['这不是一支工坊分支：缺少格式标记。']);
    assert.deepEqual(problems({ ...pack([tech()]), schema: 2 }), ['分支的格式版本是 2，这一版只认 1。']);
    assert.deepEqual(problems(pack([tech()]), null), ['还没有这棵树的契约，核对不了。']);
    assert.deepEqual(problems(pack([tech()]), { eras: [], terms: 'x' }), ['还没有这棵树的契约，核对不了。']);
    const bare = check({ format: BRANCH_FORMAT, schema: 1 });
    assert.deepEqual(bare, {
        problems: ['分支的名字：还没有写。', '分支的简介：还没有写。', '作者名：还没有写。', '分支：至少要有一个节点。'],
        nodes: [], lore: [], kind: '', meta: { name: '', summary: '', description: '', author: '', contract: '' },
    });
});

test('分支的名字、简介、说明与作者', () => {
    assert.deepEqual(problems(pack([tech()], { name: '', summary: undefined, author: '某'.repeat(25), contract: 'v1' })), [
        '分支：制作时对照的目录版本写得不对。',
        '分支的名字：还没有写。',
        '分支的简介：还没有写。',
        '作者名：至多 24 个字，现在 25 个。',
    ]);
    assert.deepEqual(problems(pack([tech()], { name: '字'.repeat(25), summary: '字'.repeat(121), description: '字'.repeat(2001) })), [
        '分支的名字：至多 24 个字，现在 25 个。',
        '分支的简介：至多 120 个字，现在 121 个。',
        '分支的说明：合计至多 1500 个字，现在 2001 个。',
    ]);
    assert.deepEqual(problems(pack([tech()], { description: '换\n'.repeat(9) })), ['分支的说明：至多 8 段。']);
    assert.deepEqual(problems(pack([tech()], { description: '字'.repeat(301) })), ['分支的说明：每一段至多 300 个字，第 1 段太长。']);
    assert.deepEqual(problems(pack([tech()], { description: '{{user}}写的' })), ['分支的说明：不能带「{{ }}」这样的宏。']);
    assert.deepEqual(problems(pack([tech()], { description: '<b>粗</b>' })), ['分支的说明：不能带「<」这样的标签。']);
    assert.deepEqual(problems(pack([tech()], { name: '两\n行' })), ['分支的名字：不能换行。']);
    // 前后空白去掉；说明按空行分段，压成一行一段。
    const made = check(pack([tech()], { name: '  试用的分支  ', summary: ' 交口的 ', description: ' 第一段。\r\n\r\n第二段。\n', contract: '8034e09f795a' }));
    assert.deepEqual(made.problems, []);
    assert.equal(made.meta.name, '试用的分支');
    assert.equal(made.meta.summary, '交口的');
    assert.equal(made.meta.description, '第一段。\n第二段。');
    assert.equal(made.meta.contract, '8034e09f795a');
});

test('节点：数量、编号与名字', () => {
    assert.deepEqual(problems(pack([])), ['分支：至少要有一个节点。']);
    const many = Array.from({ length: 61 }, (_, at) => tech({ id: 'n' + at, name: '节点' + at }));
    assert.deepEqual(problems(pack(many)), ['分支：至多 60 个节点，现在 61 个。']);
    assert.equal(check(pack(many)).nodes.length, 60);
    assert.deepEqual(problems(pack([
        tech({ id: 'Bad-Id' }),
        tech({ id: '', name: '没有编号' }),
        tech({ id: 'x'.repeat(33), name: '太长的编号' }),
        tech(),
        tech({ name: '用火' }),
        tech({ name: 42, id: 'n5' }),
        tech({ name: '字'.repeat(25), id: 'n6' }),
        '不是对象',
    ])), [
        '第 1 个节点（Bad-Id）：编号只能是 1 到 32 位小写字母、数字与下划线。',
        '第 2 个节点（没有编号）：编号只能是 1 到 32 位小写字母、数字与下划线。',
        '第 3 个节点（xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…）：编号只能是 1 到 32 位小写字母、数字与下划线。',
        '第 5 个节点（kiln）：编号「kiln」重复。',
        '第 6 个节点的名字：要写成文字。',
        '第 7 个节点的名字：至多 24 个字，现在 25 个。',
        '第 8 个节点：不是一个对象。',
    ]);
    assert.ok(says(problems(pack([tech(), tech({ id: 'kiln2', name: '试用\n窑' })])), '第 2 个节点的名字：不能换行。'));
    assert.ok(says(problems(pack([tech(), tech({ id: 'kiln2', name: '{{char}}的窑' })])), '第 2 个节点的名字：不能带「{{ }}」这样的宏。'));
});

test('节点：类型与小类', () => {
    only(pack([tech({ type: 'magic' })]), '类型只能是 科技（tech）、进化部件（part）、思想（thought）之一。');
    assert.deepEqual(problems(pack([thought({ subtype: '别的' })])), ['节点「试用学派」：思想要标小类，只能是哲学发展、学派、制度、艺术、信仰、节庆之一。']);
    assert.deepEqual(problems(pack([thought({ subtype: undefined })])), ['节点「试用学派」：思想要标小类，只能是哲学发展、学派、制度、艺术、信仰、节庆之一。']);
    only(pack([tech({ subtype: '制度' })]), '只有思想类才写小类。');
});

test('节点：时代与泳道', () => {
    // 时代认不得时只报时代：范围与去处都无从谈起。
    assert.deepEqual(problems(pack([tech({ era: 'atlantis' })])), ['节点「试用窑」：「atlantis」不是这棵树上的时代。']);
    assert.deepEqual(problems(pack([tech({ era: 'ascension', lane: 'PATH' })])), ['节点「试用窑」：飞升是这一局的终点，不能挂东西。']);
    // 定居的范围里有市政，但科技不放市政上；不在范围里的泳道只报范围。
    only(pack([tech({ lane: 'CIVIC' })]), '科技类的节点要放在研究类的泳道上。');
    only(pack([tech({ lane: 'LUCK' })]), '「机遇（LUCK）」不在定居的科技范围里。');
    only(pack([tech({ lane: '' })]), '「」不在定居的科技范围里。');
});

test('节点：三类各归各的地方', () => {
    assert.deepEqual(problems(pack([part({ lane: 'ADAPT' })])), ['节点「试用鳍」：进化的部件只能放在血统线（BLOOD）或种族（SPECIES）泳道上。']);
    only(pack([tech({ era: 'tribal', lane: 'SPECIES' })]), '科技类的节点要放在文明、星海、废土三幕。');
    only(pack([tech({ era: 'medieval', lane: 'LUCK' })]), '科技类的节点要放在研究类的泳道上。');
    // 武备在部落的范围里，但科技不放武备上：只报幕。
    only(pack([tech({ era: 'tribal', lane: 'ARMS' })]), '科技类的节点要放在文明、星海、废土三幕。');
    assert.deepEqual(problems(pack([thought({ era: eraIn('stars', 'E'), lane: 'E', effects: { 研究: '小' } })])), ['节点「试用学派」：星海里思想类的节点只能放在社会学（S）泳道上。']);
    assert.deepEqual(problems(pack([thought({ era: 'lost_settlements', lane: 'WASTE', effects: { 食物: '小' } })])), ['节点「试用学派」：思想类的节点只能放在文明，或星海的社会学（S）泳道上。']);
    assert.deepEqual(problems(pack([thought({ lane: 'TECH' })])), ['节点「试用学派」：思想类的节点只能放在市政（CIVIC）泳道上。']);
    // 树上往后若是有了带血统线的文明时代，部件也只能长在种族泳道上。
    const grafted = {
        ...contract,
        eras: [...contract.eras, { id: 'test_blood', name: '试验', act: 'civilization', kind: 'main', scope: ['BLOOD', 'SPECIES', 'TECH', 'CIVIC'], baseline: { 科研产出: 400, 文化: 350 } }],
    };
    assert.deepEqual(problems(pack([part({ era: 'test_blood', lane: 'BLOOD' })]), grafted), ['节点「试用鳍」：定种之后，部件只长在种族（SPECIES）泳道上。']);
    assert.deepEqual(problems(pack([part({ era: 'test_blood', lane: 'SPECIES' })]), grafted), []);
});

test('节点：研究量', () => {
    assert.deepEqual(problems(pack([tech({ cost: 0 })])), ['节点「试用窑」：研究量要写 1 到 200,000 的整数（这个时代每年的基准产出是 科研产出 400、文化 350、生产力 320）。']);
    for (const cost of [-5, 12.5, '300', 200001, null, undefined]) assert.equal(problems(pack([tech({ cost })])).length, 1, String(cost));
    assert.deepEqual(problems(pack([tech({ cost: 200000 })])), []);
    assert.deepEqual(problems(pack([part({ cost: 2001 })])), ['节点「试用鳍」：研究量要写 1 到 2,000 的整数（部件一般几十点进化点）。']);
    assert.deepEqual(problems(pack([part({ cost: 2000 })])), []);
    // 时代认不得时只按上限说。
    assert.deepEqual(problems(pack([tech({ era: 'atlantis', lane: 'TECH', cost: 0 })])).filter(text => text.includes('研究量')), ['节点「试用窑」：研究量要写 1 到 200,000 的整数（这个时代每年的基准产出是 —）。']);
});

test('节点：前置的形状与去向', () => {
    const some = (pkg, piece) => assert.ok(says(problems(pkg), piece), JSON.stringify(problems(pkg)));
    some(pack([tech({ requires: 'tech_pottery' })]), KILN + '前置至多 6 组，每组是一个数组。');
    some(pack([tech({ requires: [[], []] })]), '第 2 组前置要写 1 到 6 个编号。');
    some(pack([tech({ requires: [['a', 'b', 'c', 'd', 'e', 'f', 'g']] })]), '第 1 组前置要写 1 到 6 个编号。');
    some(pack([tech({ requires: [['a', 'a']] })]), '第 1 组前置里有重复的编号。');
    some(pack([tech({ requires: [['', 'tech_pottery']] })]), '第 1 组前置里有空的编号。');
    only(pack([tech({ requires: [['kiln']] })]), '前置不能指回自己。');
    only(pack([tech({ requires: [['no_such_thing']] })]), '前置「no_such_thing」既不在分支里，也不在树上。');
    assert.deepEqual(problems(pack([tech({ requires: [['tech_pottery', 'no_such_thing', 'bio_cell']] })])), [
        KILN + '前置「no_such_thing」既不在分支里，也不在树上。',
        KILN + '「单细胞」不能当前置：要研究类的节点。',
    ]);
    only(pack([tech({ requires: [['civic_code_of_laws']] })]), '「法典」不能当前置：要研究类的节点。');
    assert.deepEqual(problems(pack([thought({ requires: [['tech_pottery']] })])), ['节点「试用学派」：「制陶术」不能当前置：要市政或社会学的节点。']);
    assert.deepEqual(problems(pack([part({ requires: [['seam_fire']] })])), ['节点「试用鳍」：「用火」不能当前置：要血统线、主干或环境特化上的部件。']);
    // 分支里的节点要同类。
    assert.deepEqual(problems(pack([tech(), thought({ requires: [['kiln']] })])), ['节点「试用学派」：前置「试用窑」是科技，类型对不上。']);
    // 指不到的、类型不对的从前置里划掉，其余的留着。
    const pruned = check(pack([tech({ requires: [['tech_pottery', 'no_such_thing'], ['civic_code_of_laws']] })]));
    assert.equal(pruned.problems.length, 2);
    assert.deepEqual(pruned.nodes[0].requires, [['tech_pottery']]);
    // 同一条毛病只记一次。
    assert.deepEqual(problems(pack([tech({ requires: [['nope', 'nope2'], ['nope']] })])), [KILN + '前置「nope」既不在分支里，也不在树上。', KILN + '前置「nope2」既不在分支里，也不在树上。']);
});

test('节点：前置不能绕成环', () => {
    const loop = pack([
        tech(),
        tech({ id: 'kiln2', name: '第二座窑', requires: [['kiln3']] }),
        tech({ id: 'kiln3', name: '第三座窑', requires: [['kiln2', 'tech_pottery']] }),
        tech({ id: 'kiln4', name: '第四座窑', requires: [['kiln3']] }),
    ]);
    const { problems: faults, nodes } = check(loop);
    assert.deepEqual(faults, ['节点「第三座窑」：前置绕成了一圈。']);
    assert.deepEqual(nodes.map(node => node.requires), [[], [['kiln3']], [['tech_pottery']], [['kiln3']]]);
    // 两个节点互为前置：绕成环的那一条边划掉，指回自己的那一条另报。
    const ring = pack([tech({ requires: [['kiln', 'kiln2']] }), tech({ id: 'kiln2', name: '第二座窑', requires: [['kiln']] })]);
    assert.deepEqual(problems(ring), ['节点「试用窑」：前置不能指回自己。', '节点「第二座窑」：前置绕成了一圈。']);
    assert.deepEqual(check(ring).nodes.map(node => node.requires), [[['kiln2']], []]);
});

test('节点：效果', () => {
    only(pack([tech({ effects: {} })]), '效果要从效果词表里选一到两项。');
    only(pack([tech({ effects: { 生产力: '小', 科研: '小', 文化: '小' } })]), '效果要从效果词表里选一到两项。');
    only(pack([tech({ effects: '小' })]), '效果要从效果词表里选一到两项。');
    only(pack([tech({ effects: { 运气: '小' } })]), '「运气」不在效果词表里。');
    only(pack([tech({ effects: { 速度: '小' } })]), '「速度」要换成一栏的词条：这里取文明层的。');
    only(pack([tech({ effects: { 生产力: '中' } })]), '「生产力」的幅度只能写 小 或 大。');
    only(pack([tech({ effects: { 生产力: 7 } })]), '「生产力」的幅度只能写 小 或 大。');
    assert.deepEqual(problems(pack([part({ effects: { 科研: '小' } })])), ['节点「试用鳍」：「科研」要换成一栏的词条：这里取六项能力的。']);
    // 两项、写“大”都合格，数值取词表。
    assert.deepEqual(check(pack([tech({ effects: { 生产力: '大', 科研: '小' } })])).nodes[0].effects, { 生产力: 10, 科研: 5 });
    assert.deepEqual(check(pack([tech({ effects: { 稳定: 6, 开放: 3 } })])).nodes[0].effects, { 稳定: 6, 开放: 3 });
});

test('节点：释义、别名与档案正文', () => {
    assert.deepEqual(problems(pack([tech({ summary: '' })])), ['节点「试用窑」的释义：还没有写。']);
    assert.deepEqual(problems(pack([tech({ summary: '字'.repeat(121) })])), ['节点「试用窑」的释义：至多 120 个字，现在 121 个。']);
    assert.deepEqual(problems(pack([tech({ summary: '{{user}}造的窑' })])), ['节点「试用窑」的释义：不能带「{{ }}」这样的宏。']);
    assert.deepEqual(problems(pack([tech({ summary: '窑<em>很</em>好' })])), ['节点「试用窑」的释义：不能带「<」这样的标签。']);
    // 别名：可省；至少两个字，不与自己同名，不与树上已有的东西重名。
    assert.deepEqual(check(pack([tech({ aliases: ['试验窑', '试窑'] })])).nodes[0].aliases, ['试验窑', '试窑']);
    only(pack([tech({ aliases: '试验窑' })]), '别名要写成数组。');
    only(pack([tech({ aliases: ['甲甲', '乙乙', '丙丙', '丁丁', '戊戊'] })]), '别名至多 4 个。');
    assert.deepEqual(check(pack([tech({ aliases: ['甲甲', '乙乙', '丙丙', '丁丁', '戊戊'] })])).nodes[0].aliases, ['甲甲', '乙乙', '丙丙', '丁丁']);
    only(pack([tech({ aliases: ['窑'] })]), '别名「窑」太短：至少两个字，不然一写到就带进来。');
    only(pack([tech({ aliases: ['试用窑'] })]), '别名「试用窑」与名字相同。');
    only(pack([tech({ aliases: ['采矿业'] })]), '别名「采矿业」与树上已有的东西重名。');
    // 重复的别名只留一个，空的与不合格的不算。
    const aliases = check(pack([tech({ aliases: ['', '试验窑', '试验窑', '窑'] })]));
    assert.deepEqual(aliases.nodes[0].aliases, ['试验窑']);
    assert.deepEqual(aliases.problems, ['节点「试用窑」别名的第 1 个：还没有写。', KILN + '别名「窑」太短：至少两个字，不然一写到就带进来。']);
    // 档案正文：可省；写了就替换按格式生成的那一份。前后空白去掉，按空行分段。
    const custom = check(pack([tech({ entry: '  这一座窑的来历。\n\n第二段。  ' })]));
    assert.deepEqual(custom.problems, []);
    assert.equal(custom.nodes[0].entry, '这一座窑的来历。\n第二段。');
    const ENTRY = '节点「试用窑」的档案正文';
    assert.deepEqual(problems(pack([tech({ entry: '字'.repeat(801) })])), [ENTRY + '：合计至多 800 个字，现在 801 个。']);
    assert.deepEqual(problems(pack([tech({ entry: '一\n二\n三\n四\n五' })])), [ENTRY + '：至多 4 段。']);
    assert.deepEqual(problems(pack([tech({ entry: '字'.repeat(201) })])), [ENTRY + '：每一段至多 200 个字，第 1 段太长。']);
    assert.deepEqual(problems(pack([tech({ entry: '<i>斜</i>' })])), [ENTRY + '：不能带「<」这样的标签。']);
    // 换行不占字数：四段各两百字正好到上限。
    assert.deepEqual(problems(pack([tech({ entry: Array.from({ length: 4 }, () => '字'.repeat(200)).join('\n') })])), []);
    only(pack([tech({ entry: 42 })]), '档案正文要写成文字。');
});

test('节点：解锁出来的东西', () => {
    const glaze = { name: '黄釉', aliases: ['釉料'], text: '铁做呈色剂的低温釉，烧成后是麦秆黄。' };
    const made = check(pack([tech({ unlock: [glaze, { name: '匣钵', text: '把坯隔开火苗的筒。' }] })]));
    assert.deepEqual(made.problems, []);
    assert.deepEqual(made.nodes[0].unlock, [{ name: '黄釉', aliases: ['釉料'], text: glaze.text }, { name: '匣钵', aliases: [], text: '把坯隔开火苗的筒。' }]);
    // 不写、写成空，都算没有。
    assert.deepEqual(problems(pack([tech({ unlock: [] })])), []);
    assert.deepEqual(check(pack([tech({ unlock: null })])).nodes[0].unlock, []);
    only(pack([tech({ unlock: '黄釉' })]), '解锁出来的东西要写成数组。');
    only(pack([tech({ unlock: Array.from({ length: 9 }, (_, at) => ({ name: '东西' + at, text: '一样东西。' })) })]), '解锁出来的东西至多 8 样。');
    assert.deepEqual(problems(pack([tech({ unlock: ['黄釉'] })])), [SPOT + '：要写成对象：名字、它是什么。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '黄釉' }] })])), [SPOT + '的详解：还没有写。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ text: '一样东西。' }] })])), [SPOT + '的名字：还没有写。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '黄釉', text: 42 }] })])), [SPOT + '的详解：要写成文字。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '黄釉', text: '字'.repeat(301) }] })])), [SPOT + '的详解：每一段至多 300 个字，第 1 段太长。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '黄釉', text: '一\n二\n三\n四' }] })])), [SPOT + '的详解：至多 3 段。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '黄釉', text: '字'.repeat(250) + '\n' + '字'.repeat(351) }] })])), [SPOT + '的详解：合计至多 600 个字，现在 601 个。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '字'.repeat(25), text: 'x' }] })])), [SPOT + '的名字：至多 24 个字，现在 25 个。']);
    // 多段的详解按空行分段；每一样至多三个别名，多出的不查。
    const thing = check(pack([tech({ unlock: [{ name: '黄釉', aliases: ['釉料', '黄', '黄釉', '采矿业', '多余'], text: '第一段。\r\n\r\n第二段。' }] })]));
    assert.deepEqual(thing.nodes[0].unlock, [{ name: '黄釉', aliases: ['釉料'], text: '第一段。\n第二段。' }]);
    assert.deepEqual(thing.problems, [
        '「黄釉」：别名至多 3 个。',
        '「黄釉」：别名「黄」太短：至少两个字，不然一写到就带进来。',
        '「黄釉」：别名「黄釉」与名字相同。',
    ]);
    // 详解写成空白也算没写，这一样不进结果。
    const blank = check(pack([tech({ unlock: [{ name: '黄釉', text: '  ' }] })]));
    assert.deepEqual(blank.problems, [SPOT + '的详解：还没有写。']);
    assert.deepEqual(blank.nodes[0].unlock, []);
});

test('名字不许撞：树上的节点与东西、分支里的彼此', () => {
    assert.deepEqual(problems(pack([tech({ name: '用火' })])), ['节点「用火」：名字「用火」与树上已有的东西重名。']);
    assert.deepEqual(problems(pack([tech({ name: '农田' })])), ['节点「农田」：名字「农田」与树上已有的东西重名。']);
    assert.deepEqual(problems(pack([tech(), tech({ id: 'kiln2' })])), ['节点「试用窑」：名字「试用窑」在这一支分支里重复。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '农田', text: 'x' }] })])), ['「农田」：与树上已有的东西重名。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '黄釉', text: 'x' }, { name: '黄釉', text: 'y' }] })])), ['「黄釉」：在这一支分支里重复。']);
    assert.deepEqual(problems(pack([tech({ unlock: [{ name: '试用窑', text: 'x' }] })])), ['「试用窑」：在这一支分支里重复。']);
    assert.deepEqual(problems(pack([tech(), tech({ id: 'kiln2', name: '第二座窑', unlock: [{ name: '黄釉', text: 'x' }] })])), []);
});

test('分支自带的条目', () => {
    const entry = { keys: ['潮汐历', '望汐'], text: '以两次满潮之间为一日。' };
    const made = check(pack([tech()], {}, [entry]));
    assert.deepEqual(made.problems, []);
    assert.deepEqual(made.lore, [{ keys: ['潮汐历', '望汐'], text: '以两次满潮之间为一日。' }]);
    assert.deepEqual(check(pack([tech()], {}, [])).lore, []);
    assert.deepEqual(problems(pack([tech()], {}, '一条')), ['分支：自带的条目要写成数组。']);
    assert.deepEqual(problems(pack([tech()], {}, Array.from({ length: 9 }, () => ({ keys: ['词一'], text: '正文。' })))), ['分支：自带的条目至多 8 条。']);
    assert.deepEqual(problems(pack([tech()], {}, [{}])), ['第 1 条自带的条目：至少要有一个触发它的词。', '第 1 条自带的条目的正文：还没有写。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: '潮汐历', text: 'x' }])), ['第 1 条自带的条目：触发它的词要写成数组。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: [], text: 'x' }])), ['第 1 条自带的条目：至少要有一个触发它的词。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: ['甲甲', '乙乙', '丙丙', '丁丁', '戊戊', '己己', '庚庚'], text: 'x' }])), ['第 1 条自带的条目：触发它的词至多 6 个。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: ['火'], text: 'x' }])), ['第 1 条自带的条目：「火」太短：触发的词至少两个字，不然一写到就带进来。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: ['采矿业'], text: 'x' }])), ['第 1 条自带的条目：「采矿业」是树上已有的东西的名字，不能拿来当触发的词。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: ['潮汐历'], text: '' }])), ['第 1 条自带的条目的正文：还没有写。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: ['潮汐历'], text: 7 }])), ['第 1 条自带的条目的正文：要写成文字。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: ['潮汐历'], text: '字'.repeat(601) }])), ['第 1 条自带的条目的正文：合计至多 600 个字，现在 601 个。']);
    assert.deepEqual(problems(pack([tech()], {}, [{ keys: ['', '潮汐历', '潮汐历'], text: '正文。' }])), ['第 1 条自带的条目的第 1 个词：还没有写。']);
    // 不合格的条目不进结果；合格的照常。
    assert.deepEqual(check(pack([tech()], {}, [{ keys: ['火'], text: 'x' }, { keys: ['潮汐历'], text: '正文。' }])).lore, [{ keys: ['潮汐历'], text: '正文。' }]);
});

test('整支分支的大小', () => {
    const fat = Array.from({ length: 60 }, (_, at) => tech({
        id: 'n' + at, name: '节点' + at, summary: '字'.repeat(120), entry: Array.from({ length: 4 }, () => '字'.repeat(200)).join('\n'),
        unlock: Array.from({ length: 8 }, (_, thing) => ({ name: `东西${at}_${thing}`, text: '字'.repeat(300) })),
    }));
    assert.ok(JSON.stringify(pack(fat)).length > LIMITS.payload);
    assert.deepEqual(problems(pack(fat)), ['分支：整支分支至多 120 KB。']);
    assert.equal(check(pack(fat)).nodes.length, 60);
});

test('入树：一支分支在变量树里的那一份', () => {
    const id = 'a1b2c3d4e5f6';
    const { nodes, meta, kind, lore } = check(pack(
        [
            part(), tech(),
            tech({ id: 'kiln2', name: '第二座窑', requires: [['kiln', 'tech_pottery']], entry: '自定义的正文。', unlock: [{ name: '黄釉', aliases: ['釉料'], text: '铁做呈色剂。' }] }),
            thought(),
        ],
        { description: '第一段。\n\n第二段。' },
        [{ keys: ['潮汐历'], text: '以两次满潮之间为一日。' }],
    ));
    const state = branchState(id, 3, { nodes, meta, kind, lore });
    assert.deepEqual(Object.keys(state), ['名', '版本', '作者', '类型', '简介', '说明', '条目', '节点']);
    assert.equal(state.名, '试用分支');
    assert.equal(state.版本, 3);
    assert.equal(state.作者, '某作者');
    assert.equal(state.类型, 'mixed');
    assert.equal(state.简介, '一句话简介。');
    assert.equal(state.说明, '第一段。\n第二段。');
    assert.deepEqual(state.条目, [{ 键: ['潮汐历'], 文: '以两次满潮之间为一日。' }]);
    assert.equal(state.节点.length, 4);
    // 行与卡内目录同一个写法；编号换了前缀，分支内的前置跟着换，树上原有的原样留着。
    assert.deepEqual(state.节点[2], [
        'ws-a1b2c3d4e5f6-kiln2', '第二座窑', eraIn('civilization', 'TECH'), 'TECH', null, 300,
        [['ws-a1b2c3d4e5f6-kiln', 'tech_pottery']],
        { o: 'workshop', e: { 生产力: 5 }, ws: { w: id, k: 'tech', b: '', a: [], t: '烧得更匀。', x: '自定义的正文。', d: [['黄釉', ['釉料'], '铁做呈色剂。']] } },
    ]);
    assert.deepEqual(state.节点[0][7].ws, { w: id, k: 'part', b: '', a: ['试鳍'], t: '游起来更省力。', x: '', d: [['浅水', [], '齐腰深的缓水，鳍在这里最省力。']] });
    assert.deepEqual(state.节点[3][7].ws, { w: id, k: 'thought', b: '学派', a: [], t: '坐而论道。', x: '', d: [] });
    // 纯数据：能原样写进变量树，再原样读回来。
    assert.deepEqual(JSON.parse(JSON.stringify({ 科研: { $工坊: { [id]: state } } })).科研.$工坊[id], state);
});
