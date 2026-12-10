// 舰船设计器适配层的单元测试：node --test tests/*.test.mjs
//
// 旧写法（hullId / parts 里内嵌自建设备）与新格式（设计包、组件包）的来回换算，设计库与自建库的读写，
// 以及服役：核对门槛与额度、写进会话知识书（每艘一条绿灯＋一张总表）、退出服役。
// 语境取插件自带的真实数据：设计器定义、舰装索引、契约、舰装目录。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { contractOf } from '../branch.mjs';
import { checkDesign } from '../design.mjs';
import { HULLS, makeCustomEquipment, designUnlockError, totalDesign } from '../ship-model.mjs';
import { clearShips, shipsOf } from '../ship-lore.mjs';
import { componentOfPart, createShipStore, packageOfShip, partOfComponent, shipOfPackage } from '../ship-store.mjs';

const read = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const catalog = read('catalog.json');
const context = () => ({ contract: contractOf(catalog, read('tech-tree.json')), designers: read('designers.json'), ships: read('ship-index.json') });
const equipment = new Map(read('ship-equipment.json').map(part => [part.id, part]));
// 一件供能设备（负载上限加得出来）、一件护盾（有 S 规格）。
const reactor = [...equipment.values()].find(part => part.category === 'power' && Object.hasOwn(part.specs, 'S') && part.specs.S.capacity);
const shield = [...equipment.values()].find(part => part.category === 'shield' && Object.hasOwn(part.specs, 'S'));

const sail = makeCustomEquipment({ category: 'device', name: '试制的光帆', load: 5, heat: 3, capacity: 0, effect: '借着恒星光压滑行。' });
const oldDesign = (extra = {}) => ({
    id: 'a1b2c3d4e5f6', hullId: 'corvette', name: '海风级',
    parts: [{ id: shield.id, size: 'S', quantity: 1 }, { id: sail.id, size: '', quantity: 1, customEquipment: structuredClone(sail) }],
    ...extra,
});

test('舰船设计：旧写法与设计包来回换，自建设备整份带在包里', () => {
    const pkg = packageOfShip(oldDesign(), { author: '某作者', contract: catalog.build });
    assert.equal(pkg.format, 'jinhua-design');
    assert.deepEqual(pkg.meta, { name: '海风级', summary: '', author: '某作者', contract: catalog.build });
    assert.equal(pkg.design.designer, 'ship');
    assert.equal(pkg.design.hull, 'corvette');
    assert.deepEqual(pkg.design.parts, [{ id: shield.id, size: 'S', quantity: 1 }, { customEquipment: sail.id, quantity: 1 }]);
    assert.deepEqual(pkg.design.customs.map(item => [item.id, item.name, item.slot, item.equipment.load]), [[sail.id, '试制的光帆', 'device', 5]]);
    // 包是合格的：与其他几件设计器同一套核对。
    assert.deepEqual(checkDesign(pkg, context()).problems, []);
    // 读回旧写法：编号由库里那一条给，自建设备接回行上。
    const back = shipOfPackage(pkg, 'a1b2c3d4e5f6');
    assert.deepEqual(back, oldDesign());
    // 自建设备没有规格。
    assert.equal(back.parts[1].size, '');
});

test('自建设备：旧写法与组件包来回换，数值一项不丢', () => {
    const component = componentOfPart(sail);
    assert.deepEqual([component.id, component.designer, component.slot, component.requires], [sail.id, 'ship', 'device', []]);
    assert.deepEqual(component.equipment, { category: 'device', load: 5, heat: 3, capacity: 0, effect: '借着恒星光压滑行。' });
    assert.deepEqual(partOfComponent(component), sail);
    // 供能设备带着负载上限增量。
    const supply = makeCustomEquipment({ category: 'power', name: '试制的反应堆', load: 0, heat: 0, capacity: 40, effect: '小而稳。' });
    assert.deepEqual(partOfComponent(componentOfPart(supply)), supply);
    // 别的系统不带那一栏。
    assert.equal(partOfComponent(componentOfPart(sail)).specs[''].capacity, undefined);
});

