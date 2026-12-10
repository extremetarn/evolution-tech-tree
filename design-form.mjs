// 进化科研台 · 设计里用文字写的几栏
//
// 一件设计里写出来的部分：名字、题目、作者、简介、整体说明、对文明的加成与门槛、各设计器自己的文字栏、配色。
// 各件设计器的重点不一样，这里的次序跟着变：奇观与巨构把整体说明与加成排在最前面；节日把时日、来历与习俗排在最前面；
// 种族以底板上的点位为主，这里只有名字与色域。
//
// 草稿是唯一的一份（designer-model.mjs）：输入框一有改动就写回草稿，再请外面重算核对与底板上的字；这里不另存状态。
// 跟着这一局变的几处（题目的门槛、加成的合计、色域的小牌）由 redraw 重画；输入框不动，焦点与光标留在原处。
// game() 给出这一局的处境：mastered 是已掌握的节点（还没有这一局时是 null），origin 是起源环境，scope 是加成算在哪一档词条上。

import { LIMITS } from './design.mjs';
import { effectValue, effectsTotal, subjectOf } from './designer-model.mjs';
import { createNodePicker } from './node-picker.mjs';

const PLACEHOLDERS = { species: '例如 苔原的狐耳', building: '例如 干栏飞檐', wonder: '例如 大河圣坛', festival: '例如 长冬节', megastructure: '例如 环星之眼' };
const TALES = {
    wonder: '必写。写它整体是什么样子：立在哪里、有多大、远远看去是什么样子、走进去是什么样子、人们怎么用它。',
    megastructure: '必写。写它整体是什么样子：悬在哪里、有多大、靠近了看是什么样子、里面是什么、它日夜在做着什么。',
};
const same = (one, two) => JSON.stringify(one) === JSON.stringify(two);

// 几栏文字的小标题：时日、来历与习俗。名字里已经带着「与」的，或者不止三栏的，只用顿号隔开。
function titleOf(names) {
    if (names.some(name => name.includes('与')) || names.length > 3) return names.join('、');
    return names.length > 1 ? `${names.slice(0, -1).join('、')}与${names.at(-1)}` : names[0];
}

