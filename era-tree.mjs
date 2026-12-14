// 进化科研台 · 时代树
//
// 一整棵树摆在面板上：走过的、现在所在、亮着能去的、还没到的，各是一个样子；停住的时代有标记，
// 坠落与复兴的路另色标出。点一个时代看它的底子——幕、门槛、社会形态、每年产出、里程碑、出路、末日与坠向；
// 点开的是亮着的出路要去的地方，详情里带一枚「跃迁」按钮。这里不写任何变量：按钮只把一行指令填进输入框，
// 走不走，由玩家把这行话发出去之后结算。

import { exitProgress } from './engine.mjs';
import { drawLeapBox, leapsTo, leapViews } from './jump.mjs';

// 时代的几种样子，画的时候各是一个类名。
const KIND_NAMES = { main: '主流', punk: '歧路', wasteland: '废土', ascension: '飞升' };
// 点开一个时代时写的那几行：底子照目录里的数据，是否走过照快照。
function detailLines(index, tree, era, model) {
    const lines = [];
    const seen = model.byId.get(era.id) ?? {};
    lines.push(['幕', index.acts.get(era.act)?.name ?? era.act]);
    lines.push(['这一段', KIND_NAMES[era.kind] ?? era.kind]);
    if (era.social) lines.push(['社会形态', era.social]);
    if (era.baseline) {
        lines.push(['每年产出', Object.entries(era.baseline).map(([name, value]) => `${name} ${value}`).join('、')]);
    }
    if (Number.isFinite(Number(era.pressure))) lines.push(['推进力门槛', String(era.pressure)]);
    if (era.threshold !== undefined && era.threshold !== null && (era.milestones ?? []).length) {
        lines.push(['里程碑', era.milestones.map(id => index.byId.get(id)?.name ?? id).join('、') + `（还要掌握这个时代的 ${Math.round(num(era.threshold) * 100)}%）`]);
    } else if (era.threshold !== undefined && era.threshold !== null && Number(era.threshold) > 0) {
        lines.push(['门槛', `掌握这个时代的 ${Math.round(num(era.threshold) * 100)}%`]);
    }
    if (era.sprouts) lines.push(['新芽', `留下至少 ${era.sprouts} 件才走得出去`]);
    const exits = (era.exits ?? []).map(exit => {
        const to = exit.to === 'previous' ? backOf(index, era) : exit.to;
        return `${labelOf(exit.kind)}${index.eras.get(to)?.name ?? to}`;
    });
    if (exits.length) lines.push(['出路', exits.join('；')]);
    if ((era.apocalypse ?? []).length) {
        const to = era.falls_to ? index.eras.get(era.falls_to)?.name ?? era.falls_to : '换一种活法';
        lines.push(['末日', `${era.apocalypse.join('、')}——坠进${to}`]);
    }
    if ((era.relics ?? []).length) {
        lines.push(['遗存', era.relics.map(id => index.byId.get(id)?.name ?? id).join('、')]);
    }
    if (era.stagnation) lines.push(['停住时', era.stagnation]);
    const walk = tree.文明.走过的路?.[era.id];
    if (walk) {
        const span = [str(walk.进入纪年) || '—', str(walk.离开纪年) || '今'].join(' 至 ');
        lines.push(['这一局', `${span}${num(walk.停滞多久) > 0 ? `，停过 ${num(walk.停滞多久)} 轮` : ''}`]);
    } else if (!seen.now) {
        lines.push(['这一局', seen.walked ? '走过' : '还没走到']);
    }
    return lines;
}

const str = value => (typeof value === 'string' ? value : '');
const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
// 出路叫什么：与规则引擎的 EXIT_NAMES 是同一套叫法（时代盘的出路与跃迁的按钮也用它）。
const labelOf = kind => ({ main: '主流 ', fork: '歧路 ', leap: '跨越 ', return: '回归 ', revival: '复兴 ', zeroing: '归零 ' }[kind] ?? '');

