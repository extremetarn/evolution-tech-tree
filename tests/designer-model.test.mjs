// 设计器模型的单元测试：node --test tests/*.test.mjs
//
// 草稿与存下来的包之间怎么换算、一处点位眼下选的是什么、选得上与选不上各带着什么缘由、加成的折算与合计、
// 设计里带的组件与自建部件库之间怎么换算。语境取插件自带的真实设计器定义（与界面读的是同一份），
// 这里不碰界面、不碰存盘：图面的量测与真指针走查在试跑台的走查里。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DESIGN_FORMAT, DESIGN_SCHEMA, checkDesign, packageOfDesign } from '../design.mjs';
import { EMPHASIS, blankDraft, bodyOf, carriedOf, draftOf, effectValue, effectsTotal, optionsFor, picked, sideOf, subjectOf } from '../designer-model.mjs';

const data = readFileSync(new URL('../data/designers.json', import.meta.url), 'utf8');
const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
const all = JSON.parse(data).designers;
const designer = id => all.find(item => item.id === id);
const slotOf = (one, slot) => one.slots.find(item => item.id === slot);

test('各件的重点：种族以点位为主，建筑是形制，节日是文字，奇观与巨构是整体说明与加成', () => {
    assert.deepEqual(EMPHASIS, { species: 'points', building: 'style', festival: 'text', wonder: 'whole', megastructure: 'whole' });
    for (const id of Object.keys(EMPHASIS)) assert.ok(designer(id), `${id} 在设计器定义里`);
    // 源表里说清底板在哪、点位与字摆哪边的那些键，与这件的重点对得上。
    for (const one of all.filter(item => item.id !== 'ship')) {
        assert.equal(Boolean(one.blueprint), true, one.id);
        assert.deepEqual(Object.keys(one.blueprint.points).sort(), one.slots.map(slot => slot.id).sort(), one.id);
    }
});

test('点位旁边那行字摆哪一边：靠上的摆上方，中轴到右侧的摆右边，左侧与最右边的摆左边', () => {
    assert.equal(sideOf(50, 14), 'top');
    assert.equal(sideOf(12, 4), 'top');
    assert.equal(sideOf(90, 10), 'top');
    assert.equal(sideOf(50, 14.1), 'right');
    assert.equal(sideOf(80, 60), 'right');
    assert.equal(sideOf(49.9, 60), 'left');
    assert.equal(sideOf(81, 60), 'left');
    assert.equal(sideOf(15, 90), 'left');
    // 源表里逐个写明的四边之一：sideOf 只是没写明时的兜底。
    for (const one of all.filter(item => item.blueprint)) {
        for (const [slot, side] of Object.entries(one.blueprint.sides)) assert.ok(['left', 'right', 'top', 'bottom'].includes(side), `${one.id}.${slot}`);
    }
});

test('新建一件的草稿：设计器定下的几栏都空着，格式与版本就是设计包的那一套', () => {
    for (const id of ['species', 'building', 'wonder', 'festival', 'megastructure']) {
        const draft = blankDraft(designer(id), { author: '某作者', build: catalog.build });
        assert.equal(draft.format, DESIGN_FORMAT);
        assert.equal(draft.schema, DESIGN_SCHEMA);
        assert.deepEqual(draft.meta, { name: '', summary: '', description: '', author: '某作者', contract: catalog.build });
        assert.deepEqual(draft.design, { designer: id, slots: {}, colors: {}, text: {}, effects: [], customs: [] });
        // 还没写东西：核对报得出毛病，不是崩。
        assert.ok(checkDesign(draft, { designers: JSON.parse(data) }).problems.length > 0, id);
    }
    // 不带作者与目录版本时不写那两栏。
    assert.deepEqual(blankDraft(designer('building')).meta, { name: '', summary: '', description: '', author: '' });
});

test('从存下来的包读成草稿：改草稿不动原来那一件', () => {
    const stored = packageOfDesign(checkDesign({
        format: DESIGN_FORMAT, schema: 1,
        meta: { name: '干栏飞檐', summary: '一句话简介。', author: '某作者' },
        design: { designer: 'building', slots: { base: 'base_earth', frame: 'frame_timber', roof: 'roof_gable' }, colors: { wall: ['土黄'] }, text: { craft: '竹木为骨。' }, customs: [] },
    }, { designers: JSON.parse(data) }));
    const draft = draftOf(stored);
    assert.deepEqual(draft, stored);
    draft.design.slots.roof = 'roof_flat';
    draft.design.colors.wall.push('米色');
    draft.meta.name = '改过的';
    assert.equal(stored.design.slots.roof, 'roof_gable');
    assert.deepEqual(stored.design.colors.wall, ['土黄']);
    assert.equal(stored.meta.name, '干栏飞檐');
});

