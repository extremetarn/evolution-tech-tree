// 进化科研台 · 入口
//
// 装上之后做四件事：
//   入口   输入框旁的 ✧、扩展菜单里的「进化科研台」、扩展设置里的打开按钮，三处开的是同一块面板
//   开关   标题栏与扩展设置里各有一个；关掉之后入口收起、常驻条目撤下，不再往会话里写任何东西
//   面板   属于本卡的会话里是时代盘；还没开局，或打开的不是这张卡，只画一颗种子（见 board.mjs）
//   常驻   每次扫描世界书时按最新快照重算常驻条目，写进本会话的知识书（见 resident.mjs 与 lorebook.mjs）
//
// 面板开着的时候，每条消息渲染完、变量更新完都会重读快照。

import { createEraBoard } from './board.mjs';
import * as Engine from './engine.mjs';
import { cardBuild, loadCatalog } from './catalog.mjs';
import { createLoreStore } from './lorebook.mjs';
import { createMvuLink } from './mvu-link.mjs';
import { createPower } from './power.mjs';
import { clearResident, putResident, residentEntry, residentTexts } from './resident.mjs';

const NAME = '进化科研台';

function element(tag, text = '', className = '') {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
}

function button(text, action, className = '') {
    const el = element('button', text, className);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
}

function iconButton(text, label, action) {
    const el = button(text, action, 'stt-icon');
    el.setAttribute('aria-label', label);
    el.title = label;
    return el;
}

function toast(text) {
    globalThis.toastr?.info(text);
}

function getConversation() {
    const context = globalThis.SillyTavern.getContext();
    const { chatId, groupId, characterId, characters } = context;
    const character = characters?.[characterId]?.avatar ?? characterId;
    const key = chatId && (groupId || character != null)
        ? JSON.stringify([groupId ? 'group' : 'character', groupId || character, chatId])
        : '';
    return { context, key };
}

// 这段会话是不是《进化长征》的：角色卡带着「科研引擎」脚本。
const inCard = context => cardBuild(context) !== '';

// 与 MVU 的接口。MVU 比扩展晚就绪，监听要在这里就挂上。
const link = createMvuLink();
let catalogPromise;
// 插件自带的目录与全树，读一次。
const loadData = () => (catalogPromise ??= loadCatalog(Engine).catch(error => {
    catalogPromise = undefined;
    throw error;
}));
const loreStore = createLoreStore(getConversation, { onBound: markChatBook });
const power = createPower({ getContext: () => getConversation().context, onChange: applyPower });
const eraBoard = createEraBoard({ link, getContext: () => getConversation().context, element, button, loadData, power, toast });
// 常驻项上次落盘时的内容：内容没变就不碰知识书。
let persisted = { key: '', texts: '' };
let boardTimer;
// 扩展设置那一栏里的几个零件。
let settings;

// 酒馆的「会话知识书」按钮亮起：这段会话挂上了一本书。
function markChatBook() {
    document.querySelectorAll('.chat_lorebook_button').forEach(item => item.classList.add('world_set'));
}

// 撤下一段会话的知识书里的常驻条目。里面的内容是照某一刻的快照算的，插件不管这段会话之后就不再更新，
// 留着就是旧账：不靠插件接着玩这一局，叙事眼前一直是过时的东西。
function retire(key) {
    return key ? loreStore.retire(key, clearResident).catch(error => console.warn(NAME, error)) : Promise.resolve(false);
}

// 开关拨动之后各处跟着变。关掉时面板收起，写过的常驻条目撤下。
function applyPower(on) {
    document.getElementById('jh-open-menu')?.classList.toggle('jh-off', !on);
    document.getElementById('jh-open-composer')?.classList.toggle('jh-off', !on);
    if (settings) {
        settings.check.checked = on;
        settings.state.textContent = on ? '已启用' : '已关闭';
        settings.open.disabled = !on;
    }
    if (on) return;
    eraBoard.close();
    persisted = { key: '', texts: '' };
    void retire(getConversation().key);
}

// 把这一回扫描里的常驻条目摘出去。
function withdraw(sources) {
    for (const list of Object.values(sources)) {
        for (let index = list.length - 1; index >= 0; index--) {
            if (residentEntry(list[index])) list.splice(index, 1);
        }
    }
}