export function createDesignForm({ designer, kit, get, changed, game }) {
    const { element, button, input, textarea, field, group, glyph } = kit;
    const draft = get();
    const root = element('div', '', 'jh-form');
    // 跟着这一局变的几处。
    const draws = [];
    const most = (field_, all = LIMITS.text) => Math.min(field_.max, all);

    // ---------- 名字、题目、作者、简介 ----------

    const who = group('名字与简介', 'jh-form-who');
    const grid = element('div', '', 'jh-shop-fields');
    const name = input('text', draft.meta.name, '名字', { maxlength: String(LIMITS.name), placeholder: PLACEHOLDERS[designer.id] ?? '', autocomplete: 'off' });
    name.addEventListener('input', () => {
        get().meta.name = name.value;
        changed();
    });
    grid.append(field('名字', name, `至多 ${LIMITS.name} 个字。`));

    let subject = null;
    if (designer.subjects.length) {
        const note = element('p', '', 'jh-field-hint jh-form-note');
        note.setAttribute('role', 'status');
        subject = element('select');
        subject.setAttribute('aria-label', '题目');
        subject.addEventListener('change', () => {
            const next = get();
            const before = next.design.subject ?? '';
            next.design.subject = subject.value;
            // 名字跟着题目走：名字空着，或者写的还是上一个题目的名字。
            if (subject.value && (!next.meta.name || next.meta.name === before)) next.meta.name = subject.value;
            name.value = next.meta.name;
            changed();
        });
        const wrap = field('题目', subject, '取自已知的题目，解锁它的节点就是这一件的门槛；留空是自拟，名字就是它的名字。');
        wrap.append(note);
        grid.append(wrap);

        function drawSubject() {
            const current = get().design.subject ?? '';
            const { mastered, nameOf } = game();
            subject.replaceChildren();
            const own = element('option', '自拟题目');
            own.value = '';
            subject.append(own);
            for (const item of designer.subjects) {
                // 已知的题目在这一局过不了门槛的：选不了，名字后面写着还差什么。还没开局、或者题目自己不带门槛的，都选得上。
                const left = mastered ? item.unlock.filter(ref => !mastered.has(ref)) : [];
                const locked = Boolean(mastered) && item.unlock.length > 0 && left.length === item.unlock.length;
                const option = element('option', item.name + (locked ? `（要${left.map(nameOf).join('或')}）` : ''));
                option.value = item.name;
                option.disabled = locked;
                subject.append(option);
            }
            subject.value = current;
            const chosen = subjectOf(designer, current);
            note.textContent = !chosen.known ? ''
                : !chosen.subject.unlock.length ? '这个题目没有自带的门槛：要在「门槛」里挑一个解锁它的节点。'
                    : `题目「${current}」的门槛：${chosen.subject.unlock.map(nameOf).join(' 或 ')}${mastered ? (chosen.subject.unlock.some(ref => mastered.has(ref)) ? '，这一局已经掌握。' : '，这一局还没有掌握。') : ''}`;
        }
        draws.push(drawSubject);
        drawSubject();
    }

    const author = input('text', draft.meta.author, '作者名', { maxlength: String(LIMITS.author), placeholder: '署在这件设计上的名字', autocomplete: 'off' });
    author.addEventListener('input', () => {
        get().meta.author = author.value;
        changed();
    });
    grid.append(field('作者', author, `署在这件设计上的名字，至多 ${LIMITS.author} 个字。`));
    const summary = input('text', draft.meta.summary, '一句话简介', { maxlength: String(LIMITS.summary), placeholder: '给用的人看：这一件是什么', autocomplete: 'off' });
    summary.addEventListener('input', () => {
        get().meta.summary = summary.value;
        changed();
    });
    grid.append(field('一句话简介（可省）', summary, `至多 ${LIMITS.summary} 个字。`));
    who.append(grid);
    root.append(who);

    // ---------- 整体说明：奇观与巨构的重点 ----------

    if (designer.description) {
        const tale = group('整体说明', 'jh-form-tale');
        const area = textarea(draft.meta.description, '整体说明', { rows: 12 });
        const count = element('p', '', 'jh-field-hint jh-form-count');
        count.setAttribute('role', 'status');
        const meter = () => {
            count.textContent = `${area.value.length} / ${LIMITS.description}`;
            count.classList.toggle('is-over', area.value.length > LIMITS.description);
        };
        area.addEventListener('input', () => {
            get().meta.description = area.value;
            meter();
            changed();
        });
        meter();
        tale.append(area, element('p', `${TALES[designer.id] ?? '必写。'}每段至多 ${LIMITS.text} 个字，合计至多 ${LIMITS.description} 个字。`, 'jh-field-hint'), count);
        root.append(tale);
    }

    // ---------- 对文明的加成与门槛：奇观与巨构 ----------

    if (designer.effects) {
        root.append(effectsBox(), gateBox());
    }

    function effectsBox() {
        const table = designer.effects;
        const box = group('对文明的加成', 'jh-form-effects');
        const meter = element('p', '', 'jh-form-meter');
        meter.setAttribute('role', 'status');
        const idle = element('p', '', 'jh-field-hint jh-form-note');
        idle.setAttribute('role', 'status');
        const rows = element('div', '', 'jh-effect-rows');
        const add = button('再加一项', () => {
            const list = get().design.effects;
            list.push({ term: table.terms.map(item => item.name).find(term => !list.some(one => one.term === term)) ?? '', size: '小' });
            changed();
            draw();
            rows.querySelector('.jh-effect-row:last-child select')?.focus({ preventScroll: true });
        }, 'jh-action');
        const stars = table.terms.filter(item => item.scope === 'stars').map(item => item.name);
        box.append(
            element('p', `从效果词表里选，产出与增速各算一样：${table.terms.filter(item => item.scope === 'civil').map(item => item.name).join('、')}是文明幕的词条，${stars.join('、')}是星海幕的词条。这一局至多编入 ${table.cap} 件。`, 'jh-field-hint'),
            meter, idle, rows, add,
        );

        function row(item, at) {
            const line = element('div', '', 'jh-effect-row');
            const term = element('select');
            term.setAttribute('aria-label', `第 ${at + 1} 项加成的词条`);
            for (const [scope, label] of [['civil', '文明幕'], ['stars', '星海幕']]) {
                const bucket = element('optgroup');
                bucket.label = label;
                for (const entry of table.terms.filter(one => one.scope === scope)) {
                    const option = element('option', `${entry.name} · ${entry.desc}`);
                    option.value = entry.name;
                    option.disabled = get().design.effects.some((other, index) => index !== at && other.term === entry.name);
                    bucket.append(option);
                }
                term.append(bucket);
            }
            term.value = item.term;
            term.addEventListener('change', () => {
                get().design.effects[at].term = term.value;
                changed();
                draw();
            });
            const size = element('select');
            size.setAttribute('aria-label', `第 ${at + 1} 项加成的幅度`);
            for (const grade of Object.keys(table.grades)) {
                const option = element('option', `${grade}（+${effectValue(designer, grade)}%）`);
                option.value = grade;
                size.append(option);
            }
            size.value = item.size;
            size.addEventListener('change', () => {
                get().design.effects[at].size = size.value;
                changed();
                draw();
            });
            const remove = glyph('×', `移除第 ${at + 1} 项加成`, () => {
                get().design.effects.splice(at, 1);
                changed();
                draw();
                add.focus({ preventScroll: true });
            });
            line.append(term, size, remove);
            return line;
        }

        function draw() {
            const list = get().design.effects;
            rows.replaceChildren(...list.map(row));
            const total = effectsTotal(designer, list);
            meter.textContent = `合计 ${total} / ${table.budget}${total > table.budget ? '，超了' : ''} · 至多 ${table.max} 项 · 小 +${effectValue(designer, '小')}%、中 +${effectValue(designer, '中')}%、大 +${effectValue(designer, '大')}%`;
            meter.classList.toggle('is-over', total > table.budget);
            add.hidden = list.length >= table.max;
            // 星海幕的词条在文明幕先不起作用。
            const asleep = list.filter(item => stars.includes(item.term)).map(item => item.term);
            idle.textContent = asleep.length && game().scope === 'civil' ? `「${asleep.join('、')}」要到星海幕才起作用，这一局现在是文明幕。` : '';
        }
        draws.push(draw);
        draw();
        return box;
    }

    // 门槛：带加成的奇观与巨构不能白给。已知的题目自带一道，这里挑的是另加的一道；自拟的题目全靠这里。
    function gateBox() {
        const box = group('门槛', 'jh-form-gate');
        const note = element('p', '', 'jh-field-hint');
        const picker = createNodePicker({
            kit, nodes: game().nodes, grown: game().grown, many: false, label: '解锁它的节点',
            value: draft.design.unlock ? [draft.design.unlock] : [],
            change: refs => {
                const next = get();
                if (refs.length) next.design.unlock = refs[0];
                else delete next.design.unlock;
                changed();
                draw();
            },
        });
        function draw() {
            const { mastered, nameOf } = game();
            const chosen = subjectOf(designer, get().design.subject ?? '');
            const ref = get().design.unlock ?? '';
            note.textContent = chosen.known && chosen.subject.unlock.length
                ? `题目「${chosen.name}」自带的门槛：${chosen.subject.unlock.map(nameOf).join(' 或 ')}。这里再挑一个，就是另加一道。`
                : '这一件带加成，要有解锁它的节点。';
            if (ref) note.textContent += ` 现在写的是「${nameOf(ref)}」${mastered ? (mastered.has(ref) ? '，这一局已经掌握。' : '，这一局还没有掌握。') : ''}。`;
        }
        draws.push(draw);
        box.append(note, picker.el);
        draw();
        return box;
    }

    // ---------- 各设计器自己的文字栏 ----------

    if (designer.text.length) {
        const words = group(titleOf(designer.text.map(item => item.name)), 'jh-form-words');
        const stack = element('div', '', 'jh-form-texts');
        for (const item of designer.text) {
            const control = input('text', draft.design.text?.[item.id] ?? '', item.name, { maxlength: String(most(item)), autocomplete: 'off' });
            control.addEventListener('input', () => {
                const text = get().design.text;
                if (control.value) text[item.id] = control.value;
                else delete text[item.id];
                changed();
            });
            stack.append(field(item.name + (item.required ? '（必写）' : ''), control, [item.note, `至多 ${most(item)} 个字。`].filter(Boolean).join('。')));
        }
        words.append(stack);
        root.append(words);
    }

    // ---------- 配色：色域是文字的选择 ----------

    if (designer.channels.length) {
        const box = group(designer.palettes?.length ? '色域' : '配色', 'jh-form-colors');
        let palette = null;
        if (designer.palettes?.length) {
            palette = element('select');
            palette.setAttribute('aria-label', '照起源环境配色');
            const none = element('option', '不套色域');
            none.value = '';
            palette.append(none, ...designer.palettes.map(item => {
                const option = element('option', item.name);
                option.value = item.id;
                return option;
            }));
            palette.addEventListener('change', () => {
                const chosen = designer.palettes.find(item => item.id === palette.value);
                get().design.colors = chosen ? structuredClone(chosen.colors) : {};
                drawColors();
                changed();
            });
            box.append(field('照起源环境配色', palette, `每个色域给每条通道备了几个颜色，套上之后可以再挑；每条至多选 ${LIMITS.colors} 个。`));
        }
        const stack = element('div', '', 'jh-form-swatches');
        const channels = [];
        for (const channel of designer.channels) {
            const row = element('div', '', 'jh-color-row');
            row.append(element('span', channel.name, 'jh-field-label'));
            const chips = element('div', '', 'jh-color-chips');
            chips.setAttribute('role', 'group');
            chips.setAttribute('aria-label', channel.name);
            for (const color of designer.colors[channel.id] ?? []) {
                const chip = button(color, () => toggle(channel.id, color), 'jh-color-chip');
                chip.dataset.key = `color-${channel.id}-${color}`;
                chips.append(chip);
            }
            row.append(chips);
            channels.push({ channel, chips });
            stack.append(row);
        }
        box.append(stack);
        root.append(box);

        function toggle(id, color) {
            const colors = get().design.colors;
            const list = [...(colors[id] ?? [])];
            const at = list.indexOf(color);
            if (at >= 0) list.splice(at, 1);
            else if (list.length < LIMITS.colors) list.push(color);
            else return;
            if (list.length) colors[id] = list;
            else delete colors[id];
            drawColors();
            changed();
        }

        function drawColors() {
            const colors = get().design.colors;
            for (const { channel, chips } of channels) {
                const list = colors[channel.id] ?? [];
                for (const chip of chips.children) {
                    const on = list.includes(chip.textContent);
                    chip.setAttribute('aria-pressed', String(on));
                    chip.disabled = !on && list.length >= LIMITS.colors;
                }
            }
            if (palette) {
                palette.value = designer.palettes.find(item => designer.channels.every(channel => same(colors[channel.id] ?? [], item.colors[channel.id] ?? [])))?.id ?? '';
            }
        }
        draws.push(drawColors);
        drawColors();
    }

    return { el: root, redraw: () => draws.forEach(draw => draw()), focus: () => name.focus({ preventScroll: true }) };
}
