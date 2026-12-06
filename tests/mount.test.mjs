// 入口的加载冒烟：node --test tests/*.test.mjs
//
// 桩掉 DOM 与酒馆上下文，把 index.js 当模块真载入一遍：扩展的三个入口都在、各带自己的 id，事件也订阅上了。
// 面板打开之后的界面不在这里测（要真的 DOM 与 MVU），在临时酒馆里看。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 够 mount() 用的元素桩：记得自己的 id、文字、属性、子节点与点击处理，其余一概返回空。
class El {
    constructor() {
        this.children = [];
        this.text = '';
        this.attrs = {};
        this.handlers = {};
        this.id = '';
        this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    }
    append(...nodes) {
        for (const node of nodes) {
            if (node == null) continue;
            if (typeof node === 'string') this.text += node;
            else this.children.push(node);
        }
    }
    setAttribute(key, value) { this.attrs[key] = String(value); }
    addEventListener(name, handler) { (this.handlers[name] ??= []).push(handler); }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
    set textContent(value) { this.text = value; this.children = []; }
}

test('入口加载：三个入口各带自己的 id，事件都订阅上', async () => {
    const byId = new Map(['extensionsMenu', 'extensions_settings2', 'leftSendForm'].map(id => [id, new El()]));
    const listeners = new Map();
    const eventSource = {
        on(name, handler) {
            if (!listeners.has(name)) listeners.set(name, new Set());
            listeners.get(name).add(handler);
        },
        removeListener(name, handler) { listeners.get(name)?.delete(handler); },
    };
    const eventTypes = {
        CHAT_CHANGED: 'chatChanged', APP_READY: 'appReady', WORLDINFO_ENTRIES_LOADED: 'worldInfoEntriesLoaded',
        WORLDINFO_UPDATED: 'worldInfoUpdated', SETTINGS_UPDATED: 'settingsUpdated',
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered', USER_MESSAGE_RENDERED: 'user_message_rendered',
        MESSAGE_SWIPED: 'message_swiped', MESSAGE_EDITED: 'message_edited', MESSAGE_DELETED: 'message_deleted',
        MESSAGE_UPDATED: 'message_updated', MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
    };
    globalThis.window = globalThis;
    globalThis.document = {
        getElementById: id => byId.get(id) ?? null,
        createElement: () => new El(),
        body: new El(),
        addEventListener() {}, removeEventListener() {},
        querySelector: () => null, querySelectorAll: () => [],
    };
    globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    globalThis.SillyTavern = {
        getContext: () => ({
            eventSource, eventTypes, chatId: '', groupId: null, characterId: undefined, characters: [], chat: [],
            chatMetadata: {}, extensionSettings: {}, getRequestHeaders: () => ({}),
        }),
    };

    await import('../index.js');
    await new Promise(resolve => setTimeout(resolve, 50));

    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    const [menu] = byId.get('extensionsMenu').children;
    const [settings] = byId.get('extensions_settings2').children;
    const [composer] = byId.get('leftSendForm').children;

    // 三个入口各出现一次，名字取自 manifest。
    for (const host of byId.values()) assert.equal(host.children.length, 1);
    assert.equal(menu.textContent, manifest.display_name);
    assert.equal(settings.textContent, '打开' + manifest.display_name);
    assert.equal(composer.textContent, '✧');
    assert.equal(composer.attrs['aria-label'], '打开' + manifest.display_name);
    assert.equal(composer.title, '打开' + manifest.display_name);
    for (const entry of [menu, settings, composer]) {
        assert.ok(entry.id.startsWith('jh-open-'), '入口的 id 应以 jh-open- 开头：' + entry.id);
        assert.equal(entry.handlers.click?.length, 1, entry.id + ' 没挂点击处理');
    }
    assert.equal(new Set([menu.id, settings.id, composer.id]).size, 3);

    // 面板重读快照与常驻项重算靠的是这些事件。
    for (const name of ['chatChanged', 'appReady', 'worldInfoEntriesLoaded', 'mag_variable_update_ended', 'mag_variable_initialized',
        'character_message_rendered', 'user_message_rendered', 'message_swiped', 'message_edited', 'message_deleted',
        'message_updated', 'message_swipe_deleted']) {
        assert.ok((listeners.get(name)?.size ?? 0) >= 1, '没有订阅 ' + name);
    }
});
