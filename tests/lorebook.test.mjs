// 会话知识书的单元测试：node --test tests/*.test.mjs
//
// 不碰酒馆：世界书接口、网络与对话上下文都是这里现搭的假货。

import test from 'node:test';
import assert from 'node:assert/strict';
import { bookName, createLoreStore, linked } from '../lorebook.mjs';
import { RESIDENT_FLAG, clearResident, putResident } from '../resident.mjs';

const KEY = JSON.stringify(['character', 'avatar-1', 'chat-1']);
const NAME = bookName(KEY);
const LINK = { key: KEY, name: NAME };

function context(metadata) {
    return {
        chatMetadata: metadata, getRequestHeaders: () => ({}),
        eventSource: { emit: async () => {} }, eventTypes: { WORLDINFO_UPDATED: 'worldinfo' },
        saveMetadata: async () => {},
    };
}

// 假的世界书接口与假的服务器：书存在内存里，每一次写盘都记下来。
function setup(metadata = {}, key = KEY) {
    const books = new Map();
    const writes = [];
    const noted = [];
    let conversation = { key, context: context(metadata) };
    const template = { uid: 0, key: [], comment: '', content: '', constant: false, order: 100, disable: false };
    const world = {
        newWorldInfoEntryTemplate: template,
        worldInfoCache: new Map(),
        loadWorldInfo: async name => structuredClone(books.get(name) ?? { entries: {} }),
        updateWorldInfoList: async () => noted.push('list'),
    };
    globalThis.fetch = async (url, init) => {
        const call = JSON.parse(init.body);
        if (url === '/api/worldinfo/get') return { ok: true, json: async () => structuredClone(books.get(call.name) ?? { entries: {} }) };
        if (url === '/api/worldinfo/edit') {
            writes.push(call.name);
            books.set(call.name, structuredClone(call.data));
            return { ok: true, json: async () => ({ ok: true }) };
        }
        throw new Error('没有这样的请求：' + url);
    };
    const store = createLoreStore(() => conversation, {
        worldInfo: async () => world,
        onBound: (boundKey, name) => noted.push(['bound', boundKey, name]),
    });
    return {
        books, writes, noted, store, template,
        switchTo: (nextKey, meta = {}) => { conversation = { key: nextKey, context: context(meta) }; },
    };
}

const comments = book => Object.values(book.entries).map(entry => entry.comment);

test('知识书：头一回用就建一本，绑到会话上；之后再取不写盘', async () => {
    // 这个书名是早先的版本给同一段会话起过的：换了，老会话就认不出自己的书。
    assert.equal(NAME, '进化科研台-64e742ec5b412253');
    assert.equal(linked({ chatMetadata: {} }, KEY), null);
    assert.equal(linked({ chatMetadata: { stellarisChatFleet: { ...LINK, key: '别的会话' } } }, KEY), null);
    assert.equal(linked({ chatMetadata: { stellarisChatFleet: { key: KEY } } }, KEY), null);
    assert.deepEqual(linked({ chatMetadata: { stellarisChatFleet: LINK } }, KEY), LINK);

    const first = setup();
    assert.equal(await first.store.ensure(KEY), NAME);
    assert.deepEqual(first.books.get(NAME), { sttFleetFor: KEY, entries: {} });
    assert.deepEqual(first.writes, [NAME]);
    assert.deepEqual(first.noted, ['list', ['bound', KEY, NAME]]);

    // 再取一回：书没变，不写盘、不刷列表、不再报绑上。
    const again = setup({ stellarisChatFleet: LINK, world_info: NAME });
    again.books.set(NAME, { sttFleetFor: KEY, entries: {} });
    await again.store.ensure(KEY);
    assert.deepEqual(again.writes, []);
    assert.deepEqual(again.noted, []);
});

test('知识书：认早先版本建的书，清掉里面群星科研台的条目', async () => {
    const { store, books, writes } = setup({ stellarisChatFleet: LINK, world_info: NAME });
    books.set(NAME, {
        sttFleetFor: KEY,
        entries: {
            0: { uid: 0, comment: '当前科研', content: '旧', constant: true, [RESIDENT_FLAG]: '当前科研' },
            1: { uid: 1, comment: '循环科技与当前加成', content: '', constant: true, sttRepeatableLore: true },
            2: { uid: 2, comment: '当前服役舰船列表', content: '', constant: true, sttRoster: true },
            3: { uid: 3, comment: '玩家自己写的', content: '原样' },
        },
    });
    await store.ensure(KEY);
    assert.deepEqual(comments(books.get(NAME)), ['当前科研', '玩家自己写的']);
    assert.deepEqual(writes, [NAME]);
});

