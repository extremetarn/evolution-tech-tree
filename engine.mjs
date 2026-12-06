// 进化科研台 · 规则引擎
//
// 单份源码、无依赖：插件直接引用，卡内脚本在组装时内联同一份文本，所以“能不能立项、进度多少、哪条出路亮着”
// 在两边的判定不会分叉。行首只写 export const 与 export function 两种导出，内联时据此改写。
//
// 约定
// - 变量树的值一律是裸值（字符串、数字、数组、对象）；读取时对 [值, 描述] 的旧写法也认。
// - 以 $ 开头的键由脚本维护、对叙事隐藏。叙事只写 科研.申报 下的四个列表，以及卡内白名单里的叙事字段。
// - 这里的函数都是纯函数：传入变量树，返回新的对象，不改动传入的数据。
// - 结算只看“当前的变量树＋这一回的申报与指令”，不另记历史：同一条消息重放、重生成、切换 swipe，结果都一样。

export const VERSION = '0.1.0';

// 初稿数值，联调时校准。
export const RULES = {
    // 提升（尤里卡、激励）补上的进度，占花费的比例
    boostRatio: 0.4,
    // 新枝立项的研究量：所在时代这条泳道基准产出的倍数
    grownRounds: 1.5,
};

const EXIT_NAMES = { main: '主流', fork: '歧路', leap: '跨越', return: '回归', revival: '复兴', zeroing: '归零' };
const LEVEL_NAMES = { info: '记', start: '立项', done: '完成', reject: '未受理' };
const SPROUT_TYPES = { 部件: 'part', 科技: 'tech', 思想: 'thought', part: 'part', tech: 'tech', thought: 'thought' };
const TYPE_NAMES = { part: '部件', tech: '科技', thought: '思想' };
const TECH_LANES = ['TECH', 'P', 'S', 'E', 'ME', 'G', 'STEAM', 'DIESEL', 'ATOMIC', 'CYBER', 'WASTE', 'ARMS', 'CRAFT'];
const THOUGHT_LANES = ['CIVIC', 'DANCE', 'CUSTOM'];
// 这两个幕里留下的新枝本身算种子：部落里的头几样造物与习俗，是后来一切特色的来路。
const SEED_ACTS = ['germination', 'prehistory'];
// 新芽的效果取哪一栏词条：部件取六项能力，其余看所在的幕。
const SPROUT_SCOPE = { germination: 'civil', prehistory: 'civil', civilization: 'civil', wasteland: 'civil', stars: 'stars', ascension: 'stars' };
// 每轮产出的名称与效果词条对不上的几项。
const RESOURCE_TERMS = { 科研产出: '科研', 物理研究: '研究', 社会研究: '研究', 工程研究: '研究' };
// 文明层里夹在某个范围里的量。
const BOUNDED = { 人口: [0, Infinity], 疆域: [0, Infinity], 稳定: [0, 100], 开放: [0, 100], 军力: [0, Infinity] };
const BOUNDED_DEFAULT = { 稳定: 50, 开放: 50 };
// 结算记录最多留这么多行。
const LOG_LINES = 60;
// 一次至多递交几颗芽。
const SPROUT_BATCH = 2;
const DIRECTIVE = /^【科研台·(立项|留芽|弃芽)】[ \t]*(\S+?)[ \t]*$/gm;

// ---------- 读取 ----------

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const num = (value, fallback = 0) => {
    const bare = Array.isArray(value) ? value[0] : value;
    return typeof bare === 'number' && Number.isFinite(bare) ? bare : fallback;
};

const str = (value, fallback = '') => {
    const bare = Array.isArray(value) ? value[0] : value;
    return typeof bare === 'string' ? bare : fallback;
};

// 数组容器。写成 [值, 描述] 时第一位才是数组本身；裸数组原样返回。
const list = value => {
    if (!Array.isArray(value)) return [];
    return value.length === 2 && typeof value[1] === 'string' && Array.isArray(value[0]) ? value[0] : value;
};

const strings = value => list(value).filter(item => typeof item === 'string');

// 对象容器。
const plain = value => {
    const bare = Array.isArray(value) ? value[0] : value;
    return isObject(bare) ? bare : {};
};

const clone = value => (typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value)));

const byKey = (items, key) => new Map((items ?? []).map(item => [item[key], item]));

const at = (tree, path) => path.reduce((node, key) => (node === null || node === undefined ? undefined : node[key]), tree);

// ---------- 目录 ----------

