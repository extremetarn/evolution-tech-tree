// 进化科研台 · 会话知识书
//
// 常驻条目写在本会话自己的知识书里：一局一本，名字按会话算，绑在这段会话上，开聊天时由酒馆原样载入。
// 这里管书的建、读、改、撤，以及扫描世界书时把这一本书的条目带进那一回；条目里写什么由 resident.mjs 算。
//
// 书上记着它属于哪段会话。带记号的书与条目由这里增删改，别的一概不碰。
// 书名、会话元数据里的键与书上的记号沿用群星科研台的：本扩展从它分出来，
// 早先的版本给同一段会话建过的书照样认得，旧版留在里面的条目顺手清掉。

const TAG = '进化科研台';
// 酒馆登记会话知识书的地方：会话元数据上的这一项。
const WORLD_KEY = 'world_info';
const LINK = 'stellarisChatFleet';
const OWNED_BY = 'sttFleetFor';
// 旧版给每段会话写过两条群星科研台的常驻条目，这张卡的会话里用不上。
const LEGACY_FLAGS = ['sttRoster', 'sttRepeatableLore'];

const loadWorldInfo = () => import('/scripts/world-info.js');

export function bookName(key) {
    let hash = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(key)) {
        hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
    }
    return '进化科研台-' + hash.toString(16).padStart(16, '0');
}

// 这段会话登记过的知识书；没有登记过返回 null。
export function linked(context, key) {
    const found = context.chatMetadata?.[LINK];
    return found?.key === key && found.name ? found : null;
}

const isLegacy = entry => LEGACY_FLAGS.some(flag => entry?.[flag]);

export function createLoreStore(getConversation, { worldInfo = loadWorldInfo, onBound } = {}) {
    let pending = Promise.resolve();
    let loading;

    function api() {
        loading ??= Promise.resolve().then(worldInfo).catch(error => {
            loading = undefined;
            throw error;
        });
        return loading;
    }

    // 读写排成一队：两次改书挤在一起时，后一次读到的是前一次写完的。
    function enqueue(task) {
        const result = pending.then(task, task);
        pending = result.catch(() => {});
        return result;
    }

    function current(expectedKey) {
        const active = getConversation();
        if (!active.key || (expectedKey && active.key !== expectedKey)) throw new Error('会话已切换或尚未打开。');
        return active;
    }

    async function request(context, endpoint, payload) {
        const response = await fetch('/api/worldinfo/' + endpoint, {
            method: 'POST', headers: context.getRequestHeaders(), body: JSON.stringify(payload),
        });
        if (!response.ok) throw new Error(`会话知识书${endpoint === 'edit' ? '保存' : '读取'}失败（HTTP ${response.status}）。`);
        return await response.json();
    }

    async function save(context, name, data, world) {
        const result = await request(context, 'edit', { name, data });
        if (result.ok !== true) throw new Error('酒馆未确认会话知识书保存。');
        world.worldInfoCache?.set(name, data);
        try {
            await context.eventSource.emit(context.eventTypes.WORLDINFO_UPDATED, name, data);
        } catch (error) {
            console.warn(TAG, '会话知识书已写入，编辑器刷新失败', error);
        }
    }

    // 取这段会话的知识书：头一回用就建一本，并绑到这段会话上。返回书名、书与酒馆的世界书接口。
    async function ensureBook(expectedKey) {
        const world = await api();
        const { context, key } = current(expectedKey);
        const name = linked(context, key)?.name ?? bookName(key);
        const stored = await (context.loadWorldInfo ?? world.loadWorldInfo)(name);
        current(key);
        if (!stored || typeof stored !== 'object' || !stored.entries || Array.isArray(stored.entries)) {
            throw new Error('会话知识书读不出来。');
        }
        const book = structuredClone(stored);
        const created = book[OWNED_BY] !== key;
        if (created) {
            if (book[OWNED_BY] || Object.keys(book.entries).length) throw new Error('会话知识书的名字被别的会话占着。');
            book[OWNED_BY] = key;
        }
        for (const [uid, entry] of Object.entries(book.entries)) {
            if (isLegacy(entry)) delete book.entries[uid];
        }
        if (JSON.stringify(book) !== JSON.stringify(stored)) await save(context, name, book, world);
        if (created) {
            try {
                await (context.updateWorldInfoList ?? world.updateWorldInfoList)();
            } catch (error) {
                console.warn(TAG, '知识书列表刷新失败', error);
            }
        }

        const live = current(key);
        const metadata = live.context.chatMetadata;
        const native = metadata[WORLD_KEY];
        // 会话还没绑知识书，或绑着的仍是分叉前那段会话的这本书，才换成这一本；玩家自己绑了别的书的不动。
        const bind = !native || (metadata[LINK]?.name === native && metadata[LINK].key !== key);
        if (metadata[LINK]?.key !== key || metadata[LINK]?.name !== name || bind) {
            const oldLink = metadata[LINK];
            metadata[LINK] = { key, name };
            if (bind) metadata[WORLD_KEY] = name;
            try {
                await live.context.saveMetadata();
            } catch (error) {
                if (oldLink === undefined) delete metadata[LINK];
                else metadata[LINK] = oldLink;
                if (native === undefined) delete metadata[WORLD_KEY];
                else metadata[WORLD_KEY] = native;
                throw error;
            }
            if (bind && getConversation().key === key) onBound?.(key, name);
        }
        return { name, book, world };
    }

    return {
        // 建好并绑上这段会话的知识书，返回书名。
        ensure: key => (key ? enqueue(async () => (await ensureBook(key)).name) : Promise.resolve('')),

        // 改这本书：mutate 收到书与酒馆新建条目的模板，返回是否有改动，有改动才写盘。返回改后的书。
        edit(key, mutate) {
            return enqueue(async () => {
                const { name, world } = await ensureBook(key);
                const { context } = current(key);
                const book = await request(context, 'get', { name });
                const live = current(key);
                if (book?.[OWNED_BY] !== key) throw new Error('会话知识书已变更，请重试。');
                if (mutate(book, world.newWorldInfoEntryTemplate)) await save(live.context, name, book, world);
                return { name, book };
            });
        },

        // 撤下这本书里的条目：clear 收到书，摘掉要摘的，返回有没有摘下东西。这段会话没登记过知识书就什么都不做。
        retire(key, clear) {
            return enqueue(async () => {
                const { context } = getConversation();
                if (!key || !linked(context, key)) return false;
                const { name, book, world } = await ensureBook(key);
                if (!clear(book)) return false;
                await save(current(key).context, name, book, world);
                return true;
            });
        },

        // 这一回扫描里属于这本书的条目。书绑在会话上时酒馆已经载入，从来源表里认出来就是；
        // 会话绑的是别的书时读出来补进来源表，这一回照样用得上。这段会话没有书返回 null。
        async atScan(expectedKey, sources) {
            const { context, key } = getConversation();
            const book = key === expectedKey ? linked(context, key) : null;
            if (!book) return null;
            const mine = () => Object.values(sources).flat().filter(entry => entry.world === book.name);
            if (!mine().length && context.chatMetadata?.[WORLD_KEY] !== book.name) {
                const world = await api();
                const stored = await (context.loadWorldInfo ?? world.loadWorldInfo)(book.name);
                if (getConversation().key !== key || stored?.[OWNED_BY] !== key) return null;
                sources.chatLore.push(...Object.values(stored.entries).map(entry => ({ ...entry, world: book.name })));
            }
            return mine();
        },
    };
}
