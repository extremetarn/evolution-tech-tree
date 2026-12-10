// 进化科研台 · 分支的条目
//
// 启用到这一局的分支不只是树上的节点，还得让叙事知道它们是什么。写法与树上原有的是同一套，叙事眼里没有分别：
//   科技档案   分支里每个节点一条，与树上节点的科技档案同一个架子，写到它的名字、别名或编号时带进来
//   详情档案   节点解锁出来的每样东西一条，与树上的详情档案同一个架子，写到东西的名字时带进来
//   详情档案   分支自带的几条也照详情档案写，写到作者指定的词时带进来
// 都落在这一会话的知识书里：按最新快照重算，变了才写盘；分支取下，它的条目跟着撤。
// 这里只算条目与增删条目，不碰文件；知识书的读写接在现成的会话知识书存取上。

import { changeText } from './resident.mjs';

// 条目上认领这些条目的标记：值写着它属于哪一支的哪一样，重算时按它认回旧条目。
// 编入这一局的设计另有自己的标记（design-lore.mjs）；增删条目的那两段两种条目共用，标记由参数给。
export const WORKSHOP_FLAG = 'jinhuaWorkshop';

// 次序与扫描深度，与树上对应的档案相同：详情排在最前让路，科技档案同树上的。
const ORDER = { archive: 100, detail: 5 };
const SCAN = { archive: 1, detail: 2 };
const BUY = '购买，花进化点长出，即时生效';
const RESEARCH = '研究，立项后按年累计进度';
// 外层的那对标签按泳道来，与树上同一条泳道的节点用同一对；长在种族身上的部件归血统线那一对。
const ARCHIVE = {
    TECH: 'tech_archive', STEAM: 'punk_steam_archive', DIESEL: 'punk_diesel_archive', ATOMIC: 'punk_atomic_archive', CYBER: 'punk_cyber_archive',
    P: 'physics_archive', S: 'society_archive', E: 'engineering_archive', ME: 'me_technique_archive', WASTE: 'wasteland_archive',
    CIVIC: 'civic_archive', BLOOD: 'bloodline_archive', SPECIES: 'bloodline_archive', ADAPT: 'adaptation_archive', TRUNK: 'trunk_archive',
};
const number = value => Number(value).toLocaleString('en-US');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// 编号写成整词匹配的正则，与科技档案的写法一样。
const idKey = id => `/(?<![A-Za-z0-9_])${id}(?![A-Za-z0-9_])/i`;