// 卡内目录建成索引：节点按 ID、名称找得到，时代、泳道、词条各成一张表。
export function indexCatalog(catalog) {
    if (!isObject(catalog) || catalog.schema !== 2 || !Array.isArray(catalog.nodes) || !Array.isArray(catalog.eras)) {
        throw new Error('目录的格式不受支持（需要 schema 2）。');
    }
    const lanes = catalog.lanes ?? {};
    const nodes = [];
    const byId = new Map();
    const byName = new Map();
    const tiered = new Map();
    for (const row of catalog.nodes) {
        const [id, name, era, field, tier, cost, requires, bag] = row;
        const extra = isObject(bag) ? bag : {};
        if (byId.has(id)) throw new Error(`节点 ID 重复：${id}`);
        const lane = plain(lanes[field]);
        const node = {
            id, name, era, field, position: nodes.length,
            tier: Number.isInteger(tier) ? tier : null,
            cost: Number.isFinite(cost) ? cost : null,
            requires: (requires ?? []).map(group => (group ?? []).map(String)),
            seed: extra.x === 1,
            part: extra.o === 'evolution',
            mode: extra.m ?? lane.mode ?? 'research',
            role: extra.r ?? '',
            side: extra.s ?? '',
            rarity: extra.y ?? '',
            conditions: Array.isArray(extra.q) ? extra.q.map(String) : [],
            boost: typeof extra.b === 'string' ? extra.b : '',
            effects: isObject(extra.e) ? extra.e : null,
            laneName: lane.name ?? field,
            meter: lane.meter ?? '',
        };
        nodes.push(node);
        byId.set(id, node);
        if (!byName.has(name)) byName.set(name, node);
        if (node.tier !== null) {
            const key = field + ':' + node.tier;
            if (!tiered.has(key)) tiered.set(key, []);
            tiered.get(key).push(id);
        }
    }
    const sprout = plain(catalog.vocabulary?.sprout);
    return {
        catalog,
        build: String(catalog.build ?? ''),
        eras: byKey(catalog.eras, 'id'),
        acts: byKey(catalog.acts, 'id'),
        nodes, byId, byName, tiered,
        sides: new Map(Object.entries(plain(catalog.tables?.sides))),
        terms: byKey(catalog.vocabulary?.terms, 'name'),
        sproutTypes: (sprout.types ?? []).map(item => ({ ...item })),
        limits: { per_era: 12, per_game: 80, wither_rounds: 5, ...plain(sprout.limits) },
        rules: { ...RULES, ...plain(catalog.rules) },
    };
}

// ---------- 变量树 ----------

// 把变量树里与科研有关的三支复制成规范形状：缺的字段补上，类型不对的回到默认值。
export function normalize(input) {
    const source = clone(input ?? {});
    const st = {
        文明: { ...plain(source.文明) },
        种族: { ...plain(source.种族) },
        科研: { ...plain(source.科研) },
    };
    const { 文明, 种族, 科研 } = st;
    文明.时代倾向 = { ...plain(文明.时代倾向) };
    文明.资源 = { ...plain(文明.资源) };
    文明.修正 = { ...plain(文明.修正) };
    文明.出路 = list(文明.出路).filter(isObject).map(item => ({ ...item }));
    for (const key of Object.keys(BOUNDED)) 文明[key] = num(文明[key], BOUNDED_DEFAULT[key] ?? 0);
    种族.$已掌握 = strings(种族.$已掌握);
    科研.在研 = Object.fromEntries(Object.entries(plain(科研.在研)).map(([id, item]) => {
        const project = plain(item);
        return [id, { 名称: str(project.名称, id), 类别: str(project.类别), 花费: num(project.花费), 进度: num(project.进度), 已提升: project.已提升 === true }];
    }));
    const last = plain(科研.上轮);
    科研.上轮 = { 完成: strings(last.完成), 事件: strings(last.事件) };
    科研.可立项 = list(科研.可立项).filter(isObject).map(item => ({ ID: str(item.ID), 名称: str(item.名称), 类别: str(item.类别) }));
    const declared = plain(科研.申报);
    科研.申报 = {
        立项: strings(declared.立项), 完成: strings(declared.完成), 触发: strings(declared.触发),
        新芽: list(declared.新芽).filter(isObject).map(item => ({ ...item })),
    };
    const record = item => ({
        类型: str(item?.类型), 小类: str(item?.小类), 名称: str(item?.名称), 父节点: str(item?.父节点),
        缘起: str(item?.缘起), 说明: str(item?.说明), 效果: { ...plain(item?.效果) },
    });
    科研.新芽 = Object.fromEntries(Object.entries(plain(科研.新芽)).map(([key, item]) => [key, { ...record(item), 提出轮: num(item?.提出轮) }]));
    科研.$新枝 = Object.fromEntries(Object.entries(plain(科研.$新枝)).map(([key, item]) => [key, {
        ...record(item), 留于纪年: str(item?.留于纪年), 时代: str(item?.时代), 种子: item?.种子 === true,
        阶段: ['待研', '在研', '长成'].includes(item?.阶段) ? item.阶段 : '待研', 花费: num(item?.花费),
    }]));
    for (const key of ['$已掌握', '$遗存', '$失传', '$来路']) 科研[key] = strings(科研[key]);
    科研.$操作 = list(科研.$操作).filter(isObject).map(item => ({ ...item }));
    科研.$日志 = strings(科研.$日志);
    科研.$轮 = num(科研.$轮);
    科研.$时代 = str(科研.$时代);
    科研.$令牌 = str(科研.$令牌);
    return st;
}

