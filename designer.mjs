// 进化科研台 · 设计器
//
// 种族、建筑、奇观、节日、巨构五件设计器共用的底座（舰船设计器沿用它自己的那一套，见 ship-model.mjs 与 ship-designer.mjs）。
// 各件的重点不一样：种族是生物特征，建筑是风格，节日是时日来历习俗，奇观与巨构是整体描述与对文明的加成。
// 这里是数据、自建的部件库、设计库、编入这一局的核对与这一局的模块；界面在 designers.mjs 里，写进知识书的条目在 design-lore.mjs 里。
//
//   数据   data/designers.json（设计器定义）与 data/ship-index.json，与卡内目录是同一次生成的（catalogBuild 对得上才用）
//   部件   自己写的文字部件存在插件的设置里（readComponents／keep），做设计时每个点位上都选得到
//   设计库 做出来的设计、从工坊收进来的设计存在插件的设置里（readDesigns／keep），跟着酒馆的账号走
//   编入   核对（与服务端同一套规矩）→ 门槛（这一局已掌握的节点）与件数 → 记进这一局的模块（会话的元数据）→
//         开了局的另把 文明.$设计 经 MVU 写进最新一楼的快照；往后每回结算，卡内脚本把模块并进主干（与创意工坊同一种做法）
//   样貌   种族的设计不改 文明.$设计，改的是 种族.样貌 里它写到的那几格，由模块里的 look 每回并进去

import * as Engine from './engine.mjs';
import { checkDesign, effectsOf, linesOf, lookOf, needsOf, unmetOf } from './design.mjs';

const NAME = '进化科研台';
const KEY = 'jinhuaTechTree';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// 设计与组件的编号：12 位小写字母数字，与工坊发的一个样子。
export const ID_PATTERN = /^[a-z0-9]{12}$/;

// 一件设计编不进这一局的缘由：message 是给玩家看的一句话，problems 是逐条的毛病。
export class Refused extends Error {
    constructor(message, problems = []) {
        super(message);
        this.name = 'Refused';
        this.problems = problems;
    }
}

// ---------- 数据 ----------

// 读设计器定义与舰装索引，对上目录的版本。data 是 catalog.mjs 的 loadCatalog 读出来的那一份。
export async function loadDesigners(data) {
    const read = async name => {
        const response = await fetch(new URL('./data/' + name, import.meta.url));
        if (!response.ok) throw new Error(`数据文件载入失败（${name}，HTTP ${response.status}）。`);
        return await response.json();
    };
    const [designers, ships] = await Promise.all([read('designers.json'), read('ship-index.json')]);
    if (designers.catalogBuild !== data.build) throw new Error('插件里的设计器定义与目录不是同一次生成的，请重新运行构建脚本。');
    return {
        context: { contract: data.contract, designers, ships },
        // 底板图：每个设计器一张，与舰船底板在同一个目录里。
        blueprint: image => new URL('./assets/blueprints/' + encodeURIComponent(image) + '.webp', import.meta.url).href,
    };
}

export const designerOf = (context, id) => context?.designers?.designers?.find(item => item.id === id) ?? null;

// ---------- 自建的部件库与设计库 ----------

// 插件的设置是跟着整个酒馆一起存盘的，不放太多：各至多 120 件、合计 240 万字。
const LIBRARY = { most: 120, size: 2400000 };
const width = pkg => JSON.stringify(pkg).length;

function readList(settings, field) {
    const saved = isObject(settings?.[KEY]) && Array.isArray(settings[KEY][field]) ? settings[KEY][field] : [];
    const out = [];
    for (const item of saved) {
        if (out.length === LIBRARY.most) break;
        if (!isObject(item) || !ID_PATTERN.test(String(item.id)) || !isObject(item.pkg)) continue;
        if (out.some(have => have.id === item.id)) continue;
        // 从工坊收进来的记着那边的编号与地址，往后从这一件再传就是给它传新版本。
        const remote = isObject(item.remote) && ID_PATTERN.test(String(item.remote.id)) && typeof item.remote.server === 'string' && item.remote.server
            ? { id: String(item.remote.id), server: item.remote.server.slice(0, 200) }
            : null;
        out.push({ id: item.id, pkg: item.pkg, saved: Number.isFinite(item.saved) ? item.saved : 0, remote });
    }
    return out;
}

function writeList(settings, field, list) {
    if (!isObject(settings[KEY])) settings[KEY] = {};
    settings[KEY][field] = list.map(({ id, saved, pkg, remote }) => ({ id, saved, pkg, ...(remote ? { remote } : {}) }));
}

export const readComponents = settings => readList(settings, 'components');
export const readDesigns = settings => readList(settings, 'designs');
export const writeComponents = (settings, list) => writeList(settings, 'components', list);
export const writeDesigns = (settings, list) => writeList(settings, 'designs', list);

export const newId = (random = globalThis.crypto?.getRandomValues?.bind(globalThis.crypto)) => {
    const bytes = new Uint8Array(6);
    if (random) random(bytes);
    else for (let at = 0; at < 6; at++) bytes[at] = Math.floor(Math.random() * 256);
    return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
};

