// 设计与组件的单元测试：node --test tests/*.test.mjs
//
// 两种包的格式与逐项校验、存下来的样子、编入这一局的门槛、种族的样貌、逐项列成的几行、封面的认图。语境取插件自带的真实数据：
// 设计器定义、舰装索引与契约，与服务端核对上传用的是同一份。每一处规矩各有通过与不通过两例。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { contractOf } from '../branch.mjs';
import { COMPONENT_FORMAT, DESIGN_FORMAT, LIMITS, LOOK_LIMIT, checkComponent, checkCover, checkDesign, effectsOf, linesOf, lookOf, needsOf, packageOfComponent, packageOfDesign, readDataUrl, readImage, unmetOf } from '../design.mjs';
import { GIF, JPEG, PNG, PNG_WIDE, WEBP_ALPHA, WEBP_LOSSLESS, WEBP_LOSSY } from './support/images.mjs';

const read = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const catalog = read('catalog.json');
const ctx = {
    contract: contractOf(catalog, read('tech-tree.json')),
    designers: read('designers.json'),
    ships: read('ship-index.json'),
};
const designer = id => ctx.designers.designers.find(item => item.id === id);
const subjectOf = (id, name) => designer(id).subjects.find(item => item.name === name);

const dProblems = pkg => checkDesign(pkg, ctx).problems;
const cProblems = pkg => checkComponent(pkg, ctx).problems;
const okD = pkg => assert.deepEqual(dProblems(pkg), []);
const okC = pkg => assert.deepEqual(cProblems(pkg), []);
// 只有这一处毛病、且就是这一句。
const noD = (pkg, why, where = '「干栏飞檐」') => assert.deepEqual(dProblems(pkg), [`${where}：${why}`]);
const noC = (pkg, why, where = '组件') => assert.deepEqual(cProblems(pkg), [`${where}：${why}`]);
const says = (list, piece) => assert.ok(list.some(text => text.includes(piece)), `${piece} 不在 ${JSON.stringify(list)} 里`);

// 一件建筑设计用的自定义部件：挂在装饰上的走马灯。设计里带的组件把名字写在自己身上。
const lantern = { id: 'lantern-1', designer: 'building', slot: 'deco', requires: ['tech_masonry'] };
const namedLantern = { ...lantern, name: '走马灯', summary: '转着的灯。' };
const BASE_SLOTS = { base: 'base_earth', frame: 'frame_timber', roof: 'roof_gable', porch: 'porch_door', scene: 'scene_plain' };

const design = (extra = {}, meta = {}) => ({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '干栏飞檐', summary: '一句话简介。', author: '某作者', ...meta },
    design: { designer: 'building', unlock: '', slots: { ...BASE_SLOTS }, colors: { wall: ['土黄', '米色'] }, customs: [], text: { craft: '竹木为骨，茅草盖顶。' }, ...extra },
});
const component = (extra = {}, meta = {}) => ({
    format: COMPONENT_FORMAT, schema: 1,
    meta: { name: '走马灯', summary: '一句话简介。', author: '某作者', ...meta },
    component: { ...lantern, ...extra },
});
const species = (extra = {}, meta = {}) => ({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '苔原的狐耳', summary: '一句话简介。', author: '某作者', ...meta },
    design: { designer: 'species', slots: { ear: 'ear_fox', build: 'default', hand_web: 'hand_web' },
        colors: { fur: ['雪白', '银灰'], hair: ['银灰'], eye: ['冰蓝'], skin: ['苍白'] }, customs: [],
        text: { voice: '取暖的毛里有松脂的气味。' }, ...extra },
});
// 奇观与巨构：整体说明必写，加成一项一项（词条、幅度）。已知题目的门槛是题目自己的解锁节点。
const WONDER_TEXT = '四面的斜面朝着正方位，外面磨得光滑，里面是一间一间垒石的墓室。';
const MEGA_TEXT = '包住整颗恒星的球壳，壳里是一层层的居住带，外面绕着一圈光环。';
const wonder = (extra = {}, meta = {}) => ({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '金字塔', summary: '一句话简介。', description: WONDER_TEXT, author: '某作者', ...meta },
    design: { designer: 'wonder', subject: '金字塔', unlock: '', slots: { plinth: 'plinth_earth', form: 'form_stone', portal: 'portal_door' }, colors: {}, customs: [], text: {},
        effects: [{ term: '文化', size: '中' }, { term: '生产力', size: '小' }], ...extra },
});
const festival = (extra = {}, meta = {}) => ({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '长冬节', summary: '一句话简介。', author: '某作者', ...meta },
    design: { designer: 'festival', slots: { place: 'place_snowfield', event: 'event_bonfire' }, colors: { light: ['暖黄'] }, customs: [],
        text: { date: '冬至前后', origin: '长夜里最冷的那几天。', rites: '围着火吃一顿。' }, ...extra },
});
const mega = (extra = {}, meta = {}) => ({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '戴森球', summary: '一句话简介。', description: MEGA_TEXT, author: '某作者', ...meta },
    design: { designer: 'megastructure', subject: '戴森球', slots: { structure: 'structure_sphere', backdrop: 'backdrop_stars' }, colors: { energy: ['金黄'] }, customs: [],
        text: { purpose: '把整颗恒星的光都收进来。' },
        effects: [{ term: '能量', size: '大' }, { term: '研究', size: '中' }], ...extra },
});
const equipment = Object.entries(ctx.ships.equipment).find(([, sizes]) => sizes.includes('S'));
const sail = { id: 'sail-1', name: '试制的光帆', designer: 'ship', slot: 'device', requires: [], equipment: { load: 5, heat: 3, capacity: 0, effect: '借着恒星光压滑行。' } };
// 独立传的舰装：名字写在 meta 里，身上不带。
const { name, ...sailBody } = sail;
const ship = (extra = {}, meta = {}) => ({
    format: DESIGN_FORMAT, schema: 1,
    meta: { name: '海风级', summary: '一句话简介。', author: '某作者', ...meta },
    design: { designer: 'ship', hull: 'corvette', unlock: '',
        parts: [{ id: equipment[0], size: 'S', quantity: 2 }, { customEquipment: 'sail-1', size: '', quantity: 1 }], customs: [sail], ...extra },
});

