// 进化科研台 · 分支编辑器的模型
//
// 插件里自己写一支分支（界面在 shop.mjs）。这里只算不画，不碰界面与网络；规矩与校验在 branch.mjs（与服务端是同一份源码）。
//
//   草稿   blankDraft()／draftOf()   表单里写着的那一份：文字都还是文字，效果与前置是排好的数组
//   出件   packageOf()               草稿写成分支包：交给核对、启用、上传与下载的都是这一份
//   起头   seedNode()                从树上的一个节点长出来的头一个节点：类型、时代、泳道、前置、花费都替它想好
//   选项   erasFor()／lanesFor()／termsFor()／parentsFor()   能挂哪些时代、一类节点在某时代放哪、能选哪些词条、树上哪些节点能当前置
//   毛病   locate()                  一条毛病对应表单里的哪一栏
//
// 草稿的样子：
//   build   制作时对照的目录版本
//   meta    { name, summary, author, description }
//   lore    [{ keys, text }]          自带的条目；触发的词用顿号分开写着
//   nodes   [{ id, name, aliases, type, subtype, era, lane, cost, requires, effects, summary, entry, unlock }]
//     requires  [[编号, …], …]        组间全要、组内任选；编号是树上的，也是这支分支里的
//     effects   [{ term, size }, …]   词条一到两项，幅度 小 或 大
//     unlock    [{ name, aliases, text }]   解锁出来的东西
//   serial  下一个新节点用到几号

import { BRANCH_FORMAT, BRANCH_SCHEMA, LIMITS, LANE_RULES, TYPE_NAMES, checkBranch, scopeOf, typeOf } from './branch.mjs';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => String(value ?? '').trim();
const split = value => text(value).split(/[、，,;；\s]+/).filter(Boolean);
// 全空着的行不进分支包：刚点出来还没写的，不算毛病；毛病里的序号也就不必换算。
const live = items => items.filter(item => ['keys', 'text', 'name', 'aliases'].some(key => text(item[key])));
const groups = value => (Array.isArray(value) ? value : []).map(group => (Array.isArray(group) ? group : []).map(text).filter(Boolean)).filter(group => group.length);

export function blankDraft(build = '', { author = '' } = {}) {
    return { build, meta: { name: '', summary: '', author, description: '' }, lore: [], nodes: [], serial: 1 };
}

export function blankNode(id) {
    return {
        id, name: '', aliases: '', type: 'tech', subtype: '', era: '', lane: '', cost: '', requires: [],
        effects: [{ term: '', size: '小' }, { term: '', size: '小' }], summary: '', entry: '', unlock: [],
    };
}

// 下一个新节点的编号：n1、n2……，不与已有的撞。
export function nextId(draft) {
    const used = new Set(draft.nodes.map(node => node.id));
    let n = Math.max(1, Number(draft.serial) || 1);
    while (used.has('n' + n)) n++;
    draft.serial = n + 1;
    return 'n' + n;
}

// 一支分支包读成草稿：接着改一支存下的，或者从文件读进来的。
export function draftOf(pkg, contract) {
    const draft = blankDraft(String(contract?.build ?? ''));
    const meta = isObject(pkg?.meta) ? pkg.meta : {};
    const terms = contract?.terms ?? [];
    draft.meta = { name: text(meta.name), summary: text(meta.summary), author: text(meta.author), description: text(meta.description) };
    draft.lore = (Array.isArray(pkg?.lore) ? pkg.lore : []).filter(isObject)
        .map(item => ({ keys: (Array.isArray(item.keys) ? item.keys : []).join('、'), text: text(item.text) }));
    draft.nodes = (Array.isArray(pkg?.nodes) ? pkg.nodes : []).filter(isObject).map(node => {
        // 幅度：草稿里写的是 小 或 大；核对过的分支包里是数值，对上词条的大档就是「大」，否则是「小」。
        const sizes = name => terms.find(term => term.name === name)?.sizes ?? [];
        const effects = Object.entries(isObject(node.effects) ? node.effects : {}).map(([term, value]) => ({
            term, size: value === '小' || value === '大' ? value : Number(value) === sizes(term)[1] ? '大' : '小',
        }));
        return {
            ...blankNode(text(node.id)),
            name: text(node.name),
            aliases: (Array.isArray(node.aliases) ? node.aliases : []).join('、'),
            type: TYPE_NAMES[node.type] ? node.type : 'tech',
            subtype: text(node.subtype), era: text(node.era), lane: text(node.lane),
            cost: Number(node.cost) > 0 ? String(node.cost) : '',
            requires: groups(node.requires),
            effects: [0, 1].map(at => ({ term: '', size: '小', ...effects[at] })),
            summary: text(node.summary), entry: text(node.entry),
            unlock: (Array.isArray(node.unlock) ? node.unlock : []).filter(isObject).map(thing => ({
                name: text(thing.name), aliases: (Array.isArray(thing.aliases) ? thing.aliases : []).join('、'), text: text(thing.text),
            })),
        };
    });
    draft.serial = draft.nodes.length + 1;
    return draft;
}