test('知识书：名字被别的会话占着、或书读不出来，就报错，不去动它', async () => {
    const taken = setup();
    taken.books.set(NAME, { entries: { 0: { uid: 0, comment: '别人的', content: '' } } });
    await assert.rejects(taken.store.ensure(KEY), /名字被别的会话占着/);
    assert.deepEqual(taken.writes, []);

    const broken = setup();
    broken.books.set(NAME, { entries: [] });
    await assert.rejects(broken.store.ensure(KEY), /读不出来/);
});

test('知识书：会话绑着玩家自己的书时不抢，扫描时把这一本补进来源表', async () => {
    const mine = setup({ world_info: '我的设定' });
    await mine.store.ensure(KEY);
    await mine.store.edit(KEY, (book, template) => putResident(book, template, { 当前科研: '甲', 种族与文化: '乙' }));
    const sources = { chatLore: [{ uid: 5, world: '我的设定', content: '' }], characterLore: [], globalLore: [], personaLore: [] };
    const managed = await mine.store.atScan(KEY, sources);
    assert.deepEqual(managed.map(entry => entry[RESIDENT_FLAG]), ['当前科研', '种族与文化']);
    assert.equal(sources.chatLore.length, 3);
    assert.ok(sources.chatLore.slice(1).every(entry => entry.world === NAME));

    // 绑在会话上时酒馆已经载入：从来源表里认出来就是，不重复补。
    const bound = setup();
    await bound.store.ensure(KEY);
    const loaded = { chatLore: [{ uid: 0, world: NAME, content: '在的' }], characterLore: [], globalLore: [], personaLore: [] };
    assert.deepEqual(await bound.store.atScan(KEY, loaded), loaded.chatLore);
    assert.equal(loaded.chatLore.length, 1);
    // 换了会话、或还没有书：什么都不给。
    assert.equal(await bound.store.atScan('别的会话', loaded), null);
    bound.switchTo('', {});
    assert.equal(await bound.store.atScan('', loaded), null);
    assert.equal(await bound.store.ensure(''), '');
});

test('知识书：改书没改动就不写盘；撤条目只动自己的', async () => {
    const { store, books, writes, template, switchTo } = setup();
    const untouched = await store.edit(KEY, () => false);
    assert.deepEqual(Object.keys(untouched.book.entries), []);
    assert.deepEqual(writes, [NAME]);

    const edited = await store.edit(KEY, (book, fresh) => putResident(book, fresh, { 当前科研: '甲', 种族与文化: '乙' }));
    assert.equal(edited.name, NAME);
    assert.deepEqual(Object.values(edited.book.entries).map(entry => entry.content), ['甲', '乙']);
    assert.equal(writes.length, 2);

    // 没登记过知识书的会话，撤条目什么都不做，也不会顺手建一本。
    const OTHER = '别的会话';
    switchTo(OTHER);
    assert.equal(await store.retire(OTHER, clearResident), false);
    assert.equal(books.size, 1);
    switchTo(KEY, { stellarisChatFleet: LINK });

    // 只摘带记号的常驻条目，玩家自己写的留在原处；没有可摘的就回报 false。
    books.get(NAME).entries[9] = { ...template, uid: 9, comment: '玩家自己写的', content: '原样' };
    assert.equal(await store.retire(KEY, clearResident), true);
    assert.deepEqual(comments(books.get(NAME)), ['玩家自己写的']);
    assert.equal(await store.retire(KEY, clearResident), false);
    assert.equal(writes.length, 3);
});

test('知识书：读写排成一队，后一次读到的是前一次写完的', async () => {
    const { store, books } = setup();
    await Promise.all([
        store.edit(KEY, (book, template) => putResident(book, template, { 当前科研: '甲' })),
        store.edit(KEY, book => {
            book.entries[10] = { uid: 10, comment: '第二次写下的', content: '' };
            return true;
        }),
    ]);
    // 第二次改书是在第一次落盘之后才读的书：两项都在。
    assert.deepEqual(comments(books.get(NAME)), ['当前科研', '第二次写下的']);
});
