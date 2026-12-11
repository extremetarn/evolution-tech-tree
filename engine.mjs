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
// - 开局也是一条指令：创建向导落笔时把玩家的一份数据写进第一句话，结算时照它落笔。开局基线、捏种族的校验
//   与落笔都在这里算，向导落笔前的预览走的是同一段。
// - 工坊分支是玩家往树上挂的东西，是个独立的模块：这一局装着哪几支记在会话的元数据里，卡内脚本每回结算把它并进
//   变量树的 科研.$工坊（workshopOf），再并进索引（indexCatalog 的第二个参数）。叙事写不进。
//   并进来之后就是树上的节点：能立项、能研究、能当前置；与新枝一样是一等节点，同类的新芽能挂在它上面。
//   只有时代原本的家底（出路的门槛）不把它算进去——出路照树上的规定亮。
// - 设计器里做出来、编入这一局的设计也是个独立的模块（文明.$设计，见 designsOf）：奇观与巨构的加成每回并进文明层的修正，叙事写不进。
// - 进化点是买部件用的一池（科研.进化点），由脚本攒、由脚本扣：日子往前走就攒，买下部件与留下部件的芽时花。
//   树上的部件与工坊里的部件一个买法，买下的都是这个种族的种子。叙事只报这一回占了哪几样来由（科研.申报.进化）；
//   买什么由玩家的指令定（【科研台·购买】），主干那一截叙事也可以代报（科研.申报.购买）。

export const VERSION = '0.2.0';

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
// 星海那边的三项产出。
const STAR_METERS = ['物理研究', '社会研究', '工程研究'];
// 每年产出的名称与效果词条对不上的几项：词表的 base 没写清时照这张旧表。
const RESOURCE_TERMS = { 科研产出: '科研', 物理研究: '研究', 社会研究: '研究', 工程研究: '研究' };
// 往池子里投料就能推进的获取方式：研究花研究量，巨构花合金，两者都按每年产出累计。
const BUILT_MODES = ['research', 'build'];
// 进化点：买部件用的一池（科研.进化点）。初稿数值，联调时校准。
export const EVOLUTION = {
    // 一段岁月的底数，按幕取：生命萌芽与部落是演化的时候；废土里演化重开。文明与星海里物种定了型，不攒——
    // 手上只有开局没用完的，与这两段里攒下的。
    base: { germination: 50, prehistory: 50, wasteland: 50 },
    // 来由：叙事报上来的四样，每样再加几点。
    sources: { 进食: 10, 活下来: 15, 结群: 15, '迁到新的地形': 20 },
    // 留下一颗部件的芽要几点。
    sprout: 50,
};
// 这个时代是不是演化的时候：攒进化点，也报来由。
const evolving = era => num(EVOLUTION.base[era?.act]) > 0;
// 文明幕的食物不吃基线，按人头现算：每人每年百分之一份口粮。
const FOOD_RATE = 0.01;
// 史前幕留一颗芽要几份口粮。
const SPROUT_FOOD = 10;
// 停滞：推进力连着这么多年压在门槛下，这个时代就停住。
export const STAGNATION_YEARS = 3;
// 坠落：稳定跌到这个数以下，末日事件的申报才成立；复兴要稳定回到后一个数，人口不低于坠落时。
const DOOM_STABLE = 30;
export const REVIVE_STABLE = 40;
// 失传的东西在复兴之后按这个折找回。
const LOST_DISCOUNT = 0.4;
// 废土里止不住跌：推进力连着这么多年压在这个数以下，这一局就从废土坠到归零。
export const ZEROING_PRESSURE = 30;
// 造物的工期（年）：奇观中等，巨构最长；花费照当时的每年产出来算。建筑与节日是风物，不兴土木。
const BUILD_YEARS = { wonder: 8, megastructure: 12 };
// 造物吃什么：星海吃合金，其余幕吃生产力。
const BUILD_METERS = { stars: '合金', civil: '生产力' };
// 叙事没写年月日、或者换了历（年倒回去）的时候，这一回按一年算。
const BEAT = 1;
// 开局的第一天。落笔后的头一回从它起算。
const OPENING_DAY = { 年: 1, 月: 1, 日: 1 };
// 日子连着这么多回没有往前走、手上又压着活，就把停着的事说一声。
const STILL_DAYS = 3;
// 文明层里夹在某个范围里的量。
const BOUNDED = { 人口: [0, Infinity], 疆域: [0, Infinity], 稳定: [0, 100], 开放: [0, 100], 军力: [0, Infinity] };
const BOUNDED_DEFAULT = { 稳定: 50, 开放: 50 };
// 结算记录最多留这么多行。
const LOG_LINES = 60;
// 一次至多递交几颗芽。
const SPROUT_BATCH = 2;
const DIRECTIVE = /^【科研台·(立项|购买|留芽|弃芽|称号|跃迁|新生)】[ \t]*(.+?)[ \t]*$/gm;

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

// 大数写成中文的进位：人口过万进位到万、过亿进位到亿，省得顶栏挂着十五位数。
export function countText(value) {
    const size = Math.abs(num(value));
    const cut = (unit, scale, digits) => `${(num(value) / scale).toFixed(digits).replace(/\.0+$/, '')}${unit}`;
    if (size >= 1e8) return cut('亿', 1e8, size >= 1e9 ? 0 : 1);
    if (size >= 1e4) return cut('万', 1e4, size >= 1e6 ? 0 : 1);
    return String(Math.round(num(value)));
}

// 数组容器。写成 [值, 描述] 时第一位才是数组本身；裸数组原样返回。
const list = value => {
    if (!Array.isArray(value)) return [];
    return value.length === 2 && typeof value[1] === 'string' && Array.isArray(value[0]) ? value[0] : value;
};

const strings = value => list(value).filter(item => typeof item === 'string');

// 一个时代用哪一栏词条：看所在的幕；三项研究都在的废土在星海那边，也按星海算。
const scopeOf = era => (STAR_METERS.some(name => name in plain(era?.baseline)) ? 'stars' : SPROUT_SCOPE[era?.act] ?? 'civil');

// 对象容器。
const plain = value => {
    const bare = Array.isArray(value) ? value[0] : value;
    return isObject(bare) ? bare : {};
};

const clone = value => (typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value)));

// 叙事写的年月日：三个整数。没写过、或者写得不全，算空。
const dateOf = value => {
    const date = plain(value);
    if (date.年 === undefined && date.月 === undefined && date.日 === undefined) return null;
    const year = Math.floor(num(date.年));
    if (!(year > 0)) return null;
    return { 年: year, 月: Math.min(12, Math.max(1, Math.floor(num(date.月, 1)))), 日: Math.min(30, Math.max(1, Math.floor(num(date.日, 1)))) };
};

// 两个日子之间过去了多少年：年 + 月/12 + 日/365，只取正数。换历（年倒回去）算一年。
// 留六位小数：一天是 0.00274 年，折成两位小数就成零了——那样一天一天走会被当成日子没动。
function spanOf(before, now) {
    if (!before || !now) return BEAT;
    const years = (now.年 - before.年) + (now.月 - before.月) / 12 + (now.日 - before.日) / 365;
    if (years < 0) return BEAT;
    return Math.round(years * 1e6) / 1e6;
}

// 写成一句话：一年以上说年，不到一年说月。上了万与亿的照进位写（生命萌芽一段岁月动辄上亿年）。
export function spanText(years) {
    const size = num(years);
    if (size >= 1) return `${size >= 1e4 ? countText(size) : Math.round(size * 10) / 10} 年`;
    if (size > 0) return `${Math.max(1, Math.round(size * 12))} 个月`;
    return '没有时间过去';
}

const byKey = (items, key) => new Map((items ?? []).map(item => [item[key], item]));

const at = (tree, path) => path.reduce((node, key) => (node === null || node === undefined ? undefined : node[key]), tree);

// ---------- 工坊 ----------

// 工坊分支挂在变量树的 科研.$工坊 下：{ 分支编号: { 名, 版本, 作者, 类型, 简介, 说明, 条目, 节点: [行] } }。
// 行与卡内目录的行同一个写法，编号换成 ws-分支编号-节点编号，分支编号是 12 位小写字母数字。
// 它是跟着每一局存的数据，每一回结算都要读：启用的分支、节点与整份清单的大小都有上限。
const WORKSHOP_ID = /^[a-z0-9]{12}$/;
const WORKSHOP_PREFIX = 'ws-';
export const WORKSHOP = { branches: 12, nodes: 240, size: 400000 };

// 工坊分支里的一行合不合形状。
const rowOk = row => Array.isArray(row) && row.length === 8
    && typeof row[0] === 'string' && typeof row[1] === 'string' && typeof row[2] === 'string' && typeof row[3] === 'string'
    && (row[4] === null || Number.isInteger(row[4])) && typeof row[5] === 'number' && Number.isFinite(row[5]) && row[5] > 0
    && Array.isArray(row[6]) && row[6].every(group => Array.isArray(group) && group.every(member => typeof member === 'string'))
    && isObject(row[7]) && row[7].o === 'workshop';

// 一份工坊清单逐支核对，返回 [编号, 分支, 留下的行]：不合格的分支不收，分支里编号对不上、形状不对的行不收。
function branchesOf(value) {
    const out = [];
    if (!isObject(value)) return out;
    for (const [id, branch] of Object.entries(value)) {
        if (!WORKSHOP_ID.test(id) || !isObject(branch) || typeof branch.名 !== 'string' || branch.名.length > 24
            || !Number.isInteger(branch.版本) || branch.版本 < 1 || typeof branch.作者 !== 'string' || branch.作者.length > 24
            || typeof branch.类型 !== 'string' || !Array.isArray(branch.节点)) continue;
        const prefix = WORKSHOP_PREFIX + id + '-';
        out.push([id, branch, branch.节点.filter(row => rowOk(row) && row[0].startsWith(prefix))]);
    }
    return out;
}

// 解锁出来的东西在行末那一包里的写法：[名字, 别名, 详解]。
const unlockedOf = list => (Array.isArray(list) ? list : [])
    .filter(item => Array.isArray(item) && typeof item[0] === 'string' && item[0] && typeof item[2] === 'string')
    .map(item => ({ name: item[0], aliases: strings(item[1]), text: item[2] }));

// 行末的那一包只留规定的几样，文字是文字、数字是数字。目录那一包的单字母键各有各的意思（b 是提升条件、
// d 是派生来源、k 是外观槽），工坊自己的几样收在 ws 里，只有效果 e 与目录同一个意思。
//   w 分支编号、k 类别、b 小类、a 别名、t 释义、x 自定义的档案正文、d 解锁出来的东西
const bagOf = (bag, id) => {
    const ws = isObject(bag.ws) ? bag.ws : {};
    return {
        o: 'workshop',
        e: Object.fromEntries(Object.entries(isObject(bag.e) ? bag.e : {}).filter(([, value]) => typeof value === 'number' && Number.isFinite(value)).slice(0, 4)),
        ws: {
            w: id, k: str(ws.k), b: str(ws.b),
            a: strings(ws.a).map(item => item.slice(0, 24)).slice(0, 4),
            t: str(ws.t).slice(0, 200), x: str(ws.x).slice(0, 1000),
            d: unlockedOf(ws.d).slice(0, 8).map(thing => [thing.name.slice(0, 24), thing.aliases.map(alias => alias.slice(0, 24)).slice(0, 3), thing.text.slice(0, 700)]),
        },
    };
};

// 分支自己带的几样：一句话简介、长说明、自带的条目（写到哪些词时带进来、带进来什么）。
const loreOf = branch => ({
    简介: str(branch.简介).slice(0, 200),
    说明: str(branch.说明).slice(0, 1600),
    条目: (Array.isArray(branch.条目) ? branch.条目 : []).filter(isObject).slice(0, 8).map(item => ({
        键: strings(item.键).map(key => key.slice(0, 24)).slice(0, 6),
        文: str(item.文).slice(0, 700),
    })).filter(item => item.键.length && item.文),
});

// 变量树里的工坊清单规范成规定的样子。超出的部分从后面起不要：一支分支都没有节点时也不留。
export function workshopOf(value) {
    const out = {};
    let count = 0;
    for (const [id, branch, rows] of branchesOf(value)) {
        if (Object.keys(out).length >= WORKSHOP.branches) break;
        const kept = rows.slice(0, WORKSHOP.nodes - count).map(row => [row[0], row[1], row[2], row[3], null, row[5], row[6].map(group => [...group]), bagOf(row[7], id)]);
        count += kept.length;
        if (!kept.length) continue;
        out[id] = { 名: branch.名, 版本: branch.版本, 作者: branch.作者, 类型: branch.类型, ...loreOf(branch), 节点: kept };
        if (JSON.stringify(out).length > WORKSHOP.size) {
            delete out[id];
            break;
        }
    }
    return out;
}

