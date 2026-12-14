// 进化科研台 · 工坊
//
// 创意工坊是挂在玩家自己的 Cloudflare 上的一个站点：玩家把自己写的树分支传上去，别人浏览、下载、启用。
// 这里是与站点往来、分支的启用与停用、把这一局长出来的新枝打包成一支分支；界面在 shop.mjs 里，
// 写进知识书的条目在 workshop-lore.mjs 里。
//
//   设置   工坊地址、作者名与作者密钥，存在酒馆的扩展设置里；另有最近启用过的几支
//   往来   列表、详情、上传、举报，与管理（总览、读分支、隐藏、删除、处理举报）；超时与错误都翻成给玩家看的话
//   启用   核对（与服务端同一套规矩）→ 记进这一局的模块（会话的元数据，每支一个开关）→ 开了局的另把并进主干的那一份
//         经 MVU 写进最新一楼的快照；往后每回结算，卡内脚本把模块并进 科研.$工坊
//   本机   自己写的分支存在插件的设置里（readLocal／keepLocal），不传到工坊也能启用
//   导出   这一局长出来的新枝 → 一支分支包

import * as Engine from './engine.mjs';
import { BRANCH_FORMAT, BRANCH_SCHEMA, ID_PATTERN, LIMITS, branchState, checkBranch } from './branch.mjs';

const NAME = '进化科研台';
// 官方工坊的地址；设置里可以换成自己搭的。
export const DEFAULT_SERVER = 'https://jinhua-workshop.pages.dev';
const KEY = 'jinhuaTechTree';
const TIMEOUT = 15000;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// 一支分支不能启用的缘由：message 是给玩家看的一句话，problems 是逐条的毛病。
export class Refused extends Error {
    constructor(message, problems = []) {
        super(message);
        this.name = 'Refused';
        this.problems = problems;
    }
}

// ---------- 设置 ----------
//   server  工坊地址
//   name    作者名：上传时署在分支上的名字
//   key     作者密钥：上传时带着它，往后改这一支、传新版本也要它

export function readWorkshop(settings) {
    const saved = isObject(settings?.[KEY]) && isObject(settings[KEY].workshop) ? settings[KEY].workshop : {};
    return {
        server: typeof saved.server === 'string' && saved.server.trim() ? saved.server.trim() : DEFAULT_SERVER,
        name: typeof saved.name === 'string' ? saved.name.trim().slice(0, LIMITS.author) : '',
        key: typeof saved.key === 'string' ? saved.key.trim() : '',
    };
}

export function writeWorkshop(settings, patch) {
    if (!isObject(settings[KEY])) settings[KEY] = {};
    const next = { ...readWorkshop(settings), ...patch };
    // 地址与作者名写得不对的不存；密钥只存合格的。
    settings[KEY].workshop = {
        server: safeServer(next.server),
        name: String(next.name ?? '').trim().slice(0, LIMITS.author),
        key: validAuthorKey(next.key) ? String(next.key).trim() : '',
    };
    return settings[KEY].workshop;
}

// 地址写得不对时退回官方的那一个，不让一个坏地址把设置存坏。
function safeServer(text) {
    try {
        return cleanServer(text);
    } catch (error) {
        return DEFAULT_SERVER;
    }
}

// 工坊地址：去掉末尾的斜杠，只认 http 与 https。
export function cleanServer(text) {
    const value = String(text ?? '').trim().replace(/\/+$/, '');
    let url;
    try {
        url = new URL(value);
    } catch (error) {
        throw new Error('工坊地址要写成完整网址，例如 https://jinhua-workshop.pages.dev');
    }
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('工坊地址只认 http 与 https。');
    return url.origin + url.pathname.replace(/\/+$/, '');
}

// ---------- 最近启用过的 ----------
// 工坊分支是跟着一局走的，换了一局要重新启用。这里记下最近启用过的几支：只有编号、版本与名字，分支本身还在工坊里。
// 工坊的「已启用」页里照这份名单可以一键带进新的一局。至多记 12 支。

