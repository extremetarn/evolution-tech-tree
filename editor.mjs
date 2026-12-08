// 进化科研台 · 分支编辑器
//
// 创意工坊里「我的分支」那一页写着的那一半：自己写一支分支，边写边核对，存进本机、启用到这一局、传到工坊、下载成文件。
// 草稿与分支包的换算、从树上的一个节点起头、毛病指到哪一栏，都在 editor-model.mjs；这里是界面。
//
//   起头   时代盘上点一个节点选「从这里长一支」，或者在这一页从树上挑一个：新节点的类型、时代、泳道、前置、花费都替它想好
//   节点   一张卡一个节点：编号、名字、类型、时代、泳道、花费、别名、效果、前置、解锁出来的东西、释义与档案正文
//   核对   边写边核对（与服务端同一套规矩）；逐条的毛病点一行就到出问题的那一栏
//   存     停笔一小会儿自动存进本机的清单；还没开局、这一支启用着的话，装着的跟着换成最新的一版
//   出件   启用到这一局、传到工坊（传过一回的，往后是给它传新版本）、下载成分支文件

import { LIMITS, TYPE_NAMES, scopeOf } from './branch.mjs';
import { blankDraft, check, draftOf, erasFor, lanesFor, locate, packageOf, parentsFor, seedNode, termsFor } from './editor-model.mjs';
import { keepLocal, linkLocal, newBranchId } from './workshop.mjs';

const NAME = '进化科研台';
const TYPES = Object.entries(TYPE_NAMES);
// 停笔多久核对一回、多久存一回（毫秒）。
const CHECK_IN = 250;
const SAVE_IN = 3000;
const wide = wrap => (wrap.classList.add('jh-field-span'), wrap);

