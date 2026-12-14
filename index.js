// 进化科研台 · 入口
//
// 装上之后做六件事：
//   入口   输入框旁的 ✧、扩展菜单里的「进化科研台」、扩展设置里的打开按钮，三处开的是同一块面板
//   开关   标题栏与扩展设置里各有一个；关掉之后入口收起、写过的条目撤下，不再往会话里写入任何东西
//   面板   属于本卡的会话里是时代盘、创意工坊与设计器；还没开局是种子加创意工坊与设计器的入口，打开的不是这张卡只有一颗种子（见 board.mjs）
//   条目   每次扫描世界书时按最新快照重算常驻条目、工坊的条目与设计的条目，写进本会话的知识书
//          （见 resident.mjs、workshop-lore.mjs、design-lore.mjs 与 lorebook.mjs）
//   工坊   创意工坊是个独立的模块：这一局装着哪几支记在会话的元数据里，开了局由卡内脚本每回结算并进变量树（见 workshop.mjs）；
//          这里管开关——开局前随便开关，开了局只能再开——并让盘面当下就对得上
//   设计   设计器也是个独立的模块：这一局编入了哪几件、种族设计定下的样貌记在会话的元数据里，开了局由卡内脚本每回结算并进变量树
//          （见 designer.mjs）；这里管编入——开局前随便编入、取下，开了局只能再编入——并让盘面与知识书当下就对得上
//
// 面板开着的时候，每条消息渲染完、变量更新完都会重读快照。

import { createEraBoard } from './board.mjs';
import * as Engine from './engine.mjs';
import { cardBuild, indexFor, loadCatalog } from './catalog.mjs';
import { compiledOf, createDesigner, loadDesigners, masteredOf, readComponents, readDesigns, writeComponents, writeDesigns } from './designer.mjs';
import { DEFAULT_CIVILIZATION } from './civilizations.mjs';
import { loadEquipment } from './ship-model.mjs';
import { createShipStore } from './ship-store.mjs';
import { clearShips } from './ship-lore.mjs';
import { DESIGN_FLAG, designEntries, designEntry } from './design-lore.mjs';
import { createLoreStore } from './lorebook.mjs';
import { createMvuLink } from './mvu-link.mjs';
import { createPower } from './power.mjs';
import { clearResident, putResident, residentEntry, residentTexts } from './resident.mjs';
import { createWorkshop, enabledOf, readLocal, readRecent, readWorkshop, writeLocal, writeRecent, writeWorkshop } from './workshop.mjs';
import { WORKSHOP_FLAG, clearWorkshop, putWorkshop, workshopEntries, workshopEntry } from './workshop-lore.mjs';

const NAME = '进化科研台';
const KEY = 'jinhuaTechTree';
// 创意工坊的模块：这段会话装着的分支放在会话元数据的这一项（分支编号 → 清单里的那一份），跟着聊天文件走。
// 卡内脚本每回结算照它把分支并进 科研.$工坊。
const STORE = 'jinhuaWorkshop';
// 设计的模块：这一局编入的几件设计（designs：编号 → 变量树里的那一份）与种族设计定下的样貌（look）。
// 卡内脚本每回结算照它把设计并进 文明.$设计、把样貌并进 种族.样貌。
const DESIGN_STORE = 'jinhuaDesigns';
const persist = context => import('/script.js').then(module => module.saveSettings());
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// 会话的元数据：没有打开的会话、或者还没有这一栏时是空的。
const metadata = () => {
    const stored = getConversation().context.chatMetadata;
    return isObject(stored) ? stored : {};
};

