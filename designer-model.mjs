// 进化科研台 · 设计器的模型
//
// 设计器界面上写着的那一件（草稿）与几样算出来的东西。草稿就是设计包本来的样子（meta 与 design）：
// 核对、存进设计库、传上工坊，都拿它直接去（design.mjs 的 checkDesign 与 packageOfDesign）。这里不碰界面与存盘。
//
//   版面   EMPHASIS                     每件设计器以什么为主：底板上的点位、形制、文字，还是整体说明与加成
//   点位   sideOf                       点位旁边那行字摆在点位的哪一边
//   草稿   blankDraft / draftOf         新建一件；从存下来的包读进来
//   选的   picked                       这一处眼下选的是什么
//   选得上 optionsFor                   这一处现在选得上什么、哪些还选不上、差在哪儿
//   加成   effectValue / effectsTotal   一项加成折成的百分比；几项合计（小 1、中 2、大 4）
//   题目   subjectOf                    选的题目在不在表里
//   组件   carriedOf                    设计里带着的组件，写成存得进自建部件库的那一件

import { COMPONENT_FORMAT, COMPONENT_SCHEMA, DESIGN_FORMAT, DESIGN_SCHEMA } from './design.mjs';

// 每件设计器的重点不一样，版面跟着变：points 以底板上的点位为主，旁边的栏窄；whole 以整体说明与加成为主，底板退到一旁。
export const EMPHASIS = { species: 'points', building: 'style', festival: 'text', wonder: 'whole', megastructure: 'whole' };

// 点位旁边那行字摆在哪一边：靠上的摆在点位上方，免得压着头顶上别的点位；靠右的摆在左边，免得伸出底板。
export function sideOf(x, y) {
    if (y <= 14) return 'top';
    return x >= 50 && x <= 80 ? 'right' : 'left';
}

// 新建一件的草稿：设计器定下的几栏都空着。
export function blankDraft(designer, { author = '', build = '' } = {}) {
    return {
        format: DESIGN_FORMAT, schema: DESIGN_SCHEMA,
        meta: { name: '', summary: '', description: '', author, ...(build ? { contract: build } : {}) },
        design: { designer: designer.id, slots: {}, colors: {}, text: {}, effects: [], customs: [] },
    };
}

// 从存下来的包读成草稿：拷一份，改草稿不动原来那一件。
export const draftOf = pkg => structuredClone(pkg);

// 这一处眼下选的是什么：{ kind, slot, id, name, text, summary }。
// kind 是 none（没选）、default（回到默认的样子）、style（定义里的样式）、custom（自建的部件）。
// text 是写进样貌或叙事的那个名字（种族取样式的本名，其余取名字）。
export function picked(designer, draft, slotId) {
    const slot = (designer?.slots ?? []).find(item => item.id === slotId) ?? null;
    const value = draft?.design?.slots?.[slotId];
    const none = { kind: 'none', slot, id: '', name: '', text: '', summary: '' };
    if (!slot || value === undefined || value === null || value === '') return none;
    if (value === 'default') return { kind: 'default', slot, id: value, name: slot.toggle ? '' : slot.default ?? '', text: slot.toggle ? '' : slot.default ?? '', summary: '' };
    const custom = (draft.design.customs ?? []).find(item => item.id === value);
    if (custom) return { kind: 'custom', slot, id: value, name: custom.name, text: custom.name, summary: custom.summary ?? '', custom };
    const style = slot.styles.find(item => item.id === value);
    if (!style) return none;
    return { kind: 'style', slot, id: value, name: style.name, text: style.text ?? style.name, summary: style.summary ?? '', style };
}