test('一处点位眼下选的是什么：没选、回到默认、定义里的样式、自建的部件', () => {
    const one = designer('building');
    const empty = blankDraft(one);
    assert.deepEqual(picked(one, empty, 'base'), { kind: 'none', slot: slotOf(one, 'base'), id: '', name: '', text: '', summary: '' });
    // 没有草稿、没有这个部位、值是空的或认不得的样式，都当没选。
    for (const bad of [null, undefined, {}]) assert.equal(picked(one, bad, 'base').kind, 'none');
    assert.equal(picked(one, empty, 'nowhere').kind, 'none');
    assert.equal(picked(one, empty, 'nowhere').slot, null);
    for (const value of ['', null, undefined, 'not-a-style']) assert.equal(picked(one, { design: { slots: { base: value }, customs: [] } }, 'base').kind, 'none', String(value));

    // 回到默认的样子：没有默认的部位就是「没有」；开关再关掉，写进样貌的那一格是空的。
    const back = picked(one, { design: { slots: { base: 'default' }, customs: [] } }, 'base');
    assert.deepEqual([back.kind, back.id, back.name, back.text], ['default', 'default', '', '']);
    const species = designer('species');
    const ear = picked(species, { design: { slots: { ear: 'default' }, customs: [] } }, 'ear');
    assert.deepEqual([ear.kind, ear.name, ear.text], ['default', '人耳', '人耳']);
    const web = picked(species, { design: { slots: { hand_web: 'default' }, customs: [] } }, 'hand_web');
    assert.deepEqual([web.kind, web.name, web.text], ['default', '', '']);

    // 定义里的样式：名字与写进叙事的那个本名可以不同（肤与纹的「胎纹的部位与形状」写成「胎纹」）。
    const skin = picked(species, { design: { slots: { skin: 'skin_mark' }, customs: [] } }, 'skin');
    assert.deepEqual([skin.kind, skin.id, skin.name, skin.text], ['style', 'skin_mark', '胎纹的部位与形状', '胎纹']);
    assert.equal(skin.style.id, 'skin_mark');
    const stone = picked(one, { design: { slots: { base: 'base_stone' }, customs: [] } }, 'base');
    assert.deepEqual([stone.kind, stone.name, stone.text], ['style', '条石台', '条石台']);

    // 自建的部件：名字与简介在组件自己身上；同编号的样式也在时以自建的那一件为准。
    const custom = { id: 'lantern-1', designer: 'building', slot: 'deco', requires: [], name: '走马灯', summary: '转着的灯。' };
    const made = picked(one, { design: { slots: { deco: 'lantern-1' }, customs: [custom] } }, 'deco');
    assert.deepEqual([made.kind, made.id, made.name, made.text, made.summary], ['custom', 'lantern-1', '走马灯', '走马灯', '转着的灯。']);
    assert.equal(made.custom, custom);
    // 组件挂在别的部位上时，这一处不算选了它。
    assert.equal(picked(one, { design: { slots: { deco: 'lantern-1' }, customs: [] } }, 'deco').kind, 'none');
});

test('这一处现在选得上什么：没有这一局时什么都选得上；有了这一局按已掌握的节点分选得上与选不上', () => {
    const one = designer('building');
    const base = slotOf(one, 'base');
    const blind = optionsFor(one, base);
    assert.equal(blind.locked.length, 0);
    assert.equal(blind.open.length, base.styles.length);
    // 树还没长到时：素土台基与吊脚高架选得上，要砌砖与建造的选不上，各自带着差在哪儿。
    const early = optionsFor(one, base, { mastered: new Set(), nameOf: ref => ({ tech_masonry: '砌砖', tech_construction: '建造' })[ref] ?? ref });
    assert.deepEqual(early.open.map(row => row.id), ['base_earth', 'base_stilt']);
    const stone = early.locked.find(row => row.id === 'base_stone');
    assert.deepEqual([stone.kind, stone.name, stone.requires, stone.why], ['style', '条石台', ['tech_construction'], '要「建造」']);
    assert.equal(early.locked.find(row => row.id === 'base_rammed').why, '要「砌砖」');
    // 掌握之后挪到选得上的那一组；没写 nameOf 时缘由里写节点编号，不崩。
    const later = optionsFor(one, base, { mastered: new Set(['tech_construction']) });
    assert.ok(later.open.some(row => row.id === 'base_stone'));
    assert.equal(later.open.find(row => row.id === 'base_stone').why, '');
    assert.equal(optionsFor(one, base, { mastered: new Set() }).locked.find(row => row.id === 'base_stone').why, '要「tech_construction」');
    // 每一行都带着界面要画的那几样。
    for (const row of [...early.open, ...early.locked]) assert.deepEqual(Object.keys(row).sort(), ['id', 'kind', 'name', 'requires', 'summary', 'text', 'why'].sort());
});