// ---------- 查询 ----------

// 当前的时代：按 $时代 认；$时代 空着时按 文明.时代 的名称认。
function eraOf(index, st) {
    let era = index.eras.get(st.科研.$时代);
    if (!era && st.文明.时代) {
        era = [...index.eras.values()].find(item => item.name === st.文明.时代);
        if (era) st.科研.$时代 = era.id;
    }
    // 来路空着时，默认是一路走过来的主流时代。
    if (era && !st.科研.$来路.length) {
        const path = [];
        for (let current = era; current && !path.includes(current.id); current = index.eras.get((current.from ?? [])[0])) path.unshift(current.id);
        st.科研.$来路 = path;
    }
    return era;
}

// 已掌握的东西：研究或事件取得的节点、买到过的部件、长成的新枝。
function masteredIds(st) {
    const ids = new Set([...st.科研.$已掌握, ...st.种族.$已掌握]);
    for (const [id, grown] of Object.entries(st.科研.$新枝)) if (grown.阶段 === '长成') ids.add(id);
    return ids;
}

// 一件东西属不属于这个时代能研究的范围：泳道在科技范围里，所属时代是当前时代，或来路上走过、继承来的主流时代。
// 废土时代里只认九个废土时代共用的那一批。
function inScope(index, st, era, node) {
    if (!(era.scope ?? []).includes(node.field)) return false;
    if (node.era === '@wasteland') return era.kind === 'wasteland';
    if (node.era === era.id) return true;
    if (era.kind === 'wasteland') return false;
    if (st.科研.$来路.includes(node.era) && index.eras.get(node.era)?.kind === 'main') return true;
    return (era.inherits ?? []).includes(node.era);
}

// 还没有满足的前置组。
const unmet = (node, mastered) => node.requires.filter(group => !group.some(id => mastered.has(id)));

// 阶位门：进第 N 阶之前，要先掌握 N−1 阶的几件。
function tierOpen(index, node, era, mastered) {
    if (!(node.tier >= 2)) return true;
    const need = num(era.gate?.[node.tier]);
    return !need || (index.tiered.get(node.field + ':' + (node.tier - 1)) ?? []).filter(id => mastered.has(id)).length >= need;
}

// 新枝占哪条泳道：部件归种族，科技归科技，思想归市政；星海没有科技与市政，就近归工程与社会。
function grownLane(type, era) {
    const scope = era?.scope ?? [];
    const candidates = { 部件: ['SPECIES'], 科技: ['TECH', 'E'], 思想: ['CIVIC', 'S'] }[type] ?? [];
    return candidates.find(code => scope.includes(code)) ?? candidates[0] ?? '';
}

function laneOf(index, st, id, era) {
    const grown = st.科研.$新枝[id];
    return grown ? grownLane(grown.类型, era) : index.byId.get(id)?.field ?? '';
}

const laneLimit = (index, lane) => {
    const limit = index.catalog.lanes?.[lane]?.parallel;
    return limit === null || limit === undefined ? Infinity : limit;
};

// 已经占满的泳道。
function busyLanes(index, st, era) {
    const count = new Map();
    for (const id of Object.keys(st.科研.在研)) {
        const lane = laneOf(index, st, id, era);
        count.set(lane, (count.get(lane) ?? 0) + 1);
    }
    return new Set([...count].filter(([lane, total]) => total >= laneLimit(index, lane)).map(([lane]) => lane));
}

// 靠事件取得的东西（机遇、里程碑、专项获取）：前置都满足了，就等叙事申报。
function obtainable(index, st, era, node, mastered) {
    if (mastered.has(node.id) || !(node.conditions.length || node.mode === 'event' || node.mode === 'milestone')) return false;
    return inScope(index, st, era, node) && !unmet(node, mastered).length;
}

// 现在就能立项的节点：走研究的、没有另行声明条件的、没掌握也没在研的，泳道没占满，在科技范围里，前置与阶位门都过了。
// 按花费从低到高排。
function researchable(index, st, era, mastered) {
    if (!era || era.kind === 'ascension') return [];
    const busy = busyLanes(index, st, era);
    return index.nodes.filter(node => node.mode === 'research' && !node.conditions.length && !mastered.has(node.id)
        && !(node.id in st.科研.在研) && !busy.has(node.field) && inScope(index, st, era, node)
        && !unmet(node, mastered).length && tierOpen(index, node, era, mastered))
        .sort((first, second) => first.cost - second.cost || first.position - second.position);
}

