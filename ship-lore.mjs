// 进化科研台 · 舰船的条目
//
// 服役的舰船要让叙事知道这一局有哪些舰、各装着什么。三处：
//   常驻   「当前服役舰船列表」一条蓝灯总表，每艘一行（classes 的名单）
//   详情   每艘一条绿灯，写到舰级名时带进来：舰种、舰级与逐行的舰装
//   设备   自建设备各一条绿灯，按设备名触发（由常驻总表带进来）
// 都落在这一会话的知识书里，与常驻项、工坊条目、设计条目共用一本书、各认各的标记。
// 条目由旧版的 ship-model 生成（designEntry / customEquipmentEntry），这里只管增删与对齐。

import { classLabel, customEquipmentEntry, designEntry } from './ship-model.mjs';

// 认出这些条目属于舰船：值写着舰船的编号；总表那一条另有自己的标记。
export const SHIP_FLAG = 'jinhuaShip';
export const ROSTER_FLAG = 'jinhuaShipRoster';
export const ROSTER_NAME = '当前服役舰船列表';
const ROSTER_ORDER = 933;
// 舰船那条详情的次序与扫描深度：排在科技条目与设计条目之后。
const ORDER = 5;
const SCAN = 2;

// 这本书里服役着的舰船：编号 → 那一件设计（旧版的样子）。
export function shipsOf(book) {
    return Object.values(book?.entries ?? {})
        .filter(entry => typeof entry?.[SHIP_FLAG] === 'string' && entry.sttDesign?.id)
        .map(entry => structuredClone(entry.sttDesign));
}

// 写在书里的那一条：舰级名触发，正文是 designEntry 的那几行。
export function shipEntry(design, equipment, template = {}) {
    const made = designEntry(design, equipment);
    return {
        ...structuredClone(template), ...made,
        [SHIP_FLAG]: String(design.id), comment: made.comment, order: ORDER, scan: SCAN, preventRecursion: true,
    };
}

// 让书里的舰船跟这一份名单对齐：多出来的删、缺的补、改过的换；顺带重写总表。
// designs 是这一局服役着的全部舰船（旧版的样子），equipment 是舰装目录。
// 返回有没有改动（没有就不写盘）。
export function putShips(book, template, designs, equipment) {
    let changed = false;
    const wanted = new Map(designs.map(design => [String(design.id), design]));
    // 先删：书里有、名单里没有了。
    for (const [uid, entry] of Object.entries(book.entries)) {
        const id = entry?.[SHIP_FLAG];
        if (typeof id !== 'string') continue;
        if (wanted.has(id)) continue;
        delete book.entries[uid];
        changed = true;
    }
    for (const design of designs) {
        const id = String(design.id);
        const existing = Object.values(book.entries).find(entry => entry?.[SHIP_FLAG] === id);
        const fresh = shipEntry(design, equipment, template);
        const same = existing && existing.content === fresh.content && existing.comment === fresh.comment
            && (existing.key ?? []).join('|') === (fresh.key ?? []).join('|');
        if (same) continue;
        const uid = existing?.uid ?? nextUid(book.entries);
        book.entries[uid] = { ...structuredClone(template), ...fresh, uid };
        changed = true;
    }
    changed = rosterIn(book, template, designs) || changed;
    return changed;
}

// 总表那一条：常量、不进预算，每艘一行。没有服役的舰船时写一句「暂无」——
// 常驻项与设计条目在别的模块里，那一条由这里单独管。
function rosterIn(book, template, designs) {
    const existing = Object.values(book.entries).find(entry => entry?.[ROSTER_FLAG]);
    const content = `【${ROSTER_NAME}】\n${designs.length ? designs.map(design => '- ' + classLabel(design)).join('\n') : '本会话暂无已登记的服役舰船。'}`;
    if (existing && existing.content === content) return false;
    const uid = existing?.uid ?? nextUid(book.entries);
    book.entries[uid] = {
        ...structuredClone(template), uid, comment: ROSTER_NAME, constant: true, addMemo: true,
        order: ROSTER_ORDER, preventRecursion: true, ignoreBudget: true, [ROSTER_FLAG]: true, content,
    };
    return true;
}

// 退役之后：这一艘的条目与它的自建设备都撤掉，总表重写。
export function clearShip(book, template, designs, equipment) {
    return putShips(book, template, designs, equipment);
}

// 整本书里的舰船条目（换局、关插件时用）。
export function clearShips(book) {
    let changed = false;
    for (const [uid, entry] of Object.entries(book.entries ?? {})) {
        if (typeof entry?.[SHIP_FLAG] !== 'string' && !entry?.[ROSTER_FLAG]) continue;
        delete book.entries[uid];
        changed = true;
    }
    return changed;
}

function nextUid(entries) {
    let uid = 0;
    while (Object.hasOwn(entries, uid)) uid++;
    return uid;
}