test('这一处现在选得上什么：限定起源环境的样式，这一局不是那几个环境之一就选不上', () => {
    const species = designer('species');
    const skin = slotOf(species, 'skin');
    const mastered = new Set(['bio_skin_3']);
    // 苔原：硬鳞只在暖海礁域等六个环境才有；厚毛在苔原有。
    const tundra = optionsFor(species, skin, { mastered, origin: 'tundra' });
    assert.ok(tundra.open.some(row => row.id === 'skin_fur'));
    assert.equal(tundra.locked.find(row => row.id === 'skin_scale_hard').why, '只在暖海礁域、海岛群礁、荒漠、地底洞窟、湿地雾泽、火山地热才有');
    // 起源环境写编号或名字都认。
    for (const origin of ['reef', '暖海礁域']) {
        const rows = optionsFor(species, skin, { mastered, origin });
        assert.ok(rows.open.some(row => row.id === 'skin_scale_hard'), origin);
        assert.equal(rows.locked.find(row => row.id === 'skin_scale_hard'), undefined, origin);
    }
    // 这一局还没定起源环境时不拿它卡人；节点没掌握时照旧报节点。
    assert.ok(optionsFor(species, skin, { mastered, origin: '' }).open.some(row => row.id === 'skin_scale_hard'));
    assert.equal(optionsFor(species, skin, { mastered: new Set(), origin: 'tundra' }).locked.find(row => row.id === 'skin_scale_hard').why, '只在暖海礁域、海岛群礁、荒漠、地底洞窟、湿地雾泽、火山地热才有');
});

test('这一处现在选得上什么：自建部件库里用在这个部位上的那几件也列进来，带着库里的编号', () => {
    const one = designer('building');
    // 别的部位、别的设计器的不列进来。
    const library = [
        { id: 'c3d4e5f6a1b2', pkg: { meta: { name: '走马灯', summary: '转着的灯。' }, component: { id: 'lantern-1', designer: 'building', slot: 'deco', requires: ['tech_masonry'] } } },
        { id: 'd4e5f6a1b2c3', pkg: { meta: { name: '纸鸢' }, component: { id: 'kite-1', designer: 'building', slot: 'deco', requires: [] } } },
        // 别的部位、别的设计器的不列进来。
        { id: 'e5f6a1b2c3d4', pkg: { meta: { name: '厚墙' }, component: { id: 'wall-1', designer: 'building', slot: 'frame', requires: [] } } },
        { id: 'f6a1b2c3d4e5', pkg: { meta: { name: '河灯' }, component: { id: 'lamp-1', designer: 'festival', slot: 'deco', requires: [] } } },
    ];
    const rows = optionsFor(one, slotOf(one, 'deco'), { customs: library, mastered: new Set(), nameOf: () => '砌砖' });
    assert.deepEqual(rows.open.filter(row => row.kind === 'custom').map(row => [row.id, row.libraryId, row.name]), [['kite-1', 'd4e5f6a1b2c3', '纸鸢']]);
    assert.equal(rows.open.find(row => row.id === 'kite-1').summary, '');
    const locked = rows.locked.find(row => row.kind === 'custom');
    assert.deepEqual([locked.id, locked.libraryId, locked.name, locked.summary, locked.why], ['lantern-1', 'c3d4e5f6a1b2', '走马灯', '转着的灯。', '要「砌砖」']);
    assert.equal([...rows.open, ...rows.locked].some(row => ['wall-1', 'lamp-1'].includes(row.id)), false);
    // 与定义里的样式排在一起：选得上的排前面。
    assert.ok(rows.open.every(row => row.why === ''));
    assert.ok(rows.locked.every(row => row.why !== ''));
    // 没有这一局时自建的也全选得上。
    assert.equal(optionsFor(one, slotOf(one, 'deco'), { customs: library }).locked.filter(row => row.kind === 'custom').length, 0);
});