// 领先的时代倾向：并列时取先写到的那一项。
function leading(st) {
    let top = '';
    for (const [name, value] of Object.entries(st.文明.时代倾向)) if (num(value) > num(st.文明.时代倾向[top])) top = name;
    return top;
}

function exits(index, st, era, mastered) {
    if (!era) return [];
    const fielded = era.count_fields ?? era.scope ?? [];
    const own = index.nodes.filter(node => node.era === era.id && fielded.includes(node.field));
    const done = own.filter(node => mastered.has(node.id)).length;
    const kept = Object.values(st.科研.$新枝).filter(grown => grown.时代 === era.id).length;
    const top = leading(st);
    return (era.exits ?? []).map(exit => {
        const when = exit.when ?? {};
        let lit = false;
        if (exit.kind === 'main') {
            lit = (era.milestones ?? []).every(id => mastered.has(id))
                && (!own.length || done / own.length >= num(era.threshold))
                && (!(era.sprouts > 0) || kept >= era.sprouts);
        } else if (exit.kind === 'fork') {
            const side = index.sides.get(when.side)?.nodes ?? [];
            lit = side.filter(id => mastered.has(id)).length >= num(when.count)
                && (when.not ?? []).every(id => !mastered.has(id)) && (!when.lead || top === when.lead);
        } else if (exit.kind === 'leap' || exit.kind === 'return') {
            lit = (when.all ?? []).every(id => mastered.has(id)) && (!when.social_any || when.social_any.includes(st.文明.社会形态));
        }
        // 复兴与归零由坠落与复兴的规则判定，不在这里亮。
        return { to: exit.to, kind: exit.kind, name: index.eras.get(exit.to)?.name ?? exit.to, lit, done, total: own.length };
    });
}

// 图上每个节点的状态：learned 已掌握、active 在研、ready 可立项、event 等事件取得、locked 未放开。
export function nodeStates(index, st) {
    const era = eraOf(index, st);
    const mastered = masteredIds(st);
    const ready = new Set(researchable(index, st, era, mastered).map(node => node.id));
    const states = new Map();
    for (const node of index.nodes) {
        let status = 'locked';
        if (mastered.has(node.id)) status = 'learned';
        else if (node.id in st.科研.在研) status = 'active';
        else if (ready.has(node.id)) status = 'ready';
        else if (era && obtainable(index, st, era, node, mastered)) status = 'event';
        states.set(node.id, status);
    }
    return states;
}

// 当前时代每条出路的进度，给状态栏与科技图用。
export function exitProgress(index, st) {
    const era = eraOf(index, st);
    return exits(index, st, era, masteredIds(st)).map(exit => ({ ...exit, label: EXIT_NAMES[exit.kind] ?? exit.kind }));
}

// 规范化的变量树与它所在的时代。只读快照的界面（时代盘、状态栏、常驻注入）从这里起步，不改传入的数据。
export function resolve(index, input) {
    const tree = normalize(input);
    return { tree, era: eraOf(index, tree) };
}

// 当前时代的科技范围里有哪些节点。时代盘按这个画。
export function scopeNodes(index, st) {
    const era = eraOf(index, st);
    return era ? index.nodes.filter(node => inScope(index, st, era, node)) : [];
}

// 时代盘要画的新枝：这个时代留下的，或还没长成的。状态取 长成 / 在研 / 排队（等着它那条泳道空出来）。
export function grownOnBoard(index, st, era) {
    if (!era) return [];
    return Object.entries(st.科研.$新枝)
        .filter(([, grown]) => grown.时代 === era.id || grown.阶段 !== '长成')
        .map(([id, grown]) => ({
            id, name: grown.名称, type: grown.类型, parent: grown.父节点, lane: grownLane(grown.类型, era),
            status: grown.阶段 === '长成' ? 'learned' : grown.阶段 === '在研' ? 'active' : 'queued',
        }));
}

// ---------- 结算 ----------

export function newToken() {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID().replace(/-/g, '');
    let text = '';
    for (let round = 0; round < 4; round++) text += Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
    return text;
}

// 插件写入时带上的记号：这一段补丁出自插件，不是叙事写的。
export const trustMark = token => `<!--jinhua:${token}-->`;
export const trustedBy = (text, token) => !!token && str(text).includes(trustMark(token));

// 玩家消息里的指令，一行一条：插件填进输入框，玩家原样发出。
export function parseDirectives(text) {
    const out = [];
    for (const match of str(text).matchAll(DIRECTIVE)) out.push({ kind: match[1], ref: match[2] });
    return out;
}

export const directive = (kind, ref) => `【科研台·${kind}】${ref}`;

