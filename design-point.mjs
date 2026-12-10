// 进化科研台 · 点位旁边的那一块
//
// 底板上点了一下点位，旁边浮出来的那一块：这一处眼下选的是什么、现在选得上什么、还没解锁的是什么，底下是「写一个自己的」。
// 自己写的部件只填文字：名字、一句话简介、需要哪些节点（树上的，或这一局长出来的新枝）；存进自建的部件库，当下就用在这一处。
//
//   show    点了哪一处
//   edit    改自建部件库里的哪一件（从右边那一栏来的）：在这一件用的那个部位上打开写着的那一块
// 草稿是唯一的一份：选了什么直接写回草稿，再请外面重算核对与底板上的字；这里不另存状态。

import { COMPONENT_FORMAT, COMPONENT_SCHEMA, LIMITS, checkComponent, packageOfComponent } from './design.mjs';
import { newId } from './designer.mjs';
import { bodyOf, optionsFor, picked } from './designer-model.mjs';
import { createNodePicker } from './node-picker.mjs';

export function createPointPanel({ designer, kit, panel, get, game, customs, context, saveComponent, close, changed }) {
    const { element } = kit;
    let active = '';
    // 正在写着的那一件自建的部件：libraryId 是它在自建部件库里的编号，空串是新写的。
    let editing = null;

    function head(title, label, action) {
        const box = element('header', '', 'jh-point-head');
        box.append(element('h2', title), kit.glyph('×', label, action));
        return box;
    }

    function show(slotId) {
        active = slotId;
        editing = null;
        draw();
        panel.focus({ preventScroll: true });
    }

    function edit(item) {
        editing = { libraryId: item.id };
        active = item.pkg.component.slot;
        draw();
    }

    function draw() {
        const slot = designer.slots.find(item => item.id === active);
        if (!slot) return;
        panel.replaceChildren();
        panel.setAttribute('aria-label', `${slot.name}：这一处能选的`);
        if (editing) return drawEditor(slot);
        const choice = picked(designer, get(), slot.id);
        panel.append(head(slot.name, `收起「${slot.name}」`, close));
        if (slot.note) panel.append(element('p', slot.note, 'jh-point-note'));

        const now = element('p', '', 'jh-point-now');
        now.append(element('span', choice.kind === 'none' ? (slot.optional ? '还没有选' : '必选，还没有选') : `现在：${choice.text || '默认的样子'}`));
        if (choice.kind !== 'none') now.append(kit.button('不选了', () => choose(''), 'jh-action'));
        panel.append(now);

        const { open, locked } = optionsFor(designer, slot, { ...game(), customs: customs() });
        const list = element('div', '', 'jh-point-list');
        list.setAttribute('role', 'group');
        list.setAttribute('aria-label', `${slot.name}选得上的`);
        // 种族的每个部位有默认的样子：列在头一个。
        if (slot.default) list.append(rowOf(slot, { id: 'default', kind: 'style', name: '默认的样子', summary: slot.default }, choice));
        for (const row of open) list.append(rowOf(slot, row, choice));
        if (locked.length) {
            const box = element('details', '', 'jh-point-locked');
            box.append(element('summary', `还没解锁的（${locked.length}）`));
            for (const row of locked) {
                const control = kit.button('', () => {}, 'jh-choice');
                control.disabled = true;
                control.classList.toggle('jh-choice-long', row.why.length > 60);
                control.append(element('b', row.name), element('small', row.why));
                box.append(control);
            }
            list.append(box);
        }
        if (!list.children.length) list.append(element('p', '这一处现在没有选得上的。', 'jh-empty'));
        panel.append(list, kit.button('写一个自己的', () => {
            editing = { libraryId: '' };
            draw();
        }, 'jh-action jh-point-write'));
    }

    // 一行选得上的：名字、一句话，选中的按下去。自建的部件旁边多一颗「改」。一句话写得长的，字放大一号。
    function rowOf(slot, row, choice) {
        const wrap = element('div', '', 'jh-choice-row');
        const control = kit.button('', () => choose(row.id, row), 'jh-choice');
        control.dataset.key = 'take-' + row.id;
        control.setAttribute('aria-pressed', String(choice.kind !== 'none' && choice.id === row.id));
        control.classList.toggle('jh-choice-long', (row.summary ?? '').length > 60);
        control.append(element('b', row.name));
        if (row.summary) control.append(element('small', row.summary));
        wrap.append(control);
        if (row.kind === 'custom') {
            wrap.append(kit.marked('改', () => {
                editing = { libraryId: row.libraryId };
                draw();
            }, 'jh-action jh-choice-edit', 'edit-' + row.id));
        }
        return wrap;
    }

    // 选定了：写回草稿。自建的部件整份带在设计里，别人拿去也用得上。传空串是不选了。
    function choose(id, row) {
        const next = get();
        if (!id) delete next.design.slots[active];
        else {
            if (row?.kind === 'custom') {
                const item = customs().find(one => one.id === row.libraryId);
                if (item && !next.design.customs.some(one => one.id === item.pkg.component.id)) next.design.customs.push(bodyOf(item));
            }
            next.design.slots[active] = id;
        }
        changed();
        kit.keepFocus(panel, draw);
    }

    // 写一个自己的，或者改一件：名字、一句话简介、需要的节点。存进自建部件库，当下就用在这一处。
    function drawEditor(slot) {
        const item = editing.libraryId ? customs().find(one => one.id === editing.libraryId) : null;
        const body = item ? bodyOf(item) : null;
        const note = element('p', '', 'jh-field-hint jh-form-note');
        note.setAttribute('role', 'alert');
        const form = element('form', '', 'jh-point-form');
        const name = kit.input('text', body?.name ?? '', '部件的名字', { maxlength: String(LIMITS.componentName), autocomplete: 'off', required: '' });
        const summary = kit.input('text', body?.summary ?? '', '一句话简介', { maxlength: String(LIMITS.summary), autocomplete: 'off' });
        const picker = createNodePicker({ kit, nodes: game().nodes, grown: game().grown, value: body?.requires ?? [], many: true, label: '需要的节点' });
        const keep = kit.button(item ? '存下改动' : '用上这一件', () => {}, 'jh-action jh-primary');
        keep.type = 'submit';
        form.addEventListener('submit', event => {
            event.preventDefault();
            void submit();
        });
        const actions = element('div', '', 'jh-shop-actions');
        actions.append(kit.button('取消', () => {
            editing = null;
            draw();
        }, 'jh-action'), keep);
        form.append(
            head(`${item ? '改一个自己的' : '写一个自己的'}「${slot.name}」`, '收起这一块', () => {
                editing = null;
                draw();
            }),
            kit.field('名字', name, `至多 ${LIMITS.componentName} 个字。`),
            kit.field('一句话简介（可省）', summary, `至多 ${LIMITS.summary} 个字。`),
            kit.field('需要的节点（可省）', picker.el, '这一局掌握了它们，这个部件才选得上；可以是树上的节点，也可以是这一局长出来的新枝。'),
            note,
            actions,
        );
        panel.append(form);
        name.focus({ preventScroll: true });

        async function submit() {
            const pkg = {
                format: COMPONENT_FORMAT, schema: COMPONENT_SCHEMA,
                meta: { name: name.value, summary: summary.value, author: get().meta.author },
                component: { id: item ? item.pkg.component.id : newId(), designer: designer.id, slot: slot.id, requires: picker.value() },
            };
            const checked = checkComponent(pkg, context());
            if (checked.problems.length) {
                note.textContent = checked.problems[0];
                return;
            }
            for (const control of form.elements) control.disabled = true;
            try {
                const saved = await saveComponent(packageOfComponent(checked), editing.libraryId);
                // 这一件当下就用在这个部位上；设计里带着的那一份跟着换。
                const fresh = bodyOf(saved);
                const next = get();
                const at = next.design.customs.findIndex(one => one.id === fresh.id);
                if (at >= 0) next.design.customs[at] = fresh;
                else next.design.customs.push(fresh);
                next.design.slots[slot.id] = fresh.id;
                editing = null;
                changed();
                draw();
            } catch (error) {
                note.textContent = error.message;
                for (const control of form.elements) control.disabled = false;
            }
        }
    }

    return { show, edit, hide: () => { active = ''; editing = null; }, slot: () => active };
}