// 树的样子：按幕分节，每一节里的时代照目录的次序排。每个时代带几个标记，画的时候只认这几个。
export function eraTreeModel(index, tree) {
    const era = tree.科研.$时代 ? index.eras.get(tree.科研.$时代) : null;
    const walked = new Set([...(tree.科研.$来路 ?? []), ...Object.keys(tree.文明.走过的路 ?? {})]);
    // 现在这个时代的出路：规则引擎算好的进度（亮不亮在 lit 里），各配上按钮说明。与时代盘的出路是同一份判断。
    const progress = exitProgress(index, tree);
    const leaps = leapViews(index, tree, progress);
    // 亮着的出路指向哪几个时代：那里就是现在就去得了的地方。
    const reach = new Set(leaps.filter(view => view.can).map(view => view.to));
    const exits = era ? (era.exits ?? []).map(exit => ({ kind: exit.kind, to: exit.to === 'previous' ? backOf(index, era) : exit.to })) : [];
    const rows = new Map();
    for (const item of index.eras.values()) {
        const row = {
            id: item.id, name: item.name, kind: item.kind, order: num(item.order), act: item.act,
            now: item.id === era?.id,
            walked: walked.has(item.id),
            open: reach.has(item.id) && item.id !== era?.id,
            // 坠落的方向、复兴与归零的去处：三种路另色标出。
            doom: item.id === era?.falls_to && era?.kind !== 'wasteland',
            revive: exits.some(exit => exit.kind === 'revival' && exit.to === item.id) && tree.文明.状态 === '废土',
            zeroing: exits.some(exit => exit.kind === 'zeroing' && exit.to === item.id),
        };
        if (!rows.has(item.act)) rows.set(item.act, []);
        rows.get(item.act).push(row);
    }
    const acts = [...index.acts.values()].map(act => ({
        id: act.id, name: act.name,
        eras: (rows.get(act.id) ?? []).sort((first, second) => first.order - second.order),
    })).filter(act => act.eras.length);
    return { acts, era, byId: new Map([...rows.values()].flat().map(row => [row.id, row])), stalled: tree.文明.状态 === '停滞', leaps };
}

// 废土里的复兴去处：坠落起点的前一个主流时代。与引擎里判复兴用的是同一条线。
function backOf(index, era) {
    const crash = (era.from ?? []).map(id => index.eras.get(id)).filter(item => item?.kind !== 'wasteland' && item?.kind !== 'ascension')
        .sort((first, second) => num(second.order) - num(first.order))[0];
    if (!crash) return '';
    const line = [];
    for (let current = crash; current && !line.includes(current.id);) {
        line.unshift(current);
        current = (current.from ?? []).map(id => index.eras.get(id)).find(item => item?.kind === 'main');
    }
    return line.at(-2)?.id ?? '';
}

// 画：一整棵树（按幕分节、时代一块一块排开），下面是选中那个时代的底子。
export function createEraTree({ element, leap = () => {} }) {
    let chosen = '';
    let last = null;
    let host = null;
    let body = null;
    let side = null;

    function chip(row) {
        const box = element('button', '', 'jh-era'
            + (row.now ? ' is-now' : row.walked ? ' is-walked' : '')
            + (row.open ? ' is-open' : '')
            + (row.doom ? ' is-doom' : '') + (row.revive ? ' is-revive' : '') + (row.zeroing ? ' is-zeroing' : ''));
        box.type = 'button';
        box.dataset.era = row.id;
        box.append(element('b', row.name));
        const marks = [];
        if (row.now) marks.push(last?.stalled ? '停在这里' : '就在这里');
        else if (row.open) marks.push('可去');
        else if (row.walked) marks.push('走过');
        if (row.doom) marks.push('坠落的方向');
        if (row.revive) marks.push('复兴的去处');
        if (row.zeroing) marks.push('归零的去处');
        if (row.kind === 'wasteland') marks.push('废土');
        if (row.kind === 'punk') marks.push('歧路');
        if (row.kind === 'ascension') marks.push('终幕');
        if (marks.length) box.append(element('span', marks.join(' · '), 'jh-era-mark'));
        box.addEventListener('click', () => {
            chosen = chosen === row.id ? '' : row.id;
            drawChips();
            drawSide();
            if (side) side.scrollTop = 0;
        });
        return box;
    }

    function drawChips() {
        if (!host) return;
        host.replaceChildren();
        for (const act of last.acts) {
            const section = element('section', '', 'jh-era-act');
            section.append(element('h4', act.name, 'jh-era-act-name'));
            const row = element('div', '', 'jh-era-row');
            for (const item of act.eras) {
                const box = chip(item);
                if (item.id === chosen) box.setAttribute('aria-pressed', 'true');
                row.append(box);
            }
            section.append(row);
            host.append(section);
        }
    }

    function drawSide() {
        if (!side) return;
        side.replaceChildren();
        const id = chosen || last.era?.id;
        const row = last?.byId.get(id);
        const era = lastEra(id);
        if (!row || !era) {
            side.dataset.open = 'false';
            return;
        }
        side.dataset.open = chosen ? 'true' : 'false';
        side.dataset.act = era.act;
        side.append(element('h3', era.name, 'jh-era-title'));
        // 操作紧跟时代名，横屏时也能直接看到本次选择的去向。
        for (const view of leapsTo(last.leaps, chosen)) drawLeapBox(side, view, { element, leap });
        for (const [name, text] of detailLines(last.index, last.tree, era, last)) {
            const line = element('p', '', 'jh-era-line');
            line.append(element('i', name), element('span', text));
            side.append(line);
        }
    }

    function lastEra(id) {
        return last?.index.eras.get(id) ?? null;
    }

    return {
        draw(mount, sideMount, index, tree) {
            host = mount;
            side = sideMount;
            last = { ...eraTreeModel(index, tree), index, tree };
            if (!last.byId.has(chosen)) chosen = '';
            drawChips();
            drawSide();
        },
    };
}
