// 入口的加载冒烟：node --test tests/*.test.mjs
//
// 桩掉 DOM、酒馆上下文与网络，把 index.js 当模块真载入一遍：入口都在、事件都订阅上；
// 再把开关拨一遍，看入口、扩展设置那一栏与知识书里的常驻条目是不是跟着走。
// 模块只载入一次，下面几段按先后接着演。面板打开之后的界面不在这里测（要真的 DOM 与 MVU），在临时酒馆里看。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { bookName } from '../lorebook.mjs';

// 酒馆的 /script.js 与 /scripts/world-info.js 换成桩，模块里的动态导入才落得到实地。
register('./support/stubs.mjs', import.meta.url);

const tick = (ms = 40) => new Promise(resolve => setTimeout(resolve, ms));
const SCRIPT = { name: '科研引擎', content: 'const CATALOG = {"schema":2,"build":"8034e09f795a"};' };

// 够 mount() 用的元素桩：记得自己的 id、文字、属性、类名、子节点与点击处理，其余一概返回空。
class El {
    constructor() {
        this.children = [];
        this.text = '';
        this.attrs = {};
        this.handlers = {};
        this.id = '';
        this.title = '';
        this.classes = new Set();
        this.classList = {
            add: (...names) => names.forEach(name => this.classes.add(name)),
            remove: (...names) => names.forEach(name => this.classes.delete(name)),
            contains: name => this.classes.has(name),
            toggle: (name, force) => {
                const on = force === undefined ? !this.classes.has(name) : force;
                if (on) this.classes.add(name);
                else this.classes.delete(name);
                return on;
            },
        };
    }
    get className() { return [...this.classes].join(' '); }
    set className(value) { this.classes = new Set(String(value).split(/\s+/).filter(Boolean)); }
    append(...nodes) {
        for (const node of nodes) {
            if (node == null) continue;
            if (typeof node === 'string') this.text += node;
            else this.children.push(node);
        }
    }
    setAttribute(key, value) { this.attrs[key] = String(value); }
    addEventListener(name, handler) { (this.handlers[name] ??= []).push(handler); }
    async fire(name) { for (const handler of this.handlers[name] ?? []) await handler({ currentTarget: this }); }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
    set textContent(value) { this.text = value; this.children = []; }
}

// 在元素桩里按条件找后代。
function find(root, accept) {
    for (const child of root.children) {
        if (accept(child)) return child;
        const hit = find(child, accept);
        if (hit) return hit;
    }
    return null;
}

const KEY = JSON.stringify(['character', 'avatar-1', 'chat-1']);
const OTHER = JSON.stringify(['character', 'avatar-1', 'chat-2']);

async function tavern() {
    const byId = new Map(['extensionsMenu', 'extensions_settings2', 'leftSendForm'].map(id => [id, new El()]));
    const listeners = new Map();
    const eventSource = {
        on(name, handler) {
            if (!listeners.has(name)) listeners.set(name, new Set());
            listeners.get(name).add(handler);
        },
        removeListener(name, handler) { listeners.get(name)?.delete(handler); },
        async emit() {},
    };
    const eventTypes = {
        CHAT_CHANGED: 'chatChanged', APP_READY: 'appReady', WORLDINFO_ENTRIES_LOADED: 'worldInfoEntriesLoaded',
        WORLDINFO_UPDATED: 'worldInfoUpdated', SETTINGS_UPDATED: 'settingsUpdated',
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered', USER_MESSAGE_RENDERED: 'user_message_rendered',
        MESSAGE_SWIPED: 'message_swiped', MESSAGE_EDITED: 'message_edited', MESSAGE_DELETED: 'message_deleted',
        MESSAGE_UPDATED: 'message_updated', MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
    };
    const toasts = [];
    const books = new Map();
    // saves 数酒馆的存盘，edits 数知识书的写盘。
    const saves = { ok: true, count: 0, edits: 0 };
    globalThis.window = globalThis;
    globalThis.document = {
        // 挂上去的元素按 id 也找得到，和真的 DOM 一样。
        getElementById: id => byId.get(id) ?? [...byId.values()].map(host => find(host, node => node.id === id)).find(Boolean) ?? null,
        createElement: () => new El(),
        body: new El(),
        addEventListener() {}, removeEventListener() {},
        querySelector: () => null, querySelectorAll: () => [],
    };
    globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    globalThis.toastr = { info: text => toasts.push(text) };
    globalThis.__jinhuaBooks = { read: async name => structuredClone(books.get(name) ?? { entries: {} }) };
    globalThis.__jinhuaSaves = saves;
    globalThis.fetch = async (url, init) => {
        if (String(url).startsWith('file:')) {
            return { ok: true, json: async () => JSON.parse(readFileSync(fileURLToPath(String(url)), 'utf8')) };
        }
        const call = JSON.parse(init.body);
        if (url === '/api/worldinfo/get') return { ok: true, json: async () => structuredClone(books.get(call.name) ?? { entries: {} }) };
        if (url === '/api/worldinfo/edit') {
            books.set(call.name, structuredClone(call.data));
            saves.edits++;
            return { ok: true, json: async () => ({ ok: true }) };
        }
        throw new Error('没有这样的请求：' + url);
    };
    const context = {
        eventSource, eventTypes, chatId: 'chat-1', groupId: null, characterId: 1,
        characters: [, { avatar: 'avatar-1', data: { extensions: { tavern_helper: { scripts: [SCRIPT] } } } }],
        chat: [], chatMetadata: {}, extensionSettings: {}, getRequestHeaders: () => ({}), saveMetadata: async () => {},
    };
    globalThis.SillyTavern = { getContext: () => context };
    await import('../index.js');
    await tick();
    const fire = async (name, ...args) => {
        for (const handler of listeners.get(name) ?? []) await handler(...args);
        await tick();
    };
    const area = byId.get('extensions_settings2');
    return {
        byId, listeners, toasts, books, saves, context, fire, name: bookName(KEY),
        menu: byId.get('extensionsMenu').children[0],
        composer: byId.get('leftSendForm').children[0],
        drawer: area.children[0],
        state: find(area, node => node.classes.has('jh-settings-state')),
        check: find(area, node => node.id === 'jh-power'),
        open: find(area, node => node.id === 'jh-open-settings'),
    };
}