// 往会话的元数据里记东西之前：没有打开的会话就记不了；存东西的那一栏不在就建。
function openStore(name = STORE, what = '分支') {
    const { context, key } = getConversation();
    if (!key) throw new Error(`没有打开的会话，存不下这一${what}。`);
    if (!isObject(context.chatMetadata)) context.chatMetadata = {};
    if (!isObject(context.chatMetadata[name])) context.chatMetadata[name] = {};
    return context;
}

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
// 创意工坊用得上的几样：设置、最近启用过的分支、本机自己写的分支、这一局装着的分支、启用与停用（核对在 workshop.mjs，界面在 shop.mjs）。
// chat 是开关记进这段会话的几样：读这一局装着的、存一支进去、去掉一支。
// 开关的服务只搭一回：它记着上一回没写进快照的那一份，重读快照之前的兜底才认得出同一份。
let service;
const workshop = {
    session: () => getConversation().key,
    settings: () => readWorkshop(getConversation().context.extensionSettings),
    recent: () => readRecent(getConversation().context.extensionSettings),
    // 本机自己写的分支：存在插件的设置里，跟着酒馆的账号走。
    local: () => readLocal(getConversation().context.extensionSettings),
    loaded: () => {
        const stored = metadata()[STORE];
        return isObject(stored) ? stored : {};
    },
    save: patch => updateSettings(settings => {
        const { recent, local, ...rest } = patch;
        if (Object.keys(rest).length) writeWorkshop(settings, rest);
        if (recent) writeRecent(settings, recent);
        if (local) writeLocal(settings, local);
    }),
    open: () => (service ??= loadData().then(data => createWorkshop({
        link,
        contract: data.contract,
        current: () => enabledOf(link.read()?.data.stat_data),
        sync: syncLore,
        chat: {
            stored: () => workshop.loaded(),
            session: workshop.session,
            supportsPacks: () => {
                const { context } = getConversation();
                const scripts = context.characters?.[context.characterId]?.data?.extensions?.tavern_helper?.scripts;
                return !!scripts?.some(s => s.name === '科研引擎' && s.content?.includes('jinhua-pack-v1'));
            },
            keepAll: async list => {
                const ctx = openStore();
                const meta = ctx.chatMetadata;
                const previous = meta[STORE];
                meta[STORE] = structuredClone(list);
                try { await ctx.saveMetadata?.(); }
                catch (error) { meta[STORE] = previous; throw error; }
            },
            keep: async (id, state) => {
                openStore().chatMetadata[STORE][id] = structuredClone(state);
                await getConversation().context.saveMetadata?.();
            },
            drop: async id => {
                const stored = openStore().chatMetadata;
                delete stored[STORE][id];
                await getConversation().context.saveMetadata?.();
            },
        },
    }), error => {
        service = undefined;
        throw error;
    })),
};
// 设计器的几样：自建的部件库与设计库（插件的设置，跟着酒馆的账号走）、这一局编入的设计（会话的元数据）与编入的服务。
// 核对在 designer.mjs，界面在 designers.mjs；数据（设计器定义与舰装索引）读一次，与目录是同一次生成的才用。
let designerData;
let designerService;
const designer = {
    components: () => readComponents(getConversation().context.extensionSettings),
    designs: () => readDesigns(getConversation().context.extensionSettings),
    save: patch => updateSettings(settings => {
        if (patch.components) writeComponents(settings, patch.components);
        if (patch.designs) writeDesigns(settings, patch.designs);
    }),
    data: () => (designerData ??= loadData().then(loadDesigners).catch(error => {
        designerData = undefined;
        throw error;
    })),
    module: () => {
        const stored = metadata()[DESIGN_STORE];
        return isObject(stored) ? stored : {};
    },
    open: () => (designerService ??= Promise.all([designer.data(), loadData()]).then(([loaded, data]) => createDesigner({
        link,
        context: loaded.context,
        current: () => compiledOf(link.read()?.data.stat_data),
        sync: syncLore,
        chat: {
            stored: () => ({ designs: isObject(designer.module().designs) ? designer.module().designs : {}, look: isObject(designer.module().look) ? designer.module().look : {} }),
            keep: async (id, record) => {
                const store = openStore(DESIGN_STORE, '件设计').chatMetadata[DESIGN_STORE];
                if (!isObject(store.designs)) store.designs = {};
                store.designs[id] = structuredClone(record);
                await getConversation().context.saveMetadata?.();
            },
            keepLook: async (look, id = '') => {
                const store = openStore(DESIGN_STORE, '件设计').chatMetadata[DESIGN_STORE];
                store.look = structuredClone(look);
                // 样貌出自设计库里的哪一件：往后在设计器里找得回来、改得动。
                if (id) store.lookId = id;
                else delete store.lookId;
                await getConversation().context.saveMetadata?.();
            },
            drop: async id => {
                const store = openStore(DESIGN_STORE, '件设计').chatMetadata[DESIGN_STORE];
                if (isObject(store.designs)) delete store.designs[id];
                await getConversation().context.saveMetadata?.();
            },
        },
    }), error => {
        designerService = undefined;
        throw error;
    })),
};
// 面板：时代盘、创意工坊与设计器三块（board.mjs）。工坊与设计器的服务都在它前头备好。
// 舰船设计器那一样：设计库与自建库和加的那几件设计器共用；研究状态从最新一楼的快照算（与时代盘同一个来源）；
// 服役写进本会话的知识书。数据（设计器定义与舰装索引）在设计器那边已经读一次，这里借它的 context。
let shipContext = null;
let shipStore;
const ship = {
    getConversation,
    ensure: async () => {
        if (!shipContext) shipContext = (await designer.data()).context;
        return shipContext;
    },
    getResearch: () => {
        const statData = link.read()?.data?.stat_data ?? {};
        const mastered = masteredOf(statData);
        return {
            civilization: String(statData?.文明?.类型 ?? DEFAULT_CIVILIZATION),
            unlocked: ref => mastered.has(ref),
            name: ref => shipContext?.contract?.nodes?.[ref]?.[0] ?? ref,
        };
    },
    get store() {
        return (shipStore ??= createShipStore({
            getConversation, loreStore, designer,
            context: () => shipContext,
            getResearch: ship.getResearch,
            loadEquipment,
        }));
    },
};