// 假的会话：设置里存着两个库，知识书是一本空书；edit 就地改、返回书。
function rig({ designs = [], components = [], book = { entries: {} } } = {}) {
    const settings = { jinhuaTechTree: { designs: structuredClone(designs), components: structuredClone(components) } };
    const key = 'chat-key';
    let saved = 0;
    const designer = {
        designs: () => settings.jinhuaTechTree.designs,
        components: () => settings.jinhuaTechTree.components,
        save: async patch => {
            if (patch.designs) settings.jinhuaTechTree.designs = patch.designs;
            if (patch.components) settings.jinhuaTechTree.components = patch.components;
            saved += 1;
        },
        context,
    };
    const loreStore = {
        edit: async (expected, mutate) => {
            assert.equal(expected, key);
            if (mutate(book, { constant: false, order: 100 })) saved += 1;
            return { name: '进化科研台-test', book };
        },
    };
    const research = { civilization: 'default', unlocked: () => true, name: ref => ref };
    const store = createShipStore({
        getConversation: () => ({ key, context: { extensionSettings: settings } }),
        loreStore, designer, context, getResearch: () => research, loadEquipment: async () => equipment,
    });
    return { store, settings, book, key, saves: () => saved };
}

test('设计库与自建库：只收舰船那一类，读回旧写法', async () => {
    const pkg = packageOfShip(oldDesign(), { author: '某作者' });
    const rigged = rig({
        designs: [{ id: 'a1b2c3d4e5f6', saved: 1, pkg }, { id: 'ffffffffffff', saved: 1, pkg: { design: { designer: 'building' }, meta: { name: '干栏飞檐' } } }],
        components: [
            { id: 'b2c3d4e5f6a1', saved: 1, pkg: { meta: { name: '试制的光帆', summary: '' }, component: { id: sail.id, designer: 'ship', slot: 'device', requires: [], equipment: componentOfPart(sail).equipment } } },
            { id: 'c3d4e5f6a1b2', saved: 1, pkg: { meta: { name: '走马灯' }, component: { id: 'lantern-1', designer: 'building', slot: 'deco', requires: [] } } },
        ],
    });
    assert.deepEqual(rigged.store.library(), [oldDesign()]);
    assert.deepEqual(rigged.store.customEquipment(), [sail]);
    // 存一件自建设备：进库、带着数值；再存同一件是换内容不增件。
    await rigged.store.saveCustomEquipment('d4e5f6a1b2c3', sail);
    const kept = rigged.settings.jinhuaTechTree.components;
    assert.equal(kept[0].id, 'd4e5f6a1b2c3');
    assert.deepEqual([kept[0].pkg.meta.name, kept[0].pkg.component.equipment.load], ['试制的光帆', 5]);
    assert.equal(kept.length, 3);
    // 删掉一件：传 null。
    await rigged.store.saveCustomEquipment('d4e5f6a1b2c3', null);
    assert.equal(rigged.settings.jinhuaTechTree.components.some(item => item.id === 'd4e5f6a1b2c3'), false);
});

test('服役：核对过才写进知识书，每艘一条绿灯，另有一张总表', async () => {
    const rigged = rig();
    const design = oldDesign();
    const done = await rigged.store.activate(rigged.key, design, equipment, true);
    assert.equal(done.libraryError, undefined);
    assert.deepEqual(done.fleet, [design]);
    // 库里存下了这一件（设计包的格式）。
    const stored = rigged.settings.jinhuaTechTree.designs;
    assert.equal(stored.length, 1);
    assert.deepEqual([stored[0].id, stored[0].pkg.design.designer, stored[0].pkg.meta.name], ['a1b2c3d4e5f6', 'ship', '海风级']);
    // 书里：一条舰船、一条总表。
    const entries = Object.values(rigged.book.entries);
    const ship = entries.find(entry => entry.jinhuaShip);
    const roster = entries.find(entry => entry.jinhuaShipRoster);
    assert.deepEqual([ship.jinhuaShip, ship.comment, ship.key], ['a1b2c3d4e5f6', '护卫舰-海风级', ['海风级']]);
    assert.ok(ship.content.includes('【护卫舰-海风级】'));
    assert.ok(ship.content.includes('试制的光帆'));
    assert.equal(roster.constant, true);
    assert.ok(roster.content.includes('- 护卫舰-海风级'));
    // 再服役一次同一艘：不重复。
    await rigged.store.activate(rigged.key, design, equipment, true);
    assert.equal(Object.values(rigged.book.entries).filter(entry => entry.jinhuaShip).length, 1);
    assert.deepEqual(shipsOf(rigged.book), [design]);
    // 读回来。
    assert.deepEqual(await rigged.store.prepare(rigged.key), [design]);
});