test('入口', async t => {
    const app = await tavern();

    await t.test('加载：三处入口、扩展设置里的开关，事件都订阅上', () => {
        const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
        for (const host of app.byId.values()) assert.equal(host.children.length, 1);
        assert.equal(app.menu.textContent, manifest.display_name);
        assert.equal(app.menu.id, 'jh-open-menu');
        assert.equal(app.composer.textContent, '✧');
        assert.equal(app.composer.id, 'jh-open-composer');
        assert.equal(app.composer.attrs['aria-label'], '打开' + manifest.display_name);
        // 扩展设置里是一栏：标题上写着现在的状态，展开是开关、一句话说明与打开按钮。折叠用的是酒馆现成的样式。
        assert.equal(app.drawer.id, 'jh-settings');
        assert.ok(app.drawer.classes.has('inline-drawer') && app.drawer.classes.has('toggle-inline-drawer'));
        const [header] = app.drawer.children;
        assert.ok(header.classes.has('inline-drawer-toggle') && header.classes.has('inline-drawer-header'));
        assert.ok(header.children.some(child => child.className.includes('inline-drawer-icon')));
        assert.ok(header.children.some(child => child.className.includes('fa-circle-chevron-down')));
        assert.equal(app.state.textContent, '已启用');
        assert.equal(app.check.type, 'checkbox');
        assert.equal(app.check.checked, true);
        assert.ok(find(app.drawer, node => node.classes.has('jh-settings-note')));
        assert.equal(app.open.textContent, '打开' + manifest.display_name);
        for (const entry of [app.menu, app.composer, app.open]) {
            assert.ok(entry.id.startsWith('jh-open-'), '入口的 id 应以 jh-open- 开头：' + entry.id);
            assert.equal(entry.handlers.click?.length, 1, entry.id + ' 没挂点击处理');
        }
        assert.equal(new Set([app.menu.id, app.composer.id, app.open.id]).size, 3);
        assert.ok(!app.menu.classes.has('jh-off') && !app.composer.classes.has('jh-off'));

        // 面板重读快照与常驻项重算靠的是这些事件。
        for (const event of ['chatChanged', 'appReady', 'worldInfoEntriesLoaded', 'mag_variable_update_ended', 'mag_variable_initialized',
            'character_message_rendered', 'user_message_rendered', 'message_swiped', 'message_edited', 'message_deleted',
            'message_updated', 'message_swipe_deleted']) {
            assert.ok((app.listeners.get(event)?.size ?? 0) >= 1, '没有订阅 ' + event);
        }

        // 打开的是这张卡的会话：知识书备好并绑到会话上。还没开局，书里是空的。
        assert.deepEqual(app.context.chatMetadata.stellarisChatFleet, { key: KEY, name: app.name });
        assert.equal(app.context.chatMetadata.world_info, app.name);
        assert.deepEqual(app.books.get(app.name), { sttFleetFor: KEY, entries: {} });
    });

    await t.test('还没开局时扫描世界书：什么都不写', async () => {
        const sources = { chatLore: [], characterLore: [], globalLore: [], personaLore: [] };
        await app.fire('worldInfoEntriesLoaded', sources);
        assert.deepEqual(sources.chatLore, []);
        assert.deepEqual(app.books.get(app.name), { sttFleetFor: KEY, entries: {} });
    });

    await t.test('开局之后扫描世界书：常驻条目照快照写进知识书，这一回就带上；快照没变就不写', async () => {
        // 最新一条消息上有了开过局的快照：空白的种子照样例落笔。
        const read = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
        const engine = await import('../engine.mjs');
        const index = engine.indexCatalog(JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')));
        const started = engine.settle(index, read('初始变量.json'), { directives: engine.openDirective(read('开局样例.json')) }).state;
        app.context.chat.push({ is_system: false });
        globalThis.Mvu = { getMvuData: () => ({ stat_data: structuredClone(started) }) };
        const sources = { chatLore: [], characterLore: [], globalLore: [], personaLore: [] };
        await app.fire('worldInfoEntriesLoaded', sources);
        const names = ['当前科研', '种族与文化'];
        assert.deepEqual(sources.chatLore.map(entry => entry.jinhuaResident), names);
        const entries = Object.values(app.books.get(app.name).entries);
        assert.deepEqual(entries.map(entry => entry.jinhuaResident), names);
        assert.ok(entries.every(entry => entry.constant && !entry.disable && entry.world === undefined));
        assert.match(entries[0].content, /^【当前科研】/);
        assert.equal(app.saves.edits, 2);

        // 再扫一回：条目原样带着，书不动。
        await app.fire('worldInfoEntriesLoaded', sources);
        assert.equal(sources.chatLore.length, 2);
        assert.equal(app.saves.edits, 2);
    });

    await t.test('开关：拨下之后入口收起、常驻条目撤下，拨回原处一切照旧', async () => {
        // 书里有插件写过的常驻条目，这一回扫描也带着它们。
        const stale = { uid: 3, world: app.name, jinhuaResident: '当前科研', content: '旧内容' };
        const mine = { uid: 9, world: app.name, comment: '玩家自己写的', content: '原样' };
        app.books.set(app.name, { sttFleetFor: KEY, entries: { 3: stale, 9: mine } });

        app.check.checked = false;
        await app.check.fire('change');
        await tick();
        assert.equal(app.context.extensionSettings.jinhuaTechTree.enabled, false);
        assert.equal(app.saves.count, 1);
        assert.ok(app.menu.classes.has('jh-off') && app.composer.classes.has('jh-off'));
        assert.equal(app.state.textContent, '已关闭');
        assert.equal(app.open.disabled, true);
        assert.equal(app.check.checked, false);
        // 书里的常驻条目删了，玩家自己写的条目原样留着。
        assert.deepEqual(Object.values(app.books.get(app.name).entries).map(entry => entry.comment), ['玩家自己写的']);

        // 关着的时候扫描世界书：这一回里的常驻条目摘出去，也不写任何东西。
        const sources = { chatLore: [{ ...mine }, stale], characterLore: [], globalLore: [], personaLore: [] };
        await app.fire('worldInfoEntriesLoaded', sources);
        assert.deepEqual(sources.chatLore.map(entry => entry.comment), ['玩家自己写的']);
        assert.deepEqual(Object.values(app.books.get(app.name).entries).map(entry => entry.comment), ['玩家自己写的']);

        app.check.checked = true;
        await app.check.fire('change');
        await tick();
        assert.equal(app.context.extensionSettings.jinhuaTechTree.enabled, true);
        assert.equal(app.saves.count, 2);
        assert.ok(!app.menu.classes.has('jh-off') && !app.composer.classes.has('jh-off'));
        assert.equal(app.state.textContent, '已启用');
        assert.equal(app.open.disabled, false);
        assert.deepEqual(app.toasts, []);
    });

    await t.test('开关：存盘失败就退回原状，入口一动不动', async () => {
        app.saves.ok = false;
        app.check.checked = false;
        await app.check.fire('change');
        await tick();
        app.saves.ok = true;
        assert.equal(app.context.extensionSettings.jinhuaTechTree.enabled, true);
        assert.equal(app.check.checked, true);
        assert.equal(app.state.textContent, '已启用');
        assert.ok(!app.menu.classes.has('jh-off') && !app.composer.classes.has('jh-off'));
        assert.equal(app.toasts.length, 1);
        assert.match(app.toasts[0], /开关没有存下来/);
    });

    await t.test('换到别的卡的会话：不建知识书，常驻条目也不写', async () => {
        app.context.chatId = 'chat-2';
        app.context.characters[1].data = {};
        const sources = { chatLore: [], characterLore: [], globalLore: [], personaLore: [] };
        await app.fire('worldInfoEntriesLoaded', sources);
        await app.fire('chatChanged');
        assert.deepEqual(sources.chatLore, []);
        assert.equal(app.books.size, 1);
        assert.ok(!app.books.has(bookName(OTHER)));
    });
});