test('语境：设计器定义、舰装索引与契约对得上，底板图都在、索引没有过期', () => {
    assert.equal(ctx.designers.schema, 1);
    assert.equal(ctx.designers.catalogBuild, catalog.build);
    assert.deepEqual(ctx.designers.designers.map(item => item.id), ['species', 'building', 'wonder', 'festival', 'megastructure', 'ship']);
    // 六件设计器：五件各有一张底板与点位，舰船沿用现版（它的线稿与点位在 ship-blueprint.mjs）。
    for (const item of ctx.designers.designers) {
        if (item.id === 'ship') {
            assert.equal(item.blueprint, null);
            continue;
        }
        assert.ok(item.brief.length > 8, item.id);
        // 重点：几个字，说清这件设计器最要紧的是什么。
        assert.ok(item.focus.length > 0 && item.focus.length <= 16, item.id);
        assert.equal(item.blueprint.image, item.id);
        assert.deepEqual(Object.keys(item.blueprint.points).sort(), item.slots.map(slot => slot.id).sort(), item.id);
        // 点位两两离得开：按钮不叠在一起（窄的底板上按钮缩到 14 像素，线尾最近相距 4.75 也够开）。
        const points = Object.values(item.blueprint.points);
        for (const [at, [x1, y1]] of points.entries()) {
            assert.ok(x1 >= 0 && x1 <= 100 && y1 >= 0 && y1 <= 100, item.id);
            for (const [x2, y2] of points.slice(at + 1)) assert.ok(Math.hypot(x2 - x1, y2 - y1) >= 4.5, `${item.id} 的点位离得太近`);
        }
        // 每个点位旁边那行字摆在哪一边：每个部位都写明了，是四边之一。
        assert.deepEqual(Object.keys(item.blueprint.sides).sort(), item.slots.map(slot => slot.id).sort(), item.id);
        for (const side of Object.values(item.blueprint.sides)) assert.ok(['left', 'right', 'top', 'bottom'].includes(side), `${item.id} 的字摆在 ${side}`);
        for (const slot of item.slots) assert.ok(slot.styles.length > 0, `${item.id}.${slot.id}`);
        for (const channel of item.channels) assert.ok(item.colors[channel.id].length > 0, `${item.id}.${channel.id}`);
    }
    // 建筑与节日没有题目（建筑是一种风格，节日每一件自己起名）；奇观与巨构的题目取自详情档案。
    assert.equal(designer('building').subjects.length, 0);
    assert.equal(designer('festival').subjects.length, 0);
    assert.equal(designer('wonder').subjects.length, 57);
    assert.equal(designer('megastructure').subjects.length, 49);
    assert.equal(subjectOf('wonder', '金字塔').unlock[0], 'tech_masonry');
    assert.equal(designer('species').palettes.find(item => item.id === 'tundra').colors.fur.join('、'), '雪白、冷青、银灰');
    assert.equal(ctx.ships.hulls.length, 28);
    assert.deepEqual(ctx.ships.categories, ['power', 'weapon', 'armor', 'shield', 'device']);
    assert.ok(Object.keys(ctx.ships.equipment).length > 300);
    // 各件的重点不同：只有奇观与巨构带加成，整体说明也只有它们必写；舰船沿用现版，没有加成。
    assert.deepEqual(ctx.designers.designers.map(item => [item.id, item.focus, item.description, Boolean(item.effects)]), [
        ['species', '生物特征', false, false], ['building', '建筑风格', false, false], ['wonder', '整体描述与加成', true, true],
        ['festival', '时日、来历与习俗', false, false], ['megastructure', '整体描述与加成', true, true], ['ship', '自由度与组合度', false, false],
    ]);
    // 加成的词表是效果词表里百分比型的词条：文明层七个、星海层五个；三档幅度各是最小一档的 1、2、4 倍。
    const table = designer('wonder').effects;
    assert.deepEqual([table.unit, table.grades, table.budget, table.max, table.cap], [5, { 小: 1, 中: 2, 大: 4 }, 4, 3, 6]);
    assert.deepEqual(table.terms.map(item => [item.name, item.scope]), [
        ['科研', 'civil'], ['生产力', 'civil'], ['文化', 'civil'], ['信仰', 'civil'], ['经济指数', 'civil'], ['食物', 'civil'], ['人口增长', 'civil'],
        ['能量', 'stars'], ['矿物', 'stars'], ['合金', 'stars'], ['研究', 'stars'], ['凝聚力', 'stars'],
    ]);
    assert.deepEqual([designer('megastructure').effects.budget, designer('megastructure').effects.max, designer('megastructure').effects.cap], [8, 4, 3]);
    assert.deepEqual(designer('wonder').effects.terms, designer('megastructure').effects.terms);
    const check = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/build-design-data.mjs', import.meta.url)), '--check'], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stdout + check.stderr);
});

test('组件：合格的一件过，规范化后带着设计器与部位的名字', () => {
    const checked = checkComponent(component(), ctx);
    assert.deepEqual(checked.problems, []);
    assert.deepEqual(checked.component, { id: 'lantern-1', name: '走马灯', summary: '一句话简介。', designer: 'building', slot: 'deco', requires: ['tech_masonry'], equipment: null,
        designerName: '建筑', slotName: '装饰' });
    assert.deepEqual(checked.meta, { name: '走马灯', summary: '一句话简介。', author: '某作者' });
    // 简介可以不写；需要的节点重复的只留一个。
    assert.deepEqual(checkComponent(component({ requires: ['tech_masonry', 'tech_masonry', '枝3'] }, { summary: '' }), ctx).component.requires, ['tech_masonry', '枝3']);
});