// 存一件进清单：编号相同的那一件换成这一份，新存的排在最前。存不下（件数或字数到了上限）抛出缘由。
export function keep(list, id, pkg, { remote = null, most = LIBRARY.most } = {}, now = Date.now()) {
    const rest = list.filter(have => have.id !== id);
    const item = { id, saved: now, pkg: structuredClone(pkg), remote };
    if (rest.reduce((sum, have) => sum + width(have.pkg), 0) + width(item.pkg) > LIBRARY.size) throw new Error(`设计库存满了（合计至多 ${LIBRARY.size / 10000} 万字）：删掉几件不用的再存。`);
    if (!list.some(have => have.id === id) && rest.length >= most) throw new Error(`这里至多存 ${most} 件：删掉几件不用的再存。`);
    return [item, ...rest];
}

export const drop = (list, id) => list.filter(have => have.id !== id);

// 传到工坊之后记下工坊那边的编号与地址。
export const linkRemote = (list, id, remote) => list.map(item => (item.id === id ? { ...item, remote } : item));

// ---------- 编入这一局 ----------

// 这一刻变量树里并进来的设计：从一份快照里读出来，规范成规定的样子。
export const compiledOf = statData => Engine.designsOf(statData?.文明?.$设计);

// 这一局已掌握的节点（与长成的新枝），门槛核对用。
export function masteredOf(statData) {
    const tree = Engine.normalize(statData);
    const ids = new Set([...tree.科研.$已掌握, ...tree.种族.$已掌握]);
    for (const [id, grown] of Object.entries(tree.科研.$新枝)) if (grown.阶段 === '长成') ids.add(id);
    return ids;
}

// 一件核对过的设计写进变量树的那一份：类、名、加成（词条 → 百分比）与写进叙事的那一段
// （第一行是整体描述，第二行是各处的样子与写下的几栏，以分号相隔）。
// 种族的设计不进这里（它改的是样貌），舰船也不走这里。
export function recordOf(checked) {
    const designer = checked.designer;
    if (!designer || designer.id === 'species' || designer.id === 'ship') return null;
    const effects = Object.fromEntries(effectsOf(checked).map(item => [item.term, item.value]));
    const lines = linesOf(checked).map(row => `${row.name}：${row.value}`).join('；');
    const text = [checked.meta.description, lines].filter(Boolean).join('\n');
    return { 类: designer.id, 名: checked.meta.name, ...(Object.keys(effects).length ? { 效: effects } : {}), ...(text ? { 文: text } : {}) };
}

// 编入一件设计之前的核对：格式与规矩（与服务端同一套），再是门槛与这一局同类还装不装得下。
// current 是这一局已经编入的那一份，mastered 是已掌握的节点，origin 是这一局的起源环境，scope 是这一局的加成算在哪一档词条上。
// 通不过的抛出缘由；通过的返回核对过的那一份与几句提醒。
export function admit(pkg, { context, current = {}, mastered = new Set(), origin = '', scope = '' }) {
    const checked = checkDesign(pkg, context);
    if (checked.problems.length) throw new Refused(`这件设计不合格：${checked.problems[0]}`, checked.problems);
    const designer = checked.designer;
    if (designer.id === 'ship') throw new Refused('舰船设计不在这里编入：到舰船设计器里点「服役」。');
    const warnings = [];
    // 种族的设计不设门槛之外的关卡：样貌里用到的部件没掌握，叙事照写不出那个样子，所以与别的一样要核对。
    const unmet = unmetOf(needsOf(checked, context), mastered, origin);
    if (unmet.length) throw new Refused(`「${checked.meta.name}」还编不进这一局：${unmet.join('；')}。`, unmet);
    if (designer.id !== 'species') {
        const cap = designer.effects?.cap;
        if (cap && Object.values(current).filter(made => made.类 === designer.id).length >= cap) {
            throw new Refused(`这一局的${designer.name}已到上限（${cap} 件）：要换一件，新开一局。`);
        }
        // 星海的词条在文明幕不起作用：提醒一句，不拦。
        if (designer.effects && scope) {
            const idle = effectsOf(checked).filter(item => !Engine.termLive({ terms: termTable(context) }, item.term, scope)).map(item => item.term);
            if (idle.length) warnings.push(`「${idle.join('、')}」要到星海幕才起作用，这一局现在是文明幕。`);
        }
    }
    return { checked, warnings };
}

// 契约里的词条表，排成规则引擎索引的那一种（name → 词条）：核对词条算不算得上用。
function termTable(context) {
    return new Map((context?.contract?.terms ?? []).map(term => [term.name, term]));
}