// 一条申报指的是哪件东西：树上的节点（按 ID 或名称），或者一件新枝（按编号或名称）。
function targetOf(index, st, ref) {
    const node = index.byId.get(ref) ?? index.byName.get(ref);
    if (node) return { id: node.id, name: node.name, node };
    const entry = Object.entries(st.科研.$新枝).find(([key, item]) => key === ref || item.名称 === ref);
    return entry ? { id: entry[0], name: entry[1].名称, grown: entry[1] } : null;
}

function start(index, st, ref, era, note) {
    const target = targetOf(index, st, ref);
    if (!target) return note(`立项「${ref}」未受理：没有这件东西。`, 'reject');
    const { id, name, node, grown } = target;
    if (id in st.科研.在研) return undefined;
    const mastered = masteredIds(st);
    if (grown) {
        if (grown.阶段 !== '待研') return note(`「${name}」已经长成，不必再立项。`, 'reject');
    } else {
        if (mastered.has(id)) return note(`「${name}」已经掌握，不必再立项。`, 'reject');
        if (!inScope(index, st, era, node)) return note(`立项「${name}」未受理：不在${era.name}的科技范围里。`, 'reject');
        if (node.mode !== 'research' || node.conditions.length) return note(`立项「${name}」未受理：这一件靠事件取得，不走研究。`, 'reject');
        if (unmet(node, mastered).length) return note(`立项「${name}」未受理：前置还没满足。`, 'reject');
        if (!tierOpen(index, node, era, mastered)) return note(`立项「${name}」未受理：上一阶掌握的还不够，过不了阶位门。`, 'reject');
        if (!(node.cost > 0)) return note(`立项「${name}」未受理：这一件没有研究量。`, 'reject');
    }
    const lane = laneOf(index, st, id, era);
    if (busyLanes(index, st, era).has(lane)) {
        return note(`立项「${name}」未受理：${index.catalog.lanes?.[lane]?.name ?? '这条泳道'}已经有一项在研。`, 'reject');
    }
    st.科研.在研[id] = {
        名称: name,
        类别: grown ? `新枝·${grown.类型}` : node.laneName,
        花费: grown ? grown.花费 : node.cost,
        进度: 0,
        新立: true,
    };
    return note(`立项「${name}」。`, 'start');
}

function boost(index, st, ref, note) {
    const target = targetOf(index, st, ref);
    const project = target ? st.科研.在研[target.id] : undefined;
    if (!project) return note(`触发「${target?.name ?? ref}」未受理：没有这项在研的研究。`, 'reject');
    const node = index.byId.get(target.id);
    if (!node?.boost) return note(`触发「${target.name}」未受理：这一件没有提升条件。`, 'reject');
    if (project.已提升) return note(`触发「${target.name}」未受理：已经提升过一次。`, 'reject');
    const gain = Math.round(project.花费 * num(index.rules.boostRatio, RULES.boostRatio));
    project.进度 += gain;
    project.已提升 = true;
    return note(`「${target.name}」的提升成立（${node.boost}），进度 +${gain}。`, 'info');
}

// 每一轮给在研的项目加进度；这一回刚立项的从下一轮算起。
function advance(index, st, era) {
    for (const [id, project] of Object.entries(st.科研.在研)) {
        if (!project.新立) project.进度 += num(st.文明.资源[index.catalog.lanes?.[laneOf(index, st, id, era)]?.meter]);
    }
}

// 点数的词条落在同名的文明层字段上；百分比的在派生时并进修正。
function applyPoints(st, effects) {
    for (const [term, value] of Object.entries(effects ?? {})) {
        if (term in BOUNDED) st.文明[term] = num(st.文明[term]) + num(value);
    }
}

function complete(index, st, note) {
    for (const [id, project] of Object.entries(st.科研.在研)) {
        if (project.进度 < project.花费) continue;
        delete st.科研.在研[id];
        const grown = st.科研.$新枝[id];
        const effects = grown ? grown.效果 : index.byId.get(id)?.effects;
        if (grown) {
            grown.阶段 = '长成';
            // 这个文明的第一句哲学，由长成的第一颗思想长出来。
            if (grown.类型 === '思想' && !st.文明.哲学) st.文明.哲学 = grown.说明;
        } else {
            st.科研.$已掌握.push(id);
        }
        applyPoints(st, effects);
        st.科研.上轮.完成.push(project.名称);
        note(`「${project.名称}」研究完成。`, 'done');
    }
}