test('组件：不是这个格式的不收', () => {
    assert.deepEqual(cProblems({}), ['这不是一件工坊组件：缺少格式标记。']);
    assert.deepEqual(cProblems({ ...component(), schema: 2 }), ['组件的格式版本是 2，这一版只认 1。']);
    assert.deepEqual(cProblems({ ...component(), component: '走马灯' }), ['组件包里没有组件。']);
    assert.deepEqual(checkComponent(component(), { ships: ctx.ships }).problems, ['还没有设计器定义，核对不了。']);
    okC({ ...component(), extra: '不认的字段不管' });
});

test('组件：用在哪、要哪些节点', () => {
    okC(component());
    // 别的设计器的部位也不行。
    noC(component({ slot: 'plinth' }), '「plinth」不是建筑设计器里的部位。');
    noC(component({ slot: '' }), '「（空）」不是建筑设计器里的部位。');
    noC(component({ slot: 'any' }), '「any」不是建筑设计器里的部位。');
    noC(component({ designer: 'vehicle' }), '设计器只能是种族（species）、建筑（building）、奇观（wonder）、节日（festival）、巨构（megastructure）、舰船（ship）之一。');
    noC(component({ id: 'Lantern 1' }), '编号只能是 1 到 40 位小写字母、数字与连字符，并以字母或数字起头。');
    assert.deepEqual(cProblems(component({}, { name: '' })), ['组件的名字：还没有写。']);
    noC(component({ requires: 'tech_masonry' }), '需要的节点要写成数组。');
    noC(component({ requires: [' nowhere '] }), '「 nowhere 」既不是树上的节点，也不是这一局的新枝（枝N）。');
    assert.deepEqual(cProblems(component({ summary: '{{user}}' })), ['组件的简介：不能带「{{ }}」这样的宏。']);
});

test('舰装：槽是它所属的系统，要有负载、散热与原创设定', () => {
    const gear = checkComponent({ format: COMPONENT_FORMAT, schema: 1, meta: { name: '试制的光帆', author: '某作者' }, component: { ...sailBody } }, ctx);
    assert.deepEqual(gear.problems, []);
    assert.deepEqual(gear.component, { id: 'sail-1', name: '试制的光帆', summary: '', designer: 'ship', slot: 'device', requires: [],
        equipment: { category: 'device', load: 5, heat: 3, capacity: 0, effect: '借着恒星光压滑行。' }, designerName: '舰船', slotName: '设备' });
    const boat = extra => cProblems({ format: COMPONENT_FORMAT, schema: 1, meta: { name: '试制的光帆', author: '某作者' }, component: { ...sailBody, ...extra } });
    assert.deepEqual(boat({ slot: 'deco' }), ['组件：舰装的类别只能是power、weapon、armor、shield、device。']);
    assert.deepEqual(boat({ equipment: { load: -1, heat: 1.5, capacity: 0 } }), ['组件：负载要是 0 到 9999 的整数。', '组件：散热要是 0 到 9999 的整数。']);
    assert.deepEqual(boat({ id: 'custom-1', name: '/光帆/i' }), ['组件的名字：不能写成斜杠围起来的样子。']);
});

test('设计：五件设计器各一件合格的过', () => {
    for (const pkg of [design(), species(), wonder(), festival(), mega(), ship()]) okD(pkg);
    // 自拟题目的奇观：题目留空，名字就是它的名字，门槛要自己写明。
    okD(wonder({ subject: '', unlock: 'tech_masonry' }, { name: '海边的巨钟' }));
    okD(design({ colors: {}, text: { craft: '竹木为骨。', rule: '' } }, { summary: '' }));
    const checked = checkDesign(design(), ctx);
    assert.deepEqual(checked.design, {
        designer: 'building', slots: { ...BASE_SLOTS }, colors: { wall: ['土黄', '米色'] }, text: { craft: '竹木为骨，茅草盖顶。' }, customs: [],
    });
    assert.deepEqual(checked.meta, { name: '干栏飞檐', summary: '一句话简介。', description: '', author: '某作者', contract: '' });
    // 奇观：整体说明与加成都在；形制上的几处一处不挑也行。
    assert.deepEqual(checkDesign(wonder({ slots: {}, effects: [{ term: '文化', size: '大' }] }), ctx).design, {
        designer: 'wonder', subject: '金字塔', effects: [{ term: '文化', size: '大' }], customs: [],
    });
});

test('设计：不是这个格式的不收', () => {
    assert.deepEqual(dProblems({}), ['这不是一件工坊设计：缺少格式标记。']);
    assert.deepEqual(dProblems({ ...design(), schema: 2 }), ['设计的格式版本是 2，这一版只认 1。']);
    assert.deepEqual(dProblems({ ...design(), design: '干栏飞檐' }), ['设计包里没有设计。']);
    assert.deepEqual(checkDesign(design(), { ships: ctx.ships }).problems, ['还没有设计器定义，核对不了。']);
    assert.deepEqual(dProblems(design({}, { name: '' })), ['名字：还没有写。']);
    assert.deepEqual(dProblems(design({}, { name: 'x'.repeat(25) })), [`名字：至多 ${LIMITS.name} 个字，现在 25 个。`]);
    assert.deepEqual(dProblems(design({}, { author: '' })), ['作者名：还没有写。']);
    noD(design({}, { contract: 'abc' }), '制作时对照的目录版本写得不对。', '设计');
    assert.deepEqual(dProblems(design({}, { summary: '<b>好</b>' })), ['简介：不能带「<」这样的标签。']);
    assert.deepEqual(dProblems(design({}, { description: ['第一段。', '第二段。'].join(String.fromCharCode(10)) + 'x'.repeat(LIMITS.description) })),
        [`说明：合计至多 ${LIMITS.description} 个字，现在 ${LIMITS.description + 8} 个。`]);
    noD(ship({}, { name: '/海风/i' }), '舰级名称不能写成斜杠围起来的样子。', '「/海风/i」');
});