// 一份快照上启用的分支该有哪些条目。index 是带着这些分支建的索引，tree 是规范化后的变量树。
// 每一条：标记、备注（知识书里显示的名字）、触发的词、正文、次序与扫描深度。
export function workshopEntries(index, tree) {
    const out = [];
    const branches = isObject(tree?.科研?.$工坊) ? tree.科研.$工坊 : {};
    const mine = index.nodes.filter(node => node.workshop && isObject(branches[node.branch]));
    const nameOf = id => index.byId.get(id)?.name ?? tree.科研.$新枝[id]?.名称 ?? id;
    const joined = items => items.join('、');
    const put = (kind, flag, comment, keys, lines) => out.push({
        [WORKSHOP_FLAG]: flag, comment, keys, order: ORDER[kind], scan: SCAN[kind], content: lines.filter(Boolean).join('\n'),
    });
    // 效果写成一行，与科技档案同一个写法：攻击+1、科研+5%。
    const effects = node => Object.entries(node.effects ?? {}).map(([name, value]) => name + changeText(index, name, value)).join('、');

    for (const node of mine) {
        const era = index.eras.get(node.era);
        const act = index.acts.get(era?.act)?.name ?? era?.act ?? '';
        // 作者写了档案正文的，正文就是他写的那一段；没写的按科技档案的样子排。
        const body = node.entry ? [node.entry] : [
            `释义：${node.summary}`,
            `${node.laneName}${node.subtype ? `·${node.subtype}` : ''} · ${era?.name ?? node.era}。`,
            node.requires.length
                ? `前置：${node.requires.map(group => group.map(nameOf).join(' 或 ')).join('、')}。`
                : '没有前置节点，另核对阶位门或获取方式。',
            `基准花费 ${number(node.cost)}。`,
            `获取方式：${node.mode === 'buy' ? BUY : RESEARCH}`,
            effects(node) ? `效果：${effects(node)}` : '',
            node.unlock.length ? `解锁：${joined(node.unlock.map(thing => thing.name))}` : '',
        ];
        const next = mine.filter(other => other.requires.some(group => group.includes(node.id)));
        if (next.length) body.push(`后继：${joined(next.map(other => `${other.name}〔${other.id}〕`))}。任选关系以后继节点的前置式为准。`);
        const open = ARCHIVE[node.field] ?? 'tech_archive';
        put('archive', `档案·${node.id}`, `科技档案 · ${node.laneName} · ${node.name}`, [idKey(node.id), node.name, ...node.aliases],
            [`<${open}>`, `【科技档案 ${node.name}｜${node.id}】`, ...body, `</${open}>`]);
        // 解锁出来的每样东西一条详解：写到它的名字时带进来，与树上的详情档案同一个架子。
        node.unlock.forEach((thing, at) => put('detail', `详情·${node.id}·${at}`, `详情档案 · ${thing.name}`, [thing.name, ...thing.aliases],
            ['<detail>', `【详情档案 ${thing.name}】`, act ? `${act} · ${era.name}。` : '', thing.text,
                `解锁自｜${node.name}〔${node.id}〕。`, thing.aliases.length ? `别名｜${joined(thing.aliases)}。` : '', '</detail>']));
    }
    // 分支自带的条目：写到作者指定的词时带进来，照详情档案的样子写。
    for (const [id, branch] of Object.entries(branches)) {
        for (const [at, item] of (branch.条目 ?? []).entries()) {
            put('detail', `自带·${id}·${at}`, `详情档案 · ${item.键[0]}`, [...item.键],
                ['<detail>', `【详情档案 ${item.键[0]}】`, item.文, '</detail>']);
        }
    }
    return out;
}

export function workshopEntry(entry, flag = WORKSHOP_FLAG) {
    return typeof entry?.[flag] === 'string' ? entry[flag] : '';
}

function nextUid(entries) {
    let uid = 0;
    while (Object.hasOwn(entries, uid)) uid++;
    return uid;
}

// 把这本书里这些条目全部摘掉，返回有没有摘下东西。
export function clearWorkshop(book, flag = WORKSHOP_FLAG) {
    let removed = false;
    for (const uid of Object.keys(book.entries)) {
        if (!workshopEntry(book.entries[uid], flag)) continue;
        delete book.entries[uid];
        removed = true;
    }
    return removed;
}

// 把算好的条目落进知识书：按标记认回旧条目，正文、触发的词、名字变了就改；这一回没有的删掉；缺的建出来。
// 每条都是绿灯：不常驻、不参与递归，写到触发的词才带进来。返回知识书是否有改动。
export function putWorkshop(book, template, entries, flag = WORKSHOP_FLAG) {
    let changed = false;
    const wanted = new Map(entries.map(entry => [entry[flag], entry]));
    for (const [uid, entry] of Object.entries(book.entries)) {
        const mark = workshopEntry(entry, flag);
        if (!mark) continue;
        const next = wanted.get(mark);
        if (!next) {
            delete book.entries[uid];
            changed = true;
            continue;
        }
        wanted.delete(mark);
        if (entry.content === next.content && entry.comment === next.comment && JSON.stringify(entry.key) === JSON.stringify(next.keys)) continue;
        entry.content = next.content;
        entry.comment = next.comment;
        entry.key = [...next.keys];
        changed = true;
    }
    for (const entry of wanted.values()) {
        const uid = nextUid(book.entries);
        // 开关与树上的档案条目一致：只看主关键词，不分大小写，不按整词匹配（卡上的条目就是这么设的，不跟着酒馆的全局设置走）。
        book.entries[uid] = {
            ...structuredClone(template), uid, key: [...entry.keys], keysecondary: [], comment: entry.comment, content: entry.content,
            constant: false, selective: false, caseSensitive: false, matchWholeWords: false, addMemo: true,
            order: entry.order, scanDepth: entry.scan, preventRecursion: true, excludeRecursion: true, ignoreBudget: false,
            [flag]: entry[flag],
        };
        changed = true;
    }
    return changed;
}