// 扫描世界书的时候：按最新快照重算常驻项。这一回扫描先用新内容，内容变了才写进知识书。
async function refreshResident(sources) {
    const { context, key } = getConversation();
    if (!key) return;
    const managed = await loreStore.atScan(key, sources);
    // 插件关着，或这段会话不是这张卡的：这一回里的常驻条目摘掉，书里的也删掉。
    if (!power.enabled() || !inCard(context)) {
        withdraw(sources);
        await retire(key);
        return;
    }
    let data;
    try {
        data = await loadData();
    } catch (error) {
        console.warn(NAME, error);
        return;
    }
    const snapshot = link.read();
    const texts = snapshot ? residentTexts(data.index, data.details, snapshot.data.stat_data) : {};
    for (const entry of managed ?? []) {
        const item = residentEntry(entry);
        if (item) entry.content = texts[item] ?? entry.content;
    }
    const signature = JSON.stringify(texts);
    if ((persisted.key === key && persisted.texts === signature) || (!managed && !Object.keys(texts).length)) return;
    const { name, book } = await loreStore.edit(key, (book, template) => putResident(book, template, texts));
    // 知识书在这一回扫描里载入于落盘之前：新建出来的条目要手动带进这一回。
    for (const entry of Object.values(book.entries)) {
        if (!residentEntry(entry) || managed?.some(have => have.uid === entry.uid)) continue;
        const carried = { ...entry, world: name };
        managed?.push(carried);
        sources.chatLore.push(carried);
    }
    persisted = { key, texts: signature };
}

// 时代盘开着时，消息有变动就重读快照。变量写回比渲染事件晚半步，所以缓一缓再读。
function scheduleBoard() {
    clearTimeout(boardTimer);
    if (!eraBoard.visible) return;
    boardTimer = setTimeout(() => eraBoard.refresh(), 350);
}

// 打开一段会话：属于本卡的，把它的知识书备好；不归插件管的，把早先写进去的常驻条目撤下。
function prepareChat() {
    const { context, key } = getConversation();
    if (!key) return Promise.resolve();
    if (power.enabled() && inCard(context)) return loreStore.ensure(key).catch(error => console.warn(NAME, error));
    return retire(key);
}

async function openPanel(event) {
    if (!power.enabled()) return;
    return eraBoard.open(event);
}

function mountEntries() {
    const menu = document.getElementById('extensionsMenu');
    const settingsArea = document.getElementById('extensions_settings2') ?? document.getElementById('extensions_settings');
    const composer = document.getElementById('leftSendForm');
    // 入口的 id 与群星科研台错开：两个扩展装在同一个酒馆里时，谁的入口都不少。
    if (menu && !document.getElementById('jh-open-menu')) {
        const shortcut = button(NAME, openPanel, 'list-group-item flex-container');
        shortcut.id = 'jh-open-menu';
        menu.append(shortcut);
    }
    if (composer && !document.getElementById('jh-open-composer')) {
        const composerButton = iconButton('✧', '打开' + NAME, openPanel);
        composerButton.id = 'jh-open-composer';
        composer.append(composerButton);
    }
    if (settingsArea && !document.getElementById('jh-settings')) {
        // 折叠栏的骨架用酒馆现成的样式：点标题展开与收起。
        const drawer = element('div', '', 'inline-drawer toggle-inline-drawer');
        drawer.id = 'jh-settings';
        const state = element('span', '', 'jh-settings-state');
        const header = element('b', '', 'inline-drawer-toggle inline-drawer-header');
        header.setAttribute('role', 'button');
        header.append(
            element('i', '', 'fa-solid fa-circle-half-stroke'),
            element('span', NAME),
            state,
            element('div', '', 'inline-drawer-icon fa-solid fa-circle-chevron-down down'),
        );
        const check = element('input');
        check.type = 'checkbox';
        check.id = 'jh-power';
        check.addEventListener('change', async () => {
            try {
                await power.set(check.checked);
            } catch (error) {
                console.error(NAME, error);
                toast('开关没有存下来：' + error.message);
            }
        });
        const label = element('label', '', 'checkbox_label');
        label.setAttribute('for', 'jh-power');
        label.append(check, element('span', '启用'));
        const open = button('打开' + NAME, openPanel, 'menu_button');
        open.id = 'jh-open-settings';
        const content = element('div', '', 'inline-drawer-content');
        const body = element('div', '', 'jh-settings-body');
        body.append(label, element('p', '关掉之后入口收起，插件不再往会话里写入常驻条目；卡自己的结算不受影响。', 'jh-settings-note'), open);
        content.append(body);
        drawer.append(header, content);
        settingsArea.append(drawer);
        settings = { state, check, open };
    }
}

function mount() {
    const { eventSource, eventTypes } = getConversation().context;
    eventSource.on(eventTypes.CHAT_CHANGED, prepareChat);
    if (eventTypes.APP_READY) eventSource.on(eventTypes.APP_READY, prepareChat);
    if (eventTypes.WORLDINFO_ENTRIES_LOADED) {
        eventSource.on(eventTypes.WORLDINFO_ENTRIES_LOADED, async sources => {
            try {
                await refreshResident(sources);
            } catch (error) {
                console.warn(NAME, error);
            }
        });
    }
    for (const name of ['CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED', 'MESSAGE_DELETED',
        'MESSAGE_UPDATED', 'MESSAGE_SWIPE_DELETED']) {
        if (eventTypes[name]) eventSource.on(eventTypes[name], scheduleBoard);
    }
    eventSource.on('mag_variable_update_ended', scheduleBoard);
    eventSource.on('mag_variable_initialized', scheduleBoard);
    mountEntries();
    applyPower(power.enabled());
    void prepareChat();
}

mount();