// 启用与兜底都走这里。设计是个独立的模块（与创意工坊同一种做法）：这一局编入的几件记在会话的元数据里。
//   还没开局   编入只动模块。这一局还没有写得住的快照，编入的设计落笔那一回由卡内脚本并进这一局；取下来也随你。
//   开了局     编入：先记进模块，再把并进主干的那一份经 MVU 写进最新一楼的快照，时代盘与知识书当下就对得上；
//              往后每回结算卡内脚本照样把模块并进来。只能再编入，取不下——奇观也许已经在叙事里立起来了，中途撤走故事接不上。
// chat 是模块记在会话里的几样（读写会话的元数据在 index.js）：
//   stored()        { designs: 这一局编入的几件（编号 → 变量树里的那一份）, look: 种族设计定下的样貌 }
//   keep(id, record) 把一件编入这一局；keepLook(look, id) 记下样貌，与它出自设计库里的哪一件（id 空是不出自哪一件）；存不下就抛出
//   drop(id)        开局前把一件取下来
export function createDesigner({ link, context, current, sync, chat = {} }) {
    const same = (one, two) => JSON.stringify(one) === JSON.stringify(two);
    const stored = () => chat.stored?.() ?? {};
    const designs = () => Engine.designsOf(stored().designs);
    const look = () => (isObject(stored().look) ? stored().look : {});
    // 这一局开没开局：快照上写着时代就是开了。
    const opened = () => {
        const statData = link.read?.()?.data.stat_data;
        return Boolean(String(statData?.科研?.$时代 ?? '') || String(statData?.文明?.时代 ?? ''));
    };
    // 并进主干之后的那一份：变量树里已经有的，加上模块里装着的（同一件以模块为准）。
    const merged = () => Engine.designsOf({ ...current(), ...designs() });
    // 一份样貌里，最新一楼的快照上还没有或者不一样的那几格（删楼、换 swipe 之后样貌也跟着回到早先的样子）。
    const gapOf = face => {
        const have = link.read?.()?.data.stat_data?.种族?.样貌 ?? {};
        return Object.fromEntries(Object.entries(face).filter(([key, value]) => !same(have?.[key], value)));
    };
    // 上一回没写进去的那一份：兜底的那一道（merge）遇上同一份不再反复试，等模块或快照变了再说。
    let missed = '';
    const mark = (list, face) => JSON.stringify([list, face]);
    // 这一份与这几格样貌是不是已经在最新一楼的快照上。
    const settled = (list, face) => {
        const statData = link.read?.()?.data.stat_data;
        return same(list, current()) && Object.entries(face).every(([key, value]) => same(statData?.种族?.样貌?.[key], value));
    };

    // 把清单与样貌经 MVU 写进最新一楼的快照，再把知识书里的条目对齐。返回没写进去的缘由，写进去了是空串。
    async function commit(list, face = {}) {
        missed = mark(list, face);
        try {
            const ops = [];
            if (!same(list, current())) ops.push({ op: 'add', path: '/文明/$设计', value: list });
            for (const [key, value] of Object.entries(face)) ops.push({ op: 'add', path: '/种族/样貌/' + encodeURIComponent(key), value });
            if (ops.length) await link.write(ops);
        } catch (error) {
            console.warn(NAME, error);
            return error.message;
        }
        await sync?.();
        const why = settled(list, face) ? '' : '卡内脚本没有受理';
        if (!why) missed = '';
        return why;
    }

    return {
        // 编入一件：pkg 是核对过的设计包，id 是它在设计库里的编号，mastered／origin／scope 见 admit。
        adopt: async (pkg, { id, mastered, origin, scope }) => {
            if (!ID_PATTERN.test(String(id))) throw new Refused('这件设计在设计库里没有编号：先把它存进设计库。');
            const live = opened();
            const before = live ? merged() : designs();
            const { checked, warnings } = admit(pkg, { context, current: before, mastered, origin, scope });
            if (checked.designer.id === 'species') {
                const face = { ...look(), ...lookOf(checked) };
                await chat.keepLook?.(face, id);
                const gap = live ? gapOf(face) : {};
                if (Object.keys(gap).length) {
                    const why = await commit(current(), gap);
                    if (why) warnings.push(`这一局的变量这一回没有写进去（${why}）：样貌已经记在这一局里，下一回结算时并进来。`);
                }
                return { look: face, warnings };
            }
            const record = recordOf(checked);
            await chat.keep?.(id, record);
            if (live && !same(merged(), current())) {
                const why = await commit(merged());
                if (why) warnings.push(`这一局的变量这一回没有写进去（${why}）：这一件已经编进这一局了，下一回结算时并进来。`);
            }
            return { record, warnings };
        },
        // 开局前把一件取下来；开局前把种族的样貌收回（清空模块里的 look）。
        remove: async id => {
            if (opened()) throw new Refused('开了局只能再编入，编进去的取不下：要换，新开一局。');
            await chat.drop?.(id);
            return designs();
        },
        unlook: async () => {
            if (opened()) throw new Refused('开了局的样貌收不回：要换，新开一局。');
            await chat.keepLook?.({}, '');
            return {};
        },
        // 兜一道（index.js 的 alignModule 每回重读快照之前调）：这一局编入着、模块里装着而最新一楼的快照里没有的，补着并进去；
        // 样貌回到早先的样子的那几格也照模块写回去。
        async merge(retry = false) {
            if (!opened()) return false;
            const wanted = merged();
            const face = gapOf(look());
            if ((!retry && missed === mark(wanted, face)) || settled(wanted, face)) return false;
            return !(await commit(wanted, face));
        },
    };
}