const eraBoard = createEraBoard({ link, getContext: () => getConversation().context, element, button, loadData, power, toast, workshop, designer, ship });
// 条目上次落盘时的内容：内容没变就不碰知识书。
let persisted = { key: '', signature: '' };
let boardTimer;
// 扩展设置那一栏里的几个零件。
let settings;

// 改插件的设置并落盘：落盘失败就退回原状，把错误抛给调用处去提示。
async function updateSettings(mutate) {
    const { context } = getConversation();
    const before = structuredClone(context.extensionSettings[KEY]);
    mutate(context.extensionSettings);
    try {
        await persist(context);
    } catch (error) {
        if (before === undefined) delete context.extensionSettings[KEY];
        else context.extensionSettings[KEY] = before;
        throw error;
    }
}

// 酒馆的「会话知识书」按钮亮起：这段会话挂上了一本书。
function markChatBook() {
    document.querySelectorAll('.chat_lorebook_button').forEach(item => item.classList.add('world_set'));
}

// 插件写进知识书的条目：常驻的、工坊的、设计的与舰船的。
const mine = entry => Boolean(residentEntry(entry) || workshopEntry(entry) || designEntry(entry) || entry?.jinhuaShip || entry?.jinhuaShipRoster);

// 撤下一段会话的知识书里插件写的条目。里面的内容是照某一刻的快照算的，插件不管这段会话之后就不再更新，
// 留着就是旧账：不靠插件接着玩这一局，叙事眼前一直是过时的东西。
function retire(key) {
    return key ? loreStore.retire(key, book => clearResident(book) | clearWorkshop(book) | clearWorkshop(book, DESIGN_FLAG) | clearShips(book)).catch(error => console.warn(NAME, error)) : Promise.resolve(false);
}

// 开关拨动之后各处跟着变。关掉时面板收起，写过的条目撤下。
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
    persisted = { key: '', signature: '' };
    void retire(getConversation().key);
}

// 把这一回扫描里插件写的条目摘出去。
function withdraw(sources) {
    for (const list of Object.values(sources)) {
        for (let at = list.length - 1; at >= 0; at--) {
            if (mine(list[at])) list.splice(at, 1);
        }
    }
}