test('加成：一项折成的百分比是最小一档乘这一档的倍数，几项合计按小 1、中 2、大 4', () => {
    const wonder = designer('wonder');
    const mega = designer('megastructure');
    assert.deepEqual([wonder.effects.unit, wonder.effects.grades], [5, { 小: 1, 中: 2, 大: 4 }]);
    assert.deepEqual(['小', '中', '大'].map(size => effectValue(wonder, size)), [5, 10, 20]);
    assert.equal(effectValue(wonder, '特大'), 0);
    assert.equal(effectValue(wonder, ''), 0);
    assert.equal(effectValue(designer('building'), '大'), 0);
    // 合计与单项的折算是两回事：合计算的是档数，不是百分比。
    const effects = [{ term: '文化', size: '中' }, { term: '生产力', size: '小' }];
    assert.equal(effectsTotal(wonder, effects), 3);
    assert.deepEqual(effects.map(item => effectValue(wonder, item.size)), [10, 5]);
    assert.equal(effectsTotal(wonder, []), 0);
    assert.equal(effectsTotal(wonder), 0);
    assert.equal(effectsTotal(wonder, [{ term: '文化', size: '大' }, { term: '生产力', size: '小' }]), 5);
    assert.equal(effectsTotal(mega, [{ term: '能量', size: '大' }, { term: '研究', size: '大' }]), 8);
    assert.equal(effectsTotal(wonder, [{ term: '文化', size: '不认得' }]), 0);
    assert.equal(effectsTotal(designer('festival'), [{ term: '文化', size: '大' }]), 0);
});

test('题目：表里的题目带着它的解锁节点，自拟的不在表里', () => {
    const wonder = designer('wonder');
    const known = subjectOf(wonder, '金字塔');
    assert.deepEqual([known.name, known.known], ['金字塔', true]);
    assert.deepEqual(known.subject.unlock, ['tech_masonry']);
    const own = subjectOf(wonder, '海边的巨钟');
    assert.deepEqual([own.name, own.known, own.subject], ['海边的巨钟', false, null]);
    assert.equal(subjectOf(wonder, '').known, false);
    // 建筑与节日没有题目；没有 subjects 这一栏时也不崩。
    assert.equal(subjectOf(designer('building'), '金字塔').known, false);
    assert.equal(subjectOf({ id: 'building' }, '金字塔').known, false);
    assert.equal(subjectOf(designer('megastructure'), '戴森球').known, true);
});

test('设计里带的组件与自建部件库之间怎么换算：两边都不丢名字、简介与舰装的数值', () => {
    // 设计里带的那一件（名字在组件自己身上）→ 存得进库里的那一件（名字与简介写在 meta 里）。
    const carried = carriedOf({ id: 'lantern-1', designer: 'building', slot: 'deco', requires: ['tech_masonry'], name: '走马灯', summary: '转着的灯。' });
    assert.deepEqual(carried, {
        format: 'jinhua-component', schema: 1,
        meta: { name: '走马灯', summary: '转着的灯。', author: '' },
        component: { id: 'lantern-1', designer: 'building', slot: 'deco', requires: ['tech_masonry'] },
    });
    // 库里的一件 → 设计里带的那一份：名字与简介搬回组件自己身上；没写简介的不带那一栏。
    const item = { id: 'c3d4e5f6a1b2', pkg: carried };
    assert.deepEqual(bodyOf(item), { id: 'lantern-1', designer: 'building', slot: 'deco', requires: ['tech_masonry'], name: '走马灯', summary: '转着的灯。' });
    assert.deepEqual(bodyOf({ pkg: { meta: { name: '纸鸢', summary: '' }, component: { id: 'kite-1', designer: 'building', slot: 'deco' } } }),
        { id: 'kite-1', designer: 'building', slot: 'deco', requires: [], name: '纸鸢' });
    // 往返不变。
    assert.deepEqual(bodyOf({ pkg: carriedOf(bodyOf(item)) }), bodyOf(item));
    // 舰装带着它的数值：负载、散热、容量与原创设定，两边都不丢。
    const sail = { id: 'sail-1', designer: 'ship', slot: 'device', requires: [], name: '试制的光帆', equipment: { category: 'device', load: 5, heat: 3, capacity: 0, effect: '借着恒星光压滑行。' } };
    const gear = carriedOf(sail);
    assert.deepEqual(gear.component.equipment, sail.equipment);
    assert.deepEqual(bodyOf({ pkg: gear }), sail);
    // 换算出来的是新的一份：改它不动原来的组件与数值。
    const copy = bodyOf({ pkg: gear });
    copy.equipment.load = 99;
    assert.equal(sail.equipment.load, 5);
});
