// 进化科研台 · 设计器的右边那一栏
//
// 三块：这一局的（编入了哪几件设计、种族的样貌定成了什么样）、设计库（存下来的设计，跟着酒馆的账号走）、自建的部件。
// 这一局的每件设计是一个只进不出的开关：还没开局时取得下来；开了局只能再编入，编进去的取不下。
// 动作都在 designers.mjs 里（打开、编入、取下、存成文件、传到工坊、删掉），这里只排样子。
//
//   draw    按此刻的这一局与两个库重画
// game() 给出这一局的处境：phase 是 seed（还没开局）、live（开了局）或 other（打开的不是这张卡）；compiled 是这一局装着的设计。

import { DESIGNER_NAMES } from './design.mjs';

const LOCKED = '开了局只能再编入：这一件留在这一局里，取不下。要换，新开一局。';
const LOCK_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const first = text => String(text ?? '').split('\n')[0];

export function createDesignSide({ kit, side, order, designer, game, actions }) {
    let filter = '';
    const file = kit.element('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.setAttribute('aria-label', '读进一件设计或部件的文件');
    file.addEventListener('change', () => {
        const picked = file.files[0];
        file.value = '';
        if (picked) void actions.importFile(picked);
    });

    // 换封面的那张图：按钮点的是哪一件，这里记着；选完图就去传。
    const shot = kit.element('input');
    shot.type = 'file';
    shot.accept = 'image/png,image/jpeg,image/webp';
    shot.hidden = true;
    shot.setAttribute('aria-label', '给工坊上的这一件选一张封面');
    let covering = null;
    shot.addEventListener('change', () => {
        const picked = shot.files[0];
        shot.value = '';
        const target = covering;
        covering = null;
        if (picked && target) void actions.cover(target.kind, target.item, picked);
    });
    const pickCover = (kind, item) => {
        covering = { kind, item };
        shot.click();
    };

    // 留在这一局里：一种状态，不是一颗按不动的按钮。
    function held(text) {
        const tag = kit.element('span', '', 'jh-tag jh-tag-held');
        tag.title = LOCKED;
        tag.insertAdjacentHTML('afterbegin', LOCK_ICON);
        tag.append(text);
        return tag;
    }

    function draw() {
        kit.keepFocus(side, () => side.replaceChildren(file, shot, gameBox(), libraryBox(), partsBox()));
    }

    // ---------- 这一局的 ----------

    function gameBox() {
        const box = kit.group('这一局的', 'jh-side-game');
        const store = designer.module();
        const look = store.look ?? {};
        const compiled = game().compiled;
        const fresh = game().phase === 'seed';
        const library = new Map(designer.designs().map(item => [item.id, item]));
        if (Object.keys(look).length) {
            const card = kit.element('article', '', 'jh-shop-card jh-side-card');
            const row = kit.element('div', '', 'jh-shop-actions');
            card.append(kit.element('strong', '种族的样貌'), kit.element('p', Object.entries(look).map(([key, value]) => `${key}：${value}`).join('；'), 'jh-side-lines'));
            if (store.lookId && library.has(store.lookId)) row.append(kit.marked('打开', () => actions.open(library.get(store.lookId)), 'jh-action', 'open-look'));
            row.append(fresh ? kit.armed('收回样貌', () => void actions.unlook(), 'unlook', '真的收回？') : held('留在这一局里'));
            card.append(row);
            box.append(card);
        }
        const ids = Object.keys(compiled).sort((one, two) => order.indexOf(compiled[one].类) - order.indexOf(compiled[two].类));
        if (!ids.length && !Object.keys(look).length) box.append(kit.element('p', '还没有编入设计。', 'jh-empty'));
        for (const id of ids) {
            const record = compiled[id];
            const item = library.get(id);
            const card = kit.element('article', '', 'jh-shop-card jh-side-card');
            const head = kit.element('div', '', 'jh-shop-card-head');
            head.append(kit.element('strong', record.名), kit.tag(DESIGNER_NAMES[record.类] ?? record.类));
            const bonus = Object.entries(record.效 ?? {}).map(([name, value]) => `${name} +${value}%`).join('、');
            card.append(head, kit.element('p', [bonus, first(record.文)].filter(Boolean).join(' · '), 'jh-side-lines'));
            const row = kit.element('div', '', 'jh-shop-actions');
            if (item) row.append(kit.marked('打开', () => actions.open(item), 'jh-action', 'open-' + id));
            row.append(fresh ? kit.armed('取下', () => void actions.remove(id), 'drop-' + id) : held('留在这一局里'));
            card.append(row);
            box.append(card);
        }
        return box;
    }

    // ---------- 设计库 ----------

    function libraryBox() {
        const all = designer.designs();
        const box = kit.group(`设计库（${all.length}）`, 'jh-side-library');
        if (new Set(all.map(item => item.pkg.design.designer)).size > 1) {
            const select = kit.element('select');
            select.setAttribute('aria-label', '设计库里只看哪一件设计器的');
            const every = kit.element('option', '全部设计器');
            every.value = '';
            select.append(every, ...[...new Set(all.map(item => item.pkg.design.designer))].map(id => {
                const option = kit.element('option', DESIGNER_NAMES[id] ?? id);
                option.value = id;
                return option;
            }));
            select.value = filter;
            if (select.value !== filter) filter = '';
            select.addEventListener('change', () => {
                filter = select.value;
                draw();
            });
            box.append(select);
        }
        const items = all.filter(item => !filter || item.pkg.design.designer === filter);
        for (const item of items) {
            const made = item.pkg.design;
            const card = kit.element('article', '', 'jh-shop-card jh-side-card');
            const head = kit.element('div', '', 'jh-shop-card-head');
            head.append(kit.element('strong', item.pkg.meta.name), kit.tag(DESIGNER_NAMES[made.designer] ?? made.designer), ...(item.remote ? [kit.tag('工坊')] : []));
            const bonus = (made.effects ?? []).map(one => one.term).join('、');
            card.append(head, kit.element('p', [bonus ? `加成：${bonus}` : '', first(item.pkg.meta.description) || first(item.pkg.meta.summary)].filter(Boolean).join(' · '), 'jh-side-lines'));
            const row = kit.element('div', '', 'jh-shop-actions');
            const kind = DESIGNER_NAMES[made.designer] ? made.designer : '';
            row.append(
                kit.marked('打开', () => actions.open(item), 'jh-action', 'open-' + item.id),
                kit.marked(actions.adoptLabel(kind), () => void actions.adopt(item), 'jh-action jh-primary', 'adopt-' + item.id),
                kit.marked('存成文件', () => actions.download('design', item), 'jh-action', 'save-' + item.id),
                kit.marked(item.remote ? '传新版本' : '传到工坊', () => void actions.upload('design', item), 'jh-action', 'send-' + item.id),
                ...(item.remote ? [
                    kit.marked('换封面', () => pickCover('design', item), 'jh-action', 'cover-' + item.id),
                    kit.armed('去掉封面', () => void actions.uncover('design', item), 'uncover-' + item.id),
                ] : []),
                kit.armed('删除', () => void actions.drop('design', item), 'drop-' + item.id),
            );
            card.append(row);
            box.append(card);
        }
        if (!all.length) box.append(kit.element('p', '设计库是空的。在设计器里做出来一件，点「存进设计库」。', 'jh-empty'));
        else if (!items.length) box.append(kit.element('p', '这件设计器名下还没有存过设计。', 'jh-empty'));
        box.append(kit.marked('从文件读进', () => file.click(), 'jh-action', 'import'));
        return box;
    }

    // ---------- 自建的部件 ----------

    function partsBox() {
        const all = designer.components();
        const box = kit.group(`自建的部件（${all.length}）`, 'jh-side-parts');
        for (const item of all) {
            const body = item.pkg.component;
            const card = kit.element('article', '', 'jh-shop-card jh-side-card');
            const head = kit.element('div', '', 'jh-shop-card-head');
            head.append(kit.element('strong', item.pkg.meta.name), kit.tag(`${DESIGNER_NAMES[body.designer] ?? body.designer} · ${actions.slotName(body.designer, body.slot)}`));
            card.append(head, kit.element('p', [body.requires?.length ? `要${body.requires.map(ref => `「${actions.nameOf(ref)}」`).join('')}` : '不要节点', first(item.pkg.meta.summary)].filter(Boolean).join(' · '), 'jh-side-lines'));
            const row = kit.element('div', '', 'jh-shop-actions');
            row.append(
                kit.marked('改', () => void actions.editComponent(item), 'jh-action', 'edit-' + item.id),
                kit.marked('存成文件', () => actions.download('component', item), 'jh-action', 'save-' + item.id),
                kit.marked(item.remote ? '传新版本' : '传到工坊', () => void actions.upload('component', item), 'jh-action', 'send-' + item.id),
                ...(item.remote ? [
                    kit.marked('换封面', () => pickCover('component', item), 'jh-action', 'cover-' + item.id),
                    kit.armed('去掉封面', () => void actions.uncover('component', item), 'uncover-' + item.id),
                ] : []),
                kit.armed('删除', () => void actions.drop('component', item), 'drop-' + item.id),
            );
            card.append(row);
            box.append(card);
        }
        if (!all.length) box.append(kit.element('p', '还没有自己写的部件。在底板上点一个点位，那一块底下有「写一个自己的」。', 'jh-empty'));
        box.append(kit.marked('从文件读进', () => file.click(), 'jh-action', 'import-part'));
        return box;
    }

    return { draw };
}