// 草稿写成分支包。
export function packageOf(draft) {
    const some = (value, key) => (value ? { [key]: value } : {});
    return {
        format: BRANCH_FORMAT, schema: BRANCH_SCHEMA,
        meta: {
            name: text(draft.meta.name), summary: text(draft.meta.summary), author: text(draft.meta.author),
            ...some(text(draft.meta.description), 'description'), contract: draft.build,
        },
        lore: live(draft.lore).map(item => ({ keys: split(item.keys), text: text(item.text) })),
        nodes: draft.nodes.map(node => {
            const unlock = live(node.unlock);
            return {
                id: text(node.id), name: text(node.name), type: node.type,
                ...(node.type === 'thought' ? { subtype: text(node.subtype) } : {}),
                era: node.era, lane: node.lane, cost: Number(node.cost),
                requires: groups(node.requires),
                effects: Object.fromEntries((node.effects ?? []).filter(effect => effect.term).map(effect => [effect.term, effect.size])),
                summary: text(node.summary),
                ...(text(node.aliases) ? { aliases: split(node.aliases) } : {}),
                ...(text(node.entry) ? { entry: text(node.entry) } : {}),
                ...(unlock.length ? {
                    unlock: unlock.map(thing => ({ name: text(thing.name), ...(text(thing.aliases) ? { aliases: split(thing.aliases) } : {}), text: text(thing.text) })),
                } : {}),
            };
        }),
    };
}

// 这一类节点核对下来是什么样子：毛病清单与这支分支的类型。
export function check(draft, contract) {
    const checked = checkBranch(packageOf(draft), contract);
    return { problems: checked.problems, kind: checked.kind, whole: checked.nodes.length > 0 && !checked.problems.length };
}

// ---------- 选项 ----------

// 能挂东西的时代：飞升是这一局的终点，不算。
export const erasFor = contract => (contract?.eras ?? []).filter(era => era.kind !== 'ascension');

// 一类节点在这个时代能放在哪些泳道上（照 branch.mjs 的规矩）。
export function lanesFor(type, era) {
    const scope = era?.scope ?? [];
    if (type === 'part') return scope.filter(code => LANE_RULES.part.lanes.includes(code) && (LANE_RULES.part.acts.includes(era.act) || code === 'SPECIES'));
    if (type === 'tech') return scope.filter(code => LANE_RULES.tech.lanes.includes(code));
    if (type === 'thought') return scope.filter(code => LANE_RULES.thought.lanes.includes(code));
    return [];
}

// 这个节点能选的词条：部件取六项能力，其余看所在的幕。
export const termsFor = (type, era, contract) => (contract?.terms ?? []).filter(term => term.scope === (type === 'part' ? 'part' : scopeOf(era)));

// 树上原有的节点里能当这一类的前置的：部件要血统线、主干或环境特化上的；科技要研究类的；思想要市政或社会学的。
export function parentsFor(type, contract) {
    const rule = LANE_RULES[type];
    if (!rule) return [];
    const fit = type === 'part' ? id => contract.evolution.includes(id) : (id, lane) => rule.lanes.includes(lane);
    return Object.entries(contract?.nodes ?? {}).filter(([id, [, lane]]) => fit(id, lane)).map(([id, [name, lane]]) => ({ id, name, lane }));
}

// 花费先替它想一个：部件三十点进化点；其余是那条泳道在这个时代每年基准产出的一倍半，与新枝同一个规矩。
export function suggestCost(node, contract) {
    if (node.type === 'part') return 30;
    const era = contract?.eras?.find(item => item.id === node.era);
    const meter = contract?.lanes?.[node.lane]?.meter || '科研产出';
    const base = Number(era?.baseline?.[meter]);
    return Math.max(1, Math.min(LIMITS.cost, Math.round((Number.isFinite(base) && base > 0 ? base : 250) * 1.5)));
}

// ---------- 起头 ----------