test('设计：题目', () => {
    noD(wonder({ subject: '粮仓' }), '「粮仓」不是奇观设计器的题目；自拟的题目这一栏留空。', '「金字塔」');
    // 已知奇观里不作题目的工程。
    noD(wonder({ subject: '转换为燃煤' }), '「转换为燃煤」不是奇观设计器的题目；自拟的题目这一栏留空。', '「金字塔」');
    noD(design({ subject: '金字塔' }), '建筑设计器没有题目，这一栏要留空。');
    okD(mega({ subject: '星门' }));
    noD(mega({ subject: '星门（旧）' }), '「星门（旧）」不是巨构设计器的题目；自拟的题目这一栏留空。', '「戴森球」');
    noD(design({ unlock: 'nowhere' }), '「nowhere」既不是树上的节点，也不是这一局的新枝（枝N）。');
    okD(design({ unlock: '枝7' }));
    noD(design({ unlock: 5 }), '解锁它的节点要写成编号。');
});

test('设计：各部位选的样式', () => {
    // 值是空的（undefined）当作没选。
    okD(design({ slots: { ...BASE_SLOTS, court: 'court_yard', deco: 'deco_lantern' } }));
    okD(design({ slots: { ...BASE_SLOTS, court: undefined } }));
    noD(design({ slots: { ...BASE_SLOTS, body: 'body_timber' } }), '建筑设计器里没有「body」这个部位。');
    noD(design({ slots: { ...BASE_SLOTS, deco: 'roof_gable' } }), '「roof_gable」不是「装饰」里能选的样式。');
    noD(design({ slots: { ...BASE_SLOTS, deco: 7 } }), '「装饰」选的样式要写成编号。');
    // 必选的部位缺几个就报几个：基座、构架、屋顶必选；门廊与选址可选。
    assert.deepEqual(dProblems(design({ slots: { base: 'base_earth' } })), ['「干栏飞檐」：「构架」还没有选。', '「干栏飞檐」：「屋顶」还没有选。']);
    okD(design({ slots: { base: 'base_earth', frame: 'frame_timber', roof: 'roof_gable' } }));
    // 可选的部位不选不报；选了 default 回到默认的样子。
    okD(design({ slots: { base: 'base_earth', frame: 'default', roof: 'roof_gable', porch: 'porch_door', scene: 'scene_plain' } }));
    // 种族：写着任选的父样式不直接选，选的是它的子样式。
    okD(species({ slots: { ear: 'ear_cat' } }));
    noD(species({ slots: { ear: 'ear_beast' } }), '「ear_beast」不是「耳」里能选的样式。', '「苔原的狐耳」');
    okD(species({ slots: {} }));
});

test('设计：用到的组件', () => {
    okD(design({ slots: { ...BASE_SLOTS, deco: 'lantern-1' }, customs: [namedLantern] }));
    noD(design({ slots: { ...BASE_SLOTS, deco: 'lantern-1' } }), '「lantern-1」不是「装饰」里能选的样式。');
    // 用错了部位的那一处不算选：必选的部位接着报「还没有选」。
    assert.deepEqual(dProblems(design({ slots: { ...BASE_SLOTS, roof: 'lantern-1' }, customs: [namedLantern] })),
        ['「干栏飞檐」：组件「走马灯」不能用在「屋顶」上：它是用在别的部位上的。', '「干栏飞檐」：「屋顶」还没有选。']);
    noD(design({ customs: '走马灯' }), '用到的组件要写成数组。');
    noD(design({ customs: [sail] }), '这里带的组件不能是舰装。', '第 1 件用到的组件');
    noD(design({ customs: [namedLantern, namedLantern] }), '编号与前面的一件重复。', '第 2 件用到的组件');
    noD(design({ customs: [namedLantern, { ...namedLantern, id: 'lantern-2', slot: 'nowhere' }] }), '「nowhere」不是建筑设计器里的部位。', '第 2 件用到的组件');
    // 换掉了自建设备的那一行也对不上：两处都报。
    assert.deepEqual(dProblems(ship({ customs: [namedLantern] })), ['第 1 件用到的组件：舰船设计里带的组件只能是舰装。', '第 2 行舰装：用到的组件里没有「sail-1」这一件。']);
});

test('设计：颜色', () => {
    okD(design({ colors: { wall: '土黄' } }));
    assert.deepEqual(checkDesign(design({ colors: { wall: '土黄', roof: ['黛黑', '黛黑'] } }), ctx).design.colors, { wall: ['土黄'], roof: ['黛黑'] });
    noD(design({ colors: { sky: '天青' } }), '建筑设计器里没有「sky」这条颜色通道。');
    noD(design({ colors: { wall: ['天青'] } }), '「墙身」的颜色表里没有「天青」。');
    noD(design({ colors: { wall: ['土黄', '米色', '赭石', '青灰'] } }), '「墙身」至多选 3 个颜色。');
    noD(design({ colors: { wall: [''] } }), '「墙身」的颜色「」要是不超过 8 个字的颜色名。');
    noD(design({ colors: { wall: ['一二三四五六七八九'] } }), '「墙身」的颜色「一二三四五六七八九」要是不超过 8 个字的颜色名。');
    // 种族的颜色名取自各起源环境的色域：哪一局的起源环境都核对得过，换不换色域是界面上的事。
    okD(species({ colors: { fur: ['蜜色'] } }));
    noD(species({ colors: { fur: ['天青'] } }), '「毛色」的颜色表里没有「天青」。', '「苔原的狐耳」');
});

test('设计：文字栏', () => {
    // 取材与做法是建筑设计必写的一栏；规矩与禁忌空着不报。
    okD(design({ text: { craft: '竹木为骨。', rule: '' } }));
    assert.deepEqual(dProblems(design({ text: {} })), ['「干栏飞檐」的取材与做法：还没有写。']);
    noD(design({ text: { date: '正月', craft: '竹木为骨。' } }), '建筑设计器里没有「date」这一栏文字。');
    assert.deepEqual(dProblems(design({ text: { craft: 'x'.repeat(121) } })), ['「干栏飞檐」的取材与做法：至多 120 个字，现在 121 个。']);
    // 节日的习俗必写；时日与来历可省。
    okD(festival({ text: { date: '冬至前后', origin: '', rites: '围着火吃一顿。' } }));
    assert.deepEqual(dProblems(festival({ text: { date: '冬至前后', origin: '', rites: '' } })), ['「长冬节」的习俗：还没有写。']);
    assert.deepEqual(dProblems(festival({ text: { date: 'x'.repeat(25), rites: '围着火吃一顿。' } })), ['时日：至多 24 个字，现在 25 个。']);
});

