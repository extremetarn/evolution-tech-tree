// 进化科研台 · 工坊
//
// 创意工坊是挂在玩家自己的 Cloudflare 上的一个站点：玩家把自己写的树分支传上去，别人浏览、下载、启用。
// 这里是与站点往来、分支的启用与停用、把这一局长出来的新枝打包成一支分支；界面在 board.mjs 里，
// 写进知识书的条目在 workshop-lore.mjs 里。
//
//   设置   工坊地址、作者名与作者密钥，存在酒馆的扩展设置里；另有最近启用过的几支
//   往来   列表、详情、上传、举报；超时与错误都翻成给玩家看的话
//   启用   核对（与服务端同一套规矩）→ 并进这一局的 科研.$工坊 → 经 MVU 写进变量树，另有一行指令填进输入框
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

// ---------- 往来 ----------

// 与工坊站点往来。每一回都限时；应答读不懂、站点报错、连不上，都翻成一句话抛出来。
export function createWorkshopApi({ server, fetch: request = globalThis.fetch, timeout = TIMEOUT }) {
    const base = cleanServer(server);

    async function call(path, { method = 'GET', body, key } = {}) {
        const control = new AbortController();
        const timer = setTimeout(() => control.abort(), timeout);
        let response;
        try {
            response = await request(base + path, {
                method, signal: control.signal,
                headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'X-Author-Key': key } : {}) },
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
        branch: id => call('/api/branches/' + encodeURIComponent(id)),
        // 上传一支分支。id 写着的时候是给那一支传新版本：要带着它原作者的密钥。
        upload: (pkg, key, id = '') => call('/api/branches', { method: 'POST', body: { pkg, ...(id ? { id } : {}) }, key }),
        report: (id, text) => call('/api/branches/' + encodeURIComponent(id) + '/report', { method: 'POST', body: { text } }),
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
function clashesOf(checked, current, id) {
    const taken = new Map();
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

// 启用一支分支之前的核对：格式与规矩（与服务端同一套），再看这一局还装不装得下、跟已经启用的重不重名。
// current 是这一局已经启用的那一份；通不过的抛出缘由，通过的返回写进变量树的整份清单与几句提醒。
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
    // 并进去规范化时要是有东西被丢掉，就是这一局装不下了：分支数、节点数或整份的大小到了上限。
    if (!Engine.workshopOk(merged)) {
        throw new Refused(`这一局的工坊分支已经满了（至多 ${Engine.WORKSHOP.branches} 支、${Engine.WORKSHOP.nodes} 个节点、${Engine.WORKSHOP.size / 10000} 万字），先停用几支再试。`);
    }
    const next = Engine.workshopOf(merged);
    const warnings = [];
    const made = String(source.meta?.contract ?? '').trim();
    if (made && made !== contract.build) warnings.push(`这支分支是对着另一版树（${made}）做的，个别前置或词条可能对不上。`);
    if (id in current) warnings.push(`这一局里已经有这一支，换成了第 ${version} 版。`);
    return { list: next, warnings, checked };
}

// 停用一支分支之后的清单。
export function retract(current, id) {
    const next = { ...current };
    delete next[id];
    return next;
}

// 这一刻这一局启用的清单：从一份快照里读出来，规范成规定的样子。
export function enabledOf(statData) {
    return Engine.workshopOf(statData?.科研?.$工坊);
}

// 启用、更新、停用都走这里：并好清单，经 MVU 整份写进 科研.$工坊，再把知识书里的条目对齐。
// add 是 insert 的意思：键还没有的旧局里也写得进，已经有了就覆盖。
//
// 每一步另有一行指令随玩家的话进聊天记录（【科研台·工坊】启用／停用 <编号>），卡内脚本结算时照指令再办一遍。
// MVU 给新的一楼、新的一个 swipe 算快照，是从上一楼的快照起算的：只写在楼层上的这一笔，最新一楼重新生成之后就带不过去。
// 启用的那支内容先存进这段会话（chat.keep），指令照编号取内容，日后的重演也取得到。chat 的四样：
//   keep(id, state)   把一支分支的内容存进这段会话；存不下就抛出
//   stored()          这段会话存下来的分支内容（编号 → 那一份）
//   say(line)         把一行指令填进输入框；填不进去就抛出
//   pending()         输入框里还挂着的工坊指令
export function createWorkshop({ link, contract, current, sync, chat = {} }) {
    async function commit(list) {
        await link.write([{ op: 'add', path: '/科研/$工坊', value: list }]);
        await sync?.();
        return list;
    }

    const same = (one, two) => JSON.stringify(one) === JSON.stringify(two);

    // 把这一步的指令填进输入框。填不进去（酒馆正在生成之类）时变量已经写进去了，只是这一步还没有进聊天记录：
    // 提醒玩家自己把那一行发出去。
    async function say(op, id) {
        const line = Engine.workshopDirective(op, id);
        try {
            await chat.say?.(line);
            return [];
        } catch (error) {
            console.warn(NAME, error);
            return [`指令「${line}」没能填进输入框（${error.message}）：把它自己填进输入框、随下一句发出；不然重新生成最新一楼之后，这一步要再做一次。`];
        }
    }

    return {
        enable: async (pkg, { id, version }) => {
            const { list, warnings } = admit(pkg, { id, version, contract, current: current() });
            await chat.keep?.(id, list[id]);
            await commit(list);
            const extra = await say('启用', id);
            return { list, warnings: [...warnings, ...extra], said: !extra.length };
        },
        disable: async id => {
            const before = current();
            if (!(id in before)) return { list: before, warnings: [], said: true };
            const list = retract(before, id);
            await commit(list);
            const extra = await say('停用', id);
            return { list, warnings: extra, said: !extra.length };
        },

        // 输入框里还挂着工坊的指令、而这一局的快照对不上：启用或停用之后，最新那一楼被重新生成或切换了 swipe，
        // 新的一份快照从上一楼起算，这一笔没带过来。照输入框里的指令把快照补回来；指令留着，随下一句进了聊天记录才算落定。
        // 返回有没有补写过。
        async catchUp() {
            const ops = chat.pending?.() ?? [];
            if (!ops.length || (link.read && !link.read())) return false;
            const before = current();
            const { list } = Engine.applyWorkshop({ 科研: { $工坊: before } }, ops, chat.stored?.() ?? {});
            if (same(list, before)) return false;
            await commit(list);
            return true;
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