function obtain(index, st, ref, era, note) {
    const node = index.byId.get(ref) ?? index.byName.get(ref);
    if (!node) return note(`完成「${ref}」未受理：没有这个节点。`, 'reject');
    if (masteredIds(st).has(node.id)) return undefined;
    if (!(node.conditions.length || node.mode !== 'research')) return note(`完成「${node.name}」未受理：研究类的节点进度到了才算完成。`, 'reject');
    if (!inScope(index, st, era, node)) return note(`完成「${node.name}」未受理：不在${era.name}的范围里。`, 'reject');
    if (unmet(node, masteredIds(st)).length) return note(`完成「${node.name}」未受理：前置还没满足。`, 'reject');
    st.科研.$已掌握.push(node.id);
    st.科研.上轮.完成.push(node.name);
    st.科研.上轮.事件.push(`取得「${node.name}」。`);
    applyPoints(st, node.effects);
    return note(`登记「${node.name}」。`, 'done');
}

// 新枝的研究量：所在时代这条泳道的基准产出乘以倍数。
function grownCost(index, type, era) {
    const meter = index.catalog.lanes?.[grownLane(type, era)]?.meter;
    return Math.round(num(era?.baseline?.[meter]) * num(index.rules.grownRounds, RULES.grownRounds)) || 250;
}

// 新芽的效果：一到两项，词条在词表里、属于所在的幕，幅度只能取词表给的两档。
function sproutEffects(index, scope, raw) {
    const effects = plain(raw);
    const names = Object.keys(effects);
    if (!names.length || names.length > 2) return null;
    const out = {};
    for (const [name, value] of Object.entries(effects)) {
        const term = index.terms.get(name);
        if (!term || term.scope !== scope) return null;
        const sizes = (term.sizes ?? []).map(item => num(item, NaN));
        const size = value === '小' ? sizes[0] : value === '大' ? sizes[1] : value;
        if (typeof size !== 'number' || !sizes.includes(size)) return null;
        out[name] = size;
    }
    return out;
}

// 父节点的类型要对得上。部落及之前，任何种子都能挂；之后科技挂科技类、思想挂市政类、部件挂部件或种子。
function parentFits(node, grown, type, seedEra) {
    if (grown) return grown.类型 === TYPE_NAMES[type] || (type === 'part' && (seedEra || grown.类型 === '部件'));
    if (!node) return false;
    if (node.seed && (seedEra || type === 'part')) return true;
    if (type === 'part') return node.part;
    return (type === 'tech' ? TECH_LANES : THOUGHT_LANES).includes(node.field);
}

// 下一颗芽的编号：比已有的都大一号。
function nextSproutKey(st) {
    const used = [...Object.keys(st.科研.新芽), ...Object.keys(st.科研.$新枝)].map(key => Number(key.slice(1))).filter(Number.isFinite);
    return used.length ? Math.max(...used) + 1 : 1;
}

// 校验一颗芽的结构；过得去的入册，返回不收的理由（空串表示收下了）。
function acceptSprout(index, st, raw, era) {
    const name = str(raw?.名称).trim();
    const bad = why => `新芽「${name || '（未命名）'}」未入册：${why}`;
    if (!name || name.length > 24) return bad('名称要写，且不超过 24 个字。');
    const taken = new Set([...index.byName.keys(), ...Object.values(st.科研.新芽).map(item => item.名称), ...Object.values(st.科研.$新枝).map(item => item.名称)]);
    if (taken.has(name)) return bad('名称与树上已有的东西重复。');
    const type = SPROUT_TYPES[str(raw?.类型).trim()] ?? '';
    if (!type) return bad('类型只能是 部件、科技、思想 之一。');
    const spec = index.sproutTypes.find(item => item.id === type) ?? {};
    const subtypes = spec.subtypes ?? [];
    const subtype = str(raw?.小类).trim();
    if (type === 'thought' && !subtypes.includes(subtype)) return bad(`思想类要标小类，只能是${subtypes.join('、')}之一。`);
    if (type !== 'part' && era.act === 'germination') return bad('科技与思想从部落时代起才会长出来。');
    const parent = targetOf(index, st, str(raw?.父节点).trim());
    if (!parent) return bad(`父节点「${str(raw?.父节点)}」不在树上。`);
    if (!masteredIds(st).has(parent.id)) return bad(`父节点「${parent.name}」还没有掌握。`);
    const seedEra = SEED_ACTS.includes(era.act);
    if (!parentFits(parent.node, parent.grown, type, seedEra)) return bad(`${TYPE_NAMES[type]}挂不到「${parent.name}」下面。`);
    if (!seedEra && !parent.grown && !parent.node.seed) return bad('文明时代的新芽要挂在种子或更早的新枝下面。');
    const effects = sproutEffects(index, type === 'part' ? 'part' : SPROUT_SCOPE[era.act], raw?.效果);
    if (!effects) return bad('效果要从效果词表里选一到两项，属于所在的阶段，幅度取词表给出的两档。');
    const keptInEra = Object.values(st.科研.$新枝).filter(item => item.时代 === era.id).length + Object.keys(st.科研.新芽).length;
    if (keptInEra >= num(index.limits.per_era, 12)) return bad(`这个时代在册的新枝已到上限（${num(index.limits.per_era, 12)} 件）。`);
    if (Object.keys(st.科研.$新枝).length + Object.keys(st.科研.新芽).length >= num(index.limits.per_game, 80)) return bad('这一局的新枝已到上限。');
    if (!str(raw?.说明).trim() || !str(raw?.缘起).trim()) return bad('说明与缘起都要写。');
    st.科研.新芽[`芽${nextSproutKey(st)}`] = {
        类型: TYPE_NAMES[type], 小类: type === 'thought' ? subtype : '', 名称: name, 父节点: parent.id,
        缘起: str(raw.缘起).trim(), 说明: str(raw.说明).trim(), 效果: effects, 提出轮: st.科研.$轮,
    };
    return '';
}