test('加成：奇观与巨构的整体说明必写，加成取自词表、一项一个词条、幅度三档、合计有上限、一定要有门槛', () => {
    // 整体说明是重点：空着不行，写了就留下。
    assert.deepEqual(dProblems(wonder({}, { description: '' })), ['「金字塔」的整体说明：还没有写。']);
    assert.deepEqual(dProblems(wonder({}, { description: '   ' })), ['「金字塔」的整体说明：还没有写。']);
    assert.equal(checkDesign(wonder(), ctx).meta.description, WONDER_TEXT);
    // 其余设计器的整体说明可省。
    okD(design({}, { description: '' }));
    okD(species({}, { description: '' }));
    okD(mega());
    assert.deepEqual(dProblems(mega({}, { description: '' })), ['「戴森球」的整体说明：还没有写。']);

    // 加成：至少一项，写成数组，每项是一个对象。
    assert.deepEqual(dProblems(wonder({ effects: [] })), ['「金字塔」：还没有写加成：至少一项。']);
    noD(wonder({ effects: {} }), '加成要写成数组：一项一项，每项写着词条与幅度。', '「金字塔」');
    assert.deepEqual(dProblems(wonder({ effects: ['文化'] })), ['第 1 项加成：要写成 { term 词条, size 幅度 }。']);
    // 词条要在词表里：点数型的词条（稳定）与别的词都不行；星海的词条在奇观里也能选（一局走到星海它才起作用，那是编入时的事）。
    noD(wonder({ effects: [{ term: '稳定', size: '小' }] }), '「稳定」不在加成的词表里：科研、生产力、文化、信仰、经济指数、食物、人口增长、能量、矿物、合金、研究、凝聚力。', '第 1 项加成');
    noD(wonder({ effects: [{ term: '文化值', size: '小' }] }), '「文化值」不在加成的词表里：科研、生产力、文化、信仰、经济指数、食物、人口增长、能量、矿物、合金、研究、凝聚力。', '第 1 项加成');
    noD(wonder({ effects: [{ size: '小' }] }), '「（空）」不在加成的词表里：科研、生产力、文化、信仰、经济指数、食物、人口增长、能量、矿物、合金、研究、凝聚力。', '第 1 项加成');
    noD(wonder({ effects: [{ term: '文化', size: '特大' }] }), '幅度只能是小、中、大。', '第 1 项加成');
    noD(wonder({ effects: [{ term: '文化', size: '小' }, { term: ' 文化 ', size: '大' }] }), '「文化」重复了。', '第 2 项加成');
    // 项数有上限：奇观至多 3 项，巨构至多 4 项。
    noD(wonder({ effects: [{ term: '文化', size: '小' }, { term: '生产力', size: '小' }, { term: '科研', size: '小' }, { term: '食物', size: '小' }] }), '加成至多 3 项。', '「金字塔」');
    noD(mega({ effects: [{ term: '能量', size: '小' }, { term: '研究', size: '小' }, { term: '矿物', size: '小' }, { term: '合金', size: '小' }, { term: '凝聚力', size: '小' }] }), '加成至多 4 项。', '「戴森球」');
    // 合计有上限：小 1、中 2、大 4；奇观至多 4，巨构至多 8。
    noD(wonder({ effects: [{ term: '文化', size: '大' }, { term: '生产力', size: '小' }] }), '加成的合计超了：小计 1、中计 2、大计 4，合计至多 4，现在 5。', '「金字塔」');
    okD(wonder({ effects: [{ term: '文化', size: '大' }] }));
    okD(wonder({ effects: [{ term: '文化', size: '中' }, { term: '生产力', size: '中' }] }));
    okD(wonder({ effects: [{ term: '文化', size: '中' }, { term: '生产力', size: '小' }, { term: '人口增长', size: '小' }] }));
    noD(mega({ effects: [{ term: '能量', size: '大' }, { term: '研究', size: '中' }, { term: '矿物', size: '中' }, { term: '合金', size: '小' }] }),
        '加成的合计超了：小计 1、中计 2、大计 4，合计至多 8，现在 9。', '「戴森球」');
    okD(mega({ effects: [{ term: '能量', size: '大' }, { term: '研究', size: '大' }] }));
    // 门槛：已知题目的解锁节点就是门槛；自拟的要写明 unlock。
    assert.deepEqual(dProblems(wonder({ subject: '' }, { name: '海边的巨钟' })), ['「海边的巨钟」：带加成的设计要写明 unlock（解锁它的节点），或者选一个已知题目。']);
    assert.deepEqual(dProblems(wonder({ subject: '', unlock: 'nowhere' }, { name: '海边的巨钟' })),
        ['「海边的巨钟」：「nowhere」既不是树上的节点，也不是这一局的新枝（枝N）。', '「海边的巨钟」：带加成的设计要写明 unlock（解锁它的节点），或者选一个已知题目。']);
    // 不带加成的设计器：写了加成也不认，不存。
    assert.equal('effects' in checkDesign(design({ effects: [{ term: '文化', size: '大' }] }), ctx).design, false);

    // 折成的百分比：最小一档的 1、2、4 倍。
    assert.deepEqual(effectsOf(checkDesign(wonder(), ctx)), [{ term: '文化', size: '中', value: 10 }, { term: '生产力', size: '小', value: 5 }]);
    assert.deepEqual(effectsOf(checkDesign(mega(), ctx)), [{ term: '能量', size: '大', value: 20 }, { term: '研究', size: '中', value: 10 }]);
    assert.deepEqual(effectsOf(checkDesign(design(), ctx)), []);
    assert.deepEqual(effectsOf(checkDesign(ship(), ctx)), []);
});