test('服役：名字、舰装与门槛都拦得住', async () => {
    const rigged = rig();
    const turn = (design, piece, save = true) => assert.rejects(rigged.store.activate(rigged.key, design, equipment, save), error => error.message.includes(piece));
    await turn(oldDesign({ name: '' }), '请输入 1–48 个字的舰级名');
    await turn(oldDesign({ name: 'x'.repeat(49) }), '请输入 1–48 个字的舰级名');
    await turn(oldDesign({ name: '/海风/i' }), '请输入 1–48 个字的舰级名');
    await turn(oldDesign({ parts: [] }), '请至少配置一件舰装');
    // 超载：把护卫舰塞满。
    const heavy = oldDesign({ name: '超载级', parts: [{ id: shield.id, size: 'S', quantity: 8 }] });
    await turn(heavy, '超过');
    // 同名的两艘。
    await rigged.store.activate(rigged.key, oldDesign(), equipment, false);
    await turn(oldDesign({ id: 'b2c3d4e5f6a1' }), '已有同名舰级');
    // 门槛：这一局没掌握护盾的科研。
    const blind = createShipStore({
        getConversation: () => ({ key: rigged.key, context: { extensionSettings: rigged.settings } }),
        loreStore: { edit: async () => ({ book: rigged.book }) },
        designer: { designs: () => [], components: () => [], save: async () => {}, context },
        context, getResearch: () => ({ civilization: 'default', unlocked: () => false, name: ref => '「' + ref + '」' }),
        loadEquipment: async () => equipment,
    });
    await assert.rejects(blind.activate(rigged.key, oldDesign({ name: '无科研级', id: 'c3d4e5f6a1b2' }), equipment, false), /尚未掌握/);
});

test('退出服役：这一艘的条目撤下，总表重写；整本书的舰船条目也能一次撤干净', async () => {
    const rigged = rig();
    await rigged.store.activate(rigged.key, oldDesign(), equipment, false);
    await rigged.store.activate(rigged.key, oldDesign({ id: 'b2c3d4e5f6a1', name: '山风级' }), equipment, false);
    assert.equal(shipsOf(rigged.book).length, 2);
    const left = await rigged.store.retire(rigged.key, 'a1b2c3d4e5f6');
    assert.deepEqual(left.map(ship => ship.name), ['山风级']);
    const roster = Object.values(rigged.book.entries).find(entry => entry.jinhuaShipRoster);
    assert.equal(roster.content.includes('海风级'), false);
    assert.ok(roster.content.includes('山风级'));
    // 整本清掉。
    assert.equal(clearShips(rigged.book), true);
    assert.deepEqual(Object.values(rigged.book.entries).filter(entry => entry.jinhuaShip || entry.jinhuaShipRoster), []);
    assert.equal(clearShips(rigged.book), false);
    // 总表在没有舰船时写一句「暂无」。
    const empty = { entries: {} };
    assert.equal(clearShips(empty), false);
});

test('舰体与舰装的门槛照旧：这几件数据没变', () => {
    assert.equal(HULLS.get('corvette').load, 30);
    assert.equal(HULLS.get('corvette').heat, 28);
    assert.deepEqual(designUnlockError(oldDesign(), equipment, { civilization: 'default', unlocked: () => true, name: ref => ref }), '');
    const totals = totalDesign(oldDesign(), equipment, 'default');
    assert.ok(totals.usedLoad > 0 && totals.usedLoad <= totals.maxLoad);
});