export function createEditor({ main, kit }) {
    const { element, marked, armed, input, field, group, badge, fail, workshop, keepFocus } = kit;
    // 正在写的：这一支在本机清单里的编号、草稿、上回存进本机的那一份、两只定时器、最近一次核对的结果。
    const writing = { id: '', draft: null, stored: '', check: 0, save: 0, touched: false, result: { problems: [], kind: '', whole: false } };
    // 每张节点卡挑树上原有的节点当前置时选着的时代，按节点的编号记。
    const eras = new Map();
    let parts = {};
    // 存盘排着队来：前一回还没存完，后一回等它。
    let queue = Promise.resolve();
    // 已经收起、删掉的那几支：排着队还没轮到存的那一回，轮到时就不存了。
    const closed = new Set();

    const find = key => (key ? main.querySelector(`[data-key="${CSS.escape(key)}"]`) : null);
    const name = () => String(writing.draft?.meta.name ?? '').trim() || '这支分支';

    // ---------- 控件 ----------

    // 一个输入框，写着草稿里的一栏：改一下就记下，过一会儿核对与存盘。
    function typed(type, value, label, keyName, set, extra = {}) {
        const control = input(type, value, label, extra);
        control.dataset.key = keyName;
        control.addEventListener('input', () => {
            set(control.value);
            touch();
        });
        return control;
    }

    function area(value, label, keyName, set, rows = 3) {
        const control = element('textarea');
        control.rows = rows;
        control.value = value ?? '';
        control.setAttribute('aria-label', label);
        control.dataset.key = keyName;
        control.addEventListener('input', () => {
            set(control.value);
            touch();
        });
        return control;
    }

    // 一个下拉框，跟着草稿里的一栏。placeholder 写着时头一项是空的。
    function chosen(value, entries, label, keyName, onChange, placeholder = '') {
        const control = element('select');
        control.setAttribute('aria-label', label);
        control.dataset.key = keyName;
        for (const [optionValue, text] of placeholder ? [['', placeholder], ...entries] : entries) {
            const option = element('option', text);
            option.value = optionValue;
            control.append(option);
        }
        control.value = value;
        if (!entries.some(([optionValue]) => optionValue === value)) control.value = placeholder ? '' : (entries[0]?.[0] ?? '');
        control.addEventListener('change', () => onChange(control.value));
        return control;
    }

    // 时代的下拉：按幕分组。飞升挂不了东西，不在里头。
    function eraChoice(value, keyName, onChange) {
        const contract = kit.contract();
        const control = element('select');
        control.setAttribute('aria-label', '时代');
        control.dataset.key = keyName;
        const blank = element('option', '选一个时代');
        blank.value = '';
        control.append(blank);
        for (const act of contract.acts ?? []) {
            const within = erasFor(contract).filter(era => era.act === act.id);
            if (!within.length) continue;
            const opt = element('optgroup');
            opt.label = act.name;
            for (const era of within) {
                const option = element('option', era.name);
                option.value = era.id;
                opt.append(option);
            }
            control.append(opt);
        }
        control.value = value;
        control.addEventListener('change', () => onChange(control.value));
        return control;
    }

    // 树上的节点挑成一串下拉的选项：按泳道分组。
    function nodeOptions(control, nodes) {
        const lanes = new Map();
        for (const node of nodes) {
            if (!lanes.has(node.field)) lanes.set(node.field, []);
            lanes.get(node.field).push(node);
        }
        for (const [lane, within] of lanes) {
            const opt = element('optgroup');
            opt.label = kit.index().catalog.lanes?.[lane]?.name ?? lane;
            for (const node of within) {
                const option = element('option', node.name);
                option.value = node.id;
                opt.append(option);
            }
            control.append(opt);
        }
    }

    // 攒出一个小标题：效果、前置、解锁出来的东西。
    function sub(title, hint) {
        const box = element('section', '', 'jh-edit-sub');
        const head = element('div', '', 'jh-edit-sub-head');
        head.append(element('h4', title, 'jh-edit-sub-title'), element('span', hint, 'jh-field-hint'));
        box.append(head);
        return box;
    }

    // ---------- 核对、存盘 ----------

    function touch() {
        writing.touched = true;
        clearTimeout(writing.check);
        writing.check = setTimeout(runCheck, CHECK_IN);
        clearTimeout(writing.save);
        writing.save = setTimeout(() => void store(true), SAVE_IN);
    }

    function runCheck() {
        if (!writing.draft) return;
        writing.result = check(writing.draft, kit.contract());
        drawCheck();
        drawActions();
    }

    // 存进本机：显式点「存到本机」，或者停笔一小会儿。存不下（本机满了）说一声，草稿还在面板里。
    // 返回清单上的那一份；没存成是 null。还没开局、这一支启用着的：装着的跟着换成最新的一版。
    async function store(quiet = true) {
        clearTimeout(writing.save);
        if (!writing.draft) return null;
        const id = writing.id;
        closed.delete(id);
        const pkg = packageOf(writing.draft);
        const stamp = JSON.stringify(pkg);
        const same = stamp === writing.stored;
        let item = same ? workshop.local().find(one => one.id === id) ?? null : null;
        if (!same) {
            // 排在前面那几回后面存：清单按先后一层层改，不会旧的盖掉新的。
            const step = queue.catch(() => {}).then(async () => {
                // 排到它的时候这一支已经收起或删掉了，就不存了。
                if (closed.has(id)) return;
                await workshop.save({ local: keepLocal(workshop.local(), id, pkg) });
            });
            queue = step;
            try {
                await step;
            } catch (error) {
                console.warn(NAME, error);
                if (!quiet && writing.id === id) kit.report('没有存到本机：' + error.message, [], true);
                return null;
            }
            item = workshop.local().find(one => one.id === id) ?? null;
            // 标签上「我的分支」的计数、清单里的那几样跟着变。
            kit.frame();
        }
        if (closed.has(id)) return item;
        if (writing.id === id && writing.draft) {
            writing.stored = stamp;
            drawActions();
        }
        // 还没开局、这一支启用着的：装着的跟着换成最新的一版。换不了（这一版改得不合法了）就留着原先那一版。
        if (item && kit.fresh() && kit.stateOf(id)) await kit.renew(item);
        return item;
    }

    // ---------- 整页 ----------

    function render() {
        parts = {};
        main.replaceChildren();
        // 顶上：回清单、这一支的名字、出件的几颗按钮。
        const bar = element('div', '', 'jh-edit-bar');
        parts.title = element('h2', name(), 'jh-edit-title');
        parts.actions = element('div', '', 'jh-shop-actions');
        bar.append(marked('← 我的分支', () => void leave(), 'jh-action', 'write-back'), parts.title, parts.actions);
        parts.saved = element('p', '', 'jh-edit-saved');
        parts.saved.setAttribute('role', 'status');

        // 核对：一句话，底下是逐条的毛病。
        const box = element('section', '', 'jh-edit-check');
        box.append(element('h3', '核对', 'jh-section-title'));
        parts.verdict = element('p', '', 'jh-shop-verdict');
        parts.verdict.setAttribute('role', 'status');
        parts.verdict.tabIndex = -1;
        parts.problems = element('ul', '', 'jh-report-list');
        parts.problemsBox = element('details', '', 'jh-edit-problem-box');
        parts.problemsBox.append(element('summary', '逐条看'), parts.problems);
        box.append(parts.verdict, parts.problemsBox);

        parts.meta = metaSection();
        const nodes = group('节点', 'jh-edit-nodes');
        parts.nodeTitle = nodes.querySelector('.jh-section-title');
        parts.nodeTitle.dataset.key = 'node-title';
        parts.nodeTitle.tabIndex = -1;
        parts.nodeTools = element('p', '', 'jh-sprout-note');
        parts.nodeAdd = marked('加一个节点', () => addNode(), 'jh-action', 'node-add');
        parts.nodes = element('div', '', 'jh-shop-stack');
        nodes.append(parts.nodeTools, picker(), parts.nodes, parts.nodeAdd);
        parts.lore = loreSection();
        main.append(bar, parts.saved, box, parts.meta, nodes, parts.lore);
        drawNodeTools();
        drawNodes();
        drawCheck();
        drawActions();
    }

    function metaSection() {
        const meta = writing.draft.meta;
        const box = group('这一支分支', 'jh-edit-meta');
        const grid = element('div', '', 'jh-shop-fields jh-edit-grid');
        const title = typed('text', meta.name, '分支的名字', 'meta-name', value => {
            meta.name = value;
            if (parts.title) parts.title.textContent = value.trim() || '一支新分支';
        }, { maxlength: String(LIMITS.name) });
        grid.append(
            field('分支的名字', title, `至多 ${LIMITS.name} 个字。`),
            field('作者', typed('text', meta.author, '作者名', 'meta-author', value => { meta.author = value; }, { maxlength: String(LIMITS.author) }), '署在分支上的名字，至多 24 个字。'),
            wide(field('一句话简介', typed('text', meta.summary, '一句话简介', 'meta-summary', value => { meta.summary = value; }, { maxlength: String(LIMITS.summary) }),
                `至多 ${LIMITS.summary} 个字：这支分支讲的是什么。`)),
            wide(field('说明', area(meta.description, '说明', 'meta-description', value => { meta.description = value; }, 4),
                '可省。写给用的人看：怎么想出来的、适合什么样的局面。至多 8 段，每段 300 字。')),
        );
        box.append(grid);
        return box;
    }

    // 从树上挑一个节点，长一个挂在它下面的新节点：先选时代，再从那个时代的节点里挑。
    function picker() {
        const box = element('div', '', 'jh-edit-row jh-edit-pick');
        const pick = { era: kit.era() };
        const eraSelect = eraChoice(pick.era, 'pick-era', value => {
            pick.era = value;
            fill();
        });
        const nodeSelect = element('select');
        nodeSelect.setAttribute('aria-label', '树上的节点');
        nodeSelect.dataset.key = 'pick-node';
        // 还没选时代、还没挑节点的时候，长不了一个：按钮点不了。
        const go = marked('长一个挂在它下面的节点', () => {
            if (nodeSelect.value) addNode(nodeSelect.value, pick.era);
        }, 'jh-action', 'pick-go');
        go.disabled = true;
        nodeSelect.addEventListener('change', () => {
            go.disabled = !nodeSelect.value;
        });
        const fill = () => {
            nodeSelect.replaceChildren();
            // 这个时代的节点，按泳道排；工坊分支挂上来的不挑（它不在树上，当前置指不到）。
            const nodes = pick.era ? kit.index().nodes.filter(node => node.era === pick.era && !node.workshop) : [];
            if (nodes.length) nodeOptions(nodeSelect, nodes);
            else {
                // 没选时代，或者这个时代的树上没有能挂的节点：栏里留着一句，不缩成空的一条。
                const blank = element('option', pick.era ? '这个时代的树上没有能挂的节点' : '先选时代');
                blank.value = '';
                nodeSelect.append(blank);
            }
            go.disabled = !nodeSelect.value;
        };
        fill();
        box.append(
            element('span', '从树上挑一个节点', 'jh-field-hint'),
            eraSelect,
            nodeSelect,
            go,
        );
        return box;
    }

    // ---------- 节点 ----------

    function drawNodeTools() {
        if (!parts.nodeTools) return;
        const count = writing.draft.nodes.length;
        parts.nodeTools.textContent = `${count} / ${LIMITS.nodes} 个节点。同一个节点上，几组前置都要满足，一组里满足任意一个就行。`;
        if (parts.nodeAdd) parts.nodeAdd.hidden = count >= LIMITS.nodes;
    }

    function drawNodes() {
        if (!parts.nodes) return;
        parts.nodes.replaceChildren(...writing.draft.nodes.map((node, at) => nodeCard(at, node)));
        drawNodeTools();
    }

    // 结构变了（加减、换类型、换时代）要整组重画，重画会换掉每一个输入框。焦点原先在谁身上就还给谁；
    // 原先那个没了（点的是一颗跟着换掉的按钮），落到 keys 里头一个还找得到的。
    function redraw(...keys) {
        const active = main.contains(document.activeElement) ? document.activeElement.dataset.key ?? '' : '';
        // 先落到点名的那一栏（新加的节点、换了类型的下拉）；点名的找不到了，才看原先焦点在哪。
        const wanted = [...new Set([...keys, active].filter(Boolean))];
        drawNodes();
        touch();
        for (const key of wanted) {
            const target = find(key);
            if (target) return target.focus();
        }
        return undefined;
    }

    // 名字、编号写完：别处指着它的标签跟着改。不重画——重画会换掉每一个输入框，正要点进去的那一栏就没了。
    const labelOf = ref => writing.draft.nodes.find(item => item.id === ref)?.name.trim() || kit.index().byId.get(ref)?.name || ref;
    function relabel() {
        for (const control of main.querySelectorAll('[data-ref]')) {
            control.textContent = labelOf(control.dataset.ref);
            control.setAttribute('aria-label', `去掉 ${control.textContent}`);
        }
        for (const control of main.querySelectorAll('[data-local]')) {
            const own = writing.draft.nodes.find(item => item.id === control.dataset.local);
            control.parentElement.querySelector('span').textContent = `${own?.name.trim() || '（还没有名字）'}（${control.dataset.local}）`;
        }
    }

    // 编号写完才认：换了编号，这支分支里指着旧编号的前置、这一页上按编号记的记号都跟着改。
    function renumber(node, control) {
        const next = control.value.trim();
        const before = node.id;
        if (next === before) return;
        node.id = next;
        for (const other of writing.draft.nodes) for (const ids of other.requires) ids.splice(0, ids.length, ...ids.map(ref => (ref === before ? next : ref)));
        // 页面上按编号记的：记号（data-key）、它指的那一个（data-ref、data-local）。
        for (const item of main.querySelectorAll(`[data-ref="${before}"]`)) item.dataset.ref = next;
        for (const item of main.querySelectorAll(`[data-local="${before}"]`)) item.dataset.local = next;
        for (const item of main.querySelectorAll(`[data-key$="-x-${before}"]`)) item.dataset.key = item.dataset.key.slice(0, -before.length) + next;
        for (const item of main.querySelectorAll(`[data-key$="-local-${before}"]`)) item.dataset.key = item.dataset.key.slice(0, -before.length) + next;
        if (eras.has(before)) {
            eras.set(next, eras.get(before));
            eras.delete(before);
        }
        relabel();
        touch();
    }

    // 加一个节点。from 是树上的一个节点：新节点挂在它下面，放在 era 里（没说就是时代盘眼下的时代），放不下这一类再放到那个节点自己的时代。
    function addNode(from = null, era = kit.era()) {
        if (writing.draft.nodes.length >= LIMITS.nodes) return;
        const made = seedNode(writing.draft, from ? kit.index().byId.get(from) : null, era, kit.contract());
        writing.draft.nodes.push(made);
        if (made.era) eras.set(made.id, made.era);
        redraw(`n${writing.draft.nodes.length - 1}-name`);
    }

    function removeNode(at) {
        const id = writing.draft.nodes[at].id;
        writing.draft.nodes.splice(at, 1);
        eras.delete(id);
        // 别的节点指着它的前置跟着去掉。
        for (const node of writing.draft.nodes) node.requires = node.requires.map(group => group.filter(ref => ref !== id)).filter(group => group.length);
        redraw(`n${at}-name`, `n${at - 1}-name`, 'node-add', 'node-title');
    }

    function moveNode(at, step) {
        const nodes = writing.draft.nodes;
        [nodes[at], nodes[at + step]] = [nodes[at + step], nodes[at]];
        redraw(`n${at + step}-up`);
    }

    function changeType(at, type) {
        const node = writing.draft.nodes[at];
        node.type = type;
        // 前置要同类：换了类型，原先挂的前置就不作数了。小类只有思想才有。
        node.requires = [];
        if (type !== 'thought') node.subtype = '';
        redraw(`n${at}-type`);
    }

    function changeEra(at, era) {
        const node = writing.draft.nodes[at];
        node.era = era;
        // 换了时代，泳道要重挑。
        node.lane = '';
        eras.set(node.id, era);
        redraw(`n${at}-era`);
    }

    // 花费的提示：照那个时代每轮的基准产出。
    const costHint = (node, era) => (!era ? '先选时代。'
        : node.type === 'part' ? `部件一般几十点进化点，至多 ${LIMITS.partCost}。`
            : `这个时代每轮的基准产出是 ${Object.entries(era.baseline ?? {}).map(([item, value]) => `${item} ${value}`).join('、') || '—'}，照着它定。`);

    function nodeCard(at, node) {
        const key = part => `n${at}-${part}`;
        const contract = kit.contract();
        const era = contract.eras.find(item => item.id === node.era) ?? null;
        const lanes = lanesFor(node.type, era);
        const box = element('article', '', 'jh-edit-node');

        const head = element('div', '', 'jh-shop-node-head jh-edit-node-head');
        const named = element('span', node.name.trim() || node.id, 'jh-sprout-note');
        const tools = element('div', '', 'jh-shop-actions');
        const up = marked('上移', () => moveNode(at, -1), 'jh-action', key('up'));
        up.disabled = at === 0;
        const down = marked('下移', () => moveNode(at, 1), 'jh-action', key('down'));
        down.disabled = at === writing.draft.nodes.length - 1;
        tools.append(up, down, armed('删掉这个节点', () => removeNode(at), key('drop'), '真的删掉？'));
        head.append(element('strong', `节点 ${at + 1}`), badge(node.type), named, tools);

        const grid = element('div', '', 'jh-shop-fields jh-edit-grid');
        // 编号：写完（焦点离开）才认，改了要动别处指着它的地方。
        const uid = typed('text', node.id, '编号', key('id'), () => {}, { maxlength: '32', spellcheck: 'false' });
        uid.addEventListener('change', () => renumber(node, uid));
        const title = typed('text', node.name, '名字', key('name'), value => {
            node.name = value;
            named.textContent = value.trim() || node.id;
        }, { maxlength: String(LIMITS.name) });
        title.addEventListener('change', relabel);
        const subtype = node.type === 'thought'
            ? chosen(node.subtype, (contract.subtypes ?? []).map(value => [value, value]), '小类', key('subtype'), value => { node.subtype = value; touch(); }, '选一个小类')
            : null;
        const lane = chosen(node.lane, lanes.map(code => [code, contract.lanes?.[code]?.name ?? code]), '泳道', key('lane'), value => { node.lane = value; touch(); },
            era ? (lanes.length ? '选一条泳道' : '这个时代没有合适的泳道') : '先选时代');
        if (!lanes.length) lane.disabled = true;
        const cost = typed('number', node.cost, node.type === 'part' ? '进化点' : '研究量', key('cost'), value => { node.cost = value; },
            { min: '1', max: String(node.type === 'part' ? LIMITS.partCost : LIMITS.cost), step: '1', inputmode: 'numeric' });
        grid.append(
            field('编号', uid, '小写字母、数字与下划线；这支分支里的前置用它指这个节点。'),
            field('名字', title, `至多 ${LIMITS.name} 个字；别和树上已有的东西重名。`),
            field('类型', chosen(node.type, TYPES, '类型', key('type'), value => changeType(at, value))),
            ...(subtype ? [field('小类', subtype)] : []),
            field('时代', eraChoice(node.era, key('era'), value => changeEra(at, value))),
            field('泳道', lane),
            field(node.type === 'part' ? '进化点' : '研究量', cost, costHint(node, era)),
            wide(field('别名', typed('text', node.aliases, '别名', key('aliases'), value => { node.aliases = value; }),
                `可省；至多 ${LIMITS.aliases} 个，用顿号分开。写到它，这个节点的档案也被带进来。`)),
        );

        // 效果：从这个节点所在的哪一栏词条里选一到两项，幅度两档。
        const effectBox = sub('效果', node.type === 'part' ? '六项能力里选一到两项。' : era ? `这个时代取${scopeOf(era) === 'stars' ? '星海' : '文明层'}的词条，一到两项。` : '选了时代才有词条可选。');
        const terms = termsFor(node.type, era, contract);
        node.effects.forEach((effect, position) => {
            // 换了时代或类型，原先选的词条不在这一栏了就不选。
            if (effect.term && !terms.some(term => term.name === effect.term)) effect.term = '';
            const row = element('div', '', 'jh-edit-row');
            const term = chosen(effect.term, terms.map(item => [item.name, item.name + (item.kind === '百分比' ? '（%）' : '')]), position ? '第二项词条' : '词条', key(`effect${position}`),
                value => {
                    effect.term = value;
                    redraw(key(`effect${position}`));
                }, position ? '第二项（可省）' : '选一个词条');
            const size = chosen(effect.size, [['小', '小'], ['大', '大']], '幅度', key(`size${position}`), value => { effect.size = value; touch(); });
            size.disabled = !effect.term;
            row.append(field(position ? '第二项' : '词条', term), field('幅度', size));
            effectBox.append(row);
        });

        // 前置：组间全要、组内任选。一组里可以挂树上原有的节点，也可以勾这支分支里的同类节点。
        const requireBox = sub('前置', '没有前置也能写。写了的：几组都要满足，一组里满足任意一个就行。');
        node.requires.forEach((ids, gi) => requireBox.append(requireGroup(at, node, gi, ids)));
        if (node.requires.length < LIMITS.groups) {
            requireBox.append(marked('加一组前置', () => {
                node.requires.push([]);
                redraw(`n${at}-require${node.requires.length - 1}-era`, `n${at}-require${node.requires.length - 1}-add`);
            }, 'jh-action', key('require-add')));
        }

        // 解锁出来的东西：每样有名字与详解，写到它的名字时详解被带进叙事。
        const unlockBox = sub('解锁出来的东西', `可省，至多 ${LIMITS.unlock} 样。写了就每样都要有名字与详解；叙事写到它的名字，详解就被带进来。`);
        node.unlock.forEach((thing, ti) => unlockBox.append(thingCard(at, ti, thing)));
        if (node.unlock.length < LIMITS.unlock) {
            unlockBox.append(marked('加一样东西', () => {
                node.unlock.push({ name: '', aliases: '', text: '' });
                redraw(`n${at}-thing${node.unlock.length - 1}-name`);
            }, 'jh-action', key('unlock-add')));
        }

        const tail = element('div', '', 'jh-shop-fields jh-edit-grid');
        tail.append(
            wide(field('释义', typed('text', node.summary, '释义', key('summary'), value => { node.summary = value; }, { maxlength: String(LIMITS.summary) }),
                `一句话说它是什么，至多 ${LIMITS.summary} 个字。`)),
            wide(field('档案正文', area(node.entry, '档案正文', key('entry'), value => { node.entry = value; }, 4),
                '可省。不写就按科技档案的样子自动排（释义、时代与泳道、前置、研究量、效果、解锁）；写了就整段用你的。至多 4 段，每段 200 字。')),
        );
        box.append(head, grid, effectBox, requireBox, unlockBox, tail);
        return box;
    }

    // 一张卡里能点的那一颗：写了字、点一下就摘掉。记着它指的是谁，那个人改了名字标签跟着改。
    function chip(text, keyName, drop, ref) {
        const control = marked(text, drop, 'jh-chip-x', keyName);
        control.dataset.ref = ref;
        control.setAttribute('aria-label', `去掉 ${text}`);
        return control;
    }

    function requireGroup(at, node, gi, ids) {
        const key = part => `n${at}-require${gi}-${part}`;
        const contract = kit.contract();
        const index = kit.index();
        const box = element('div', '', 'jh-edit-group');
        const head = element('div', '', 'jh-edit-group-head');
        head.append(element('span', `第 ${gi + 1} 组（满足其中任意一个就行）`, 'jh-field-hint'),
            marked('删掉这一组', () => {
                node.requires.splice(gi, 1);
                redraw(key('drop'), `n${at}-require${Math.min(gi, node.requires.length - 1)}-era`, `n${at}-require-add`);
            }, 'jh-action', key('drop')));
        const chips = element('div', '', 'jh-edit-chips');
        for (const ref of ids) {
            const own = writing.draft.nodes.find(item => item.id === ref);
            chips.append(chip(own ? own.name.trim() || own.id : index.byId.get(ref)?.name ?? ref, key('x-' + ref), () => {
                // 原地改这一组：别处还指着它。
                ids.splice(0, ids.length, ...ids.filter(item => item !== ref));
                if (!ids.length) node.requires.splice(gi, 1);
                redraw(key('era'), `n${at}-require-add`);
            }, ref));
        }
        box.append(head, chips);
        // 挑树上原有的节点：先选时代（记在这个节点上，下一回还开着），再从那个时代的节点里挑。
        const candidates = parentsFor(node.type, contract);
        if (ids.length < LIMITS.group && candidates.length) {
            const order = contract.eras.filter(era => candidates.some(item => index.byId.get(item.id)?.era === era.id));
            const current = order.find(era => era.id === (eras.get(node.id) ?? node.era)) ?? order[0];
            const eraSelect = chosen(current.id, order.map(era => [era.id, era.name]), '树上原有的节点在哪个时代', key('era'), value => {
                eras.set(node.id, value);
                redraw(key('era'));
            });
            const nodeSelect = element('select');
            nodeSelect.setAttribute('aria-label', '树上原有的节点');
            nodeSelect.dataset.key = key('pick');
            nodeOptions(nodeSelect, candidates.filter(item => index.byId.get(item.id)?.era === current.id).map(item => index.byId.get(item.id)));
            const row = element('div', '', 'jh-edit-row');
            row.append(element('span', '树上原有的节点', 'jh-field-hint'), eraSelect, nodeSelect, marked('加上', () => {
                if (nodeSelect.value) ids.push(nodeSelect.value);
                redraw(key('add'));
            }, 'jh-action', key('add')));
            box.append(row);
        }
        // 这支分支里的同类节点：勾上就当前置。
        const locals = writing.draft.nodes.filter(other => other !== node && other.type === node.type);
        if (locals.length) {
            const checks = element('div', '', 'jh-edit-row jh-edit-locals');
            checks.append(element('span', '或者，这支分支里的同类节点', 'jh-field-hint'));
            for (const other of locals) {
                const check = element('input');
                check.type = 'checkbox';
                check.checked = ids.includes(other.id);
                check.dataset.key = key('local-' + other.id);
                check.dataset.local = other.id;
                check.addEventListener('change', () => {
                    if (check.checked) ids.push(other.id);
                    else ids.splice(0, ids.length, ...ids.filter(item => item !== other.id));
                    touch();
                });
                const row = element('label', '', 'jh-check-row');
                row.append(check, element('span', `${other.name.trim() || '（还没有名字）'}（${other.id}）`));
                checks.append(row);
            }
            box.append(checks);
        }
        return box;
    }

    function thingCard(at, ti, thing) {
        const key = part => `n${at}-thing${ti}-${part}`;
        const box = element('article', '', 'jh-edit-thing');
        const head = element('div', '', 'jh-edit-group-head');
        head.append(element('span', `第 ${ti + 1} 样`, 'jh-field-label'), armed('删掉', () => {
            const things = writing.draft.nodes[at].unlock;
            things.splice(ti, 1);
            redraw(`n${at}-thing${Math.min(ti, things.length - 1)}-name`, `n${at}-unlock-add`);
        }, key('drop'), '真的删掉？'));
        const grid = element('div', '', 'jh-shop-fields jh-edit-grid');
        grid.append(
            field('名字', typed('text', thing.name, `第 ${ti + 1} 样的名字`, key('name'), value => { thing.name = value; }, { maxlength: String(LIMITS.name) }),
                `至多 ${LIMITS.name} 个字；别和树上已有的东西重名。`),
            field('别名', typed('text', thing.aliases, `第 ${ti + 1} 样的别名`, key('aliases'), value => { thing.aliases = value; }),
                `可省；至多 ${LIMITS.thingAliases} 个，用顿号分开。写到它也被带进来。`),
            wide(field('详解', area(thing.text, `第 ${ti + 1} 样的详解`, key('text'), value => { thing.text = value; }), '它是什么、长什么样、这一局里怎么来的。至多 3 段，合计 600 字。')),
        );
        box.append(head, grid);
        return box;
    }

    // ---------- 自带的条目 ----------

    function loreSection() {
        const lore = writing.draft.lore;
        const box = group('自带的条目', 'jh-edit-lore');
        box.append(element('p', `可省，至多 ${LIMITS.lore} 条：写到哪些词时，把一段设定带进叙事。`, 'jh-hint'));
        const rows = element('div', '', 'jh-shop-stack');
        const draw = () => {
            rows.replaceChildren(...lore.map((item, at) => {
                const card = element('article', '', 'jh-edit-thing');
                const head = element('div', '', 'jh-edit-group-head');
                head.append(element('span', `第 ${at + 1} 条`, 'jh-field-label'), armed('删掉', () => {
                    lore.splice(at, 1);
                    draw();
                    (find(`lore-${Math.min(at, lore.length - 1)}-keys`) ?? find('lore-add'))?.focus();
                }, `lore-${at}-drop`, '真的删掉？'));
                const grid = element('div', '', 'jh-shop-fields jh-edit-grid');
                grid.append(
                    field('触发的词', typed('text', item.keys, `第 ${at + 1} 条的触发的词`, `lore-${at}-keys`, value => { item.keys = value; }),
                        '一到六个，用顿号分开，每个至少两个字。叙事写到它，这一条就被带进来。'),
                    wide(field('正文', area(item.text, `第 ${at + 1} 条的正文`, `lore-${at}-text`, value => { item.text = value; }), '至多 4 段，合计 600 字。')),
                );
                card.append(head, grid);
                return card;
            }));
            add.hidden = lore.length >= LIMITS.lore;
        };
        const add = marked('加一条', () => {
            lore.push({ keys: '', text: '' });
            draw();
            touch();
            find(`lore-${lore.length - 1}-keys`)?.focus();
        }, 'jh-action', 'lore-add');
        draw();
        box.append(rows, add);
        return box;
    }

    // ---------- 核对的那一块、出件的按钮 ----------

    function drawCheck() {
        if (!parts.verdict) return;
        const { problems, whole } = writing.result;
        const count = writing.draft.nodes.length;
        parts.verdict.textContent = !writing.touched
            ? '先写这一支的名字、作者与简介，再到下面从树上挑一个节点，长出第一个节点。'
            : whole ? `${count} 个节点，都合格：可以启用到这一局，也可以传到工坊。`
                : !count ? '还没有节点。' : problems.length ? `${problems.length} 处还不合格。` : '正在核对…';
        parts.verdict.classList.toggle('is-ok', whole);
        parts.problems.replaceChildren(...problems.slice(0, 60).map((problem, at) => {
            const row = element('li');
            row.append(marked(problem, () => focusAt(problem), 'jh-edit-problem', 'problem-' + at));
            return row;
        }));
        parts.problemsBox.hidden = !problems.length;
    }

    // 一条毛病对应哪一栏：照 editor-model 的 locate 找，找不到的退到那一块的头一颗按钮上。
    function focusAt(problem) {
        const hit = locate(problem, writing.draft);
        const { area: where, index, field, thing } = hit;
        const keys = where === 'meta' ? [`meta-${field}`]
            : where === 'lore' ? (index >= 0 ? [`lore-${index}-${field}`] : ['lore-add'])
                : field === 'list' || index < 0 ? ['node-add', 'pick-node', 'node-title']
                    : thing >= 0 ? [`n${index}-thing${thing}-${field}`]
                        : field === 'effect' ? [`n${index}-effect0`]
                            : field === 'require' ? [`n${index}-require0-era`, `n${index}-require-add`]
                                : field === 'unlock' ? [`n${index}-thing0-name`, `n${index}-unlock-add`]
                                    : [`n${index}-${field}`];
        const target = keys.map(find).find(Boolean) ?? find('meta-name');
        target?.focus();
        target?.scrollIntoView({ block: 'center' });
    }

    function drawActions() {
        if (!parts.actions) return;
        keepFocus(parts.actions, () => {
            const { whole } = writing.result;
            const item = workshop.local().find(one => one.id === writing.id) ?? null;
            const state = kit.stateOf(writing.id);
            // 还没开局又已经启用着的：存盘的时候装着的自己换成最新的一版，不用再点。
            const on = Boolean(kit.fresh() && state);
            // 开了局、这一支在这一局里开着：取不下，也不换版本，锁上。
            const held = Boolean(state) && !kit.fresh();
            const save = marked('存到本机', async () => {
                const kept = await store(false);
                if (kept) kit.notice(`「${name()}」已存到本机（第 ${kept.version} 版）。`, 5000, true);
            }, 'jh-action', 'write-save');
            const enable = marked(on ? '落笔时带上' : held && item?.version === state.版本 ? '这一局里开着' : '启用到这一局', () => void enableNow(), 'jh-action jh-primary', 'write-enable');
            enable.disabled = on || held ? true : !whole || !kit.usable();
            enable.title = on ? '还没开局，这一支已经启用着：往下改，装着的自己换成最新的一版。'
                : held ? kit.LOCKED : !whole ? '还有不合格的地方，改完了才能启用。' : kit.usable() ? '' : kit.whyNot();
            const send = marked(item?.remote ? '传新版本到工坊' : '传到工坊', () => void sendNow(), 'jh-action', 'write-send');
            send.disabled = !whole;
            send.title = whole ? '' : '还有不合格的地方，改完了才能传。';
            const take = marked('下载成分支文件', () => kit.download(packageOf(writing.draft)), 'jh-action', 'write-download');
            parts.actions.replaceChildren(save, enable, send, take);
            // 底下一句话：存到哪一步了；开了局、这一局里开着的是旧的一版时提醒一声。
            const notes = [];
            if (writing.stored) {
                notes.push(`已存到本机${item ? `（第 ${item.version} 版）` : ''}`);
                if (item?.remote) notes.push(`工坊上的编号是 ${item.remote.id}`);
                if (state && !kit.fresh() && item && state.版本 !== item.version) {
                    notes.push(`这一局里开着的是第 ${state.版本} 版：开了局不换版本，新开一局才用得上新改的`);
                }
            } else {
                notes.push('还没有存进本机：停笔一会儿自动存，或者点「存到本机」');
            }
            parts.saved.textContent = notes.join('。') + '。';
        });
    }

    async function enableNow() {
        const item = await store(false);
        if (!item || !writing.draft) return;
        await kit.enable({ local: { ...item, pkg: packageOf(writing.draft) } });
    }

    async function sendNow() {
        const item = await store(false);
        if (!item || !writing.draft) return;
        const pkg = packageOf(writing.draft);
        kit.lock(true);
        try {
            const reply = await kit.sendPackage(pkg, item.remote);
            await workshop.save({ local: linkLocal(workshop.local(), writing.id, { id: reply.id, server: item.remote?.server || kit.workshop.settings().server }) });
            kit.hideReport();
            kit.notice(item.remote
                ? `「${pkg.meta.name}」换成了第 ${reply.version} 版。`
                : `传上来了：「${pkg.meta.name}」的编号是 ${reply.id}。编号和作者密钥一起收好：往后给它传新版本要这两样。`, 0, true);
        } catch (error) {
            fail('没有传上去', error);
        } finally {
            kit.lock(false);
        }
        drawActions();
    }

    // ---------- 外面调的 ----------

    // 开始写：接着改本机的一支（item），或者新写一支；from 是树上的一个节点，新写时头一个节点挂在它下面。
    function start(item, from = null) {
        // 正在写着另一支：先把它存了（store 认的是这一刻的草稿）。
        void store(true);
        const contract = kit.contract();
        writing.id = item?.id ?? newBranchId();
        writing.draft = item ? draftOf(item.pkg, contract) : blankDraft(contract.build, { author: kit.workshop.settings().name });
        writing.stored = item ? JSON.stringify(item.pkg) : '';
        writing.touched = Boolean(item);
        writing.result = { problems: [], kind: '', whole: false };
        clearTimeout(writing.check);
        clearTimeout(writing.save);
        eras.clear();
        const seed = !item && from ? kit.index().byId.get(from) : null;
        if (seed) {
            const made = seedNode(writing.draft, seed, kit.era(), contract);
            writing.draft.nodes.push(made);
            eras.set(made.id, made.era);
            writing.touched = true;
        }
        // 打开就是写着一半的（接着改、从树上长出来）：先核对一回，话与按钮对着现状。
        if (writing.touched) writing.result = check(writing.draft, contract);
        render();
        find(writing.draft.nodes.length ? 'n0-name' : 'meta-name')?.focus({ preventScroll: true });
    }

    // 从树上的一个节点长一个节点：正在写着就加进这支分支，不然新写一支。
    function grow(id) {
        if (!writing.draft) return start(null, id);
        addNode(id);
        find(`n${writing.draft.nodes.length - 1}-name`)?.scrollIntoView({ block: 'center' });
    }

    // 回清单：存盘、收起。
    async function leave() {
        await store(false);
        writing.draft = null;
        writing.id = '';
        writing.stored = '';
        parts = {};
        kit.backToList();
    }

    // 切到别的页、面板收起：写着的内容先存进本机，免得丢了。
    function flush() {
        if (writing.draft) void store(true);
    }

    // 这一支正要被删掉：不再存它，排着队还没存的那一回也作罢。
    function discard() {
        clearTimeout(writing.save);
        clearTimeout(writing.check);
        closed.add(writing.id);
        writing.draft = null;
        writing.id = '';
        writing.stored = '';
        parts = {};
        return queue.catch(() => {});
    }

    // 这一局变了（开了局、启用了别的）：按钮能不能点跟着变。
    function update() {
        if (!writing.draft || !parts.actions) return;
        drawActions();
    }

    return {
        start, grow, render, leave, flush, discard, update,
        get open() { return Boolean(writing.draft); },
        editing: id => writing.id === id,
    };
}