test('舰船：舰体、舰装行与自建设备', () => {
    okD(ship());
    noD(ship({ hull: ' canoe ' }), '「 canoe 」不是已有的舰体。', '「海风级」');
    noD(ship({ hull: '' }), '「（空）」不是已有的舰体。', '「海风级」');
    assert.deepEqual(dProblems(ship({ parts: 'x' })), ['「海风级」：舰装要写成数组。']);
    assert.deepEqual(dProblems(ship({ parts: [{ id: equipment[0], size: 'XL', quantity: 1 }] })), ['第 1 行舰装：「' + equipment[0] + '」没有 XL 这一档规格。']);
    assert.deepEqual(dProblems(ship({ parts: [{ id: 'nowhere', size: 'S', quantity: 1 }] })), ['第 1 行舰装：「nowhere」不是已有的舰装。']);
    assert.deepEqual(dProblems(ship({ parts: [{ id: equipment[0], size: 'S', quantity: 0 }] })), ['第 1 行舰装：数量要是 1 到 9999 的整数。']);
    assert.deepEqual(dProblems(ship({ parts: [{ customEquipment: 'nowhere', quantity: 1 }] })), ['第 1 行舰装：用到的组件里没有「nowhere」这一件。']);
    assert.deepEqual(dProblems(ship({ parts: [{ customEquipment: 'sail-1', size: 'S', quantity: 1 }] })), ['第 1 行舰装：自建设备没有规格。']);
});

test('种族：样貌写成变量树的叫法，没选的部位不动，附加特征并到附着的部位上', () => {
    const look = lookOf(checkDesign(species(), ctx));
    assert.deepEqual(look, {
        耳: '狐耳', 体格: '匀称', 手: '蹼指',
        色域: '毛色雪白、银灰；发色银灰；瞳色冰蓝；肤色苍白', 声香: '取暖的毛里有松脂的气味。',
    });
    // 限定起源环境的样式与别的部位：只写选了的。
    assert.deepEqual(lookOf(checkDesign(species({ slots: { skin: 'skin_scale_hard', neck_gill: 'neck_gill', head_plumage: 'head_plumage', hand: 'hand_claw' }, colors: {}, text: {} }), ctx)),
        { 肤纹: '硬鳞、颈侧有鳃裂', 耳: '耳后或发间有彩色的羽毛', 手: '爪形的指甲' });
    // 开关再关掉：写 default，这一格就是空的，不写。
    assert.deepEqual(lookOf(checkDesign(species({ slots: { hand_web: 'default' }, colors: {}, text: {} }), ctx)), {});
    // 每一格至多 60 个字。
    assert.ok(Object.values(lookOf(checkDesign(species({ slots: { hand: 'hand_claw', hand_web: 'hand_web' } }), ctx))).every(value => value.length <= LOOK_LIMIT));
    assert.equal(LOOK_LIMIT, 60);
    // 不是种族设计没有样貌。
    assert.deepEqual(lookOf(checkDesign(design(), ctx)), {});
});

test('门槛：题目、样式与自建的部件各要的节点，缺哪一项列出来', () => {
    const checked = checkDesign(design({ slots: { ...BASE_SLOTS, deco: 'lantern-1', base: 'base_stone' }, customs: [namedLantern] }), ctx);
    const needs = needsOf(checked, ctx);
    // 次序：写明由它解锁的、自建的部件要的，然后才是各部位选的样式要的。
    assert.deepEqual(needs.all.map(item => [item.ref, item.why, item.name]), [['tech_masonry', '自建的「走马灯」', '砌砖'], ['tech_construction', '「条石台」', '建造']]);
    assert.deepEqual(needs.any, []);
    assert.deepEqual(needs.origins, []);
    assert.deepEqual(unmetOf(needs, new Set()), ['自建的「走马灯」要「砌砖」', '「条石台」要「建造」']);
    assert.deepEqual(unmetOf(needs, new Set(['tech_construction', 'tech_masonry'])), []);
    // 新枝也算掌握。
    const sprout = checkDesign(design({ customs: [{ ...namedLantern, requires: ['枝4'] }], slots: { ...BASE_SLOTS, deco: 'lantern-1' } }), ctx);
    assert.deepEqual(unmetOf(needsOf(sprout, ctx), new Set(['枝4'])), []);
    assert.deepEqual(unmetOf(needsOf(sprout, ctx), new Set()), ['自建的「走马灯」要「枝4」']);
    // 写明由它解锁的节点。
    assert.deepEqual(needsOf(checkDesign(design({ unlock: 'tech_masonry' }), ctx), ctx).all, [{ ref: 'tech_masonry', why: '设计写明由它解锁', name: '砌砖' }]);
    // 用了但没选进部位的组件不算。
    assert.deepEqual(needsOf(checkDesign(design({ customs: [namedLantern] }), ctx), ctx).all, []);
    // 舰船：自建设备要的节点。
    const boat = needsOf(checkDesign(ship({ customs: [{ ...sail, requires: ['tech_composites'] }] }), ctx), ctx);
    assert.deepEqual(unmetOf(boat, new Set()), ['自建的「试制的光帆」要「复合材料」']);
});

test('门槛：已知题目的解锁节点，组内任选其一', () => {
    const needs = needsOf(checkDesign(wonder({ unlock: '' }), ctx), ctx);
    const group = needs.any[0];
    assert.equal(group.why, '题目「金字塔」');
    assert.deepEqual(group.refs, ['tech_masonry']);
    assert.deepEqual(unmetOf(needs, new Set()), ['「石砌巨殿」要「砌砖」', '题目「金字塔」要「砌砖」']);
    assert.deepEqual(unmetOf(needs, new Set(['tech_masonry'])), []);
    // 自拟的题目没有这一组：门槛是自己写明的那个节点。
    const own = needsOf(checkDesign(wonder({ subject: '', unlock: 'tech_masonry' }, { name: '海边的巨钟' }), ctx), ctx);
    assert.deepEqual(own.any, []);
    assert.deepEqual(own.all.map(item => item.ref), ['tech_masonry']);
    // 题目要的节点与样式要的节点是两回事：样式照列。
    const both = needsOf(checkDesign(wonder({ slots: { plinth: 'plinth_steps', form: 'form_stone', portal: 'portal_door' } }), ctx), ctx);
    assert.deepEqual(unmetOf(both, new Set(['tech_masonry'])), ['「大台阶」要「工程」']);
});