// 按最新快照重算常驻条目与工坊的条目。
// 扫描世界书的时候带着这一回的来源表：先用新内容，变了才写进知识书，新建的条目这一回就带上。
// 启用、停用一支分支之后不带来源表，只把知识书对齐。
async function reconcile(key, context, sources) {
    if (!key) return;
    const managed = sources ? await loreStore.atScan(key, sources) : null;
    // 插件关着，或这段会话不是这张卡的：这一回里的条目摘掉，书里的也删掉。
    if (!power.enabled() || !inCard(context)) {
        if (sources) withdraw(sources);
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
    const statData = link.read()?.data.stat_data;
    // 这一局启用了工坊分支时，索引里带上它们的节点；没有启用就用自带的那一份。
    const index = statData ? indexFor(Engine, data, statData) : data.index;
    const texts = statData ? residentTexts(index, data.details, statData) : {};
    const lore = statData ? [...workshopEntries(index, statData), ...designEntries(index, statData)] : [];
    const signature = JSON.stringify([texts, lore]);
    // 这一回扫描里的旧条目换成新内容，这一回就用得上。
    for (const entry of managed ?? []) {
        const item = residentEntry(entry);
        if (item) entry.content = texts[item] ?? entry.content;
        const mark = workshopEntry(entry) || designEntry(entry);
        const fresh = mark ? lore.find(one => (one[WORKSHOP_FLAG] ?? one[DESIGN_FLAG]) === mark) : null;
        if (!fresh) continue;
        entry.content = fresh.content;
        entry.comment = fresh.comment;
        entry.key = [...fresh.keys];
    }
    if ((persisted.key === key && persisted.signature === signature) || (!managed && !Object.keys(texts).length && !lore.length)) return;
    const { name, book } = await loreStore.edit(key, (book, template) => putResident(book, template, texts)
        | putWorkshop(book, template, lore.filter(one => one[WORKSHOP_FLAG]))
        | putWorkshop(book, template, lore.filter(one => one[DESIGN_FLAG]), DESIGN_FLAG));
    // 知识书在这一回扫描里载入于落盘之前：新建出来的条目要手动带进这一回。
    for (const entry of Object.values(book.entries)) {
        if (!mine(entry) || managed?.some(have => have.uid === entry.uid)) continue;
        const carried = { ...entry, world: name };
        managed?.push(carried);
        sources?.chatLore?.push(carried);
    }
    persisted = { key, signature };
}

// 启用或停用一支分支之后把知识书对齐，不经过世界书扫描。
// 返回有没有对齐成：没成的（书存不下去之类）下一次扫描世界书时会补上。
async function syncLore() {
    const { context, key } = getConversation();
    try {
        await reconcile(key, context, null);
        return true;
    } catch (error) {
        console.warn(NAME, error);
        return false;
    }
}

// 模块并进主干是卡内脚本每回结算做的事。面板重读快照之前兜一道（见 workshop.mjs 的 merge）：删楼、换 swipe 之后
// 最新一楼的快照是早先算下的，这一局装着、那一楼上却没有的分支补着并进去——开了局只往里并，不出去。
// retry 为真是打开面板的时候：上一回没补上的不管它，再试一回。不是这张卡的会话没有这一局，不碰。
async function alignModule(retry = false) {
    if (!power.enabled() || !inCard(getConversation().context)) return;
    try {
        const opened = await workshop.open();
        await opened.merge(retry);
    } catch (error) {
        console.warn(NAME, error);
    }
    try {
        const made = await designer.open();
        await made.merge(retry);
    } catch (error) {
        console.warn(NAME, error);
    }
}

// 时代盘开着时，消息有变动就重读快照。变量写回比渲染事件晚半步，所以缓一缓再读。
function scheduleBoard() {
    clearTimeout(boardTimer);
    boardTimer = setTimeout(() => {
        void alignModule().then(() => {
            if (eraBoard.visible) eraBoard.refresh();
        });
    }, 350);
}

// 打开一段会话：属于本卡的，把它的知识书备好；不归插件管的，把早先写进去的条目撤下。
function prepareChat() {
    const { context, key } = getConversation();
    if (!key) return Promise.resolve();
    if (power.enabled() && inCard(context)) return loreStore.ensure(key).catch(error => console.warn(NAME, error));
    return retire(key);
}

async function openPanel(event) {
    if (!power.enabled()) return;
    const opening = eraBoard.open(event);
    void alignModule(true).then(() => eraBoard.refresh());
    return opening;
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
                const { context, key } = getConversation();
                await reconcile(key, context, sources);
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