// 两个值是不是一模一样：键的先后不算。
const sorted = (_key, value) => (isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
const same = (first, second) => JSON.stringify(first, sorted) === JSON.stringify(second, sorted);

// 插件写来的一份工坊清单收不收：规范化之后一样不少、一样不改才算合格——哪一支、哪一行、哪一段文字
// 只要在规范化时被丢掉或截短，就是写得不对。上限也在这里一并守住。
export function workshopOk(value) {
    return isObject(value) && same(workshopOf(value), value);
}

// 一份变量树里启用的工坊节点行，交给 indexCatalog 排在目录后面。
export function workshopRows(input) {
    return Object.values(workshopOf(input?.科研?.$工坊)).flatMap(branch => branch.节点);
}

// ---------- 设计 ----------

// 设计器里做出来、编入这一局的设计记在变量树的 文明.$设计 下：{ 编号: { 类, 名, 效?, 文 } }。
// 类是它所属的设计器（建筑、奇观、节日、巨构）；效是它对文明的加成（词条 → 百分比），只有奇观与巨构有；
// 文是写进叙事的那一段（整体描述、各处的样子、写下的几栏），知识书里的条目照它写。
// 种族的设计不在这里：它改的是 种族.样貌。
// 它与工坊清单一样是跟着每一局存的数据，每一回结算都要读：件数与整份的大小都有上限。
export const DESIGNS = { count: 12, size: 60000 };
const DESIGN_ID = /^[a-z0-9]{12}$/;
const DESIGN_CLASSES = new Set(['building', 'wonder', 'festival', 'megastructure']);
const DESIGN_NAME = 48;
const DESIGN_TEXT = 2400;
const DESIGN_TERMS = 6;

// 一份设计清单规范成规定的样子。不合格的不收；写了加成却一条也不合格的也不收。超出的部分从后面起不要。
export function designsOf(value) {
    const out = {};
    if (!isObject(value)) return out;
    for (const [id, made] of Object.entries(value)) {
        if (Object.keys(out).length >= DESIGNS.count) break;
        if (!DESIGN_ID.test(id) || !isObject(made) || !DESIGN_CLASSES.has(made.类) || typeof made.名 !== 'string' || !made.名.trim() || made.名.length > DESIGN_NAME) continue;
        if (made.文 !== undefined && typeof made.文 !== 'string') continue;
        const effects = {};
        if (isObject(made.效)) {
            for (const [term, size] of Object.entries(made.效).slice(0, DESIGN_TERMS)) {
                if (typeof term === 'string' && term && typeof size === 'number' && Number.isFinite(size) && size > 0 && size <= 100) effects[term] = size;
            }
        }
        if (made.效 !== undefined && !Object.keys(effects).length) continue;
        out[id] = { 类: made.类, 名: made.名, ...(Object.keys(effects).length ? { 效: effects } : {}), ...(typeof made.文 === 'string' && made.文 ? { 文: made.文.slice(0, DESIGN_TEXT) } : {}) };
        if (JSON.stringify(out).length > DESIGNS.size) {
            delete out[id];
            break;
        }
    }
    return out;
}

// 插件写来的一份设计清单收不收：规范化之后一样不少、一样不改才算合格。
export function designsOk(value) {
    return isObject(value) && same(designsOf(value), value);
}

// 这一局的加成算在哪一档词条上：文明幕是 civil，星海幕是 stars；还没开局是空串。编入之前核对哪些词条此刻起作用用得上。
export function bonusScope(index, input) {
    const era = eraOf(index, normalize(input));
    return era ? scopeOf(era) : '';
}

// 一个加成的词条在这一局算不算：属于所在的幕；或是文明层的词条而这一局在星海幕（换名照算）。星海的词条在文明幕不起作用。
export function termLive(index, term, scope) {
    const info = index.terms.get(term);
    return info?.kind === '百分比' && (info.scope === scope || (info.scope === 'civil' && scope === 'stars'));
}

// 一项每年产出身上叠了几成加成：词表的 base 写着这一条乘在谁身上，几条词条可以一起抬同一项产出
// （文明与文化信仰、星海的能量与经济指数都是这样）。词表没写这条基线的，照旧表认。
function baseBonus(index, bonus, name, scope) {
    let seen = false;
    let total = 0;
    for (const term of index.terms.values()) {
        const base = term.base?.[scope];
        if (!(Array.isArray(base) ? base : [base]).includes(name)) continue;
        seen = true;
        total += num(bonus[term.name]);
    }
    return seen ? total : num(bonus[RESOURCE_TERMS[name] ?? name]);
}

// ---------- 目录 ----------

// 卡内目录建成索引：节点按 ID、名称找得到，时代、泳道、词条各成一张表。
// workshop 是这一局启用的工坊节点行（workshopRows），排在目录后面；编号撞上目录里已有的不收。
export function indexCatalog(catalog, workshop = []) {
    if (!isObject(catalog) || catalog.schema !== 2 || !Array.isArray(catalog.nodes) || !Array.isArray(catalog.eras)) {
        throw new Error('目录的格式不受支持（需要 schema 2）。');
    }
    const lanes = catalog.lanes ?? {};
    const nodes = [];
    const byId = new Map();
    const byName = new Map();
    const tiered = new Map();
    const own = catalog.nodes;
    const rows = [...own, ...list(workshop).filter(rowOk)];
    rows.forEach((row, position) => {
        const [id, name, era, field, tier, cost, requires, bag] = row;
        if (byId.has(id)) {
            if (position >= own.length) return;
            throw new Error(`节点 ID 重复：${id}`);
        }
        const extra = isObject(bag) ? bag : {};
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
        if (extra.o === 'workshop') {
            // 出自工坊的行：所属的分支、类别与小类、别名、释义、自定义的档案正文、解锁出来的东西，都记在那一包的 ws 里。
            const ws = isObject(extra.ws) ? extra.ws : {};
            Object.assign(node, {
                workshop: true, branch: str(ws.w), category: str(ws.k), subtype: str(ws.b),
                summary: str(ws.t), entry: str(ws.x), aliases: strings(ws.a), unlock: unlockedOf(ws.d),
            });
        }
        nodes.push(node);
        byId.set(id, node);
        if (!byName.has(name)) byName.set(name, node);
        if (node.tier !== null) {
            const key = field + ':' + node.tier;
            if (!tiered.has(key)) tiered.set(key, []);
            tiered.get(key).push(id);
        }
    });
    const sprout = plain(catalog.vocabulary?.sprout);
    return {
        catalog,
        build: String(catalog.build ?? ''),
        eras: byKey(catalog.eras, 'id'),
        acts: byKey(catalog.acts, 'id'),
        nodes, byId, byName, tiered,
        sides: new Map(Object.entries(plain(catalog.tables?.sides))),
        tendency: plain(catalog.tables?.tendency),
        terms: byKey(catalog.vocabulary?.terms, 'name'),
        sproutTypes: (sprout.types ?? []).map(item => ({ ...item })),
        limits: { per_era: 12, per_game: 80, wither_years: 5, ...plain(sprout.limits) },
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
        // 扮演者不是引擎算的，但换代要读它：整支原样带着走，不在这里规整，也不进写回的清单。
        扮演者: clone(plain(source.扮演者)),
    };
    const { 文明, 种族, 科研 } = st;
    文明.时代倾向 = { ...plain(文明.时代倾向) };
    // 显式文明倾向与形态：轴上的分数由 derive 重算，这里只把形状理顺，旧局的空白由 derive 补齐。
    文明.倾向 = Object.fromEntries(Object.entries(plain(文明.倾向)).map(([axis, value]) => [axis, num(value)]));
    const form = plain(文明.形态);
    文明.形态 = { 类型: str(form.类型), 底色: str(form.底色), 定于: str(form.定于) };
    文明.资源 = { ...plain(文明.资源) };
    文明.修正 = { ...plain(文明.修正) };
    // 设计是个独立的模块，由插件写进来，这里只认：写得不成样子的不收，不让一件坏设计挡住整局。
    文明.$设计 = designsOf(文明.$设计);
    文明.出路 = list(文明.出路).filter(isObject).map(item => ({ ...item }));
    // 推进力与停滞：状态由脚本按推进力判；走过的路、末日志、造物三张表都由脚本记账。
    文明.状态 = ['前进', '停滞', '废土'].includes(文明.状态) ? 文明.状态 : '';
    文明.推进力 = num(文明.推进力);
    // 时间是叙事写的：年月日三个整数。没写过就是空，脚本按一年的默认节拍走。
    文明.年月日 = dateOf(plain(文明.年月日));
    文明.$上次 = 文明.年月日 ? dateOf(plain(文明.$上次)) : null;
    文明.走过的路 = Object.fromEntries(Object.entries(plain(文明.走过的路)).map(([era, row]) => {
        const walk = plain(row);
        return [era, { 从哪来: str(walk.从哪来), 进入纪年: str(walk.进入纪年), 离开纪年: str(walk.离开纪年), 停滞多久: num(walk.停滞多久) }];
    }));
    文明.末日志 = Object.fromEntries(Object.entries(plain(文明.末日志)).map(([key, row]) => {
        const log = plain(row);
        return [key, {
            崩溃自: str(log.崩溃自), 诱因: str(log.诱因), 废土: str(log.废土), 坠深: str(log.坠深),
            人口: num(log.人口), 逆向工程: log.逆向工程 === true, 复兴于: str(log.复兴于),
        }];
    }));
    文明.造物 = Object.fromEntries(Object.entries(plain(文明.造物)).map(([name, row]) => {
        const made = plain(row);
        return [name, {
            类别: str(made.类别), 解锁节点: str(made.解锁节点), 状态: made.状态 === '建成' ? '建成' : '在建',
            进度: num(made.进度), 花费: num(made.花费), 建成纪年: str(made.建成纪年),
        }];
    }));
    for (const key of Object.keys(BOUNDED)) 文明[key] = num(文明[key], BOUNDED_DEFAULT[key] ?? 0);
    种族.$已掌握 = strings(种族.$已掌握);
    科研.在研 = Object.fromEntries(Object.entries(plain(科研.在研)).map(([id, item]) => {
        const project = plain(item);
        return [id, { 名称: str(project.名称, id), 类别: str(project.类别), 花费: num(project.花费), 进度: num(project.进度), 已提升: project.已提升 === true }];
    }));
    const last = plain(科研.上回);
    科研.上回 = { 完成: strings(last.完成), 事件: strings(last.事件) };
    // 旧档里叫「上轮」，改叫「上回」之后把它摘掉，免得两笔同时摆在提示词里。
    delete 科研.上轮;
    科研.可立项 = list(科研.可立项).filter(isObject).map(item => ({ ID: str(item.ID), 名称: str(item.名称), 类别: str(item.类别) }));
    科研.可购买 = list(科研.可购买).filter(isObject).map(item => ({ ID: str(item.ID), 名称: str(item.名称), 类别: str(item.类别), 花费: num(item.花费) }));
    // 进化点：手上攒着的一池，整数，不为负。
    科研.进化点 = Math.max(0, Math.round(num(科研.进化点)));
    const declared = plain(科研.申报);
    科研.申报 = {
        立项: strings(declared.立项), 完成: strings(declared.完成), 触发: strings(declared.触发),
        新芽: list(declared.新芽).filter(isObject).map(item => ({ ...item })),
        购买: strings(declared.购买), 进化: strings(declared.进化),
        破局: str(declared.破局), 末日: str(declared.末日), 复兴: str(declared.复兴),
    };
    const record = item => ({
        类型: str(item?.类型), 小类: str(item?.小类), 名称: str(item?.名称), 父节点: str(item?.父节点),
        缘起: str(item?.缘起), 说明: str(item?.说明), 效果: { ...plain(item?.效果) },
    });
    科研.新芽 = Object.fromEntries(Object.entries(plain(科研.新芽)).map(([key, item]) => [key, {
        ...record(item), 提出岁: num(item?.提出岁), 提出纪年: str(item?.提出纪年),
    }]));
    科研.$新枝 = Object.fromEntries(Object.entries(plain(科研.$新枝)).map(([key, item]) => [key, {
        ...record(item), 留于纪年: str(item?.留于纪年), 时代: str(item?.时代), 种子: item?.种子 === true,
        阶段: ['待研', '在研', '长成'].includes(item?.阶段) ? item.阶段 : '待研', 花费: num(item?.花费),
    }]));
    for (const key of ['$已掌握', '$遗存', '$失传', '$来路']) 科研[key] = strings(科研[key]);
    // 工坊分支是插件写进来的，这里只认：写得不成样子的条目与行不收，不让一支坏分支挡住整局。
    科研.$工坊 = workshopOf(科研.$工坊);
    科研.$操作 = list(科研.$操作).filter(isObject).map(item => ({ ...item }));
    科研.$日志 = strings(科研.$日志);
    科研.$轮 = num(科研.$轮);
    // 从开局算起的年数（浮点，一位小数）与「日子连着几回没动」的计数：都按叙事时间记。
    科研.$岁 = Math.round(num(科研.$岁) * 10) / 10;
    科研.$停时 = num(科研.$停时);
    科研.$门槛 = num(科研.$门槛);
    // 不足一点的零头：键是「研:节点ID」与「造:造物名」，取值在 0 与 1 之间。
    科研.$零头 = Object.fromEntries(Object.entries(plain(科研.$零头))
        .filter(([key, value]) => /^(研|造):\S+$/.test(key) && Number.isFinite(num(value)))
        .slice(0, 64).map(([key, value]) => [key, Math.round(Math.min(1, Math.max(0, num(value))) * 1e6) / 1e6]));
    科研.$跃迁 = str(科研.$跃迁);
    科研.$新生 = str(科研.$新生);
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

// ---------- 文明倾向 ----------
// 五条轴由已掌握重算，不做累加：同一局重算多少次都一样，失传、跨幕、开局换时代都不必另记一笔。
// 进星海那一刻判一次形态：类型与判定处从此不动，底色跟着尚武走。判据与数值都在 tables.tendency 里。
const clampTo = (value, limit) => Math.max(-limit, Math.min(limit, value));
// 判过形态之后才有类型的地方：星际，以及照样走星海的破碎星海。
const STAR_FORMS = ['interstellar', 'shattered_stars'];

function tendencyOf(index, st) {
    const table = index.tendency;
    if (!table?.axes?.length) return {};
    const score = Object.fromEntries(table.axes.map(axis => [axis.id, 0]));
    const add = row => {
        for (const [axis, value] of Object.entries(plain(row))) if (axis in score) score[axis] += num(value);
    };
    for (const id of masteredIds(st)) add(table.values?.[id]);
    add(table.environments?.[str(st.种族.起源环境)]);
    add(table.diets?.[str(st.种族.食性)]);
    add(table.focuses?.[str(st.文明.起始侧重)]);
    // 行为卡（绿、蓝、红三次结算）将来接在这里：一张卡的颜色换成一条轴。
    for (const color of Object.values(plain(st.文明.行为卡))) add(table.cards?.[str(color)]);
    const limit = num(table.clamp, 100);
    for (const axis of Object.keys(score)) score[axis] = clampTo(Math.round(score[axis]), limit);
    return score;
}

// 一条门槛：gt、gte、lt、lte 四样，没写的不看。
function meetsAxis(value, when) {
    const row = plain(when);
    if (!Object.keys(row).length) return true;
    return (row.gte === undefined || value >= num(row.gte)) && (row.gt === undefined || value > num(row.gt))
        && (row.lte === undefined || value <= num(row.lte)) && (row.lt === undefined || value < num(row.lt));
}

// 形态的证据：取过其中一件节点，或者社会形态本身就说明了它（财阀之于企业）。
function formEvidence(index, st, item) {
    const mastered = masteredIds(st);
    if ((item.evidence ?? []).some(id => mastered.has(id))) return true;
    return (item.social ?? []).includes(str(st.文明.社会形态));
}

// 判定：主轴与证据都成立的那几型里，取主轴分数最高的一型；差不到 5 分的按 order 定先后。
// 一型都不成立就是定居：没有哪条轴够得上做一个形态。
function judgeForm(index, st, score) {
    const ranked = (index.tendency?.types ?? [])
        .filter(item => Object.keys(plain(item.require)).length
            && Object.entries(plain(item.require)).every(([axis, when]) => meetsAxis(num(score[axis]), when))
            && formEvidence(index, st, item))
        .map(item => ({ item, value: Math.abs(num(score[item.axis])) }))
        .sort((first, second) => second.value - first.value);
    if (!ranked.length) return null;
    const near = ranked.filter(entry => ranked[0].value - entry.value < 5);
    return near.reduce((best, entry) => (num(entry.item.order) < num(best.item.order) ? entry : best)).item;
}

// 底色：尚武够高是军国，够低是平和，都不够就没有底色。
function colorOf(index, score) {
    let name = '';
    for (const [label, when] of Object.entries(plain(index.tendency?.colors))) {
        const [axis, bound] = Object.entries(plain(when))[0] ?? [];
        if (!axis) continue;
        if (num(bound) >= 0 ? num(score[axis]) >= num(bound) : num(score[axis]) <= num(bound)) name = label;
    }
    return name;
}

function formOf(index, st, era, score) {
    const fixed = str(st.文明.形态?.类型);
    if (fixed) return { 类型: fixed, 底色: colorOf(index, score), 定于: str(st.文明.形态?.定于) };
    const before = { 类型: '', 底色: '', 定于: '' };
    if (!era || !STAR_FORMS.includes(era.id)) return before;
    const settled = (index.tendency?.types ?? []).find(item => !Object.keys(plain(item.require)).length);
    const chosen = judgeForm(index, st, score) ?? settled;
    if (!chosen) return before;
    return { 类型: str(chosen.name), 底色: colorOf(index, score), 定于: str(era.name) };
}

// 一型独占的节点族：形态没定之前不拦；定了之后，别型的那几族就研究不了（与插件的文明类型限制同一件事）。
function formAllows(index, st, node) {
    const types = index.tendency?.types ?? [];
    const own = types.find(item => item.name === str(st.文明.形态?.类型));
    if (!own) return true;
    const gated = types.find(item => (item.gates ?? []).includes(node.id));
    return !gated || gated === own;
}

// 飞升路线上的倾向门槛：星海天罚这一路要尚武够高才点得出来。
export function tendencyGateOf(index, id) {
    return { ...plain(index.tendency?.ascension?.[id]) };
}

// 照此刻的倾向与证据，进星海会判成哪一型；一型都不成立就是定居。常驻里的“气质”一行用它。
export function predictedForm(index, st) {
    if (!index.tendency?.axes?.length) return '';
    const chosen = judgeForm(index, st, tendencyOf(index, st));
    if (chosen) return str(chosen.name);
    const settled = (index.tendency.types ?? []).find(item => !Object.keys(plain(item.require)).length);
    return str(settled?.name);
}

export function ascensionOpen(index, st, id) {
    const needs = plain(index.tendency?.ascension?.[id]);
    return Object.entries(needs).every(([axis, bound]) => num(st.文明?.倾向?.[axis]) >= num(bound));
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

// 靠事件取得的东西（机遇、里程碑、专项获取）：前置都满足了，就等叙事申报。巨构要一块砖一块砖地建，不在此列。
function obtainable(index, st, era, node, mastered) {
    if (mastered.has(node.id) || node.mode === 'build') return false;
    if (!(node.conditions.length || node.mode === 'event' || node.mode === 'milestone')) return false;
    return inScope(index, st, era, node) && !unmet(node, mastered).length;
}

// 一件东西这一回为什么还立不了项：空串表示现在就立得了，其余是缘由的名字。
//   mastered 已经掌握；active 已经在研；lost 已经失传；scope 不在这个时代的范围里；kind 不走研究与动工；
//   requires 前置还没满足；tier 过不了阶位门；form 是别的形态独占的；busy 这条泳道已经有一项在研。
// 泳道有人放在最后：别的都过了、只差这条线空出来，才算等泳道——那是排着，不是没放开。
function holdOf(index, st, era, node, mastered = masteredIds(st)) {
    if (!era || !node || era.kind === 'ascension') return 'scope';
    if (mastered.has(node.id)) return 'mastered';
    if (node.id in st.科研.在研) return 'active';
    // 失传的东西在废土里造不出来：等复兴之后按旧世界的痕迹打折找回。
    if (era.kind === 'wasteland' && st.科研.$失传.includes(node.id)) return 'lost';
    if (!inScope(index, st, era, node)) return 'scope';
    if (!BUILT_MODES.includes(node.mode) || node.conditions.length) return 'kind';
    if (unmet(node, mastered).length) return 'requires';
    if (!tierOpen(index, node, era, mastered)) return 'tier';
    if (!formAllows(index, st, node)) return 'form';
    return busyLanes(index, st, era).has(node.field) ? 'busy' : '';
}

// 这一刻排着队的：立不了项只因为这条泳道上已经有人，别的一样不缺。给常驻与面板说缘由用，不进变量树。
export function queuedOf(index, input) {
    const st = normalize(input);
    const era = eraOf(index, st);
    if (!era) return [];
    const mastered = masteredIds(st);
    const busy = busyLanes(index, st, era);
    const rivals = lane => Object.entries(st.科研.在研).filter(([id]) => laneOf(index, st, id, era) === lane).map(([, project]) => project.名称);
    return index.nodes.filter(node => busy.has(node.field) && holdOf(index, st, era, node, mastered) === 'busy')
        .map(node => ({ id: node.id, name: node.name, lane: node.laneName, rivals: rivals(node.field) }))
        .sort((first, second) => first.name.localeCompare(second.name));
}

// 现在就能立项的节点：没有被什么挡着的（见 holdOf）。巨构也是往里投料才建得起来的，与走研究的一路（只是吃的是合金）。
// 按花费从低到高排。
function researchable(index, st, era, mastered) {
    if (!era || era.kind === 'ascension') return [];
    return index.nodes.filter(node => !holdOf(index, st, era, node, mastered))
        .sort((first, second) => (first.cost ?? 0) - (second.cost ?? 0) || first.position - second.position);
}

// 面板说缘由用的：这一件被什么挡着，挡着它的是哪几件。hold 是缘由的名字（见 holdOf），空串表示现在就立得了。
//   missing 还差的前置，一组一个（组内任选一项）；rivals 这条泳道上在研的那几件；tier、need、have、total 阶位门：第几阶、要几件、有几件；
//   owner 把这一件独占了的形态。
// 另有两样 holdOf 里不单列的：adapt 是别的起源环境的环境特化（home 它属于哪个家园、origin 这个种族的家园、owner 认的是哪一条）；
// 花进化点的部件被前置或阶位门挡着时也照 requires、tier 报，什么都不缺的是 buy（现在就买得了）——holdOf 对它们只说一句「不走研究」，面板上就成了没头没脑的未放开。
export function holdWhy(index, input, id) {
    const st = normalize(input);
    const era = eraOf(index, st);
    const node = index.byId.get(id);
    const mastered = masteredIds(st);
    const name = ref => index.byId.get(ref)?.name ?? st.科研.$新枝[ref]?.名称 ?? ref;
    const why = { hold: holdOf(index, st, era, node, mastered) };
    if (why.hold === 'kind' && node.mode === 'buy') {
        // 核对的先后与 purchase 一样：先是这个种族认不认这条环境特化，再是前置，再是阶位门。
        const origin = originOf(index, st);
        if (node.field === 'ADAPT' && origin && node.id !== origin.adaptation) {
            why.hold = 'adapt';
            why.home = table(index, 'origins').find(item => item.adaptation === node.id)?.name ?? '别的起源环境';
            why.origin = origin.name;
            why.owner = name(origin.adaptation);
        } else if (unmet(node, mastered).length) why.hold = 'requires';
        else if (!tierOpen(index, node, era, mastered)) why.hold = 'tier';
        else why.hold = 'buy';
    }
    // 前置还差着的时候先说差的是哪一件：靠事件取得的东西也看前置。
    if (why.hold === 'requires' || (why.hold === 'kind' && unmet(node, mastered).length)) {
        why.missing = node.requires.filter(group => !group.some(ref => mastered.has(ref))).map(group => group.map(name));
    }
    if (why.hold === 'busy') {
        why.lane = node.laneName;
        why.rivals = Object.entries(st.科研.在研).filter(([key]) => laneOf(index, st, key, era) === node.field).map(([, project]) => project.名称);
    }
    if (why.hold === 'tier') {
        const below = index.tiered.get(node.field + ':' + (node.tier - 1)) ?? [];
        why.tier = node.tier;
        why.need = num(era.gate?.[node.tier]);
        why.have = below.filter(ref => mastered.has(ref)).length;
        why.total = below.length;
    }
    if (why.hold === 'form') why.owner = (index.tendency?.types ?? []).find(item => (item.gates ?? []).includes(node.id))?.name ?? '';
    return why;
}

// 这个种族的起源环境：按 种族.起源环境 的名字在表里找。
function originOf(index, st) {
    return table(index, 'origins').find(item => item.name === str(st.种族.起源环境));
}

// 一件部件的价钱：起源环境便宜的两条血统线八折，其余照树上的花费。
function priceOf(index, st, node) {
    const cheap = originOf(index, st)?.cheap?.includes(bloodlineOf(index).get(node.id));
    return Math.round(num(node.cost) * (cheap ? num(OPENING.discount) : 1));
}

// 现在买得了的部件：花进化点的、没掌握的、在科技范围里、前置与阶位门都过了的；环境特化只认起源环境的那一条。
// 买得起买不起不在这里分：连价钱一起列出来，买的时候再算。按价钱从低到高排。
function purchasable(index, st, era, mastered) {
    if (!era) return [];
    const origin = originOf(index, st);
    return index.nodes
        .filter(node => node.mode === 'buy' && !mastered.has(node.id) && inScope(index, st, era, node)
            && !(era.kind === 'wasteland' && st.科研.$失传.includes(node.id))
            && (node.field !== 'ADAPT' || !origin || node.id === origin.adaptation)
            && !unmet(node, mastered).length && tierOpen(index, node, era, mastered) && formAllows(index, st, node))
        .map(node => ({ node, cost: priceOf(index, st, node) }))
        .sort((first, second) => first.cost - second.cost || first.node.position - second.node.position)
        .map(({ node, cost }) => ({ ID: node.id, 名称: node.name, 类别: node.laneName, 花费: cost }));
}

// 领先的时代倾向：并列时取先写到的那一项。
function leading(st) {
    let top = '';
    for (const [name, value] of Object.entries(st.文明.时代倾向)) if (num(value) > num(st.文明.时代倾向[top])) top = name;
    return top;
}

// 一个时代的各条出路与此刻的进度。「previous」是废土里的复兴：去处照规则算，是坠落起点的前一个主流时代。
function exits(index, st, era, mastered) {
    if (!era) return [];
    const fielded = era.count_fields ?? era.scope ?? [];
    // 工坊里挂上来的不算在这个时代原本的家底里：出路照树上的规定亮。
    const own = index.nodes.filter(node => node.era === era.id && fielded.includes(node.field) && !node.workshop);
    const done = own.filter(node => mastered.has(node.id)).length;
    const kept = Object.values(st.科研.$新枝).filter(grown => grown.时代 === era.id).length;
    const top = leading(st);
    const back = exit => (exit.to === 'previous' ? beforeEra(index, crashEra(index, era) ?? era)?.id ?? exit.to : exit.to);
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
        // 复兴与归零由坠落与复兴的规则判定，不在这里亮。停住的时代与废土的门槛都冻着：亮不起来。
        if (st.文明.状态 !== '前进') lit = false;
        const to = back(exit);
        return {
            to, kind: exit.kind, name: index.eras.get(to)?.name ?? to, lit, done, total: own.length,
            // 跨越那几条要带着走的东西：跳过启航的许可、社会形态留不留、写在出路上的几句话。
            grants: str(exit.grants), keeps_social: exit.keeps_social === true, marks: strings(exit.marks),
        };
    });
}

// ---------- 推进力、停滞、坠落与复兴 ----------

// 这一时代的推进力门槛。
const pressureGate = era => num(era?.pressure, 40);

// 造物吃什么：星海吃合金，其余幕吃生产力。
export const buildMeter = era => BUILD_METERS[scopeOf(era) === 'stars' ? 'stars' : 'civil'];

// 一件造物的花费：当时那条泳道每年产出的若干倍，也就是要建这么多年。编入那一刻定死，之后换时代也不改。
function buildCost(st, era, cls) {
    const years = BUILD_YEARS[cls] ?? 8;
    const meter = buildMeter(era);
    const flow = num(st.文明.资源?.[meter]) || num(era?.baseline?.[meter]);
    return Math.max(years, Math.round(years * flow));
}

// 推进力（0–100）：学识、开放、稳定三样合成。学识按这个时代每年产出相对基线的倍数算，开放与稳定照读数。
function pressureOf(index, st, era) {
    const meters = Object.values(index.catalog.lanes ?? {}).map(lane => lane.meter)
        .filter((meter, at, all) => meter && all.indexOf(meter) === at && meter in (era?.baseline ?? {}));
    const ratio = meters.length
        ? meters.reduce((sum, meter) => sum + num(st.文明.资源?.[meter]) / Math.max(1, num(era.baseline[meter])), 0) / meters.length
        : 1;
    return Math.round(Math.max(0, Math.min(100, Math.min(45, 30 * ratio) + num(st.文明.开放) * 0.3 + num(st.文明.稳定) * 0.4)));
}

// 这个时代在 走过的路 里的那一笔：没有就立一笔。
function walkOf(st, era, from = '') {
    const walk = st.文明.走过的路[era.id] ?? { 从哪来: from, 进入纪年: st.文明.纪年, 离开纪年: '', 停滞多久: 0 };
    st.文明.走过的路[era.id] = walk;
    return walk;
}

// 最近一笔还没复兴的坠落。
function openDoom(st) {
    const rows = Object.entries(st.文明.末日志).sort(([first], [second]) => Number(second) - Number(first));
    const row = rows.find(([, log]) => !log.复兴于);
    return row ? row[1] : null;
}

// 坠落起点往前退一格：前一个主流时代。
function beforeEra(index, era) {
    const line = mainline(index, era).map(item => item.id).filter(id => id !== era.id);
    return index.eras.get(line.at(-1)) ?? index.eras.get('medieval');
}

// 坠落：末日事件由叙事申报，稳定见底才成立。深浅看稳定跌到哪——劫后留在原时代吃一回重罚，废土与归零进废土。
function doom(index, st, era, note) {
    const reason = str(st.科研.申报.末日);
    if (!reason) return undefined;
    if (era.kind === 'wasteland') return note(`末日「${reason}」未受理：已经在废土里了。`, 'reject');
    const table = era.apocalypse ?? [];
    if (!table.length) return note(`末日「${reason}」未受理：${era.name}没有末日事件。`, 'reject');
    if (!table.includes(reason)) return note(`末日「${reason}」未受理：${era.name}的末日是${table.join('、')}。`, 'reject');
    const steady = num(st.文明.稳定);
    if (steady > DOOM_STABLE) return note(`末日「${reason}」未受理：稳定还有 ${steady}，还没到天塌的时候。`, 'reject');
    const depth = steady <= 10 ? '归零' : steady <= 20 ? '废土' : '劫后';
    const before = Math.round(num(st.文明.人口));
    const key = String(Object.keys(st.文明.末日志).length + 1);
    if (depth === '劫后') {
        st.文明.稳定 = Math.max(0, steady - 20);
        st.文明.人口 = Math.round(before * 0.8);
        st.文明.军力 = Math.round(num(st.文明.军力) * 0.8);
        st.文明.末日志[key] = { 崩溃自: era.id, 诱因: reason, 废土: '', 坠深: depth, 人口: before, 逆向工程: false, 复兴于: '' };
        return note(`「${reason}」压在头上：文明元气大伤，好歹立住了。`, 'info');
    }
    const waste = index.eras.get(era.falls_to);
    if (!waste) return note(`末日「${reason}」未受理：${era.name}没有对应的废土。`, 'reject');
    const had = masteredIds(st);
    const base = openingBase(index, waste);
    st.科研.$已掌握 = [...base.kept].filter(id => had.has(id));
    st.科研.$遗存 = [...base.relics].filter(id => had.has(id));
    st.科研.$失传 = [...base.lost];
    // 手上的活都停了：废土里重新起头，长出来的新枝照旧留着。
    for (const id of Object.keys(st.科研.在研)) {
        if (!st.科研.$已掌握.includes(id) && !st.科研.$新枝[id]) delete st.科研.在研[id];
    }
    st.科研.$时代 = waste.id;
    st.科研.$来路.push(waste.id);
    st.文明.人口 = Math.max(1, Math.round(before * WASTELAND_SCALE.人口));
    st.文明.疆域 = Math.max(0, Math.round(num(st.文明.疆域) * WASTELAND_SCALE.疆域));
    st.文明.军力 = Math.round(num(st.文明.军力) * WASTELAND_SCALE.军力);
    st.文明.稳定 = WASTELAND_SCALE.稳定;
    st.文明.开放 = WASTELAND_SCALE.开放;
    st.文明.末日志[key] = {
        崩溃自: era.id, 诱因: reason, 废土: waste.id, 坠深: depth, 人口: before,
        逆向工程: depth === '归零' && st.科研.$遗存.length > 0, 复兴于: '',
    };
    return note(`「${era.name}」塌了：${reason}。文明坠进${waste.name}。`, 'info');
}

// 复兴：人口与稳定回到门槛，手里又有旧世界的钥匙（一件遗存的造法、一位记得的人、一处完整的遗迹）。
function revive(index, st, era, note) {
    const key = str(st.科研.申报.复兴);
    if (!key) return undefined;
    if (era.kind !== 'wasteland') return note('复兴未受理：现在不在废土里。', 'reject');
    const log = openDoom(st);
    if (!log) return note('复兴未受理：没有要复兴的坠落。', 'reject');
    const steady = num(st.文明.稳定);
    if (steady < REVIVE_STABLE) return note(`复兴未受理：稳定要回到 ${REVIVE_STABLE}，现在是 ${steady}。`, 'reject');
    if (num(st.文明.人口) < log.人口) return note(`复兴未受理：人口要回到坠落时的 ${log.人口}。`, 'reject');
    const crash = index.eras.get(log.崩溃自) ?? era;
    // 归零的文明要一步回到坠落前，得先把遗存一件件重新造出来（逆向工程）；造不回来就退回中世纪。
    const undone = log.逆向工程 && st.科研.$遗存.every(id => st.科研.$已掌握.includes(id));
    const target = log.坠深 === '归零' ? (undone ? beforeEra(index, crash) : index.eras.get('medieval')) : beforeEra(index, crash);
    if (!target) return note('复兴未受理：认不出该回到哪个时代。', 'reject');
    st.科研.$时代 = target.id;
    st.科研.$来路.push(target.id);
    log.复兴于 = st.文明.纪年 || '复兴之年';
    st.科研.上回.事件.push(`复兴：${key}。文明回到${target.name}。`);
    return note(`「${target.name}」重新立起来了（${key}）。`, 'done');
}

// 破局：推进力回到门槛以上，再来一件外来冲击、改革功业或机遇，时代才重新往前走。
function rally(index, st, era, note) {
    const why = str(st.科研.申报.破局);
    if (!why) return undefined;
    if (era.kind === 'wasteland') return note('破局未受理：废土里的出路是复兴。', 'reject');
    if (st.文明.状态 !== '停滞') return note('破局未受理：这个时代没有停滞。', 'reject');
    const gate = pressureGate(era);
    if (num(st.文明.推进力) < gate) return note(`破局未受理：推进力 ${num(st.文明.推进力)} 还没回到 ${gate}。`, 'reject');
    walkOf(st, era).停滞多久 = 0;
    st.文明.状态 = '前进';
    st.科研.上回.事件.push(`破局：${why}。`);
    return note(`破局：${why}。`, 'info');
}

// ---------- 跃迁与换代 ----------

// 出路亮起，玩家说一声，文明就往前走一步。只能由玩家的指令触发：叙事照着亮着的出路照抄一行，不算数。
// 这里只算这一局走得通的那条路；换代怎么算在 nextGeneration，那边不碰在研与科技。
function jump(index, st, era, note) {
    const wanted = str(st.科研.$跃迁).trim();
    if (!wanted) return undefined;
    if (!era) return note(`跃迁未受理：这一局还没有时代。`, 'reject');
    if (st.文明.状态 !== '前进') return note(`跃迁未受理：时代${st.文明.状态 === '停滞' ? '停着，先破局' : '是废土，出路是复兴'}。`, 'reject');
    const master = masteredIds(st);
    const lit = exits(index, st, era, master).filter(exit => exit.lit);
    const chosen = lit.find(exit => exit.to === wanted || exit.name === wanted);
    if (!chosen) {
        return note(`跃迁未受理：没有叫「${wanted}」的亮着的出路。${lit.length ? `能走的是${lit.map(exit => exit.name).join('、')}。` : '眼下还没有出路亮着。'}`, 'reject');
    }
    const target = index.eras.get(chosen.to);
    if (!target) return note(`跃迁未受理：认不出「${chosen.name}」这个时代。`, 'reject');

    const oldEra = era;
    // 路上的那一页翻过去：离开纪年记下，新的这一页记下从哪来。
    walkOf(st, oldEra).离开纪年 = str(st.文明.纪年);
    // 在研的停着：新时代另开一份清单；在建的奇观巨构不停，照旧建完。
    st.科研.在研 = {};
    st.科研.$时代 = target.id;
    if (!st.科研.$来路.includes(target.id)) st.科研.$来路.push(target.id);
    walkOf(st, target, oldEra.id).进入纪年 = str(st.文明.纪年);
    // 社会形态：跨越保留（帝国的舰团还是帝国），歧路与回归换成新家的底色，主流也一样。
    if (!chosen.keeps_social) st.文明.社会形态 = str(target.social);
    // 行为卡记一笔：这一页是怎么翻的，哲学的原料就在这里。
    st.文明.行为卡 ??= {};
    st.文明.行为卡[target.id] = chosen.kind === 'fork' ? '红' : chosen.kind === 'leap' ? '蓝' : '绿';
    // 新时代的资源与人口基线：人口往上抬、疆域与军力照新家的规模走，稳定与开放照剧情留下的不动。
    const scale = scaleOf(index, target);
    if (num(scale.人口) > num(st.文明.人口)) st.文明.人口 = num(scale.人口);
    st.文明.疆域 = num(scale.疆域, num(st.文明.疆域));
    st.文明.军力 = Math.max(num(st.文明.军力), num(scale.军力));
    // 定种：走出生命萌芽，这个种族的样子从此定型。
    if (oldEra.act === 'germination' && target.act !== 'germination') settleSpecies(index, st);
    // 跃迁到星海，判一次形态：此后类型不再改（formOf 里已经定下的不再重判）。
    if (index.tendency?.axes?.length && STAR_FORMS.includes(target.id) && !str(st.文明.形态?.类型)) {
        st.文明.形态 = formOf(index, st, target, tendencyOf(index, st));
    }
    st.科研.上回.事件.push(`跃迁：${oldEra.name} → ${target.name}（${EXIT_NAMES[chosen.kind] ?? chosen.kind}）。`);
    for (const mark of chosen.marks) st.科研.上回.事件.push(mark);
    st.文明.史记.push(`${target.name}开始于${st.文明.纪年 || '这一年'}。`);
    st.文明.史记 = st.文明.史记.slice(-12);
    return note(`跃迁：${oldEra.name} → ${target.name}。`, 'info');
}

// 定种：生命萌芽里买下的部件，攻击与社交这时折进军力与稳定（定种之后才长出来的，长出来那一刻就折了，见 purchase）；
// 样貌还没填过的，按长成的特征取每一样里进化得最远的那一种，没进化出的取默认。
function settleSpecies(index, st) {
    for (const [ability, [key, per]] of Object.entries(TRAIT_POINTS)) st.文明[key] = num(st.文明[key]) + num(st.种族.特性?.[ability]) * per;
    if (Object.keys(plain(st.种族.样貌)).length) return;
    const origin = originOf(index, st);
    if (origin) st.种族.样貌 = looksOf(index, origin, masteredIds(st), {});
}

// 换代：换时代、换人，或者两样都换。四种模式各走各的，返回 {actor, questions}：
// actor 是整支扮演者（文明意志与逐代新人的新生代由调用处填），questions 是给叙事的几个问题。
export function nextGeneration(index, st, era, mode, note = () => undefined) {
    const actor = clone(plain(st.扮演者));
    const out = [];
    const modeNow = str(mode || actor.模式);
    actor.模式 = modeNow;
    if (modeNow === '文明意志') return { actor, questions: [] };
    const now = { ...plain(actor.当前) };
    const year = str(st.文明.纪年);
    const eraName = era?.name ?? str(st.文明.时代);
    if (modeNow === '轮回者') {
        // 一世翻篇：把这一生记进历世，下一世先空着，等新名字。
        const next = num(actor.轮回?.世代, 1) + 1;
        actor.轮回 ??= {};
        actor.轮回.世代 = next;
        actor.轮回.历世 ??= {};
        actor.轮回.历世[cn(next - 1) + '世'] = { 时代: eraName, 姓名: now.姓名, 身份: now.身份, 死因: now.状态 === '离世' ? '寿终' : '时代落幕' };
        actor.当前 = {};
        out.push(`第${cn(next)}世：上一个名字是${now.姓名 || '（无名）'}，${eraName}的这一页翻过去了。新的一生叫什么、出身在哪里？`);
    } else if (modeNow === '逐代新人') {
        // 前代进史书，这一代由玩家新建。
        actor.历代 ??= {};
        actor.历代[eraName] = { 姓名: now.姓名, 身份: now.身份, 结局: now.状态 === '离世' ? '寿终' : '时代落幕' };
        actor.当前 = {};
        out.push(`${eraName}的这一代翻篇了。下一个时代要一个什么样的人？`);
    } else if (modeNow === '血脉传人') {
        // 族谱添一代，家训家业照旧；下一代的名字由玩家定。
        const next = num(actor.血脉?.世代, 1) + 1;
        actor.血脉 ??= {};
        actor.血脉.世代 = next;
        actor.血脉.族谱 ??= {};
        actor.血脉.族谱[cn(next - 1) + '代'] = { 姓名: now.姓名, 身份: now.身份, 生卒: year, 结局: '时代落幕' };
        actor.当前 = {};
        out.push(`第${cn(next)}代传人接棒：上一代是${now.姓名 || '（无名）'}。这一代叫什么、做什么？`);
    } else if (modeNow === '永生者') {
        // 不换人，换名字：把这一段收进曾用名，现用名空着等新名字。
        actor.永生 ??= {};
        actor.永生.曾用名 ??= {};
        if (now.姓名) {
            actor.永生.曾用名[now.姓名] = { 时代: eraName, 身份: now.身份, 起: '', 止: year };
        }
        actor.永生.隐退次数 = num(actor.永生.隐退次数) + 1;
        out.push(`他又消失了一阵子。${now.姓名 || '那个名字'}收进曾用名里，换个名字回来——叫什么？`);
    }
    // 铭记册抽一个人：下一个时代问起「我是谁」时，先想起的是他。
    const remembered = Object.entries(plain(actor.自我之问?.铭记));
    if (remembered.length && (modeNow === '轮回者' || modeNow === '永生者')) {
        const pick = remembered[Math.floor(Math.random() * remembered.length)];
        out.push(`他想起${pick[0]}：${plain(pick[1])?.一句话 || ''}。`);
    }
    return { actor, questions: out };
}

// 新生代落笔：换代之后，玩家（或创建器）递来一份新的角色档案，照它把 扮演者.当前 填上。
// 档案的写法与开局向导里的一样：name/title/identity/sex/age/skill；血脉传人另外要姓氏与家训照旧。
export function newPerson(actor, person, mode) {    const next = clone(plain(actor));
    const modeNow = str(mode || next.模式);
    next.当前 = {
        姓名: str(person?.姓名 ?? person?.name), 称谓: str(person?.称谓 ?? person?.title),
        身份: str(person?.身份 ?? person?.identity), 性别: str(person?.性别 ?? person?.sex),
        年龄: str(person?.年龄 ?? person?.age), 特长: str(person?.特长 ?? person?.skill),
        伤病: { 轻重: '无', 明细: [] }, 状态: '在世',
    };
    if (modeNow === '永生者') {
        next.永生 ??= {};
        next.永生.现用名 = next.当前.姓名;
    }
    if (modeNow === '轮回者') {
        next.轮回 ??= {};
        next.轮回.世代 = num(next.轮回.世代, 1);
    }
    return next;
}

// 换代之后没人来填：随手造一个。姓名、出身、性别、年龄都从几张短表里挑，
// 挑出来的东西照样塞进 扮演者.当前，与玩家自己填的一份走同一条路。
const RANDOM_SURNAMES = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦许何吕施张孔曹严华金魏陶姜谢邹柏水窦章苏潘葛'.split('');
const RANDOM_GIVEN = ['禾', '砚', '渠', '棠', '石', '青', '朔', '澜', '烬', '昀', '舟', '苇', '犁', '烛', '黍', '樵', '溪', '阿岩', '阿禾', '阿棘', '长庚', '无咎'];
const RANDOM_ROLE = ['猎人', '织工', '巫医', '石匠', '陶匠', '船工', '守夜人', '教书人', '铁匠', '放牧的人', '记账的人', '采药的人'];
const RANDOM_SEX = ['女', '男'];

function randomPick(list) {
    return list[Math.floor(Math.random() * list.length)] ?? list[0];
}

// 血亲的姓氏留着：血脉传人、逐代新人里同一个家族的人还姓这个。
export function randomPerson(st, mode) {
    const family = str(st?.扮演者?.血脉?.姓氏);
    const surname = mode === '血脉传人' && family ? family : randomPick(RANDOM_SURNAMES);
    const given = randomPick(RANDOM_GIVEN);
    return {
        姓名: surname + given,
        身份: randomPick(RANDOM_ROLE),
        性别: randomPick(RANDOM_SEX),
        年龄: ['十七岁', '十九岁', '二十二岁', '二十六岁', '三十一岁', '三十八岁'][Math.floor(Math.random() * 6)],
    };
}

// 图上每个节点的状态：learned 已掌握、active 在研、ready 可立项、buy 可购买、queued 排队（只差这条泳道空出来）、
// event 等事件取得、locked 未放开。
export function nodeStates(index, st) {
    const era = eraOf(index, st);
    const mastered = masteredIds(st);
    const buyable = new Set(purchasable(index, st, era, mastered).map(item => item.ID));
    const states = new Map();
    for (const node of index.nodes) {
        const hold = holdOf(index, st, era, node, mastered);
        let status = 'locked';
        if (hold === 'mastered') status = 'learned';
        else if (hold === 'active') status = 'active';
        else if (!hold) status = 'ready';
        else if (buyable.has(node.id)) status = 'buy';
        else if (hold === 'busy') status = 'queued';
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
    const verb = node?.mode === 'build' ? '动工' : '立项';
    if (grown) {
        if (grown.阶段 !== '待研') return note(`「${name}」已经长成，不必再立项。`, 'reject');
    } else {
        if (mastered.has(id)) return note(`「${name}」已经掌握，不必再立项。`, 'reject');
        // 失传的先说话：它本来就不在废土的范围里，说范围会盖住真正的原因。
        if (era.kind === 'wasteland' && st.科研.$失传.includes(id)) {
            return note(`立项「${name}」未受理：这件已经失传，废土里造不出来，等复兴之后照旧世界的痕迹找。`, 'reject');
        }
        if (!inScope(index, st, era, node)) return note(`${verb}「${name}」未受理：不在${era.name}的科技范围里。`, 'reject');
        if (!BUILT_MODES.includes(node.mode) || node.conditions.length) {
            const how = node.mode === 'buy' ? '这一件花进化点买，不立项，申报购买或由玩家点「购买」' : '这一件靠事件取得，不走研究';
            return note(`${verb}「${name}」未受理：${how}。`, 'reject');
        }
        if (unmet(node, mastered).length) return note(`${verb}「${name}」未受理：前置还没满足。`, 'reject');
        if (!tierOpen(index, node, era, mastered)) return note(`${verb}「${name}」未受理：上一阶掌握的还不够，过不了阶位门。`, 'reject');
        if (!(node.cost > 0)) return note(`${verb}「${name}」未受理：这一件没有研究量。`, 'reject');
    }
    const lane = laneOf(index, st, id, era);
    if (busyLanes(index, st, era).has(lane)) {
        return note(`${verb}「${name}」未受理：${index.catalog.lanes?.[lane]?.name ?? '这条泳道'}已经有一项在研。`, 'reject');
    }
    // 失传的东西走回那个时代之后按四折找回（废土里那一关在上面拦过了）。遗存是还能用、造不出来的，重造就是逆向工程。
    const lost = !grown && st.科研.$失传.includes(id) && !mastered.has(id);
    const relic = !grown && st.科研.$遗存.includes(id);
    const cost = grown ? grown.花费 : Math.round(num(node.cost) * (lost ? LOST_DISCOUNT : 1));
    st.科研.在研[id] = {
        名称: name,
        类别: grown ? `新枝·${grown.类型}` : relic ? '逆向工程' : node.laneName,
        花费: cost,
        进度: 0,
        新立: true,
    };
    return note(`${verb}「${name}」。`, 'start');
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

// 这一回过去了 step 年：在研的项目与在建的造物照每年产出累进度；这一回刚立项的从下一回算起。
// 停滞的时代研究减速，造物照常。停滞多久数的也是年：连着几年抬不起头，时代才停住。
//
// 不足一点的零头记进 $零头（键是「研:节点ID」与「造:造物名」），下一回接着攒：
// 一次跳过半个月与一天一天走半个月，加起来要一样多；每一回各自取整会把小步全抹掉。
function advance(index, st, era, step) {
    const walk = walkOf(st, era);
    const gone = Math.max(0, num(step));
    // 废土里数的是另一笔账：推进力压到底还止不住，就不是停住，是坠到归零。
    const wasteland = era.kind === 'wasteland';
    const before = num(walk.停滞多久);
    if (wasteland ? num(st.文明.推进力) <= ZEROING_PRESSURE : num(st.文明.推进力) < pressureGate(era)) walk.停滞多久 = Math.round((before + gone) * 1e6) / 1e6;
    else walk.停滞多久 = 0;
    const crossed = before < STAGNATION_YEARS && num(walk.停滞多久) >= STAGNATION_YEARS;
    if (crossed && wasteland) {
        zeroing(st, era);
    } else if (crossed) {
        st.科研.上回.事件.push(`时代停住了${era.stagnation ? `：${era.stagnation}` : ''}。`);
    }
    const stalled = wasteland || num(walk.停滞多久) >= STAGNATION_YEARS;
    // 攒够一点给一点，剩下的留到下一回。
    const carry = (key, amount) => {
        const total = num(st.科研.$零头[key]) + amount;
        const whole = Math.floor(total + 1e-9);
        st.科研.$零头[key] = Math.round((total - whole) * 1e6) / 1e6;
        return whole;
    };
    for (const [id, project] of Object.entries(st.科研.在研)) {
        if (project.新立) continue;
        const meter = index.catalog.lanes?.[laneOf(index, st, id, era)]?.meter;
        project.进度 += carry(`研:${id}`, num(st.文明.资源[meter]) * gone * (stalled ? 0.5 : 1));
    }
    const build = buildMeter(era);
    for (const [name, made] of Object.entries(st.文明.造物)) {
        if (made.状态 === '在建') made.进度 += carry(`造:${name}`, num(st.文明.资源?.[build]) * gone);
    }
    // 零头跟着在研与在建走：做完的、停下的，不留。
    const live = new Set([
        ...Object.keys(st.科研.在研).map(id => `研:${id}`),
        ...Object.entries(st.文明.造物).filter(([, made]) => made.状态 === '在建').map(([name]) => `造:${name}`),
    ]);
    for (const key of Object.keys(st.科研.$零头)) if (!live.has(key)) delete st.科研.$零头[key];
    // 进化点跟着同一段时间走：废土里研究慢一半，演化不慢，只有真停住了才减半。
    evolve(st, era, gone, num(walk.停滞多久) >= STAGNATION_YEARS);
}

// 进化点：日子往前走就攒。底数是一段岁月，停住的时代减半；来由是叙事报上来的，报了几样加几样，重复的只算一次。
// 同一场戏没有时间过去就不攒——演化也要时间。这一回攒了多少写进上回的事件，叙事与玩家都看得见。
function evolve(st, era, gone, stalled) {
    if (!gone || !evolving(era)) return;
    const said = [...new Set(st.科研.申报.进化)];
    const fresh = said.filter(name => name in EVOLUTION.sources);
    const base = Math.round(num(EVOLUTION.base[era.act]) * (stalled ? 0.5 : 1));
    const gain = base + fresh.reduce((sum, name) => sum + num(EVOLUTION.sources[name]), 0);
    st.科研.进化点 += gain;
    st.科研.上回.事件.push(`攒下 ${gain} 点进化点${fresh.length ? `（${fresh.join('、')}）` : ''}，手上有 ${st.科研.进化点} 点。`);
    // 报了表里没有的来由：说一声四样是哪四样，下一回照着报。
    if (fresh.length !== said.length) st.科研.上回.事件.push(`进化点的来由只有${Object.keys(EVOLUTION.sources).join('、')}四样。`);
}

// 废土里止不住跌：这一局的坠深从废土改成归零，复兴的去处也跟着换（回到中世纪）。遗存照旧还在。
function zeroing(st, era) {
    const log = openDoom(st);
    if (!log || log.坠深 === '归零') return;
    log.坠深 = '归零';
    log.逆向工程 = st.科研.$遗存.length > 0;
    st.科研.上回.事件.push(`「${era.name}」里止不住地跌：记得旧世界的人也没了，这一局坠到了归零。`);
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
        st.科研.上回.完成.push(project.名称);
        note(project.类别 === '巨构' ? `巨构「${project.名称}」建成。` : `「${project.名称}」研究完成。`, 'done');
        // 树上的巨构建成之后，也记进文明造了什么。
        if (project.类别 === '巨构') {
            st.文明.造物[project.名称] = { 类别: 'megastructure', 解锁节点: id, 状态: '建成', 进度: project.花费, 花费: project.花费, 建成纪年: st.文明.纪年 };
        }
    }
    // 造物：进度到了就算建成，建成之后它的加成才开始算。
    for (const [name, made] of Object.entries(st.文明.造物)) {
        if (made.状态 !== '在建' || made.进度 < made.花费) continue;
        made.状态 = '建成';
        made.建成纪年 = st.文明.纪年;
        st.科研.上回.完成.push(name);
        note(`「${name}」建成。`, 'done');
    }
}

function obtain(index, st, ref, era, note) {
    const node = index.byId.get(ref) ?? index.byName.get(ref);
    if (!node) return note(`完成「${ref}」未受理：没有这个节点。`, 'reject');
    if (masteredIds(st).has(node.id)) return undefined;
    // 花进化点的部件也认「完成」这一个申报：那是买，照购买的路走，钱照扣。
    if (node.mode === 'buy') return purchase(index, st, ref, era, note, '完成');
    if (!(node.conditions.length || (node.mode !== 'research' && node.mode !== 'build'))) return note(`完成「${node.name}」未受理：走研究与动工的东西，进度到了才算完成。`, 'reject');
    if (!inScope(index, st, era, node)) return note(`完成「${node.name}」未受理：不在${era.name}的范围里。`, 'reject');
    if (unmet(node, masteredIds(st)).length) return note(`完成「${node.name}」未受理：前置还没满足。`, 'reject');
    st.科研.$已掌握.push(node.id);
    st.科研.上回.完成.push(node.name);
    st.科研.上回.事件.push(`取得「${node.name}」。`);
    applyPoints(st, node.effects);
    return note(`登记「${node.name}」。`, 'done');
}

// 买下一件部件：花进化点，即时长成，记进种族的已掌握——树上的部件与工坊里的部件一个买法，买下的都是这个种族的种子。
// 能买要四样都过：在这个时代的范围里、前置都满足了、是这个起源环境买得到的、手上的进化点够。已经买过的不再收钱。
// verb 是申报的名目：玩家点的是「购买」，叙事申报「完成」一件部件也当购买受理，回话时照他申报的名目说。
function purchase(index, st, ref, era, note, verb = '购买') {
    const node = index.byId.get(ref) ?? index.byName.get(ref);
    if (!node) return note(`${verb}「${ref}」未受理：没有这件东西。`, 'reject');
    if (masteredIds(st).has(node.id)) return undefined;
    if (node.mode !== 'buy') {
        const how = node.mode === 'research' || node.mode === 'build' ? '走研究与动工，进度到了才算完成' : '靠事件取得，申报完成';
        return note(`${verb}「${node.name}」未受理：这一件${how}，不花进化点。`, 'reject');
    }
    if (era.kind === 'wasteland' && st.科研.$失传.includes(node.id)) {
        return note(`${verb}「${node.name}」未受理：这件已经失传，废土里长不出来，等复兴之后照旧世界的痕迹找。`, 'reject');
    }
    if (!inScope(index, st, era, node)) return note(`${verb}「${node.name}」未受理：不在${era.name}的范围里。`, 'reject');
    const origin = originOf(index, st);
    if (node.field === 'ADAPT' && origin && node.id !== origin.adaptation) {
        const home = table(index, 'origins').find(item => item.adaptation === node.id)?.name ?? '别的起源环境';
        return note(`${verb}「${node.name}」未受理：这是${home}的环境特化，${origin.name}的种族买的是「${index.byId.get(origin.adaptation)?.name ?? '自己那一条'}」。`, 'reject');
    }
    if (unmet(node, masteredIds(st)).length) return note(`${verb}「${node.name}」未受理：前置还没满足。`, 'reject');
    if (!tierOpen(index, node, era, masteredIds(st))) return note(`${verb}「${node.name}」未受理：上一阶掌握的还不够，过不了阶位门。`, 'reject');
    const cost = priceOf(index, st, node);
    if (st.科研.进化点 < cost) return note(`购买「${node.name}」未受理：要 ${cost} 点进化点，手上只有 ${st.科研.进化点} 点。`, 'reject');
    st.科研.进化点 -= cost;
    st.种族.$已掌握.push(node.id);
    st.科研.上回.完成.push(node.name);
    st.科研.上回.事件.push(`长出了「${node.name}」，花掉 ${cost} 点进化点，手上还有 ${st.科研.进化点} 点。`);
    // 定种之后才长出来的攻击与社交，买下的那一刻就折进军力与稳定；生命萌芽里买下的，走出那一幕时一并折算（见 jump）。
    if (era.act !== 'germination') foldTraits(st, node.effects);
    return note(`买下「${node.name}」，花 ${cost} 点进化点。`, 'done');
}

// 攻击与社交折算成文明层：每点攻击折三点军力，每点社交折两点稳定。
function foldTraits(st, effects) {
    for (const [ability, [key, per]] of Object.entries(TRAIT_POINTS)) st.文明[key] = num(st.文明[key]) + num(plain(effects)[ability]) * per;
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
    // 工坊里挂上来的与新枝一样是一等节点：同类的新芽就能挂在它下面，不分时代。
    if (node.workshop) return type === node.category;
    if (node.seed && (seedEra || type === 'part')) return true;
    if (type === 'part') return node.part;
    return (type === 'tech' ? TECH_LANES : THOUGHT_LANES).includes(node.field);
}

// 下一颗芽的编号：比已有的都大一号。
function nextSproutKey(st) {
    const used = [...Object.keys(st.科研.新芽), ...Object.keys(st.科研.$新枝)].map(key => Number(key.slice(1))).filter(Number.isFinite);
    return used.length ? Math.max(...used) + 1 : 1;
}

// 校验一颗芽的结构；过得去的入册，返回不收的理由（空串表示收下了）。at 是它长出来的岁数——
// 这一回叙事跳了几年，芽是在那几年过完之后冒出来的。
function acceptSprout(index, st, raw, era, at) {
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
    if (!seedEra && !parent.grown && !parent.node.seed && !parent.node.workshop) return bad('文明时代的新芽要挂在种子或更早的新枝下面。');
    const effects = sproutEffects(index, type === 'part' ? 'part' : scopeOf(era), raw?.效果);
    if (!effects) return bad('效果要从效果词表里选一到两项，属于所在的阶段，幅度取词表给出的两档。');
    const keptInEra = Object.values(st.科研.$新枝).filter(item => item.时代 === era.id).length + Object.keys(st.科研.新芽).length;
    if (keptInEra >= num(index.limits.per_era, 12)) return bad(`这个时代在册的新枝已到上限（${num(index.limits.per_era, 12)} 件）。`);
    if (Object.keys(st.科研.$新枝).length + Object.keys(st.科研.新芽).length >= num(index.limits.per_game, 80)) return bad('这一局的新枝已到上限。');
    if (!str(raw?.说明).trim() || !str(raw?.缘起).trim()) return bad('说明与缘起都要写。');
    st.科研.新芽[`芽${nextSproutKey(st)}`] = {
        类型: TYPE_NAMES[type], 小类: type === 'thought' ? subtype : '', 名称: name, 父节点: parent.id,
        缘起: str(raw.缘起).trim(), 说明: str(raw.说明).trim(), 效果: effects, 提出岁: num(at, st.科研.$岁), 提出纪年: st.文明.纪年,
    };
    return '';
}

// mouth 是这一年还剩几份口粮：史前幕留芽要拿口粮换，别的幕里是 null，不记账。部件不走这一样：留下部件花的是进化点。
function keep(index, st, key, era, note, mouth) {
    const sprout = st.科研.新芽[key];
    if (!sprout) return note(`留芽「${key}」未受理：没有这颗芽。`, 'reject');
    const part = sprout.类型 === '部件';
    if (part) {
        if (st.科研.进化点 < num(EVOLUTION.sprout)) {
            return note(`留芽「${sprout.名称}」未受理：留下这件部件要 ${num(EVOLUTION.sprout)} 点进化点，手上只有 ${st.科研.进化点} 点。`, 'reject');
        }
    } else if (mouth) {
        if (mouth.left < SPROUT_FOOD) {
            return note(`留芽「${sprout.名称}」未受理：这一轮的口粮只剩 ${mouth.left} 点，留一颗要 ${SPROUT_FOOD} 点。`, 'reject');
        }
        mouth.left -= SPROUT_FOOD;
    }
    delete st.科研.新芽[key];
    const id = key.replace(/^芽/, '枝');
    st.科研.$新枝[id] = {
        ...sprout,
        留于纪年: st.文明.纪年, 时代: era.id, 种子: SEED_ACTS.includes(era.act), 花费: 0,
        阶段: part ? '长成' : '待研',
    };
    delete st.科研.$新枝[id].提出岁;
    delete st.科研.$新枝[id].提出纪年;
    if (part) {
        st.科研.进化点 -= num(EVOLUTION.sprout);
        if (era.act !== 'germination') foldTraits(st, sprout.效果);
        return note(`留下部件「${sprout.名称}」，花 ${num(EVOLUTION.sprout)} 点进化点，长在这个种族身上。`, 'done');
    }
    st.科研.$新枝[id].花费 = grownCost(index, sprout.类型, era);
    return note(`留下「${sprout.名称}」，排进研究。`, 'start');
}

function act(index, st, action, era, note, mouth) {
    const kind = str(action.操作);
    const key = str(action.芽);
    if (kind === '留芽') return keep(index, st, key, era, note, mouth);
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

// 六项能力是当前形态各部件能力之和：由买到的部件重算——树上买的、工坊里买的、长出来的部件新枝都算。
// 叙事写下的别的特性原样留着；重算多少次都一样。
function traitsOf(index, st, mastered) {
    const abilities = table(index, 'abilities');
    const traits = Object.fromEntries(abilities.map(ability => [ability, 0]));
    for (const id of mastered) {
        for (const [term, value] of Object.entries(st.科研.$新枝[id]?.效果 ?? index.byId.get(id)?.effects ?? {})) {
            if (term in traits) traits[term] += num(value);
        }
    }
    return { ...plain(st.种族.特性), ...traits };
}

// 由已掌握的东西推出来的几样：每年产出的修正与实际数值、可立项清单、亮着的出路、幕与时代的名称。
function derive(index, st, era) {
    // 单细胞是进化的起点，哪一朝开局都已经在了（见 trunkAt）。这也是一条定例，不只落在开局那一刻：
    // 早先的局里没有这一件的，走到这里补上，那一幕才走得动。
    for (const node of index.nodes) {
        if (node.field === 'TRUNK' && node.mode === 'buy' && !node.requires.length && !masteredIds(st).has(node.id)) st.种族.$已掌握.push(node.id);
    }
    const mastered = masteredIds(st);
    // 六项能力先重算：下面折算成文明层的长处时读的是它。
    st.种族.特性 = traitsOf(index, st, mastered);
    const bonus = {};
    // 百分比的词条并进修正；恰好抵成零的不列。
    const add = (term, value) => {
        if (!value) return;
        bonus[term] = (bonus[term] ?? 0) + value;
    };
    for (const id of mastered) {
        const effects = st.科研.$新枝[id]?.效果 ?? index.byId.get(id)?.effects;
        for (const [term, value] of Object.entries(effects ?? {})) {
            if (index.terms.get(term)?.kind === '百分比') add(term, num(value));
        }
    }
    if (era && !SEED_ACTS.includes(era.act)) {
        // 定种之后，种族的能力折算成文明层的长处；起始侧重的倾斜也一直在。
        const scope = scopeOf(era);
        for (const [ability, rate, terms] of TRAIT_TERMS) {
            if (terms[scope]) add(terms[scope], num(st.种族.特性?.[ability]) * rate);
        }
        const focus = FOCUS_EFFECTS[st.文明.起始侧重];
        for (const [term, value] of Object.entries(focus?.bonus ?? {})) add(FOCUS_TERMS[term]?.[scope] ?? term, value);
    }
    // 奇观与巨构编入这一局之后要建：编入那一刻定下工期与花费，建成之后它的加成才开始算（见 complete）。
    if (era) {
        for (const made of Object.values(st.文明.$设计)) {
            if (!BUILD_YEARS[made.类] || st.文明.造物[made.名]) continue;
            st.文明.造物[made.名] = { 类别: made.类, 解锁节点: '', 状态: '在建', 进度: 0, 花费: buildCost(st, era, made.类), 建成纪年: '' };
        }
    }
    // 编入这一局的奇观与巨构带的加成：词条属于所在的幕就照算；文明层的词条到了星海幕换成那边的叫法（与侧重、
    // 种族能力同一张换名表），换不了的照原名算；星海的词条在文明幕不起作用。
    if (era) {
        const scope = scopeOf(era);
        for (const made of Object.values(st.文明.$设计)) {
            // 奇观与巨构要建成才给加成；编入之后还在建，加成先不那么算。
            if (st.文明.造物[made.名] && st.文明.造物[made.名].状态 !== '建成') continue;
            for (const [term, value] of Object.entries(made.效 ?? {})) {
                if (!termLive(index, term, scope)) continue;
                add(index.terms.get(term).scope === scope ? term : FOCUS_TERMS[term]?.[scope] ?? term, num(value));
            }
        }
    }
    st.文明.修正 = bonus;
    // 文明倾向：同样由已掌握重算；进星海那一刻判一次形态，判过之后类型不再改。
    if (index.tendency?.axes?.length) {
        const score = tendencyOf(index, st);
        st.文明.倾向 = score;
        st.文明.形态 = formOf(index, st, era, score);
    }
    // 每年的产出：时代基线 × （1 + 词表说乘在这项上的那些加成）。基线里认得出的名字都收——泳道用到的产出，
    // 以及词表里有的那几样（能量、矿物、合金、凝聚力），后者没有泳道当货币，但奇观巨构的加成要打在它们身上。
    const scope = scopeOf(era);
    const meters = new Set(Object.values(index.catalog.lanes ?? {}).map(lane => lane.meter));
    const flows = Object.entries(era?.baseline ?? {}).filter(([name]) => meters.has(name) || index.terms.has(name));
    // 文明幕的食物按人头现算，不吃基线；史前幕另有口粮一档，写在基线里。
    if (era && scope !== 'stars' && !SEED_ACTS.includes(era.act) && !flows.some(([name]) => name === '食物')) {
        flows.push(['食物', Math.round(num(st.文明.人口) * FOOD_RATE)]);
    }
    st.文明.资源 = Object.fromEntries(flows.map(([name, base]) => [name, Math.round(num(base) * (1 + baseBonus(index, bonus, name, scope) / 100))]));
    if (era) {
        st.文明.幕 = index.acts.get(era.act)?.name ?? era.act;
        st.文明.时代 = era.name;
    }
    // 推进力与停滞：推进力由产出与读数算；停滞由连着几年的推进力定下来的。废土另算一档：那不是停住，是换了一种处境。
    if (era) {
        st.文明.推进力 = pressureOf(index, st, era);
        const walk = walkOf(st, era, str(st.文明.走过的路[era.id]?.从哪来) || (era.from ?? [])[0] || '');
        st.文明.状态 = era.kind === 'wasteland' ? '废土' : num(walk.停滞多久) >= STAGNATION_YEARS ? '停滞' : '前进';
    }
    // 奇观与巨构编入这一局之后要建：编入那一刻定下工期与花费，建成之后它的加成才开始算（见 complete）。
    st.科研.可立项 = researchable(index, st, era, mastered).map(node => ({ ID: node.id, 名称: node.name, 类别: node.laneName }));
    // 花进化点的部件另列一张，带着价钱：主干、血统线、环境特化，与工坊里的部件。
    st.科研.可购买 = purchasable(index, st, era, mastered);
    // 出路带上此刻的进度，推进力的门槛另记一笔：状态栏照着画，不必自己再算一遍。
    st.文明.出路 = exits(index, st, era, mastered).filter(exit => exit.lit)
        .map(exit => ({ 去向: exit.name, 类型: EXIT_NAMES[exit.kind] ?? exit.kind, 进度: exit.done, 门槛: exit.total }));
    st.科研.$门槛 = era ? pressureGate(era) : 0;
}

// 树上已经没有的工坊节点不算数：一支分支停用之后，它那些掌握了、在研的东西跟着走，不在修正与可立项里留着。
// 树上原有的编号不动——换了版本的卡打开旧局时，认不出的编号留着，等认得它的那一版回来。
function prune(index, st, note) {
    const known = id => index.byId.has(id) || id in st.科研.$新枝;
    let lost = 0;
    for (const key of ['$已掌握', '$遗存', '$失传']) {
        const kept = st.科研[key].filter(id => !id.startsWith(WORKSHOP_PREFIX) || known(id));
        lost += st.科研[key].length - kept.length;
        st.科研[key] = kept;
    }
    // 买下的工坊部件记在种族名下，分支停用了也跟着走。
    const keptParts = st.种族.$已掌握.filter(id => !id.startsWith(WORKSHOP_PREFIX) || known(id));
    lost += st.种族.$已掌握.length - keptParts.length;
    st.种族.$已掌握 = keptParts;
    for (const id of Object.keys(st.科研.在研)) {
        if (id.startsWith(WORKSHOP_PREFIX) && !known(id)) {
            delete st.科研.在研[id];
            lost++;
        }
    }
    if (lost) note(`有 ${lost} 件东西已经不在树上了（停用的工坊分支），从这一局里移除。`, 'info');
}

function clamp(st) {
    for (const [key, [low, high]] of Object.entries(BOUNDED)) st.文明[key] = Math.min(high, Math.max(low, num(st.文明[key], low)));
    for (const name of Object.keys(st.文明.时代倾向)) st.文明.时代倾向[name] = Math.max(0, num(st.文明.时代倾向[name]));
}

// 结算一次。round 为真表示这是一条叙事消息：按叙事写的年月日算出这一回过去多少年，在研的项目与在建的造物照此累进度；
// 否则只是玩家的操作或一次重读：只受理指令、操作与申报，不推进。
// 玩家的话里带着开局指令、而这一局还没开局时，先照指令落笔，再往下结算；opening 是落笔时写好的扮演者。
export function settle(index, input, pass = {}) {
    const st = normalize(input);
    // 调用处先办下的几笔（工坊的指令）排在最前面。
    const log = Array.isArray(pass.notes) ? [...pass.notes] : [];
    const note = (text, level) => {
        log.push({ level, text });
        return text;
    };
    const round = pass.round === true;
    let era = eraOf(index, st);
    let actor = null;
    const command = parseOpening(pass.directives ?? '');
    if (era) {
        if (command !== undefined) note('已经开过局，这一条开局指令不受理。', 'info');
    } else if (command === null) {
        note('开局指令读不出来：不是一份写得完整的 JSON。', 'reject');
    } else if (command) {
        const made = opening(index, input, command);
        if (made.errors.length) {
            for (const why of made.errors) note(`开局未受理：${why}`, 'reject');
        } else {
            Object.assign(st, made.state);
            era = eraOf(index, st);
            actor = made.actor;
            note(`开局：${era.name}，${made.facts.mode}。`, 'info');
        }
    }
    if (!era) {
        // 时代写着却认不得，是数据对不上；一笔写不出开局指令，是向导里还有没填对的地方。都记下来。
        // 除此之外就是还没开局：变量树是空白的种子，原样交回。
        if (st.科研.$时代 || st.文明.时代) {
            note(`读不出当前的时代（${st.科研.$时代 || st.文明.时代}），这一次没有结算科研。`, 'reject');
        }
        if (log.length) st.科研.$日志 = log.map(line => `[${LEVEL_NAMES[line.level]}] ${line.text}`);
        return { state: st, log, opening: null };
    }
    if (!st.科研.$令牌) st.科研.$令牌 = newToken();
    prune(index, st, note);
    derive(index, st, era);
    // 称号不在那三支里，另走一段：改得动的记进 questions，由调用处写回。
    const questions = settleTitles({ ...input, 扮演者: actor ?? input?.扮演者 }, pass, note);
    if (round) st.科研.上回 = { 完成: [], 事件: [] };

    for (const item of parseDirectives(pass.directives ?? '')) {
        if (item.kind === '立项') st.科研.申报.立项.push(item.ref);
        else if (item.kind === '购买') st.科研.申报.购买.push(item.ref);
        else if (item.kind === '跃迁') st.科研.$跃迁 = item.ref;
        else if (item.kind === '新生') st.科研.$新生 = item.ref;
        else if (item.kind === '称号') continue;
        else st.科研.$操作.push({ 操作: item.kind, 芽: item.ref });
    }
    const fresh = new Set();
    // 史前幕：一年的口粮就是留芽的本钱，一年的余粮吃完了就不再收。生命萌芽幕还没有口粮这一档，不记账。
    const mouth = SEED_ACTS.includes(era.act) && num(st.文明.资源?.食物) > 0 ? { left: num(st.文明.资源.食物) } : null;
    for (const action of st.科研.$操作) {
        const before = Object.keys(st.科研.$新枝).length;
        act(index, st, action, era, note, mouth);
        if (Object.keys(st.科研.$新枝).length > before) fresh.add(`枝${str(action.芽).slice(1)}`);
    }
    st.科研.$操作 = [];

    for (const ref of st.科研.申报.立项) start(index, st, ref, era, note);
    for (const ref of st.科研.申报.触发) boost(index, st, ref, note);
    // 这一回过去了多少年：叙事写的年月日与上一回读到的比。同一天就是零，跳过去几十年就照几十年算。
    // 落笔后的头一回还没有上一回可比（$上次 空着）：从开局那一天起算，至少一年——开场那一段总得往前走一走；
    // 一开笔就跨过整片地层的（生命萌芽动辄上亿年），照跨过的算。
    const step = round
        ? (st.文明.$上次 ? spanOf(st.文明.$上次, st.文明.年月日) : Math.max(BEAT, spanOf(OPENING_DAY, st.文明.年月日)))
        : 0;
    if (round) advance(index, st, era, step);
    complete(index, st, note);
    // 买部件排在攒点之后：这一回攒下的进化点，这一回就花得出去。
    for (const ref of st.科研.申报.完成) obtain(index, st, ref, era, note);
    for (const ref of st.科研.申报.购买) purchase(index, st, ref, era, note);
    // 末日、复兴、破局都在这一份申报里过一遍：坠落会把时代换掉，后面的账跟着换。
    doom(index, st, era, note);
    revive(index, st, era, note);
    rally(index, st, era, note);
    era = eraOf(index, st);
    // 跃迁：出路亮着，玩家说一声才走。叙事照抄一行不受理——$跃迁 只从玩家的指令里来。
    let generation = null;
    if (st.科研.$跃迁) {
        const before = st.科研.$时代;
        jump(index, st, era, note);
        if (st.科研.$时代 !== before) {
            era = eraOf(index, st);
            generation = nextGeneration(index, st, era, undefined, note);
            st.扮演者 = generation.actor;
            // 换代要问的话落进上回的事件里：下一段叙事照着写新的人。
            for (const line of generation.questions) st.科研.上回.事件.push(line);
        }
        st.科研.$跃迁 = '';
    }
    // 新生：换代之后玩家递来一份角色档案（创建器或一行指令），照它落笔。
    let reborn = null;
    if (st.科研.$新生) {
        const raw = parseValue(st.科研.$新生);
        if (isObject(raw) && str(raw.姓名 ?? raw.name)) {
            st.扮演者 = newPerson(st.扮演者, raw);
            reborn = st.扮演者;
            note(`新生：${st.扮演者.当前.姓名}。`, 'info');
        } else {
            note('新生未受理：那一行读不出一份角色档案。', 'reject');
        }
        st.科研.$新生 = '';
    }
    // 换代之后没人来填：不填就纯随机，下回结算随手造一个，与玩家自己填的走同一条路。
    if (!reborn && !generation && str(st.扮演者?.模式) && str(st.扮演者.模式) !== '文明意志' && !str(st.扮演者?.当前?.姓名)) {
        st.扮演者 = newPerson(st.扮演者, randomPerson(st, st.扮演者.模式));
        reborn = st.扮演者;
        note(`新生：这一代没有指名，随机落成${st.扮演者.当前.姓名}（${st.扮演者.当前.身份}）。`, 'info');
    }

    const born = Math.round((num(st.科研.$岁) + step) * 10) / 10;
    st.科研.申报.新芽.forEach((raw, position) => {
        if (position >= SPROUT_BATCH) return note(`新芽「${str(raw?.名称, '（未命名）')}」未入册：一次至多递交 ${SPROUT_BATCH} 颗。`, 'reject');
        const why = acceptSprout(index, st, raw, era, born);
        if (why) note(why, 'reject');
        else st.科研.上回.事件.push(`长出一颗芽：「${str(raw.名称)}」，等玩家留。`);
    });

    // 没人留的芽，过了期限就枯。岁数按这一回过完的日子算：新冒出来的芽从这一刻起算，不受这回跳的时间牵连。
    const life = num(index.limits.wither_years, 5);
    for (const [key, sprout] of Object.entries(st.科研.新芽)) {
        if (round && born - sprout.提出岁 >= life) {
            delete st.科研.新芽[key];
            st.科研.上回.事件.push(`「${sprout.名称}」没人留，枯了。`);
        }
    }

    schedule(index, st, era, note, fresh);
    clamp(st);
    derive(index, st, era);
    st.科研.申报 = { 立项: [], 完成: [], 触发: [], 新芽: [], 购买: [], 进化: [], 破局: '', 末日: '', 复兴: '' };
    for (const project of Object.values(st.科研.在研)) delete project.新立;
    // 时间往前拨了这么多年，记进岁数；叙事写了年月日的，另记下这一回读到的是哪一天。
    if (round) {
        st.科研.$岁 = Math.round((num(st.科研.$岁) + step) * 10) / 10;
        st.科研.$轮 += 1;
        st.科研.$停时 = step === 0 ? num(st.科研.$停时) + 1 : 0;
        st.文明.$上次 = st.文明.年月日 ? { ...st.文明.年月日 } : null;
        if (step >= 2) st.科研.上回.事件.push(`这一回过去了 ${spanText(step)}。`);
        if (st.科研.$停时 === STILL_DAYS) {
            if (Object.keys(st.科研.在研).length || Object.values(st.文明.造物).some(made => made.状态 === '在建')) {
                st.科研.上回.事件.push('日子一直没有往前走：研究还在，动工还在，进度却停着。该把年月日往前拨一拨了。');
            } else if (evolving(era) && st.科研.可购买.length) {
                st.科研.上回.事件.push('日子一直没有往前走：演化也要时间，进化点攒不起来。该把年月日往前拨一拨了。');
            }
        }
    }
    st.科研.$日志 = log.slice(-LOG_LINES).map(line => `[${LEVEL_NAMES[line.level]}] ${line.text}`);
    return { state: st, log, opening: actor, questions, generation: reborn ? { actor: reborn, questions: generation?.questions ?? [] } : generation };
}

// 称号：文明给玩家角色的称呼，空着就是凡人。两条来路都从这里过——叙事在变量更新里写（pass.titles：
// 称号、称号由来、拒斥的称号），玩家在话里用一行指令定（【科研台·称号】史官，或者写“无”）。
// 改得动的改，改不动的记下缘由。返回自我之问里与称号有关的四项；changed 说这一回有没有动过。
function settleTitles(input, pass, note) {
    const actor = plain(input?.扮演者);
    const raw = isObject(actor.自我之问) ? actor.自我之问 : {};
    const ask = {
        称号: TITLES.includes(raw.称号) ? raw.称号 : '',
        称号由来: str(raw.称号由来),
        拒斥的称号: strings(raw.拒斥的称号).filter(name => TITLES.includes(name)),
        历代称号: strings(raw.历代称号),
    };
    const before = JSON.stringify(ask);
    const mode = str(actor.模式);
    const era = str(input?.文明?.时代);
    const refuses = name => ask.拒斥的称号.includes(name);
    // 这种模式下没有称号这回事：记一笔，什么都不动。
    const untitled = () => {
        if (TITLED.includes(mode)) return false;
        note(`这种扮演模式（${mode || '还没有'}）没有称号：称号是轮回者与永生者的那条线。`, 'reject');
        return true;
    };
    // 戴上一顶新的：旧的那顶进历代称号。换了称号，旧的由来就不再说明新的这一顶，清掉——
    // 新的由来同一回里写在称号后面。返回摘下的那一顶。
    const wear = name => {
        const old = ask.称号;
        if (old === name) return old;
        if (old) ask.历代称号.push(era ? `${old}（${era}）` : old);
        ask.称号 = name;
        ask.称号由来 = '';
        return old;
    };

    const writes = isObject(pass.titles) ? pass.titles : {};
    // 叙事写来的要是文字本身；别的样子（数字、对象）不替它猜。
    const word = value => (typeof value === 'string' ? value.trim() : null);
    if (Object.keys(writes).length && !untitled()) {
        if ('历代称号' in writes) note('历代称号由脚本记，叙事不能写。', 'reject');
        if ('拒斥的称号' in writes) {
            // 叙事只能添：玩家拒斥过的称号，只有玩家自己能收回。
            if (!Array.isArray(writes.拒斥的称号)) note('拒斥的称号要写成数组。', 'reject');
            for (const name of strings(writes.拒斥的称号)) {
                if (!TITLES.includes(name)) note(`拒斥的称号里有认不得的「${name}」。`, 'reject');
                else if (!refuses(name)) ask.拒斥的称号.push(name);
            }
        }
        if ('称号' in writes) {
            const name = word(writes.称号);
            if (name === null) note('称号要写成文字：神谕、先知、影子、史官之一，或者空。', 'reject');
            else if (name && !TITLES.includes(name)) note(`「${name}」不是一个称号：神谕、先知、影子、史官之一，或者空。`, 'reject');
            else if (name && refuses(name)) note(`「${name}」被玩家拒斥过，不再给。`, 'reject');
            else if (name !== ask.称号) {
                const old = wear(name);
                note(name ? `称号：文明称你为「${name}」。` : `称号：「${old}」这顶称号没了。`, 'info');
            }
        }
        if ('称号由来' in writes) {
            const why = word(writes.称号由来);
            if (why === null) note('称号由来要写成文字。', 'reject');
            else if (why.length > 120) note('称号由来至多 120 个字。', 'reject');
            else if (!ask.称号 && why) note('没有称号，就没有称号由来。', 'reject');
            else ask.称号由来 = why;
        }
    }

    for (const item of parseDirectives(pass.directives ?? '')) {
        if (item.kind !== '称号' || untitled()) continue;
        const wanted = ['无', '凡人', '没有'].includes(item.ref) ? '' : item.ref;
        if (wanted && !TITLES.includes(wanted)) {
            note(`「${wanted}」不是一个称号：神谕、先知、影子、史官之一，或者写“无”。`, 'reject');
        } else if (!wanted && !ask.称号) {
            note('本来就没有称号。', 'info');
        } else {
            const old = wear(wanted);
            // 不要了的那顶记进拒斥的名单，以后不再给；要回来的那顶从名单里划掉。
            if (!wanted) ask.拒斥的称号.push(old);
            else ask.拒斥的称号 = ask.拒斥的称号.filter(name => name !== wanted);
            note(wanted ? `称号：玩家要「${wanted}」这个称号。` : `称号：玩家不要「${old}」这个称号，以后也不再给。`, 'info');
        }
    }
    ask.changed = JSON.stringify({ 称号: ask.称号, 称号由来: ask.称号由来, 拒斥的称号: ask.拒斥的称号, 历代称号: ask.历代称号 }) !== before;
    return ask;
}

// ---------- 开局 ----------

// 开局的初稿数值，联调时校准。
export const OPENING = {
    // 开局指令里带着的那份数据的版本。
    version: 1,
    // 部落及之后开局，捏种族用的进化点；起源环境便宜的两条线八折。
    points: 800,
    discount: 0.8,
    // 稳定与开放从这里起算，再按起始侧重与种族的特性加减。
    stability: 60,
    openness: 50,
};

// 开局指令：创建向导落笔时写进玩家第一句话里的一行，单独成行，数据是压成一行的 JSON。
const OPENING_LINE = /^【科研台·开局】(.*)$/m;

const MODES = ['轮回者', '永生者', '逐代新人', '血脉传人', '文明意志'];
// 称号跟着自我之问走：那是轮回者与永生者的主线。
const TITLED = ['轮回者', '永生者'];
// 文明能给玩家角色的称号。没有称号就是凡人：凡人不是一顶称号，是空着。
export const TITLES = ['神谕', '先知', '影子', '史官'];
const FOCUSES = ['尚武', '重商', '崇文', '求真', '虔信', '睦邻'];
const DIETS = ['草食', '肉食', '杂食'];
const SOCIALS = ['部落联盟', '城邦', '君主帝国', '封建', '神权', '共和', '财阀', '动员国家'];
const LEADS = ['军事', '经济', '外交', '文化', '科技', '信仰'];
// 外貌槽在变量树（种族.样貌）里的名字。
const SLOT_NAMES = { ear: '耳', eye: '眼', horn: '角', tail: '尾', wing: '翼', hand: '手', skin: '肤纹', build: '体格', palette: '色域', voice: '声香' };
// 哲学挂在哪一件部件下面：挑中的部件里最打眼的那一条线。
const VISIBLE_LINES = ['ear', 'tail', 'horn', 'wing', 'eye', 'skin', 'web', 'claw', 'leg', 'voice', 'metab', 'mind'];
// 开局基线里不算掌握的几种身份：机遇靠事件取得，回归项目是歧路里的研究，废土的种子要在废土里研究。
const UNREACHED = new Set(['opportunity', 'return', 'wasteland_seed']);
// 各时代开局的人口、疆域与军力。人口以人计（写的时候过万写万、过亿写亿），疆域以处计（星海的一处是一个星系），
// 军力是满百的刻度。歧路同它分岔自的时代，飞升同星际；生命萌芽两幕还没有这几样。
const OPENING_SCALE = {
    tribal: { 人口: 300, 疆域: 1, 军力: 8 },
    settled: { 人口: 4_000, 疆域: 1, 军力: 10 },
    classical: { 人口: 150_000, 疆域: 6, 军力: 20 },
    medieval: { 人口: 600_000, 疆域: 12, 军力: 30 },
    renaissance: { 人口: 3_000_000, 疆域: 20, 军力: 35 },
    industrial: { 人口: 30_000_000, 疆域: 30, 军力: 45 },
    modern: { 人口: 400_000_000, 疆域: 40, 军力: 55 },
    atomic: { 人口: 1_200_000_000, 疆域: 50, 军力: 65 },
    information: { 人口: 3_000_000_000, 疆域: 60, 军力: 70 },
    future: { 人口: 8_000_000_000, 疆域: 70, 军力: 75 },
    launch: { 人口: 20_000_000_000, 疆域: 1, 军力: 80 },
    interstellar: { 人口: 100_000_000_000, 疆域: 3, 军力: 80 },
};
// 废土开局：人口、疆域与军力是崩溃前的几折，稳定与开放见底。
const WASTELAND_SCALE = { 人口: 0.2, 疆域: 0.3, 军力: 0.5, 稳定: 30, 开放: 30 };
// 起始侧重：军力、稳定、开放的一次性加减；时代倾向先给 lead 三分的底子；bonus 落在修正上。
const FOCUS_EFFECTS = {
    尚武: { 军力: 10, lead: '军事', bonus: { 生产力: 10 } },
    重商: { 开放: 10, lead: '经济', bonus: { 经济指数: 10 } },
    崇文: { lead: '文化', bonus: { 文化: 10 } },
    求真: { lead: '科技', bonus: { 科研: 10 } },
    虔信: { 稳定: 10, lead: '信仰', bonus: { 信仰: 10 } },
    睦邻: { 开放: 10, 稳定: 5, lead: '外交', bonus: {} },
};
// 修正上的词条按所在的幕换名：星海那边的产出与凝聚另有叫法，换不过来的（人口增长、谍报）就不给。
const FOCUS_TERMS = {
    科研: { civil: '科研', stars: '研究' }, 生产力: { civil: '生产力', stars: '矿物' }, 经济指数: { civil: '经济指数', stars: '能量' },
    文化: { civil: '文化', stars: '凝聚力' }, 信仰: { civil: '信仰', stars: '凝聚力' },
};
// 定种之后，种族的能力折算成文明层的长处：每一点折多少，按所在的幕取词条。
// 攻击与社交不在这里：开局时一次性折进军力与稳定（TRAIT_POINTS）。
const TRAIT_TERMS = [
    ['感知', 5, { civil: '科研', stars: '研究' }],
    ['速度', 5, { civil: '生产力', stars: '矿物' }],
    ['生命', 5, { civil: '人口增长' }],
    ['潜行', 1, { civil: '谍报' }],
];
const TRAIT_POINTS = { 攻击: ['军力', 3], 社交: ['稳定', 2] };

const table = (index, name) => index.catalog.tables?.[name] ?? [];

// 主流线上的来路：从原生质一路到这个时代，每一步只走主流的前一个时代。
function mainline(index, era) {
    const line = [];
    for (let current = era; current && !line.includes(current);) {
        line.unshift(current);
        current = (current.from ?? []).map(id => index.eras.get(id)).find(item => item?.kind === 'main');
    }
    return line;
}

// 从一堆节点里摘掉几件，连同非它们不可的后代。返回剩下的 ID。
function withoutBranch(index, ids, roots) {
    const kept = new Set(ids);
    const dropped = new Set();
    for (const id of roots) {
        if (kept.delete(id)) dropped.add(id);
    }
    let again = true;
    while (again) {
        again = false;
        for (const id of [...kept]) {
            const cut = (index.byId.get(id)?.requires ?? []).some(group => group.length && group.every(member => dropped.has(member)));
            if (cut) {
                dropped.add(id);
                kept.delete(id);
                again = true;
            }
        }
    }
    return kept;
}

// 一个文明走到某个时代的尽头时手上的节点：写下来的、此前各时代的，加上这个时代自己的。
// 亚人进化路线上的部件不在这里：那是这个种族自己的种子，开局时主干另算、血统线由玩家挑。
// 歧路停在分岔处：分岔条件里排除的那几件、连同靠它们才有的东西，不算。
function reachOf(index, era) {
    const line = mainline(index, era).map(item => item.id);
    if (!line.includes(era.id)) line.push(era.id);
    const nodes = index.nodes.filter(node => line.includes(node.era) && !UNREACHED.has(node.role) && !node.part && !node.workshop);
    const fork = index.eras.get((era.from ?? [])[0])?.exits?.find(exit => exit.to === era.id);
    return withoutBranch(index, nodes.map(node => node.id), fork?.when?.not ?? []);
}

// 废土崩溃自的那个时代：来路里最靠后的一个。
function crashEra(index, era) {
    return (era.from ?? []).map(id => index.eras.get(id)).filter(Boolean).sort((first, second) => num(second.order) - num(first.order))[0];
}

// 在某个时代落笔时的开局基线。
//   kept     照常掌握的
//   relics   遗存：还能用，造不出来（只有废土开局才有）
//   lost     失传（只有废土开局才有）
//   line     走过的时代，从原生质到落笔的这个
// 主流线是此前各个时代的节点；废土按崩溃自的时代给，再照这个废土的规定把崩溃自的那个时代分成三份。
function openingBase(index, era) {
    const crash = era.kind === 'wasteland' ? crashEra(index, era) : null;
    const reached = reachOf(index, crash ?? era);
    const own = new Set(index.nodes.filter(node => node.era === (crash ?? era).id && !UNREACHED.has(node.role) && !node.workshop).map(node => node.id));
    const relics = new Set((era.relics ?? []).filter(id => reached.has(id)));
    const lost = new Set([...own].filter(id => !relics.has(id)));
    const kept = crash ? new Set([...reached].filter(id => !own.has(id) && !relics.has(id))) : withoutBranch(index, [...reached], [...own]);
    const line = mainline(index, crash ?? era).map(item => item.id);
    if (crash && !line.includes(crash.id)) line.push(crash.id);
    if (crash) line.push(era.id);
    return { kept, relics: crash ? relics : new Set(), lost: crash ? lost : new Set(), line };
}

// 开局时进化的主干掌握了哪几节：单细胞是起点，从哪个时代开局都是已经在了的；觉醒开局到前五节，再往后是全部十节。
function trunkAt(index, era) {
    const trunk = index.nodes.filter(node => node.field === 'TRUNK' && (era.act !== 'germination' || (node.tier ?? 0) <= (era.id === 'awakening' ? 5 : 1)));
    return new Set(trunk.map(node => node.id));
}

// 每条血统线的三阶：节点 ID → 血统线的代号。
function bloodlineOf(index) {
    return new Map(table(index, 'bloodlines').flatMap(line => strings(line.tiers).map(id => [id, line.id])));
}

// 各时代开局的人口、疆域与军力。
function scaleOf(index, era) {
    let target = era;
    if (target.kind === 'wasteland') target = crashEra(index, target);
    if (target?.kind === 'punk') target = index.eras.get((target.from ?? [])[0]);
    return { ...(OPENING_SCALE[target?.id] ?? (era.act === 'germination' ? {} : OPENING_SCALE.interstellar)) };
}

// 样式名写成选项、或要玩家补一句话的时候，取它的本名：兽耳（狐耳、猫耳……任选）是兽耳，胎纹的部位与形状是胎纹。
function styleBase(name) {
    return str(name).replace(/（.*?）/, '').split(/[、，,]/)[0].replace(/任选$/, '').replace(/的(?:描述|部位与形状|位置)$/, '');
}

// 定种：各外貌槽填成什么。挑中的部件决定每个槽有哪些样式可选；玩家在向导里挑定的原样记下，
// 没挑的取进化得最远的那一种的本名，一样也没进化出的取默认。
function looksOf(index, origin, mastered, chosen) {
    const looks = {};
    for (const slot of table(index, 'slots')) {
        const key = SLOT_NAMES[slot.id];
        if (!key) continue;
        const picked = str(chosen?.[key]).trim();
        if (picked) {
            looks[key] = picked;
            continue;
        }
        const styles = (slot.styles ?? []).filter(style => mastered.has(style.requires) && !(style.environments?.length && !style.environments.includes(origin.id)));
        // 色域跟着起源环境走；其余没进化出样式的槽取默认。
        const value = styles.length ? styleBase(styles.at(-1).name) : slot.id === 'palette' ? str(origin.tone) : str(slot.default);
        if (value && value !== '—') looks[key] = value;
    }
    return looks;
}

// 色域写成一句话：毛色、发色、瞳色、肤色各取起源环境的几个主色。
function paletteText(index, origin) {
    const palette = plain(index.catalog.tables?.palette?.[origin.id]);
    return [['fur', '毛色'], ['hair', '发色'], ['eye', '瞳色'], ['skin', '肤色']]
        .filter(([field]) => strings(palette[field]).length)
        .map(([field, label]) => `${label}：${strings(palette[field]).join('、')}`)
        .join('；');
}

// 过往履历里的一颗种子：哲学、造物或习俗。写得不齐的记一笔，什么都没写返回 null。
function historySeed(index, raw, type, subtype, label, taken, bad) {
    if (!isObject(raw) || !Object.values(raw).some(value => value !== undefined && value !== '')) return null;
    const name = str(raw.name).trim();
    const text = str(raw.text).trim();
    if (!name || name.length > 24) bad(`${label}要起个名字，至多 24 个字。`);
    else if (taken.has(name)) bad(`${label}「${name}」和树上已有的东西重名。`);
    else taken.add(name);
    if (!text || text.length > 120) bad(`${label}要写一句话，至多 120 个字。`);
    const note = str(raw.note).trim();
    if (note.length > 60) bad(`${label}的来历至多 60 个字。`);
    const effects = {};
    const term = index.terms.get(str(raw.effect).trim());
    if (term) {
        if (term.scope !== 'civil') bad(`${label}的效果要从文明层的词条里选。`);
        else effects[term.name] = num((term.sizes ?? [])[0]);
    } else if (str(raw.effect).trim()) {
        bad(`「${str(raw.effect).trim()}」不在效果词表里。`);
    }
    return {
        key: '',
        record: {
            类型: type, 小类: subtype, 名称: name, 父节点: '', 缘起: note || '部落时代的往事',
            说明: text, 效果: effects, 留于纪年: '开局之前', 时代: 'tribal', 种子: true, 阶段: '长成', 花费: 0,
        },
    };
}

// 扮演者那一支按模式填。四种个体模式各用自己那一支，其余留空。
// 称号在开局时空着：它由叙事与玩家在故事里给（settleTitles），不在创建向导里选。
const GENERATION_NAMES = '零一二三四五六七八九';
function cn(n) {
    n = Math.round(Math.abs(num(n, 1)));
    if (n < 10) return n > 0 ? GENERATION_NAMES.charAt(n) : '零';
    if (n < 20) return '十' + (n % 10 ? GENERATION_NAMES.charAt(n % 10) : '');
    if (n < 100) return GENERATION_NAMES.charAt(Math.floor(n / 10)) + '十' + (n % 10 ? GENERATION_NAMES.charAt(n % 10) : '');
    return String(n);
}
function actorOf(source, mode, person, statement, lineage) {
    const actor = isObject(source) ? clone(source) : {};
    actor.模式 = mode;
    actor.当前 = {};
    actor.轮回 ??= {};
    actor.永生 ??= {};
    actor.血脉 ??= {};
    actor.历代 ??= {};
    actor.自我之问 = { ...plain(actor.自我之问), 称号: '', 称号由来: '', 拒斥的称号: [], 历代称号: [] };
    if (mode === '文明意志') return actor;
    // 伤病是这一身上带着的东西：开局是新伤没有，轻重与明细两栏都由叙事往后写。
    actor.当前 = {
        姓名: person.姓名, 称谓: person.称谓, 身份: person.身份, 性别: person.性别,
        年龄: person.年龄, 特长: person.特长,
        伤病: { 轻重: '无', 明细: [] }, 状态: '在世',
    };
    if (mode === '轮回者') {
        actor.轮回.世代 = 1;
        actor.自我之问.自我陈述 = statement;
    } else if (mode === '永生者') {
        actor.永生 = { ...plain(actor.永生), 本名: person.姓名, 现用名: person.姓名, 隐退次数: 0 };
        actor.自我之问.自我陈述 = statement;
    } else if (mode === '血脉传人') {
        actor.血脉 = { ...plain(actor.血脉), 姓氏: lineage.family, 家训: lineage.motto, 世代: 1 };
    }
    return actor;
}

// 落笔：把创建向导的一份数据算成这一局的开局状态。只算不落——结算开局指令时走的是这一段，
// 向导在落笔之前预览、挑错走的也是它。
//
// choices 是开局指令里带着的那一份：
//   era      开局的时代（时代表里的代号）
//   mode     扮演模式
//   social   社会形态，可省；省了取时代的底色，歧路只能是它自己的底色
//   race     起源环境 origin、食性 diet、名字 name、描述 desc、种族模板 template、挑中的部件 parts、
//            定种时挑定的样貌 look、过往履历 philosophy / craft / custom
//   civ      文明名 name、家园名 home、起始侧重 focus、过往的几件事 record（部落及之后才有）
//   actor    角色档案，与轮回者、永生者的自我陈述 statement，血脉传人的姓氏与家训 lineage。
//            开局数据里带着的位格（stance）不认：称号不在开局定。
// 校验不过的毛病一条条记在 errors 里，fields 是每一条对应的那一栏（向导据此指回要改的那一页），变量树不动。
export function opening(index, input, choices) {
    const st = normalize(input);
    const source = isObject(choices) ? choices : {};
    const errors = [];
    const fields = [];
    const bad = (field, why) => {
        fields.push(field);
        errors.push(why);
    };
    const era = index.eras.get(str(source.era));
    if (!era) bad('era', '没有选开局的时代，或者这个时代不在时代树上。');
    else if (era.kind === 'ascension') bad('era', '飞升是这一局的终点，不能从那里开局。');
    // 开过局的变量树上不再落笔：时代认得、或者只是写着却认不得，都不落。
    if (eraOf(index, st) || st.科研.$时代 || st.文明.时代) bad('', '这一局已经开过局，不能再落一次。');
    if (!era || errors.length) return { errors, fields, state: st, actor: undefined, facts: undefined };

    const later = era.act !== 'germination';
    const race = plain(source.race);
    const civ = plain(source.civ);
    const actor = plain(source.actor);
    const mode = str(source.mode);
    if (!MODES.includes(mode)) bad('mode', '扮演模式是五种里的一种。');

    // 种族
    const origin = table(index, 'origins').find(item => item.id === str(race.origin));
    if (!origin) bad('race.origin', '要选一个起源环境。');
    const diet = str(race.diet);
    if (!DIETS.includes(diet)) bad('race.diet', '食性是草食、肉食、杂食之一。');
    const name = str(race.name).trim();
    const desc = str(race.desc).trim();
    if (name.length > 24) bad('race.name', '种族的名字至多 24 个字。');
    if (desc.length > 400) bad('race.desc', '种族的描述至多 400 字。');
    // 模板长在它自己的起源环境里：套了模板又换了环境，就对不上。
    const template = table(index, 'templates').find(item => item.id === str(race.template));
    if (str(race.template) && !template) bad('race.template', '没有这个种族模板。');
    if (template && origin && template.environment !== origin.id) {
        const home = table(index, 'origins').find(item => item.id === template.environment)?.name ?? '别的起源环境';
        bad('race.template', `种族模板「${template.name}」长在${home}，与选的起源环境对不上。`);
    }

    const trunk = trunkAt(index, era);
    const picks = new Set(strings(race.parts));
    const lines = bloodlineOf(index);
    const have = new Set([...trunk, ...picks]);
    let points = 0;
    for (const id of picks) {
        const node = index.byId.get(id);
        if (!node?.part || node.field === 'TRUNK') {
            bad('race.parts', `「${node?.name ?? id}」不是亚人进化路线上挑得走的部件。`);
            continue;
        }
        if (node.field === 'ADAPT' && node.id !== origin?.adaptation) bad('race.parts', `「${node.name}」不是${origin?.name ?? '这个起源环境'}的环境特化。`);
        const missing = node.requires.find(group => !group.some(member => have.has(member)));
        if (missing) bad('race.parts', `「${node.name}」要先把「${index.byId.get(missing[0])?.name ?? missing[0]}」演化出来。`);
        if (origin?.cheap?.includes(lines.get(id))) points += Math.round(num(node.cost) * num(OPENING.discount));
        else points += num(node.cost);
    }
    if (!later && picks.size) bad('race.parts', '原生质与觉醒开局，样子是一路演化出来的，开局不挑部件。');
    if (points > num(OPENING.points)) bad('race.parts', `挑部件花了 ${points} 点进化点，开局只有 ${num(OPENING.points)} 点。`);

    const chosen = plain(race.look);
    const looks = {};
    for (const [key, value] of Object.entries(chosen)) {
        if (!Object.values(SLOT_NAMES).includes(key) || !str(value).trim() || str(value).trim().length > 60) bad('race.look', `样貌的「${key}」写得不对：槽位是十个里的一个，内容是 1 到 60 个字。`);
        else looks[key] = str(value).trim();
    }
    if (!later && Object.keys(chosen).length) bad('race.look', '原生质与觉醒开局，样貌由演化决定，开局不定种。');

    // 过往履历：部落及之后都写一句哲学；定居及之后，头一样造物也要有——进了文明时代，科技类的新芽要有处可挂。
    const taken = new Set(index.byName.keys());
    const seeds = [];
    let philosophy = null;
    if (later) {
        philosophy = historySeed(index, race.philosophy, '思想', '哲学发展', '哲学', taken, text => bad('race.philosophy', text));
        if (!philosophy) bad('race.philosophy', '要写一句哲学：给它起个名字，写下这句话。');
        const craft = historySeed(index, race.craft, '科技', '', '头一样造物', taken, text => bad('race.craft', text));
        if (!craft && era.id !== 'tribal') bad('race.craft', '要写下头一样造物：给它起个名字，写一句话。');
        const custom = historySeed(index, race.custom, '思想', '节庆', '那条习俗', taken, text => bad('race.custom', text));
        for (const seed of [philosophy, craft, custom]) if (seed) seeds.push(seed);
    }

    // 文明设定
    const civName = str(civ.name).trim();
    const home = str(civ.home).trim();
    const focusName = str(civ.focus);
    const record = strings(civ.record).map(item => item.trim()).filter(Boolean);
    if (civName.length > 24 || home.length > 24) bad('civ.name', '文明名与家园名各至多 24 个字。');
    if (later && !FOCUSES.includes(focusName)) bad('civ.focus', '起始侧重是六种里的一种。');
    if (record.length > 3 || record.some(item => item.length > 60)) bad('civ.record', '过往的几件事至多三条，每条至多 60 个字。');
    const social = !later ? '' : era.kind === 'punk' ? str(era.social) : str(source.social) || str(era.social);
    if (later && !SOCIALS.includes(social)) bad('social', '社会形态要是部落联盟、城邦、君主帝国、封建、神权、共和、财阀、动员国家之一。');

    // 角色
    const person = { 姓名: '', 称谓: '', 身份: '', 性别: '', 年龄: '', 特长: '' };
    for (const [key, field] of Object.entries({ 姓名: 'name', 称谓: 'title', 身份: 'identity', 性别: 'sex', 年龄: 'age', 特长: 'skill' })) {
        person[key] = str(actor[field]).trim();
        if (person[key].length > 40) bad('actor.profile', `角色档案的「${key}」至多 40 个字。`);
    }
    const statement = str(actor.statement).trim();
    const lineage = { family: str(actor.lineage?.family).trim(), motto: str(actor.lineage?.motto).trim() };
    if (statement.length > 120) bad('actor.statement', '自我陈述至多 120 个字。');
    if (lineage.family.length > 24 || lineage.motto.length > 60) bad('actor.lineage', '姓氏至多 24 个字，家训至多 60 个字。');
    if (mode === '轮回者' && (!person.姓名 || !statement || !person.身份)) bad('actor', '轮回者要有名字、第一句自我陈述，和第一世的出身。');
    if (mode === '永生者' && (!person.姓名 || !statement)) bad('actor', '永生者要有名字和第一句自我陈述。');
    if (mode === '逐代新人' && !person.姓名) bad('actor', '首位角色要有名字。');
    if (mode === '血脉传人' && (!person.姓名 || !lineage.family || !lineage.motto)) bad('actor', '血脉传人要有姓氏、家训，和首代传人的名字。');

    if (errors.length) return { errors, fields, state: st, actor: undefined, facts: undefined };

    // 落笔
    const base = openingBase(index, era);
    st.科研.$已掌握 = [...base.kept];
    st.科研.$遗存 = [...base.relics];
    st.科研.$失传 = [...base.lost];
    st.科研.$时代 = era.id;
    st.科研.$来路 = base.line;
    st.种族.$已掌握 = [...have];
    st.种族.名称 = name;
    st.种族.食性 = diet;
    st.种族.起源环境 = origin.name;
    st.种族.描述 = desc;
    st.种族.模板 = template?.name ?? '';
    st.种族.样貌 = later ? looksOf(index, origin, have, looks) : {};
    const traits = {};
    for (const ability of table(index, 'abilities')) traits[ability] = 0;
    for (const id of picks) {
        for (const [term, value] of Object.entries(index.byId.get(id)?.effects ?? {})) {
            if (term in traits) traits[term] += num(value);
        }
    }
    st.种族.特性 = traits;

    // 过往履历长成的种子：造物挂在攀握的手下面；哲学挂在这个种族最打眼的一件部件下面，一件也没挑的挂在大脑化下面；
    // 习俗挂在大脑化下面。
    seeds.forEach((seed, position) => {
        seed.key = `枝${position + 1}`;
        seed.record.父节点 = seed.record.类型 === '科技' ? 'bio_hands'
            : seed.record.小类 === '节庆' ? 'bio_brain' : philosophyParent(index, lines, picks, VISIBLE_LINES) || 'bio_brain';
        st.科研.$新枝[seed.key] = seed.record;
    });
    st.种族.种子 = [...picks, ...seeds.map(seed => seed.key)];

    const focus = later ? FOCUS_EFFECTS[focusName] ?? {} : {};
    for (const [key, value] of Object.entries(scaleOf(index, era))) st.文明[key] = value;
    st.文明.稳定 = num(OPENING.stability);
    st.文明.开放 = num(OPENING.openness);
    if (era.kind === 'wasteland') {
        for (const [key, factor] of Object.entries(WASTELAND_SCALE)) {
            st.文明[key] = key in BOUNDED_DEFAULT ? factor : Math.max(1, Math.round(num(st.文明[key]) * factor));
        }
    }
    for (const [key, value] of Object.entries(focus)) {
        if (key in BOUNDED) st.文明[key] = num(st.文明[key]) + value;
    }
    for (const [ability, [key, per]] of Object.entries(TRAIT_POINTS)) st.文明[key] = num(st.文明[key]) + num(traits[ability]) * per;
    for (const seed of seeds) applyPoints(st, seed.record.效果);
    st.文明.哲学 = philosophy?.record.说明 ?? '';
    st.文明.社会形态 = social;
    st.文明.名称 = later ? civName : '';
    st.文明.家园 = later ? home : '';
    st.文明.起始侧重 = later ? focusName : '';
    st.文明.史记 = later ? record : [];
    st.文明.纪年 = '';
    // 开局的第一天：元年元月元日。此后由叙事把日子往前拨，科研与建造都照它算。
    // 上一回的日子先空着：落笔后的头一回从这一天起算，至少一年（见 settle）。
    st.文明.年月日 = { ...OPENING_DAY };
    st.文明.$上次 = null;
    st.文明.时代倾向 = Object.fromEntries(LEADS.map(lead => [lead, lead === focus.lead ? 3 : 0]));
    st.科研.$令牌 = newToken();
    // 手上的进化点：开局没花完的带进这一局。原生质与觉醒开局没有部件可挑，从零攒起。
    st.科研.进化点 = later ? Math.max(0, num(OPENING.points) - points) : 0;
    derive(index, st, era);
    clamp(st);

    // 给向导在落笔之前预览用的概要。
    const facts = {
        era: era.id, eraName: era.name, act: index.acts.get(era.act)?.name ?? era.act, kind: era.kind, mode, social,
        origin: origin.name, template: template?.name ?? '', focus: later ? focusName : '', lead: focus.lead ?? '',
        points, pointsMax: num(OPENING.points), pointsLeft: st.科研.进化点,
        abilities: { ...traits }, looks: { ...st.种族.样貌 }, palette: paletteText(index, origin),
        kept: base.kept.size, relics: base.relics.size, lost: base.lost.size,
        line: base.line.map(id => index.eras.get(id)?.name ?? id),
        seeds: seeds.map(seed => seed.record.名称),
        numbers: { 人口: st.文明.人口, 疆域: st.文明.疆域, 稳定: st.文明.稳定, 开放: st.文明.开放, 军力: st.文明.军力 },
        resources: { ...st.文明.资源 }, bonus: { ...st.文明.修正 },
        research: { count: st.科研.可立项.length, sample: st.科研.可立项.slice(0, 8).map(item => item.名称) },
    };
    // 扮演者那一支落进这一份状态里：结算与换代都从 st 读它；卡内脚本另有整支写回的一条。
    st.扮演者 = actorOf(input.扮演者, mode, person, statement, lineage);
    return { errors, fields, state: st, actor: st.扮演者, facts };
}

// 哲学挂在哪一件部件下面：挑中的部件里，最打眼的那条线的头一阶。
function philosophyParent(index, lines, picks, visible) {
    for (const line of visible) {
        const id = [...picks].find(item => lines.get(item) === line);
        if (id) return id;
    }
    return '';
}

// 玩家的话里的开局指令：没有返回 undefined；有而读不出来返回 null；读得出来返回那一份数据。
export function parseOpening(text) {
    const found = str(text).match(OPENING_LINE)?.[1];
    if (found === undefined) return undefined;
    try {
        const parsed = JSON.parse(found.trim());
        return isObject(parsed) ? parsed : null;
    } catch (error) {
        return null;
    }
}

export const openDirective = choices => `【科研台·开局】${JSON.stringify(choices)}`;

// 给创建向导画的表：时代树上各个时代的开局基线概要，和捏种族要用的那几张。
// 向导不认节点与时代的代号，表里到处带着名字；侧重与能力的折算也在这里，和落笔用的是同一份。
export function openingData(index) {
    const eraName = id => index.eras.get(id)?.name ?? id;
    const nodeName = id => index.byId.get(id)?.name ?? id;
    const part = node => ({ id: node.id, name: node.name, cost: num(node.cost), effects: { ...plain(node.effects) }, requires: node.requires.map(group => [...group]) });
    return {
        version: OPENING.version,
        points: num(OPENING.points),
        discount: num(OPENING.discount),
        modes: MODES, focuses: FOCUSES, diets: DIETS, socials: SOCIALS,
        // 称号不在开局选；向导的角色页只把它列出来告诉玩家有这回事。
        titles: [...TITLES],
        focusDetails: FOCUSES.map(name => {
            const { lead, bonus, ...points } = FOCUS_EFFECTS[name];
            return { name, lead, points: { ...points }, bonus: { ...bonus } };
        }),
        traitTerms: TRAIT_TERMS.map(([ability, rate, terms]) => ({ ability, rate, terms: { ...terms } })),
        traitPoints: Object.fromEntries(Object.entries(TRAIT_POINTS).map(([ability, [key, per]]) => [ability, { key, per }])),
        starTerms: Object.fromEntries(Object.entries(FOCUS_TERMS).map(([term, terms]) => [term, terms.stars ?? ''])),
        abilities: table(index, 'abilities').map(item => str(item)),
        acts: (index.catalog.acts ?? []).map(act => ({ ...plain(act) })),
        // 能开局的时代：飞升是这一局的终点，不在其中。
        eras: [...index.eras.values()].filter(era => era.kind !== 'ascension').map(era => {
            const base = openingBase(index, era);
            return {
                id: era.id, name: era.name, act: era.act, kind: era.kind, order: era.order, social: str(era.social),
                from: strings(era.from).map(id => ({ id, name: eraName(id) })),
                milestones: strings(era.milestones).map(id => ({ id, name: nodeName(id) })),
                exits: (era.exits ?? []).map(exit => ({ to: exit.to, name: eraName(exit.to), kind: exit.kind })),
                baseline: { ...plain(era.baseline) },
                kept: base.kept.size, relics: base.relics.size, lost: base.lost.size,
                relicNames: strings(era.relics).map(nodeName),
                line: base.line.map(eraName),
            };
        }),
        origins: table(index, 'origins').map(item => ({ ...item })),
        templates: table(index, 'templates').map(item => ({ ...item })),
        trunk: index.nodes.filter(node => node.field === 'TRUNK').map(node => ({ id: node.id, name: node.name, tier: node.tier })),
        bloodlines: table(index, 'bloodlines').map(line => ({
            id: line.id, name: line.name, slot: str(line.slot), attach: str(line.attach),
            tiers: strings(line.tiers).map((id, position) => ({ ...part(index.byId.get(id)), tier: position + 1 })),
        })),
        adaptations: index.nodes.filter(node => node.field === 'ADAPT').map(part),
        slots: table(index, 'slots').map(slot => ({
            id: slot.id, name: SLOT_NAMES[slot.id] ?? str(slot.name), default: str(slot.default), note: str(slot.note),
            from: strings(slot.filled_by),
            styles: (slot.styles ?? []).map(style => {
                const name = str(style.name);
                // base 是样式的本名（向导与落笔都拿它当选项名），describe 为真时要玩家补一句描述。
                // id 是样式的编号，素材包的图层按它命名；options 是写着“任选”的那几种各自的编号。
                return {
                    id: str(style.id), name, base: styleBase(name), describe: /的(?:描述|部位与形状|位置)$/.test(name),
                    requires: str(style.requires), environments: strings(style.environments),
                    options: list(style.options).map(option => ({ id: str(option?.id), name: str(option?.name) })),
                };
            }),
        })),
        // 槽外的附加特征（蹼指、鳃裂、彩羽）：买到就画，不占槽；on 是它挂在身上的哪个部位。
        extras: table(index, 'extras').map(extra => ({ id: str(extra.id), name: str(extra.name), on: str(extra.on), requires: str(extra.requires) })),
        palette: clone(index.catalog.tables?.palette ?? {}),
        exitKinds: { ...EXIT_NAMES },
        effects: [...index.terms.values()].filter(term => term.scope === 'civil').map(term => ({
            name: term.name, kind: str(term.kind), small: num((term.sizes ?? [])[0]), desc: str(term.desc),
        })),
    };
}

// ---------- 写回 ----------

// 引擎维护的路径：结算后与原值不同的，整项写回。
export const OWNED = [
    ['文明', '幕'], ['文明', '时代'], ['文明', '哲学'], ['文明', '修正'], ['文明', '资源'], ['文明', '出路'], ['文明', '造物'],
    // 结算算出来、这一局要接着用的几样：推进力与状态、文明倾向与形态、叙事时间的上一回。
    ['文明', '推进力'], ['文明', '状态'], ['文明', '倾向'], ['文明', '形态'], ['文明', '$上次'],
    // 跃迁与坠落记的账：走过的路（每个时代停了多久）、末日志（每一次坠落与复兴）、行为卡、换过的社会形态、史记里添的那一笔。
    ['文明', '社会形态'], ['文明', '史记'], ['文明', '行为卡'], ['文明', '走过的路'], ['文明', '末日志'],
    ['科研', '在研'], ['科研', '上回'], ['科研', '可立项'], ['科研', '可购买'], ['科研', '进化点'], ['科研', '申报'], ['科研', '新芽'],
    ['科研', '$新枝'], ['科研', '$已掌握'], ['科研', '$遗存'], ['科研', '$失传'], ['科研', '$轮'], ['科研', '$岁'], ['科研', '$停时'], ['科研', '$时代'],
    ['科研', '$门槛'], ['科研', '$跃迁'], ['科研', '$新生'], ['科研', '$来路'], ['科研', '$零头'], ['科研', '$令牌'], ['科研', '$操作'], ['科研', '$日志'],
    // 买到的部件记在种族名下；六项能力与定种时的样貌也由引擎算。样貌里叙事与设计器写的几格照样带着走。
    ['种族', '$已掌握'], ['种族', '特性'], ['种族', '样貌'],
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