test('种族：限定起源环境的样式记在门槛里，别的起源环境下才报', () => {
    const needs = needsOf(checkDesign(species({ slots: { skin: 'skin_scale_hard' } }), ctx), ctx);
    assert.deepEqual(needs.origins.map(item => [item.style, item.environments, item.names]), [['硬鳞', ['reef', 'isles', 'desert', 'caves', 'marsh', 'volcano'], ['暖海礁域', '海岛群礁', '荒漠', '地底洞窟', '湿地雾泽', '火山地热']]]);
    assert.deepEqual(unmetOf(needs, new Set(['bio_skin_3']), 'tundra'), ['「硬鳞」只在暖海礁域、海岛群礁、荒漠、地底洞窟、湿地雾泽、火山地热才有']);
    assert.deepEqual(unmetOf(needs, new Set(['bio_skin_3']), '苔原'), ['「硬鳞」只在暖海礁域、海岛群礁、荒漠、地底洞窟、湿地雾泽、火山地热才有']);
    assert.deepEqual(unmetOf(needs, new Set(['bio_skin_3']), 'reef'), []);
    // 起源环境写名字也认（界面上这一局记的是编号，读进来的旧局可能写着名字）。
    assert.deepEqual(unmetOf(needs, new Set(['bio_skin_3']), '暖海礁域'), []);
    // 没有起源环境（这一局还没定）就不拿它卡人。
    assert.deepEqual(unmetOf(needs, new Set(['bio_skin_3']), ''), []);
});

test('列表：逐个部位、逐条颜色、逐栏文字列成几行', () => {
    assert.deepEqual(linesOf(checkDesign(design({ slots: { ...BASE_SLOTS, deco: 'lantern-1' }, customs: [namedLantern] }), ctx)), [
        { name: '基座', value: '素土台基' }, { name: '构架', value: '榫卯木构' }, { name: '屋顶', value: '坡顶' }, { name: '门廊', value: '门洞' },
        { name: '装饰', value: '走马灯' }, { name: '选址与环境', value: '平野' },
        { name: '墙身', value: '土黄、米色' }, { name: '取材与做法', value: '竹木为骨，茅草盖顶。' },
    ]);
    // 没选的可选部位不列；选 default 的写默认的样子；开关关着不列。
    assert.deepEqual(linesOf(checkDesign(species(), ctx)), [
        { name: '耳', value: '狐耳' }, { name: '体格', value: '匀称' }, { name: '蹼指', value: '蹼指' },
        { name: '毛色', value: '雪白、银灰' }, { name: '发色', value: '银灰' }, { name: '瞳色', value: '冰蓝' }, { name: '肤色', value: '苍白' },
        { name: '声香', value: '取暖的毛里有松脂的气味。' },
    ]);
    assert.deepEqual(linesOf(checkDesign(species({ slots: { hand_web: 'default' }, colors: {}, text: {} }), ctx)), []);
    assert.deepEqual(linesOf(checkDesign(ship(), ctx)), []);
});

test('存档：核对过的组件与设计存下来的样子，再核对一遍没有毛病、结果不变', () => {
    const stored = packageOfComponent(checkComponent(component(), ctx));
    assert.deepEqual(stored, {
        format: COMPONENT_FORMAT, schema: 1,
        meta: { name: '走马灯', summary: '一句话简介。', author: '某作者' },
        component: { id: 'lantern-1', designer: 'building', slot: 'deco', requires: ['tech_masonry'] },
    });
    const again = checkComponent(stored, ctx);
    assert.deepEqual(again.problems, []);
    assert.deepEqual(packageOfComponent(again), stored);
    // 舰装带着它的数值（名字与作者写在 meta 里）。
    const gear = packageOfComponent(checkComponent({ ...component(), meta: { name: '试制的光帆', summary: '', author: '某作者' }, component: sailBody }, ctx));
    assert.deepEqual(gear.component, { id: 'sail-1', designer: 'ship', slot: 'device', requires: [], equipment: { category: 'device', load: 5, heat: 3, capacity: 0, effect: '借着恒星光压滑行。' } });
    assert.deepEqual(packageOfComponent(checkComponent(gear, ctx)), gear);
    // 交上来的原件里多出来的东西不存。
    assert.equal(JSON.stringify(packageOfComponent(checkComponent(component({ junk: 'x', strokes: [] }), ctx))).includes('junk'), false);
    // 核对下来有毛病的不打包：存进库、传上工坊都只认合格的（界面拿这个当判据）。
    assert.equal(packageOfComponent(checkComponent({ ...component(), meta: { name: '试制的光帆' }, component: sailBody }, ctx)), null);
    assert.equal(packageOfComponent(checkComponent(component({}, { name: '' }), ctx)), null);

    // 设计：用到的组件整份带上，名字写在组件自己身上；没写的栏（题目、解锁的节点）不带。
    const kept = packageOfDesign(checkDesign(design({ slots: { ...BASE_SLOTS, deco: 'lantern-1' }, customs: [namedLantern] }), ctx));
    assert.deepEqual(kept, {
        format: DESIGN_FORMAT, schema: 1,
        meta: { name: '干栏飞檐', summary: '一句话简介。', author: '某作者' },
        design: {
            designer: 'building', slots: { ...BASE_SLOTS, deco: 'lantern-1' }, colors: { wall: ['土黄', '米色'] }, text: { craft: '竹木为骨，茅草盖顶。' },
            parts: [], customs: [{ id: 'lantern-1', designer: 'building', slot: 'deco', requires: ['tech_masonry'], name: '走马灯', summary: '转着的灯。' }],
        },
    });
    const more = checkDesign(kept, ctx);
    assert.deepEqual(more.problems, []);
    assert.deepEqual(packageOfDesign(more), kept);
    // 奇观：题目、整体说明与加成都带着；自拟的不带题目。
    const pyramid = packageOfDesign(checkDesign(wonder(), ctx));
    assert.deepEqual([pyramid.design.subject, pyramid.design.effects, pyramid.meta.description], ['金字塔', [{ term: '文化', size: '中' }, { term: '生产力', size: '小' }], WONDER_TEXT]);
    assert.equal('subject' in packageOfDesign(checkDesign(wonder({ subject: '', unlock: 'tech_masonry' }, { name: '海边的巨钟' }), ctx)).design, false);
    // 舰船：舰体与舰装行，自建设备整份带上；空着的栏不带。
    const boat = packageOfDesign(checkDesign(ship(), ctx));
    assert.deepEqual(Object.keys(boat.design), ['designer', 'hull', 'parts', 'customs']);
    assert.deepEqual(boat.design.customs, [{ ...gear.component, name: '试制的光帆' }]);
    assert.deepEqual(packageOfDesign(checkDesign(boat, ctx)), boat);
    // 写了长说明与制作时对照的目录版本：都留下。
    const noted = packageOfDesign(checkDesign(design({}, { description: '第一段。\n第二段。', contract: catalog.build }), ctx));
    assert.deepEqual(noted.meta, { name: '干栏飞檐', summary: '一句话简介。', description: '第一段。\n第二段。', author: '某作者', contract: catalog.build });
    assert.deepEqual(packageOfDesign(checkDesign(noted, ctx)), noted);
    // 没核对过的、不合格的不给存。
    assert.equal(packageOfComponent({ problems: [] }), null);
    assert.equal(packageOfDesign({ design: null }), null);
    assert.equal(packageOfDesign(checkDesign(wonder({ subject: '', unlock: '' }, { name: '海边的巨钟' }), ctx)), null);
});