function keep(index, st, key, era, note) {
    const sprout = st.科研.新芽[key];
    if (!sprout) return note(`留芽「${key}」未受理：没有这颗芽。`, 'reject');
    delete st.科研.新芽[key];
    const id = key.replace(/^芽/, '枝');
    st.科研.$新枝[id] = {
        ...sprout,
        留于纪年: st.文明.纪年, 时代: era.id, 种子: SEED_ACTS.includes(era.act), 花费: 0,
        阶段: sprout.类型 === '部件' ? '长成' : '待研',
    };
    delete st.科研.$新枝[id].提出轮;
    if (sprout.类型 === '部件') return note(`留下部件「${sprout.名称}」，长在这个种族身上。`, 'done');
    st.科研.$新枝[id].花费 = grownCost(index, sprout.类型, era);
    return note(`留下「${sprout.名称}」，排进研究。`, 'start');
}

function act(index, st, action, era, note) {
    const kind = str(action.操作);
    const key = str(action.芽);
    if (kind === '留芽') return keep(index, st, key, era, note);
    if (kind === '弃芽') {
        const sprout = st.科研.新芽[key];
        if (!sprout) return note(`弃芽「${key}」未受理：没有这颗芽。`, 'reject');
        delete st.科研.新芽[key];
        return note(`丢下「${sprout.名称}」。`, 'info');
    }
    return note(`不认识的操作：「${kind}」。`, 'reject');
}

// 留下待研的新枝，等它那条泳道空出来就立项。这一回刚留下的不再另记一笔。
function schedule(index, st, era, note, fresh) {
    for (const [id, grown] of Object.entries(st.科研.$新枝)) {
        if (grown.阶段 !== '待研' || busyLanes(index, st, era).has(laneOf(index, st, id, era))) continue;
        start(index, st, id, era, fresh.has(id) ? () => undefined : note);
        grown.阶段 = '在研';
    }
}

// 由已掌握的东西推出来的几样：每轮产出的修正与实际数值、可立项清单、亮着的出路、幕与时代的名称。
function derive(index, st, era) {
    const mastered = masteredIds(st);
    const bonus = {};
    for (const id of mastered) {
        const effects = st.科研.$新枝[id]?.效果 ?? index.byId.get(id)?.effects;
        for (const [term, value] of Object.entries(effects ?? {})) {
            if (index.terms.get(term)?.kind === '百分比') bonus[term] = (bonus[term] ?? 0) + num(value);
        }
    }
    st.文明.修正 = bonus;
    const meters = new Set(Object.values(index.catalog.lanes ?? {}).map(lane => lane.meter));
    st.文明.资源 = Object.fromEntries(Object.entries(era?.baseline ?? {}).filter(([name]) => meters.has(name)).map(([name, base]) => {
        const term = RESOURCE_TERMS[name] ?? name;
        return [name, Math.round(num(base) * (1 + (bonus[term] ?? 0) / 100))];
    }));
    if (era) {
        st.文明.幕 = index.acts.get(era.act)?.name ?? era.act;
        st.文明.时代 = era.name;
    }
    st.科研.可立项 = researchable(index, st, era, mastered).map(node => ({ ID: node.id, 名称: node.name, 类别: node.laneName }));
    st.文明.出路 = exits(index, st, era, mastered).filter(exit => exit.lit).map(exit => ({ 去向: exit.name, 类型: EXIT_NAMES[exit.kind] ?? exit.kind }));
}

function clamp(st) {
    for (const [key, [low, high]] of Object.entries(BOUNDED)) st.文明[key] = Math.min(high, Math.max(low, num(st.文明[key], low)));
    for (const name of Object.keys(st.文明.时代倾向)) st.文明.时代倾向[name] = Math.max(0, num(st.文明.时代倾向[name]));
}

