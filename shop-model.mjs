// 进化科研台 · 创意工坊界面的模型
//
// 把一支分支包、工坊列表上的条件、设置表单排成界面上直接画的样子。只依赖分支的规矩与工坊的设置，不碰界面与网络。
//
//   列表的条件   listQuery(…)          界面上选的 → 接口的参数
//   一支分支     describeBranch(…)     说明、节点（时代与泳道写成名字、前置指得到、效果写成一行）、自带的条目
//   几处文字     whereText、effectLine、when
//   设置         settingsPatch(…)      表单里写的 → 存得下的那一份；写得不对的抛出缘由

import { LIMITS, TYPE_NAMES, checkBranch } from './branch.mjs';
import { cleanServer, validAuthorKey } from './workshop.mjs';

export const KIND_NAMES = { ...TYPE_NAMES, mixed: '混合' };
export const SORTS = [['new', '最近更新'], ['downloads', '下载最多'], ['name', '名称']];
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// 工坊列表的查询：空的条件不带，类别与排序不认识的回到默认，页码至少是一。
export function listQuery({ q, kind, sort, page } = {}) {
    return {
        q: String(q ?? '').trim(),
        kind: KIND_NAMES[kind] ? kind : '',
        sort: SORTS.some(([value]) => value === sort) ? sort : 'new',
        page: Math.max(1, Number(page) || 1),
    };
}

// 一支分支长在树的哪一段：'定居（4）、部落'。eras 是 [[时代编号, 节点数]]；认不出时代的节点不算进去。
export function whereText(eras, contract) {
    return (eras ?? []).filter(([id]) => id).map(([id, count]) =>
        (contract.eras.find(era => era.id === id)?.name ?? id) + (count > 1 ? `（${count}）` : '')).join('、');
}

// 效果写成一行：'生产力 +5%、稳定 +3'。幅度可以是数值，也可以是 小 / 大。
export function effectLine(effects, contract) {
    return Object.entries(isObject(effects) ? effects : {}).map(([name, value]) => {
        const spec = contract.terms.find(term => term.name === name);
        let amount = typeof value === 'number' ? value : (spec?.sizes ?? [])[value === '大' ? 1 : 0];
        if (typeof amount !== 'number') return `${name} ${String(value)}`;
        amount = spec?.kind === '百分比' ? `${amount > 0 ? '+' : ''}${amount}%` : `${amount > 0 ? '+' : ''}${amount}`;
        return `${name} ${amount}`;
    }).join('、');
}

// 一支分支包排成界面上画的样子。毛病照原样带着：对不上这一版树的分支也读得出样子，只是启用不了。
export function describeBranch(pkg, contract) {
    const checked = checkBranch(pkg, contract);
    const inside = new Map(checked.nodes.map(node => [node.id, node]));
    const count = new Map();
    for (const node of checked.nodes) count.set(node.era, (count.get(node.era) ?? 0) + 1);
    return {
        meta: checked.meta, kind: checked.kind, problems: checked.problems, lore: checked.lore,
        where: whereText([...count], contract),
        nodes: checked.nodes.map(node => ({
            ...node,
            eraName: contract.eras.find(era => era.id === node.era)?.name ?? node.era,
            laneName: contract.lanes?.[node.lane]?.name ?? node.lane,
            effectsText: effectLine(node.effects, contract),
            // 前置逐组写成名字：分支里的节点、树上原有的节点都指得到；指不到的只写编号。
            parents: node.requires.map(group => group.map(ref => ({ id: ref, local: inside.has(ref), name: inside.get(ref)?.name ?? contract.nodes[ref]?.[0] ?? ref }))),
        })),
    };
}

// 时间戳写成日子：2026-12-08。
export function when(ms) {
    const date = new Date(Number(ms));
    if (Number.isNaN(date.getTime())) return '—';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// 设置表单里写的 → 存得下的那一份。地址要写得成网址，密钥要么空着、要么是一把合格的。
export function settingsPatch({ server, name, key } = {}) {
    const authorKey = String(key ?? '').trim();
    if (authorKey && !validAuthorKey(authorKey)) throw new Error('作者密钥是 48 位小写字母与数字：点「起一把新的」得一把，或者把收着的原样粘进来。');
    return {
        server: cleanServer(server),
        name: String(name ?? '').trim().slice(0, LIMITS.author),
        key: authorKey,
    };
}