test('封面：只认 PNG、WebP、JPEG 的图片本身，读得出尺寸；过大与认不出的拦下', () => {
    const size = { width: 4, height: 3 };
    // 四种起头的真图片都认得出（WebP 有三种：有损、无损、带透明通道的扩展）。
    assert.deepEqual(readImage(readDataUrl(PNG)), { type: 'image/png', ...size });
    assert.deepEqual(readImage(readDataUrl(JPEG)), { type: 'image/jpeg', ...size });
    for (const sample of [WEBP_LOSSY, WEBP_LOSSLESS, WEBP_ALPHA]) assert.deepEqual(readImage(readDataUrl(sample)), { type: 'image/webp', ...size }, sample.slice(0, 40));
    // 尺寸只看文件头：宽改成了 5000 的图不必解码就知道太大。
    assert.deepEqual(readImage(readDataUrl(PNG_WIDE)), { type: 'image/png', width: 5000, height: 3 });
    // 不是图片本身的东西都不认：一个地址、不是 base64 的、截断的、坏掉的。GIF 与 SVG 拆得出字节，但不是认得的图。
    for (const bad of ['https://example.com/a.png', 'data:image/png;base64,!!!!', '', PNG.slice(0, 60), 42, null, { cover: PNG }]) {
        assert.equal(readDataUrl(bad), null, String(bad).slice(0, 48));
    }
    for (const bad of [GIF, 'data:image/svg+xml;base64,PHN2Zy8+']) assert.equal(readImage(readDataUrl(bad)), null, bad.slice(0, 40));
    assert.equal(readImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
    assert.equal(readImage(Uint8Array.from(atob(JPEG.split(',')[1]).slice(0, 40), char => char.charCodeAt(0))), null);
    assert.equal(readImage(null), null);

    const fine = checkCover({ cover: JPEG, thumb: PNG });
    assert.deepEqual(fine.problems, []);
    assert.deepEqual([fine.cover.type, fine.cover.width, fine.cover.bytes.length, fine.thumb.type, fine.thumb.height], ['image/jpeg', 4, 633, 'image/png', 3]);
    assert.deepEqual(fine.thumb.bytes, readDataUrl(PNG));
    // 头上标的是什么不算，看的是图片本身：标成 PNG 的 JPEG 认成 JPEG。
    assert.equal(checkCover({ cover: 'data:image/png;base64,' + JPEG.split(',')[1], thumb: PNG }).cover.type, 'image/jpeg');
    // 两张都要有，都要是认得的图。
    assert.deepEqual(checkCover({}).problems, ['封面：封面要写成 data:image/…;base64,… 的图片（PNG、WebP、JPEG）。', '封面：缩略图要写成 data:image/…;base64,… 的图片（PNG、WebP、JPEG）。']);
    assert.deepEqual(checkCover({ cover: GIF, thumb: GIF }).problems, ['封面：封面只认 PNG、WebP、JPEG。', '封面：缩略图只认 PNG、WebP、JPEG。']);
    assert.deepEqual(checkCover('x').problems, ['封面：要写成 { cover, thumb }，两张图的 data URL。']);
    assert.deepEqual(checkCover(null, '「试用」的封面').problems, ['「试用」的封面：要写成 { cover, thumb }，两张图的 data URL。']);
    // 过大的拦下：尺寸看文件头，大小看字节数。封面至多 200 KB、边长至多 4096；缩略图至多 64 KB、边长至多 1280。
    assert.deepEqual(checkCover({ cover: PNG_WIDE, thumb: PNG }).problems, ['封面：封面的边长至多 4096 像素，现在是 5000×3。']);
    const padded = (sample, total) => {
        const bytes = readDataUrl(sample);
        return 'data:image/png;base64,' + Buffer.concat([bytes, Buffer.alloc(total - bytes.length, 1)]).toString('base64');
    };
    assert.deepEqual(checkCover({ cover: padded(PNG, 200004), thumb: padded(PNG, 64001) }).problems, ['封面：封面至多 200 KB，现在 201 KB。', '封面：缩略图至多 64 KB，现在 65 KB。']);
    assert.deepEqual(checkCover({ cover: padded(PNG, 200000), thumb: padded(PNG, 64000) }).problems, []);
});