// 结算一次。round 为真表示这是一条叙事消息：在研的项目各推进一轮，上轮成果重新计，轮次加一；
// 否则只是玩家的操作或一次重读：只受理指令、操作与申报，不推进。
export function settle(index, input, pass = {}) {
    const st = normalize(input);
    const log = [];
    const note = (text, level) => {
        log.push({ level, text });
        return text;
    };
    const round = pass.round === true;
    const era = eraOf(index, st);
    if (!st.科研.$令牌) st.科研.$令牌 = newToken();
    if (!era) {
        note(`读不出当前的时代（$时代 是「${st.科研.$时代}」），这一次没有结算科研。`, 'reject');
        st.科研.$日志 = log.map(line => `[${LEVEL_NAMES[line.level]}] ${line.text}`);
        return { state: st, log };
    }
    derive(index, st, era);
    if (round) st.科研.上轮 = { 完成: [], 事件: [] };

    for (const item of parseDirectives(pass.directives ?? '')) {
        if (item.kind === '立项') st.科研.申报.立项.push(item.ref);
        else st.科研.$操作.push({ 操作: item.kind, 芽: item.ref });
    }
    const fresh = new Set();
    for (const action of st.科研.$操作) {
        const before = Object.keys(st.科研.$新枝).length;
        act(index, st, action, era, note);
        if (Object.keys(st.科研.$新枝).length > before) fresh.add(`枝${str(action.芽).slice(1)}`);
    }
    st.科研.$操作 = [];

    for (const ref of st.科研.申报.立项) start(index, st, ref, era, note);
    for (const ref of st.科研.申报.触发) boost(index, st, ref, note);
    if (round) advance(index, st, era);
    complete(index, st, note);
    for (const ref of st.科研.申报.完成) obtain(index, st, ref, era, note);

    st.科研.申报.新芽.forEach((raw, position) => {
        if (position >= SPROUT_BATCH) return note(`新芽「${str(raw?.名称, '（未命名）')}」未入册：一次至多递交 ${SPROUT_BATCH} 颗。`, 'reject');
        const why = acceptSprout(index, st, raw, era);
        if (why) note(why, 'reject');
        else st.科研.上轮.事件.push(`长出一颗芽：「${str(raw.名称)}」，等玩家留。`);
    });

    // 没人留的芽，过了期限就枯。
    const life = num(index.limits.wither_rounds, 5);
    for (const [key, sprout] of Object.entries(st.科研.新芽)) {
        if (round && st.科研.$轮 - sprout.提出轮 >= life) {
            delete st.科研.新芽[key];
            st.科研.上轮.事件.push(`「${sprout.名称}」没人留，枯了。`);
        }
    }

    schedule(index, st, era, note, fresh);
    clamp(st);
    derive(index, st, era);
    st.科研.申报 = { 立项: [], 完成: [], 触发: [], 新芽: [] };
    for (const project of Object.values(st.科研.在研)) delete project.新立;
    if (round) st.科研.$轮 += 1;
    st.科研.$日志 = log.slice(-LOG_LINES).map(line => `[${LEVEL_NAMES[line.level]}] ${line.text}`);
    return { state: st, log };
}

// ---------- 写回 ----------

// 引擎维护的路径：结算后与原值不同的，整项写回。
export const OWNED = [
    ['文明', '幕'], ['文明', '时代'], ['文明', '哲学'], ['文明', '修正'], ['文明', '资源'], ['文明', '出路'],
    ['科研', '在研'], ['科研', '上轮'], ['科研', '可立项'], ['科研', '申报'], ['科研', '新芽'],
    ['科研', '$新枝'], ['科研', '$已掌握'], ['科研', '$遗存'], ['科研', '$失传'], ['科研', '$轮'], ['科研', '$时代'],
    ['科研', '$来路'], ['科研', '$令牌'], ['科研', '$操作'], ['科研', '$日志'],
];

// 结算前后不同的那些路径：引擎维护的整项列出，叙事写的数值被夹回范围时也列出。
export function diff(before, after) {
    const base = normalize(before);
    const writes = [];
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const path of OWNED) {
        if (!same(at(base, path), at(after, path))) writes.push({ path, value: at(after, path) });
    }
    const tendencies = new Set([...Object.keys(base.文明.时代倾向), ...Object.keys(after.文明.时代倾向)]);
    for (const key of tendencies) {
        const path = ['文明', '时代倾向', key];
        if (!same(at(base, path), at(after, path))) writes.push({ path, value: at(after, path) });
    }
    for (const key of Object.keys(BOUNDED)) {
        const path = ['文明', key];
        if (!same(at(base, path), at(after, path))) writes.push({ path, value: at(after, path) });
    }
    return writes;
}

// 命令里的值是 JSON 文本；只把单引号写成双引号的那一种也认下来。
export function parseValue(text) {
    if (typeof text !== 'string') return text;
    try {
        return JSON.parse(text);
    } catch (error) {
        if (text.includes('"')) return undefined;
    }
    try {
        return JSON.parse(text.replace(/'/g, '"'));
    } catch (error) {
        return undefined;
    }
}