// 这一处现在选得上什么：{ open, locked }，各自是几行 { id, kind, name, text, summary, requires, why }。
// id 是样式或组件自己的编号（选了它就写进设计的 slots）；自建的部件另带着 libraryId，是它在自建部件库里的编号。
// mastered 是这一局已掌握的节点（还没有这一局时是 null：什么都选得上）；origin 是这一局的起源环境（编号或名字）；
// nameOf 把节点编号翻成名字；customs 是自建部件库里的那几件，用在这个部位上的也列进来。
// 选得上的排前面；选不上的带着一句差在哪儿。
export function optionsFor(designer, slot, { mastered = null, origin = '', nameOf = ref => ref, customs = [] } = {}) {
    const palette = Object.fromEntries((designer.palettes ?? []).map(item => [item.id, item.name]));
    const missingOf = requires => (mastered ? (requires ?? []).filter(ref => !mastered.has(ref)) : []);
    const why = missing => `要${missing.map(ref => `「${nameOf(ref)}」`).join('')}`;
    const open = [];
    const locked = [];
    const place = (row, blocked) => (blocked ? locked : open).push(row);
    for (const style of slot.styles) {
        const missing = missingOf(style.requires);
        // 限定起源环境的样式：这一局不是那几个环境之一就选不上。
        const homes = (style.environments ?? []).map(id => palette[id] ?? id);
        const away = homes.length && origin && !(style.environments ?? []).flatMap(id => [id, palette[id]]).includes(origin);
        place({
            id: style.id, kind: 'style', name: style.name, text: style.text ?? style.name, summary: style.summary ?? '',
            requires: [...(style.requires ?? [])], why: away ? `只在${homes.join('、')}才有` : missing.length ? why(missing) : '',
        }, Boolean(missing.length || away));
    }
    for (const item of customs) {
        const body = item.pkg.component;
        if (body.designer !== designer.id || body.slot !== slot.id) continue;
        const missing = missingOf(body.requires);
        // 库里存着的那一件，名字与简介写在 meta 里（组件自己身上没有）；两种写法都认。
        const name = body.name || item.pkg.meta?.name || body.id;
        place({
            id: body.id, kind: 'custom', name, text: name, summary: body.summary ?? item.pkg.meta?.summary ?? '',
            requires: [...(body.requires ?? [])], why: missing.length ? why(missing) : '', libraryId: item.id,
        }, Boolean(missing.length));
    }
    return { open, locked };
}

// 一项加成折成的百分比：最小一档乘这一档的倍数。
export const effectValue = (designer, size) => (designer.effects ? designer.effects.unit * (designer.effects.grades[size] ?? 0) : 0);

// 几项加成的合计（小 1、中 2、大 4）。
export const effectsTotal = (designer, effects = []) => (designer.effects ? effects.reduce((sum, item) => sum + (designer.effects.grades[item.size] ?? 0), 0) : 0);

// 选的题目：{ name, known, subject }。自拟的题目不在表里，known 是假。
export function subjectOf(designer, name) {
    const subject = (designer.subjects ?? []).find(item => item.name === name) ?? null;
    return { name, known: Boolean(subject), subject };
}

// 设计里带着的组件，写成存得进自建部件库的一件（独立传的组件把名字与简介写在 meta 里）。
export function carriedOf(custom) {
    return {
        format: COMPONENT_FORMAT, schema: COMPONENT_SCHEMA,
        meta: { name: custom.name, summary: custom.summary ?? '', author: '' },
        component: { id: custom.id, designer: custom.designer, slot: custom.slot, requires: [...(custom.requires ?? [])], ...(custom.equipment ? { equipment: { ...custom.equipment } } : {}) },
    };
}

// 自建部件库里的那一件，写成设计里带着的那一份（名字与简介写在组件自己身上）。
export function bodyOf(item) {
    const body = item.pkg.component;
    return {
        id: body.id, designer: body.designer, slot: body.slot, requires: [...(body.requires ?? [])], name: item.pkg.meta.name,
        ...(item.pkg.meta.summary ? { summary: item.pkg.meta.summary } : {}),
        ...(body.equipment ? { equipment: { ...body.equipment } } : {}),
    };
}