const RECENT = 12;

export function readRecent(settings) {
    const saved = isObject(settings?.[KEY]) && Array.isArray(settings[KEY].recent) ? settings[KEY].recent : [];
    const out = [];
    for (const item of saved) {
        if (!isObject(item) || !ID_PATTERN.test(String(item.id)) || !Number.isInteger(item.version) || item.version < 1) continue;
        if (out.some(have => have.id === item.id)) continue;
        out.push({
            id: item.id, version: item.version,
            name: String(item.name ?? '').trim().slice(0, LIMITS.name),
            author: String(item.author ?? '').trim().slice(0, LIMITS.author),
            server: typeof item.server === 'string' ? item.server.slice(0, 200) : '',
        });
        if (out.length === RECENT) break;
    }
    return out;
}

// 启用了一支之后：记到最前面，同一支只留最新的一条。
export function remember(recent, item) {
    return [item, ...recent.filter(have => have.id !== item.id)].slice(0, RECENT);
}

export function writeRecent(settings, recent) {
    if (!isObject(settings[KEY])) settings[KEY] = {};
    settings[KEY].recent = recent.map(({ id, version, name, author, server }) => ({ id, version, name, author, server }));
}

// 作者密钥：本机起的一串随机数。上传时带着它，往后改这一支、传新版本也要它；不存到别处，丢了就改不了。
export function newAuthorKey(random = globalThis.crypto?.getRandomValues?.bind(globalThis.crypto)) {
    const bytes = new Uint8Array(24);
    if (typeof random === 'function') random(bytes);
    else for (let at = 0; at < bytes.length; at++) bytes[at] = Math.floor(Math.random() * 256);
    return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function validAuthorKey(key) {
    return /^[0-9a-f]{48}$/.test(String(key ?? '').trim());
}

// 分支的编号：本机导入的文件没有编号，这里起一个，与服务端发的是一个样子。
export function newBranchId(random) {
    return newAuthorKey(random).slice(0, 12);
}

// ---------- 本机的分支 ----------

// 自己写的、从文件读进来的分支存在插件的设置里：不传到工坊也能启用到这一局，同一个账号换一台设备也还在。
// 每一支：编号（本机起的，与服务端发的一个样子）、版本（内容每存得不同就加一）、存下的时刻、分支包；
// 传过工坊的另记着工坊那边的编号与地址，往后从这一支再传就是给它传新版本。
// 插件的设置是跟着整个酒馆一起存盘的，不放太多：至多 30 支、合计 150 万字。
const LOCAL = { branches: 30, size: 1500000 };

export function readLocal(settings) {
    const saved = isObject(settings?.[KEY]) && Array.isArray(settings[KEY].local) ? settings[KEY].local : [];
    const out = [];
    for (const item of saved) {
        if (out.length === LOCAL.branches) break;
        if (!isObject(item) || !ID_PATTERN.test(String(item.id)) || !isObject(item.pkg) || !Array.isArray(item.pkg.nodes)) continue;
        if (out.some(have => have.id === item.id)) continue;
        const remote = isObject(item.remote) && ID_PATTERN.test(String(item.remote.id)) && typeof item.remote.server === 'string' && item.remote.server
            ? { id: String(item.remote.id), server: item.remote.server.slice(0, 200) }
            : null;
        out.push({
            id: item.id, pkg: item.pkg,
            version: Number.isInteger(item.version) && item.version > 0 ? item.version : 1,
            saved: Number.isFinite(item.saved) ? item.saved : 0,
            remote,
        });
    }
    return out;
}

export function writeLocal(settings, local) {
    if (!isObject(settings[KEY])) settings[KEY] = {};
    settings[KEY].local = local.map(({ id, version, saved, pkg, remote }) => ({ id, version, saved, pkg, ...(remote ? { remote } : {}) }));
}

// 一支分支包在清单里占多少字。
const width = pkg => JSON.stringify(pkg).length;

// 存一支进本机的清单，返回新的清单：内容与上回存下的不同，版本加一；相同就只改存下的时刻。
// 存不下（支数或字数到了上限）抛出缘由。
export function keepLocal(list, id, pkg, now = Date.now()) {
    const before = list.find(item => item.id === id);
    const same = Boolean(before) && JSON.stringify(before.pkg) === JSON.stringify(pkg);
    const item = { id, pkg: structuredClone(pkg), version: before ? before.version + (same ? 0 : 1) : 1, saved: now, remote: before?.remote ?? null };
    const rest = list.filter(have => have.id !== id);
    const size = rest.reduce((sum, have) => sum + width(have.pkg), 0) + width(item.pkg);
    if (size > LOCAL.size) throw new Error(`本机的分支存满了（合计至多 ${LOCAL.size / 10000} 万字）：删掉几支不用的再存。`);
    if (!before && rest.length >= LOCAL.branches) throw new Error(`本机至多存 ${LOCAL.branches} 支分支：删掉几支不用的再存。`);
    return [item, ...rest];
}

// 传到工坊之后记下工坊那边的编号与地址。
export function linkLocal(list, id, remote) {
    return list.map(item => (item.id === id ? { ...item, remote: { id: remote.id, server: remote.server } } : item));
}

// ---------- 往来 ----------

// 与工坊站点往来。每一回都限时；应答读不懂、站点报错、连不上，都翻成一句话抛出来。
// key 是作者密钥，admin 是管理密钥：管理密钥只在这一回请求的头里带着，不进设置、不进日志。
// 三样东西在工坊上的路径：分支是不规则的那个复数，组件与设计是加一个 s。
const SHELVES = { branch: 'branches', component: 'components', design: 'designs' };
export function createWorkshopApi({ server, fetch: request = globalThis.fetch, timeout = TIMEOUT }) {
    const base = cleanServer(server);
    // 请求头里放得下的只有拉丁字母与常见符号：密钥里带了中文的，浏览器发不出去。这里直接说清楚，不报成连不上。
    const fits = value => ![...String(value)].some(char => char.charCodeAt(0) > 255);

    async function call(path, { method = 'GET', body, key, admin = '' } = {}) {
        if ([key, admin].some(value => value && !fits(value))) throw new Refused('密钥里只能有英文字母、数字与符号，不能带中文。');
        const control = new AbortController();
        const timer = setTimeout(() => control.abort(), timeout);
        let response;
        try {
            response = await request(base + path, {
                method, signal: control.signal,
                headers: {
                    Accept: 'application/json',
                    ...(body ? { 'Content-Type': 'application/json' } : {}),
                    ...(key ? { 'X-Author-Key': key } : {}),
                    ...(admin ? { 'X-Admin-Key': admin } : {}),
                },
                body: body ? JSON.stringify(body) : undefined,
            });
        } catch (error) {
            if (error?.name === 'AbortError') throw new Error(`工坊没有应答（等了 ${Math.max(1, Math.round(timeout / 1000))} 秒）：${base}`);
            throw new Error(`连不上工坊（${base}）：${error?.message ?? error}`);
        } finally {
            clearTimeout(timer);
        }
        let data;
        try {
            data = await response.json();
        } catch (error) {
            throw new Error(`工坊的应答读不懂（HTTP ${response.status}）：这里可能不是一个工坊站点。`);
        }
        if (!response.ok) throw new Refused(data?.error ?? `工坊出错（HTTP ${response.status}）。`, Array.isArray(data?.problems) ? data.problems.map(String) : []);
        return data;
    }

    const query = entries => new URLSearchParams(Object.entries(entries).filter(([, value]) => value !== '' && value !== undefined)).toString();
    return {
        base,
        contract: () => call('/api/contract'),
        list: ({ q = '', kind = '', sort = 'new', page: at = 1 } = {}) => call('/api/branches?' + query({ q, kind, sort, page: at })),
        packs: ({ q = '', page = 1 } = {}) => call('/api/packs?' + query({ q, page })),
        pack: (id, count = false) => call('/api/packs/' + encodeURIComponent(id) + (count ? '' : '?count=0')),
        publishPack: (pkg, key, id = '') => call('/api/packs', { method: 'POST', body: { pkg, id }, key }),
        reportPack: (id, text) => call('/api/packs/' + encodeURIComponent(id) + '/report', { method: 'POST', body: { text } }),
        branch: id => call('/api/branches/' + encodeURIComponent(id)),
        // 上传一支分支。id 写着的时候是给那一支传新版本：要带着它原作者的密钥。
        upload: (pkg, key, id = '') => call('/api/branches', { method: 'POST', body: { pkg, ...(id ? { id } : {}) }, key }),
        report: (id, text) => call('/api/branches/' + encodeURIComponent(id) + '/report', { method: 'POST', body: { text } }),
        // 组件与设计：路由与分支全同，各是一套（kind 是 component 或 design）。列表可按设计器筛；
        // 详情带 count=0 是不算下载的读法；上传时可以一并带上封面，id 写着时是给那一件传新版本。
        listWorks: (kind, { q = '', designer = '', category = '', sort = 'new', page: at = 1 } = {}) => call(`/api/${kind}s?` + query({ q, designer, category, sort, page: at })),
        work: (kind, id, { count = true } = {}) => call(`/api/${kind}s/${encodeURIComponent(id)}${count ? '' : '?count=0'}`),
        uploadWork: (kind, pkg, key, { id = '', cover } = {}) => call(`/api/${kind}s`, { method: 'POST', body: { pkg, ...(id ? { id } : {}), ...(cover ? { cover } : {}) }, key }),
        // 封面：给已经传上去的那一件换一张、去掉。kind 是 branch、component 或 design；body 是 { cover, thumb } 两张 data URL。
        setCover: (kind, id, cover, key) => call(`/api/${SHELVES[kind]}/${encodeURIComponent(id)}/cover`, { method: 'POST', body: cover, key }),
        dropCover: (kind, id, key) => call(`/api/${SHELVES[kind]}/${encodeURIComponent(id)}/cover`, { method: 'DELETE', key }),
        // 管理：总览、读一支分支的内容（隐藏着的也读得到，不算下载）、隐藏或放开、删除、处理完一条举报。
        adminOverview: admin => call('/api/admin', { admin }),
        adminBranch: (admin, id) => call('/api/admin/branches/' + encodeURIComponent(id), { admin }),
        adminAct: (admin, body) => call('/api/admin', { method: 'POST', body, admin }),
        // 管理页读一样东西的内容：kind 是 branch、component 或 design（隐藏着的也读得到，不算下载）。
        adminItem: (admin, kind, id) => call(`/api/admin/items/${kind}/${encodeURIComponent(id)}`, { admin }),
    };
}

// ---------- 启用与停用 ----------

// 一个分支包读成对象：文件里的文字、对象都认。
export function readPackage(pkg) {
    if (isObject(pkg)) return pkg;
    if (typeof pkg !== 'string') throw new Refused('这不是一支分支。');
    try {
        return JSON.parse(pkg.replace(/^\uFEFF/, ''));
    } catch (error) {
        throw new Refused('这个文件读不出分支：它不是一份写得完整的 JSON。');
    }
}

// 这一支分支里的名字：节点的名字与别名、解锁出来的东西的名字与别名、自带条目的触发词。写成「X」的在另一支分支里已经有了。
function reserveNames(taken, current, id) {
    const reserve = (name, branch) => { if (name && !taken.has(name)) taken.set(name, branch.名); };
    for (const [other, branch] of Object.entries(current)) {
        if (other === id) continue;
        for (const row of branch.节点) {
            const ws = row[7]?.ws ?? {};
            reserve(row[1], branch);
            for (const alias of ws.a ?? []) reserve(alias, branch);
            for (const thing of ws.d ?? []) for (const name of [thing[0], ...(thing[1] ?? [])]) reserve(name, branch);
        }
        for (const item of branch.条目 ?? []) for (const key of item.键 ?? []) reserve(key, branch);
    }
}

function clashesOf(checked, current, id, taken = new Map()) {
    reserveNames(taken, current, id);
    if (!taken.size) return [];
    const out = [];
    const hit = (name, where) => {
        const owner = taken.get(name);
        if (owner !== undefined) out.push(`${where}的「${name}」在这一局已经启用的「${owner}」里已经有了：两支里的名字不能重样。`);
    };
    for (const node of checked.nodes) {
        const where = node.name ? `节点「${node.name}」` : `节点「${node.id}」`;
        hit(node.name, where);
        for (const alias of node.aliases) hit(alias, where);
        for (const thing of node.unlock) {
            hit(thing.name, `「${thing.name}」`);
            for (const alias of thing.aliases) hit(alias, `「${thing.name}」`);
        }
    }
    for (const item of checked.lore) for (const key of item.keys) hit(key, '自带的条目');
    return out;
}

// 启用一支分支之前的核对：格式与规矩（与服务端同一套），再看这一局还装不装得下、跟已经装着的重不重名。
// current 是这一局已经装着的那一份；通不过的抛出缘由，通过的返回整份清单与几句提醒。
export function admit(pkg, { id, version = 1, contract, current = {} }) {
    if (!ID_PATTERN.test(String(id))) throw new Refused('分支的编号不对，启用不了。');
    const source = readPackage(pkg);
    const checked = checkBranch(source, contract);
    if (checked.problems.length) throw new Refused(`这支分支有 ${checked.problems.length} 处不合格，不能启用。`, checked.problems);
    if (!Number.isInteger(version) || version < 1) throw new Refused('分支的版本号不对。');
    // 同一局里几支分支的名字要错开：写到一个名字，引擎与知识书只认得出一件东西。
    const clashes = clashesOf(checked, current, id);
    if (clashes.length) throw new Refused(`这支分支有 ${clashes.length} 处与这一局已经启用的分支重名，不能一起启用。`, clashes);
    const merged = { ...current, [id]: branchState(id, version, checked) };
    if (!Engine.workshopOk(merged)) throw new Refused('这份工坊清单有不合格的内容。');
    const next = Engine.workshopOf(merged);
    const warnings = [];
    const made = String(source.meta?.contract ?? '').trim();
    if (made && made !== contract.build) warnings.push(`这支分支是对着另一版树（${made}）做的，个别前置或词条可能对不上。`);
    if (id in current) warnings.push(current[id]?.版本 === version ? '这一局里已经装着这一支。' : `已经装着这一支，换成了第 ${version} 版。`);
    return { list: next, warnings, checked };
}

// 一次校验整包，跨分支重名只需建一次索引。重复应用不会换掉本局里的作品。
export function admitPack(entries, { contract, current = {}, live = false }) {
    const list = { ...current };
    const taken = new Map();
    const warnings = [];
    const ids = new Set();
    for (const { id, version } of entries) {
        if (!ID_PATTERN.test(id) || !Number.isSafeInteger(version) || version < 1 || ids.has(id))
            throw new Refused('整合包中的分支编号或版本有误，或重复收录。');
        ids.add(id);
        delete list[id];
    }
    reserveNames(taken, list);
    for (const { id, version, pkg } of entries) {
        const checked = checkBranch(pkg, contract);
        if (checked.problems.length) throw new Refused('分支 ' + id + ' 校验失败。', checked.problems);
        const conflicts = clashesOf(checked, {}, id, taken);
        if (conflicts.length) throw new Refused('整合包中的分支与本局或包内其他分支重名。', conflicts);
        const state = Engine.workshopOf({ [id]: branchState(id, version, checked) })[id];
        if (!state || state.节点.length !== checked.nodes.length) throw new Refused('分支数据不完整。');
        if (current[id] && (live || current[id].版本 === version) && JSON.stringify(current[id]) !== JSON.stringify(state))
            throw new Refused('「' + current[id].名 + '」与已启用的版本或内容不同，不能覆盖。');
        if (pkg.meta?.contract && pkg.meta.contract !== contract.build) warnings.push(state.名 + ' 使用了另一版科技树。');
        list[id] = state;
        reserveNames(taken, { [id]: state });
    }
    if (!Engine.workshopOk(list)) throw new Refused('整合包不完整，未应用。');
    return { list, warnings };
}

function checkCapacity(chat, list) {
    if (chat.supportsPacks?.() !== false) return;
    const branches = Object.values(list);
    if (branches.length > 12 || branches.reduce((v, branch) => v + branch.节点.length, 0) > 240 || JSON.stringify(list).length > 400000)
        throw new Refused('当前角色卡只能容纳 12 支、240 个节点、40 万字。请先更新到 V1.2。');
}

// 停用一支分支之后的清单。
export function retract(current, id) {
    const next = { ...current };
    delete next[id];
    return next;
}

// 这一刻变量树里并进来的清单：从一份快照里读出来，规范成规定的样子。
export function enabledOf(statData) {
    return Engine.workshopOf(statData?.科研?.$工坊);
}

// 启用、停用与兜底都走这里。创意工坊是个独立的模块：这一局装着哪几支、每支的内容记在会话的元数据里，每支一个开关。
//   还没开局   开关只动模块。这一局还没有写得住的快照（第 0 楼上的那一笔，载入时就没了），装着的分支落笔那一回
//              由卡内脚本并进这一局。启用、停用、换成工坊上的新版本都随你。
//   开了局     启用：先记进模块，再把并进主干的那一份经 MVU 写进最新一楼的快照，时代盘与知识书当下就对得上；
//              往后每回结算卡内脚本照样把模块并进来，删楼、换 swipe 也不走样。只能再开：取不下，也不换版本——
//              分支的节点也许已经研究了一半、长在叙事里，中途撤走或换掉，故事就接不上。要换装哪几支，新开一局。
// chat 是模块记在会话里的几样（读写会话的元数据在 index.js）：
//   stored()        这段会话装着的分支内容（编号 → 那一份）
//   keep(id, state) 把一支分支的内容存进这段会话；存不下就抛出
//   drop(id)        把一支分支从这段会话里去掉
export function createWorkshop({ link, contract, current, sync, chat = {} }) {
    const same = (one, two) => JSON.stringify(one) === JSON.stringify(two);
    const stored = () => chat.stored?.() ?? {};
    // 这一局开没开局：快照上写着时代就是开了。
    const opened = () => {
        const statData = link.read?.()?.data.stat_data;
        return Boolean(String(statData?.科研?.$时代 ?? '') || String(statData?.文明?.时代 ?? ''));
    };
    // 并进主干之后的那一份：变量树里已经有的，加上模块里装着的（同一支以模块为准）。
    const merged = () => Engine.workshopOf({ ...current(), ...stored() });
    // 上一回没写进去的那一份：兜底的那一道（merge）遇上同一份不再反复试，等模块或快照变了再说。
    let missed = '';

    // 把一份清单经 MVU 写进最新一楼的快照，再把知识书里的条目对齐。
    // add 是 insert 的意思：键还没有的旧局里也写得进，已经有了就覆盖。返回没写进去的缘由，写进去了是空串。
    async function commit(list) {
        missed = JSON.stringify(list);
        try {
            await link.write([{ op: 'add', path: '/科研/$工坊', value: list }]);
        } catch (error) {
            console.warn(NAME, error);
            return error.message;
        }
        await sync?.();
        if (same(list, current())) missed = '';
        return missed ? '卡内脚本没有受理' : '';
    }

    return {
        async enablePack(entries, { session, saveLibrary } = {}) {
            const guard = () => {
                if (session !== chat.session?.()) throw new Refused('会话已切换，请回到目标会话重新应用。');
            };
            guard();
            const live = opened();
            const before = live ? merged() : Engine.workshopOf(stored());
            const { list, warnings } = admitPack(entries, { current: before, contract, live });
            checkCapacity(chat, list);
            const undo = await saveLibrary?.();
            try {
                guard();
                if (live !== opened() || !same(before, live ? merged() : Engine.workshopOf(stored())))
                    throw new Refused('应用期间本局已发生变化，请重试。');
                if (entries.length && !same(list, before)) await chat.keepAll(list);
            } catch (error) {
                await undo?.();
                throw error;
            }
            if (entries.length && live && !same(list, current())) {
                try {
                    guard();
                    const why = await commit(list);
                    if (why) warnings.push('整包已保存，变量将在下次结算同步。' + why);
                } catch (error) {
                    warnings.push('整包已保存，重新打开目标会话后同步。' + error.message);
                }
            }
            return { list, warnings };
        },
        enable: async (pkg, { id, version = 1 }) => {
            const live = opened();
            const before = live ? merged() : Engine.workshopOf(stored());
            if (live && before[id] && before[id].版本 !== version) {
                throw new Refused(`这一局里已经开着「${before[id].名}」的第 ${before[id].版本} 版。开了局只能再开，不换版本：要用第 ${version} 版，新开一局。`);
            }
            const { list, warnings } = admit(pkg, { id, version, contract, current: before });
            checkCapacity(chat, list);
            await chat.keep?.(id, list[id]);
            // 开了局：让盘面当下就对得上。写不进去也不算启用失败——这一支已经在模块里了，下一回结算卡内脚本照样并进来。
            if (live && !same(list, current())) {
                const why = await commit(list);
                if (why) warnings.push(`这一局的变量这一回没有写进去（${why}）：这一支已经装在这一局里，下一回结算时并进来。`);
            }
            return { list, warnings };
        },
        disable: async id => {
            if (opened()) throw new Refused('开了局只能再开，分支取不下：要换装哪几支，新开一局。');
            await chat.drop?.(id);
            return retract(Engine.workshopOf(stored()), id);
        },

        // 兜一道（index.js 的 alignModule 每回重读快照之前调）：这一局开着、模块里装着而最新一楼的快照里没有的，补着并进去。
        // 删楼之后最新一楼是早先算下的快照，这一道用得上。写不进去的同一份不反复试；玩家打开面板时再来一回（retry）。
        // 返回有没有写进去。
        async merge(retry = false) {
            if (!opened()) return false;
            const wanted = merged();
            if ((!retry && missed === JSON.stringify(wanted)) || same(current(), wanted)) return false;
            return !(await commit(wanted));
        },
    };
}

// ---------- 导出 ----------

// 一颗新枝落在哪条泳道上：部件归血统线或种族，科技归科技或就近的工程学，思想归市政或就近的社会学。
function laneOf(type, era, parent, index) {
    const scope = era?.scope ?? [];
    if (type === 'part') {
        return scope.includes('BLOOD') && ['BLOOD', 'ADAPT', 'TRUNK'].includes(index.byId.get(parent)?.field ?? '') ? 'BLOOD' : 'SPECIES';
    }
    if (type === 'tech') return [era?.act === 'wasteland' ? 'WASTE' : '', era?.act === 'stars' ? 'E' : '', 'TECH'].find(lane => lane && scope.includes(lane)) ?? '';
    return [era?.act === 'stars' ? 'S' : '', 'CIVIC'].find(lane => lane && scope.includes(lane)) ?? '';
}

// 研究量：这一局里排定的花费；没排过的按那条泳道基准产出的一倍半。
function costOf(grown, lane, era, index) {
    const meter = index.catalog.lanes?.[lane]?.meter || '科研产出';
    const base = Number(era?.baseline?.[meter] ?? 250);
    const cost = Number(grown.花费) > 0 ? Number(grown.花费) : Math.round(base * 1.5) || 250;
    return Math.min(LIMITS.cost, Math.max(1, Math.round(cost)));
}

const TECH_BASE = ['TECH', 'STEAM', 'DIESEL', 'ATOMIC', 'CYBER', 'WASTE', 'P', 'S', 'E', 'ME'];
const local = key => 'g' + String(key).replace(/^枝/, '');

// 把这一局长出来的新枝打包成一支分支。picked 是挑中的新枝编号（枝3 这样的）；meta 是分支名、简介、作者与说明。
// 挂不到工坊规矩里的新枝不收，缘由记在 skipped 里；收下的再过一遍与服务端同一套的核对，毛病记在 problems 里。
export function packageOf(tree, picked, meta, index, contract) {
    const grown = tree?.科研?.$新枝 ?? {};
    const usable = new Map();
    const skipped = [];
    // 头一遍看哪些收得下；父节点自己都没收下的，后面不能再指着它。
    for (const key of picked) {
        const item = grown[key];
        if (!isObject(item)) continue;
        const why = `「${item.名称 || key}」`;
        const type = { 部件: 'part', 科技: 'tech', 思想: 'thought' }[item.类型];
        const era = index.eras.get(item.时代);
        if (!type || !era || era.kind === 'ascension') {
            skipped.push(`${why}所在的时代挂不上工坊的分支。`);
            continue;
        }
        const lane = laneOf(type, era, item.父节点, index);
        if (!lane) {
            skipped.push(`${why}在${era.name}没有合适的泳道。`);
            continue;
        }
        usable.set(key, { item, type, era, lane });
    }
    const nodes = [...usable].map(([key, { item, type, era, lane }]) => {
        const base = index.byId.get(item.父节点);
        // 前置：父节点是另一颗收下的新枝、且是同一类的，就指它（分支里的前置要同类，局里跨类挂的在这里断开）；
        // 是树上原有的节点，类型挂得对才留着；都不对的当成没有前置。
        const parent = base && (type === 'part' ? contract.evolution.includes(base.id) : type === 'tech' ? TECH_BASE.includes(base.field) : ['CIVIC', 'S'].includes(base.field))
            ? item.父节点 : '';
        const inner = usable.get(item.父节点)?.type === type ? item.父节点 : '';
        const entry = [item.缘起 ? `缘起：${String(item.缘起).trim()}` : '', item.留于纪年 ? `留于${item.留于纪年}。` : ''].filter(Boolean).join('\n');
        return {
            id: local(key),
            name: String(item.名称 ?? '').trim().slice(0, LIMITS.name),
            type, subtype: type === 'thought' ? String(item.小类 ?? '').trim() : '', era: era.id, lane,
            cost: type === 'part' ? 30 : costOf(item, lane, era, index),
            requires: inner || parent ? [[inner ? local(inner) : parent]] : [],
            effects: { ...item.效果 },
            summary: String(item.说明 ?? '').trim().slice(0, LIMITS.summary),
            entry,
            unlock: [],
        };
    });
    const pkg = {
        format: BRANCH_FORMAT, schema: BRANCH_SCHEMA,
        meta: {
            name: String(meta?.name ?? '').trim(), summary: String(meta?.summary ?? '').trim(),
            description: String(meta?.description ?? '').trim(), author: String(meta?.author ?? '').trim(), contract: contract.build,
        },
        lore: [],
        nodes,
    };
    const kind = new Set(nodes.map(node => node.type));
    return {
        pkg, skipped, problems: checkBranch(pkg, contract).problems,
        kind: kind.size === 1 ? [...kind][0] : kind.size ? 'mixed' : '',
    };
}