// 从树上的一个节点长出来的头一个节点。node 是索引里的一个节点；era 是盘上眼下的时代，放得下这一类就放在它里面，
// 不然放在那个节点自己的时代。类型、泳道、前置、花费都替它想好，写的人只要起名字、挑词条。
export function seedNode(draft, node, era, contract) {
    const made = blankNode(nextId(draft));
    if (!node?.id) return made;
    made.type = typeOf(node);
    const eras = erasFor(contract);
    const pick = [era, node.era].map(id => eras.find(item => item.id === id)).find(item => item && lanesFor(made.type, item).length);
    if (pick) {
        made.era = pick.id;
        const lanes = lanesFor(made.type, pick);
        made.lane = lanes.includes(node.field) ? node.field : lanes[0];
    }
    if (parentsFor(made.type, contract).some(item => item.id === node.id)) made.requires = [[node.id]];
    made.cost = String(suggestCost(made, contract));
    return made;
}

// ---------- 毛病 ----------

// 一条毛病里的话对应节点上的哪一栏。
const FIELDS = [
    ['编号', 'id'], ['研究量', 'cost'], ['范围里', 'lane'], ['泳道', 'lane'], ['三幕', 'era'], ['不是这棵树上的时代', 'era'], ['时代', 'era'],
    ['小类', 'subtype'], ['类型', 'type'], ['词表', 'effect'], ['词条', 'effect'], ['幅度', 'effect'], ['前置', 'require'], ['解锁', 'unlock'],
    ['释义', 'summary'], ['别名', 'aliases'], ['档案正文', 'entry'], ['名字', 'name'],
];
const fieldOf = words => FIELDS.find(([word]) => words.includes(word))?.[1] ?? 'name';

// 一条毛病对应表单里的哪一栏。返回 { area, index, field, thing }：area 是 meta（这一支分支）、lore（自带的条目）或 node（节点）；
// index 是草稿里第几个（找不到是 -1）；thing 是解锁出来的第几样；field 是栏目的名字（name、era、cost、effect、require、unlock、text……）。
export function locate(problem, draft) {
    const nodeAt = name => draft.nodes.findIndex(node => node.name.trim() === name);
    // 毛病里的序号数的是进了分支包的那些行；对回草稿里第几个（全空着的行不算）。
    const rowOf = (items, at) => (live(items)[at] ? items.indexOf(live(items)[at]) : -1);
    let hit;
    if ((hit = /^分支的(名字|简介|说明)/.exec(problem))) {
        return { area: 'meta', index: -1, field: { 名字: 'name', 简介: 'summary', 说明: 'description' }[hit[1]] };
    }
    if (/^作者名/.test(problem)) return { area: 'meta', index: -1, field: 'author' };
    if (/^这不是|^分支的格式版本/.test(problem)) return { area: 'meta', index: -1, field: 'name' };
    // 整支分支的毛病（至少要有一个节点、至多几样）：指到节点那一段。
    if (/^分支[：:]/.test(problem)) return { area: 'node', index: -1, field: 'list' };
    if ((hit = /^第 (\d+) 条自带的条目/.exec(problem))) {
        return { area: 'lore', index: rowOf(draft.lore, Number(hit[1]) - 1), field: /的正文/.test(problem) ? 'text' : 'keys' };
    }
    if ((hit = /^(?:节点「(.+?)」|第 (\d+) 个节点(?:（[^）]*）)?)解锁的第 (\d+) 样(的[^：]*)?：/.exec(problem))) {
        const index = hit[1] ? nodeAt(hit[1]) : Number(hit[2]) - 1;
        const part = hit[4] ?? '';
        return {
            area: 'node', index, thing: index < 0 ? -1 : rowOf(draft.nodes[index].unlock, Number(hit[3]) - 1),
            field: part.includes('详解') ? 'text' : part.includes('别名') ? 'aliases' : 'name',
        };
    }
    if ((hit = /^(?:节点「(.+?)」|第 (\d+) 个节点(?:（[^）]*）)?)(.*)：(.+)$/.exec(problem))) {
        return { area: 'node', index: hit[1] ? nodeAt(hit[1]) : Number(hit[2]) - 1, field: fieldOf(hit[3] + hit[4]) };
    }
    if ((hit = /^「(.+?)」[：:]?(.*)$/.exec(problem))) {
        // 解锁出来的那样东西自己的毛病（重名一类）：毛病里只有它的名字，到各个节点里去找。
        for (const [index, item] of draft.nodes.entries()) {
            const thing = item.unlock.findIndex(one => one.name.trim() === hit[1]);
            if (thing >= 0) return { area: 'node', index, thing, field: hit[2].includes('别名') ? 'aliases' : 'name' };
        }
    }
    return { area: 'meta', index: -1, field: 'name' };
}
