// 进化科研台 · 工坊条目
//
// 启用的工坊分支不只是树上的节点，还得让叙事知道它们是什么。写法与树上原有的同一套：
//   工坊档案   每个工坊节点一条，写到它的名字、别名或编号时带进来（同科技档案）
//   工坊详情   节点解锁出来的每样东西一条，写到东西的名字时带进来（同详情档案）
//   自带条目   分支自带的几条，写到作者指定的词时带进来
// 都落在这一会话的知识书里：按最新快照重算，变了才写盘；分支停用，它的条目跟着撤。
// 这里只算条目与增删条目，不碰文件；知识书的读写接在现成的会话知识书存取上。

import { effectText } from './resident.mjs';

// 条目上认领工坊条目的标记：值写着它属于哪一支的哪一样，重算时按它认回旧条目。
export const WORKSHOP_FLAG = 'jinhuaWorkshop';

// 三种的次序与扫描深度，与树上对应的档案相同：详情排在最前让路，档案同科技档案。
const PLACE = {
    archive: { order: 100, scan: 1 },
    detail: { order: 5, scan: 2 },
    own: { order: 6, scan: 2 },
};
const BUY = '购买，花进化点长出，即时生效';
const RESEARCH = '研究，立项后每轮累计进度';
const number = value => Number(value).toLocaleString('en-US');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = items => items.join('、');

// 编号写成整词匹配的正则，与科技档案的写法一样。
const idKey = id => `/(?<![A-Za-z0-9_])${id}(?![A-Za-z0-9_])/i`;

// 一份快照上启用的工坊分支该有哪些条目。index 是带着这些分支建的索引，tree 是规范化后的变量树。
// 每一条：标记、备注（知识书里显示的名字）、触发的词、正文、次序与扫描深度。
export function workshopEntries(index, tree) {
    const out = [];
    const branches = isObject(tree?.科研?.$工坊) ? tree.科研.$工坊 : {};
    const mine = index.nodes.filter(node => node.workshop && isObject(branches[node.branch]));
    const eraOf = node => index.eras.get(node.era);
    const nameOf = id => index.byId.get(id)?.name ?? tree.科研.$新枝[id]?.名称 ?? id;
    const put = (kind, flag, comment, keys, content) => out.push({
        [WORKSHOP_FLAG]: flag, comment, keys, content, order: PLACE[kind].order, scan: PLACE[kind].scan,
    });

    for (const node of mine) {
        const branch = branches[node.branch];
        const title = branch.名;
        // 作者写了档案正文的，正文就是他写的那一段；没写的按科技档案的样子排。
        const lines = node.entry ? [node.entry] : [
            `释义：${node.summary}`,
            `${node.laneName}${node.subtype ? `·${node.subtype}` : ''} · ${eraOf(node)?.name ?? node.era}。`,
            node.requires.length ? `前置：${node.requires.map(group => group.map(nameOf).join(' 或 ')).join('、')}。` : '没有前置节点。',
            `${node.mode === 'buy' ? '进化点' : '研究量'} ${number(node.cost)}。`,
            `获取方式：${node.mode === 'buy' ? BUY : RESEARCH}`,
            effectText(node.effects, index) ? `效果：${effectText(node.effects, index)}` : '',
            node.unlock.length ? `解锁：${list(node.unlock.map(thing => thing.name))}` : '',
        ].filter(Boolean);
        const next = mine.filter(other => other.requires.some(group => group.includes(node.id)));
        if (next.length) lines.push(`后继：${list(next.map(other => `${other.name}〔${other.id}〕`))}。`);
        put('archive', `档案·${node.id}`, `工坊档案 · ${title} · ${node.name}`, [idKey(node.id), node.name, ...node.aliases],
            `<workshop_archive>\n【工坊档案 ${title}｜${node.name}〔${node.id}〕】\n${lines.join('\n')}\n</workshop_archive>`);
        // 解锁出来的每样东西一条详解：写到它的名字时带进来，与树上的详情档案同一个架子。
        const era = eraOf(node);
        const place = era ? `${index.acts.get(era.act)?.name ?? era.act} · ${era.name}。` : '';
        node.unlock.forEach((thing, at) => put('detail', `详情·${node.id}·${at}`, `工坊详情 · ${title} · ${thing.name}`, [thing.name, ...thing.aliases],
            `<detail>\n【详情档案 工坊·${title}｜${thing.name}】\n${place}\n${thing.text}\n解锁自｜${node.name}〔${node.id}〕。\n</detail>`));
    }
    // 分支自带的条目。
    for (const [id, branch] of Object.entries(branches)) {
        for (const [at, item] of (branch.条目 ?? []).entries()) {
            put('own', `自带·${id}·${at}`, `工坊条目 · ${branch.名} · ${list(item.键)}`, [...item.键],
                `<detail>\n【工坊条目 ${branch.名}】\n${item.文}\n</detail>`);
        }
    }
    return out;
}

export function workshopEntry(entry) {
    return typeof entry?.[WORKSHOP_FLAG] === 'string' ? entry[WORKSHOP_FLAG] : '';
}

function nextUid(entries) {
    let uid = 0;
    while (Object.hasOwn(entries, uid)) uid++;
    return uid;
}

// 把这本书里的工坊条目全部摘掉，返回有没有摘下东西。
export function clearWorkshop(book) {
    let removed = false;
    for (const uid of Object.keys(book.entries)) {
        if (!workshopEntry(book.entries[uid])) continue;
        delete book.entries[uid];
        removed = true;
    }
    return removed;
}

// 把算好的条目落进知识书：按标记认回旧条目，正文、触发的词、名字变了就改；这一回没有的删掉；缺的建出来。
// 每条都是绿灯：不常驻、不参与递归，写到触发的词才带进来。返回知识书是否有改动。
export function putWorkshop(book, template, entries) {
    let changed = false;
    const wanted = new Map(entries.map(entry => [entry[WORKSHOP_FLAG], entry]));
    for (const [uid, entry] of Object.entries(book.entries)) {
        const flag = workshopEntry(entry);
        if (!flag) continue;
        const next = wanted.get(flag);
        if (!next) {
            delete book.entries[uid];
            changed = true;
            continue;
        }
        wanted.delete(flag);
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
            [WORKSHOP_FLAG]: entry[WORKSHOP_FLAG],
        };
        changed = true;
    }
    return changed;
}
