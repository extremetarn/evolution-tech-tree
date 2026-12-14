// 进化科研台 · 时代盘
//
// 属于《进化长征》的会话里，面板是这一盘：左侧是当前时代的里程碑与出路，中间是当前时代的科技图，
// 右边是选中节点的档案，底部是摘要，概况、项目和新芽按需展开。每次都从最新快照整体重算，盘上不存任何进度。
// 打开的不是这张卡，或者故事还没从创建向导里落笔，面板上只有一颗种子；后一种的种子下面有创意工坊的入口——
// 开局前就能把分支启用到这一局，落笔的时候跟着进来。
//
// 标题栏里在「时代盘」「创意工坊」「设计器」之间切换；创意工坊的界面在 shop.mjs，设计器的界面在 designers.mjs，
// 启用的分支的节点由这里画上盘，编入这一局的设计由这里重读快照之后送到设计器。
//
//   点亮   读最新快照 → 规则引擎算出各节点的状态 → 重画
//   立项   经 MVU 写进快照，再把指令填进输入框，由玩家随下一句发出
//   留芽   同上，走的是只有玩家能用的操作通道
//   跃迁   出路亮着的时候，把一行指令填进输入框，由玩家自己发出；时代换不换，脚本收到之后照规矩结算
//   长一支 树上原有的节点，档案里有「从这里长一支」：以它为前置，到创意工坊的编写页里长出一个自己的节点
//
// 填进输入框的指令随玩家的话进了聊天记录：日后重放、重生成，这一步照样成立。

import * as Engine from './engine.mjs';
import { typeOf } from './branch.mjs';
import { STATUS_NAMES, eraBoard } from './era.mjs';
import { glyph } from './horizon.mjs';
import { createEraGraph } from './era-graph.mjs';
import { createEraTree } from './era-tree.mjs';
import { cardBuild, indexFor } from './catalog.mjs';
import { parentsFor } from './editor-model.mjs';
import { appendDirective } from './mvu-link.mjs';
import { changeText, effectText } from './resident.mjs';
import { createShop } from './shop.mjs';
import { createDesigners } from './designers.mjs';
import { drawExit, fillLeap, leapViews } from './jump.mjs';

const TAG = '进化科研台';
const LOG_LINES = 14;
// 立项指令后面跟着的叙事说明。点亮的节点立项条件已经满足，指令只是把这一件交给接下来的叙事：它是文明共同作用的成果，
// 谁来推动看玩家角色的身份与能力。规则引擎只认指令那一行，这一行原样进了提示词。
const PROJECT_NOTE = '（立项说明：这一件的立项条件已经满足，它是文明共同作用的成果。接下来的叙事里，让它经由合理的过程被点亮就好。'
    + '不必写成玩家角色本人在安排研究：玩家角色的身份和能力够得着时，优先由玩家角色来推动；够不着时，由文明里相应的人与机构去做。）';
// 购买指令后面跟着的叙事说明：这一件部件已经长成了，正文写的是这次演化怎么发生的。
const PURCHASE_NOTE = '（购买说明：这件部件的进化点已经付过，它已经长在这个种族身上。接下来的叙事里，照它的档案写出这一次演化'
    + '是怎么发生的——照那件部件的释义与叙事锚落笔，能力与样貌以档案为准。不必写成玩家角色在安排演化。）';
// 从开局算起的年数：上了万与亿的照进位写，生命萌芽一段岁月动辄上亿年。
const years = value => (value >= 1e4 ? Engine.countText(value) : Math.round(value * 10) / 10);
// 这一件此刻在可购买里的价钱（起源环境便宜的血统线八折之后的）；没列着就是没有。
const priceOf = (tree, id) => (tree.科研.可购买 ?? []).find(item => item?.ID === id)?.花费;

export function createEraBoard({ link, getContext, element, button, loadData, power, toast, workshop, designer, ship = null }) {
    let dialog;
    let graph;
    let treeView;
    let index;
    let details;
    let data;
    let checked = '';
    let model = null;
    let selected = '';
    let busy = false;
    let noteTimer;
    let openingButton;
    let elements;
    // 面板上正开着哪一块：时代盘、创意工坊，或者设计器。这一局开没开局决定时代盘画盘还是画种子。
    let active = 'board';
    let seeded = false;
    let shop = null;
    let designers = null;
    // 这一会话的处境，创意工坊据此定开关怎么拨：seed 是这张卡、还没开局，随便拨；live 是开了局，只能再开；other 是打开的不是这张卡。
    let phase = 'loading';

    // keep 为真的提示是给玩家看的操作结果，重读快照时不冲掉。
    function notice(text, duration = 6000, keep = false) {
        clearTimeout(noteTimer);
        elements.alert.hidden = false;
        elements.alert.textContent = text;
        elements.alert.dataset.keep = String(keep);
        if (duration) noteTimer = setTimeout(() => { elements.alert.hidden = true; }, duration);
    }

    function hint(parent, text) {
        if (text) parent.append(element('p', text, 'jh-hint'));
    }

    function section(parent, title) {
        const box = element('section', '', 'jh-section');
        box.append(element('h3', title, 'jh-section-title'));
        parent.append(box);
        return box;
    }

    // 已掌握的东西：研究取得的、买到过的部件、长成的新枝。
    function mastered(tree) {
        return new Set([
            ...tree.科研.$已掌握, ...tree.种族.$已掌握,
            ...Object.entries(tree.科研.$新枝).filter(([, grown]) => grown.阶段 === '长成').map(([id]) => id),
        ]);
    }

    // ---------- 各块 ----------

    function chip(label, value, className = '') {
        const box = element('span', '', 'jh-chip ' + className);
        box.append(element('i', label, 'jh-chip-label'), element('b', value, 'jh-chip-value'));
        return box;
    }

    function renderStatus() {
        const { tree, era, act } = model;
        const civ = tree.文明;
        // 推进力的门槛写在这个时代的数据里：多数时代 40，歧路 55，星海 45，废土不受它约束。
        const push = chip('推进力', String(civ.推进力), 'jh-chip-push');
        push.title = era.kind === 'wasteland'
            ? '废土不受推进力约束：研究慢一半，出路是复兴'
            : `门槛 ${era.pressure ?? 0}：连着 ${Engine.STAGNATION_YEARS} 年低于门槛，时代停住`;
        const season = chip('状态', civ.状态 || '—', civ.状态 === '前进' ? '' : 'jh-chip-stop');
        // 进化点：演化的时候（生命萌芽、部落）与废土里日子往前走就攒，定种之后不攒。手上有点、或者这个时代攒点，才摆出来。
        const points = Number(tree.科研.进化点) || 0;
        const facts = [
            chip('幕', act), chip('时代', era.name), chip('纪年', civ.纪年 || '—'), season, push, chip('社会形态', civ.社会形态 || '—'),
            chip('人口', Engine.countText(civ.人口)), chip('疆域', String(civ.疆域)), chip('稳定', String(civ.稳定)),
            chip('开放', String(civ.开放)), chip('军力', String(civ.军力)), chip('已过', `${years(Number(tree.科研.$岁) || 0)} 年`),
        ];
        if (points || Number(Engine.EVOLUTION.base[era.act]) > 0) facts.push(chip('进化点', String(points), 'jh-chip-push'));
        elements.facts.replaceChildren(...facts);
        const meters = element('span', '', 'jh-meters');
        meters.append(element('i', '每年产出', 'jh-chip-label'));
        for (const [name, value] of Object.entries(civ.资源)) meters.append(chip(name, `${value}/年`));
        // 修正有两样：按点加的（军力、稳定、谍报……）与按百分比加的。带不带百分号，写法与常驻条目里是同一份。
        if (Object.keys(civ.修正).length) meters.append(element('i', '修正', 'jh-chip-label'));
        for (const [name, value] of Object.entries(civ.修正)) meters.append(chip(name, changeText(index, name, value), 'jh-chip-mod'));
        elements.facts.append(meters);

        elements.research.replaceChildren();
        const active = Object.entries(tree.科研.在研);
        // 手上没有活的时候说一声下一步做什么：买得了部件的时代是花进化点买部件，其余是立项。
        const sells = (tree.科研.可购买 ?? []).length;
        if (!active.length && !Object.keys(civ.造物).length) {
            elements.research.append(element('p', sells
                ? '手上没有在研的项目。花进化点买部件：在图上点一个亮边的节点，再点「购买」。'
                : '没有在研的项目。在图上点一个亮边的节点立项。', 'jh-empty'));
        }
        for (const [id, project] of active) {
            const row = button('', () => { select(id); graph.focus(id); }, 'jh-project');
            const ratio = project.花费 > 0 ? Math.min(1, project.进度 / project.花费) : 0;
            const bar = element('div', '', 'jh-bar');
            bar.append(Object.assign(element('i'), { style: `width:${Math.round(ratio * 100)}%` }));
            row.append(
                element('strong', project.名称),
                element('span', `${project.类别} · ${Math.round(project.进度)} / ${project.花费}${project.已提升 ? ' · 已提升' : ''}`, 'jh-project-note'),
                bar,
            );
            elements.research.append(row);
        }
        // 在研下面是造物：奇观与巨构编入之后还要建，进度按每年的生产力（星海是合金）走，建成了才加成。
        const meter = Engine.buildMeter(era);
        for (const [name, made] of Object.entries(civ.造物)) {
            const row = element('div', '', 'jh-project');
            const ratio = made.花费 > 0 ? Math.min(1, made.进度 / made.花费) : 0;
            const bar = element('div', '', 'jh-bar');
            bar.append(Object.assign(element('i'), { style: `width:${Math.round(ratio * 100)}%` }));
            const note = made.状态 === '建成'
                ? `${made.类别 === 'wonder' ? '奇观' : '巨构'} · 建成`
                : `${made.类别 === 'wonder' ? '奇观' : '巨构'} · ${Math.round(made.进度)} / ${made.花费} ${meter}`;
            row.append(element('strong', name), element('span', note, 'jh-project-note'), bar);
            elements.research.append(row);
        }

        elements.exits.replaceChildren();
        if (!model.exits.length) elements.exits.append(element('p', '这个时代没有出路。', 'jh-empty'));
        // 出路与时代树的详情共用一份按钮说明：亮着的带一枚跃迁按钮，没亮的写着还差什么。
        for (const view of leapViews(index, tree, model.exits)) drawExit(elements.exits, view, { element, leap });
    }

    function renderBoardbar() {
        const learned = model.nodes.filter(item => item.status === 'learned').length;
        const grown = model.nodes.filter(item => item.kind === 'grown').length;
        const extra = model.nodes.filter(item => item.workshop).length;
        elements.boardName.replaceChildren(
            element('strong', model.era.name),
            element('span', `盘上 ${model.nodes.length} 件 · 已掌握 ${learned} · 新枝 ${grown}${extra ? ` · 工坊 ${extra}` : ''}`),
        );
    }

    function showPanel(key = '') {
        for (const pane of dialog.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== key;
        for (const toggle of dialog.querySelectorAll('[data-toggle]')) toggle.setAttribute('aria-expanded', String(toggle.dataset.toggle === key));
        elements.drawer.hidden = !key;
        elements.drawerTitle.textContent = ({ facts: '文明概况', research: '在研与造物', tray: '新芽与记录', list: '节点目录' })[key] ?? '';
        if (key) {
            elements.drawer.scrollTop = 0;
            (key === 'list' ? elements.filter : elements.drawer.querySelector('button')).focus({ preventScroll: true });
        }
    }

    function listNodes() {
        const query = elements.filter.value.trim().toLowerCase();
        const rows = model.nodes.filter(item => (item.name + item.id).toLowerCase().includes(query)).map(item =>
            button(item.name + ' · ' + STATUS_NAMES[item.status], () => { select(item.id); graph.focus(item.id); }, 'jh-reference'));
        elements.list.replaceChildren(...rows);
        if (!rows.length) elements.list.textContent = '没有匹配的节点';
    }

    function renderHorizon() {
        const { tree, era, nodes } = model;
        const known = nodes.filter(item => item.status === 'learned');
        const bio = ['germination', 'prehistory'].includes(era.act);
        const space = ['stars', 'ascension'].includes(era.act) || era.id === 'shattered_stars';
        elements.shell.dataset.scene = bio ? 'life' : space ? 'space' : era.act === 'wasteland' ? 'ruins' : 'city';
        elements.chapter.textContent = model.act;
        elements.epoch.textContent = era.name;
        const metric = (name, value) => {
            const row = element('div');
            row.append(element('span', name), element('b', String(value)));
            return row;
        };
        elements.stats.replaceChildren(
            bio || tree.科研.进化点 ? metric('进化点', tree.科研.进化点 ?? 0) : metric('推进力', tree.文明.推进力),
            metric('已掌握', known.length + ' / ' + nodes.length));
        const trunk = nodes.filter(n => n.lane === 'TRUNK');
        if (trunk.length) {
            const done = trunk.filter(n => n.status === 'learned').length;
            const line = metric('主干', done + ' / ' + trunk.length);
            const bar = element('i');
            bar.style.setProperty('--done', done * 100 / trunk.length + '%');
            bar.style.setProperty('--step', 100 / trunk.length + '%');
            line.firstChild.after(bar);
            elements.stats.append(line);
        } else elements.stats.append(metric('状态', tree.文明.状态));
        const count = Object.keys(tree.科研.新芽).length;
        elements.trayBtn.textContent = '新芽' + (count ? ' ' + count : '');
        elements.trayBtn.classList.toggle('pending', !!count);
        const projects = Object.keys(tree.科研.在研).length;
        elements.workBtn.textContent = '项目' + (projects ? ' ' + projects : '');
        const pick = nodes.find(n => n.id === selected) ?? known.filter(n => n.lane === 'TRUNK').at(-1)
            ?? nodes.find(n => ['buy', 'active', 'ready'].includes(n.status)) ?? known.at(-1) ?? nodes[0];
        elements.strip.hidden = !pick;
        if (pick) {
            elements.badge.src = glyph(pick);
            elements.badge.classList.toggle('light', pick.status === 'learned');
            elements.subject.textContent = pick.name;
            elements.state.textContent = STATUS_NAMES[pick.status];
            elements.summary.textContent = model.detail(pick.id)?.summary || index.byId.get(pick.id)?.summary || model.act;
            elements.archive.onclick = () => { select(pick.id); graph.focus(pick.id); };
        }
        if (!elements.drawer.hidden) listNodes();
        return pick?.id;
    }

    // 前置里的一项：盘上有的点得过去，不在盘上的只写名字。
    function reference(id) {
        const node = index.byId.get(id);
        const label = node?.name ?? model.tree.科研.$新枝[id]?.名称 ?? id;
        if (!model.nodes.some(item => item.id === id)) return element('span', label, 'jh-reference is-off');
        const ref = button(label, () => select(id), 'jh-reference');
        if (mastered(model.tree).has(id)) ref.classList.add('is-done');
        return ref;
    }

    function requirementRow(group, known) {
        const row = element('div', '', 'jh-req-row');
        const met = group.some(id => known.has(id));
        row.append(element('span', met ? '✓' : '○', 'jh-check' + (met ? ' is-done' : '')));
        if (group.length > 1) row.append(element('span', '任选一项', 'jh-option-label'));
        group.forEach((id, position) => {
            if (position) row.append(element('span', '或', 'jh-option-label'));
            row.append(reference(id));
        });
        return row;
    }

    function renderInspector() {
        const host = elements.detail;
        const actions = elements.actions;
        host.replaceChildren();
        actions.replaceChildren();
        const item = model.nodes.find(node => node.id === selected);
        if (!item) {
            elements.inspector.dataset.open = 'false';
            return;
        }
        elements.inspector.dataset.open = 'true';
        const tree = model.tree;
        const known = mastered(tree);
        const title = elements.inspectorTitle;
        if (item.kind === 'grown') {
            const grown = tree.科研.$新枝[item.id];
            title.replaceChildren(
                element('div', `新枝 · ${grown.类型}${grown.小类 ? ' · ' + grown.小类 : ''} · ${item.id}`, 'jh-detail-type'),
                element('h2', item.name), element('span', grown.阶段, 'jh-status is-' + item.status),
            );
            const facts = section(host, '来历');
            hint(facts, '缘起：' + grown.缘起);
            hint(facts, '说明：' + grown.说明);
            hint(facts, '留于 ' + (grown.留于纪年 || '—'));
            hint(facts, '挂在「' + (index.byId.get(grown.父节点)?.name ?? tree.科研.$新枝[grown.父节点]?.名称 ?? grown.父节点) + '」下');
            hint(section(host, '效果'), effectText(grown.效果, index) || '没有数值效果');
            if (tree.科研.在研[item.id]) hint(host, `在研：${Math.round(tree.科研.在研[item.id].进度)} / ${grown.花费}`);
            return;
        }
        const node = index.byId.get(item.ref ?? item.id);
        // 从这个节点长一支自己的分支：到创意工坊的编写页去，新节点的类型、时代、泳道、前置都替它想好。
        const offerGrow = () => {
            if (parentsFor(typeOf(node), data.contract).some(one => one.id === node.id)) {
                actions.append(button('从这里长一支', () => void growFrom(node.id), 'jh-action'));
            }
        };
        if (node.workshop) {
            // 工坊分支挂上来的：档案文字是分支自己带的（释义、别名、自定义正文、解锁出来的东西），不在全树里。
            const branch = tree.科研.$工坊[node.branch];
            title.replaceChildren(
                element('div', ['工坊', branch?.名, node.subtype, model.era.name].filter(Boolean).join(' · '), 'jh-detail-type'),
                element('h2', node.name),
                element('span', STATUS_NAMES[item.status], 'jh-status is-' + item.status),
            );
            hint(host, node.summary || '这一支分支没有给这件东西写释义。');
            if (node.aliases.length) hint(section(host, '别名'), node.aliases.join('、'));
        } else {
            const dossier = model.detail(item.id);
            title.replaceChildren(
                element('div', [node.laneName, model.era.name, node.id].filter(Boolean).join(' · '), 'jh-detail-type'),
                element('h2', node.name),
                element('span', item.kind === 'context' ? '来路' : STATUS_NAMES[item.status], 'jh-status is-' + item.status),
            );
            hint(host, dossier?.summary ?? '没有档案文字。');
            if (item.kind === 'context') {
                hint(host, '这件是更早的时代留下的。' + (known.has(node.id) ? '已经掌握。' : ''));
                offerGrow();
                return;
            }
        }
        if (node.requires.length || node.conditions.length) {
            const needs = section(host, '前置与条件');
            node.requires.forEach(group => needs.append(requirementRow(group, known)));
            for (const condition of node.conditions) hint(needs, '另核对：' + condition);
        }
        if (node.boost) hint(section(host, '提升'), node.boost);
        const effects = effectText(node.effects, index);
        if (effects) hint(section(host, '效果'), effects);
        if (node.workshop) {
            if (node.unlock.length) {
                const things = section(host, '解锁');
                for (const thing of node.unlock) hint(things, `${thing.name}${thing.aliases.length ? '（又叫 ' + thing.aliases.join('、') + '）' : ''}：${thing.text}`);
            }
            if (node.entry) hint(section(host, '档案正文'), node.entry);
        } else if (model.detail(item.id)?.unlock) hint(section(host, '解锁'), model.detail(item.id).unlock);
        // 花费：研究与动工的按每年产出累计；花进化点的部件买下即时生效，摆的是此刻的价钱（便宜的血统线八折之后）。
        // 已经长在身上的部件不再标价。
        const buy = node.mode === 'buy';
        if (buy && known.has(node.id)) hint(section(host, '进化点'), '已经长在这个种族身上。');
        else {
            hint(section(host, buy ? '进化点' : '研究量'), buy
                ? `${priceOf(tree, item.id) ?? node.cost ?? '—'} 点，买下即时生效`
                : `${node.cost ?? '—'}，按每年的「${node.meter || '科研产出'}」累计`);
        }
        const project = tree.科研.在研[item.id];
        if (project) {
            hint(host, `在研：${Math.round(project.进度)} / ${project.花费}${project.已提升 ? '，已经提升过' : ''}`);
        } else if (item.status === 'ready') {
            const start = button('立项', () => found(item.id), 'jh-action jh-primary');
            start.dataset.focusKey = 'found';
            actions.append(start);
        } else if (item.status === 'buy') {
            const start = button('购买', () => bought(item.id), 'jh-action jh-primary');
            start.dataset.focusKey = 'found';
            // 买不起的那一颗灰着，鼠标停上去看得见还差多少。
            const have = Number(tree.科研.进化点) || 0;
            const short = (priceOf(tree, item.id) ?? 0) - have;
            if (short > 0) {
                const why = `还差 ${short} 点进化点：手上只有 ${have} 点。日子往前走就攒。`;
                start.disabled = true;
                start.title = why;
                hint(host, why);
            }
            actions.append(start);
        } else if (item.status === 'queued') {
            const why = Engine.holdWhy(index, tree, item.id);
            hint(host, `排着队：「${why.lane}」那条线上已经有一项在研（${why.rivals.join('、')}）。等它做完，这一件就能立项。`);
        } else if (item.status === 'event') {
            hint(host, '这一件靠事件取得：剧情里当真取得的时候，由叙事申报完成，不立项。');
        } else if (item.status === 'locked') {
            hint(host, heldText(Engine.holdWhy(index, tree, item.id), node));
        }
        offerGrow();
    }

    // 没放开的东西是被什么挡着的：照实说，缺哪一件、差几件、等谁。
    function heldText(why, node) {
        const missing = why.missing ? `还差前置：${why.missing.map(group => group.join(' 或 ')).join('、')}。` : '';
        if (why.hold === 'requires') return missing;
        if (why.hold === 'tier') return `过不了阶位门：进第 ${why.tier} 阶之前，要先掌握上一阶的 ${why.need} 件，现在 ${why.have} 件。`;
        if (why.hold === 'form') return `这一件是「${why.owner}」独占的，这一局的形态研究不了。`;
        if (why.hold === 'adapt') return `这是「${why.home}」的环境特化：${why.origin}的种族只认自己家园的那一条「${why.owner}」。`;
        if (why.hold === 'lost') return '这件已经失传，废土里造不出来；等复兴之后照旧世界的痕迹找回。';
        if (why.hold === 'kind') return `${missing}这一件靠事件取得，由叙事在剧情里当真取得时申报。`;
        if (why.hold === 'scope') return '不在这个时代的范围里。';
        if (why.hold === 'busy') return `「${why.lane}」那条线上已经有一项在研（${why.rivals.join('、')}）。`;
        return '眼下还立不了项。';
    }

    // 盘上最后选中的那个树上的节点（工坊分支挂上来的不算）：创意工坊从它长一支分支时用。
    function pickedNode() {
        const node = index.byId.get(selected);
        return node && !node.workshop ? { id: node.id, name: node.name } : null;
    }

    function sproutCard(key, sprout) {
        const card = element('article', '', 'jh-sprout');
        const parent = index.byId.get(sprout.父节点)?.name ?? model.tree.科研.$新枝[sprout.父节点]?.名称 ?? sprout.父节点;
        const effects = effectText(sprout.效果, index);
        // 部件花进化点，别的芽在史前幕拿口粮换。
        const part = sprout.类型 === '部件';
        const price = part ? Number(Engine.EVOLUTION.sprout) : 0;
        const have = Number(model.tree.科研.进化点) || 0;
        card.append(
            element('strong', sprout.名称),
            element('span', `${key} · ${sprout.类型}${sprout.小类 ? ' · ' + sprout.小类 : ''} · 挂在「${parent}」下 · ${sprout.提出纪年 || '开局'}提出`, 'jh-sprout-note'),
            element('p', sprout.缘起, 'jh-sprout-line'),
            element('p', sprout.说明 + (effects ? `（${effects}）` : ''), 'jh-sprout-line'),
        );
        if (part) card.append(element('p', `留下要 ${price} 点进化点，手上 ${have} 点。`, 'jh-sprout-line'));
        const buttons = element('div', '', 'jh-sprout-actions');
        const keep = button('留下', () => operate('留芽', key, sprout.名称), 'jh-action jh-primary');
        keep.dataset.focusKey = 'keep-' + key;
        // 进化点不够的留下灰着，芽还在，攒够了再留。
        if (part && have < price) {
            keep.disabled = true;
            keep.title = `还差 ${price - have} 点进化点。`;
        }
        const drop = button('丢下', () => operate('弃芽', key, sprout.名称), 'jh-action');
        drop.dataset.focusKey = 'drop-' + key;
        buttons.append(keep, drop);
        card.append(buttons);
        return card;
    }

    function renderTray() {
        const tree = model.tree;
        const sprouts = Object.entries(tree.科研.新芽);
        elements.sprouts.replaceChildren();
        if (!sprouts.length) elements.sprouts.append(element('p', '叙事还没有提议新的东西。', 'jh-empty'));
        for (const [key, sprout] of sprouts) elements.sprouts.append(sproutCard(key, sprout));

        elements.grown.replaceChildren();
        const grown = Object.entries(tree.科研.$新枝).filter(([, item]) => item.时代 === model.era.id);
        if (!grown.length) elements.grown.append(element('p', '这个时代还没有留下新枝。', 'jh-empty'));
        for (const [id, item] of grown) {
            const row = element('div', '', 'jh-grown');
            row.append(
                button(item.名称, () => select(id), 'jh-reference'),
                element('span', `${item.类型}${item.小类 ? ' · ' + item.小类 : ''} · ${item.阶段}`, 'jh-sprout-note'),
            );
            if (model.nodes.some(node => node.id === id)) row.addEventListener('click', () => graph.focus(id));
            elements.grown.append(row);
        }
    }

    function renderLog() {
        elements.log.replaceChildren(...model.tree.科研.$日志.slice(-LOG_LINES).map(line => element('li', line)));
        elements.logOpen.hidden = !model.tree.科研.$日志.length;
    }

    // ---------- 整盘 ----------

    // 按一份快照重算并重画。保住详情面板里的键盘焦点。
    function paint() {
        if (!model.era) throw new Error(`读不出当前的时代（$时代 是「${model.tree.科研.$时代}」）。`);
        if (!model.nodes.some(item => item.id === selected)) selected = '';
        const focused = elements.inspector.contains(document.activeElement) ? document.activeElement.dataset.focusKey : '';
        renderStatus();
        renderBoardbar();
        // 图面藏着的时候不画：空容器里摆不下，回到时代盘时重读一遍再画。
        const highlight = renderHorizon();
        if (active === 'board') graph.draw(model, highlight);
        if (active === 'tree') treeView.draw(elements.eraTree, elements.eraSide, index, model.tree);
        renderInspector();
        renderTray();
        renderLog();
        if (focused) elements.inspector.querySelector(`[data-focus-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    }

    // 时代盘与种子只在「时代盘」那一块里摆出来；时代树、创意工坊与设计器自己管自己的。
    // 故事还没落笔时没有时代树可看，那一块也摆种子。
    function layout() {
        const board = active === 'board';
        const tree = active === 'tree';
        elements.shell.hidden = !(board && seeded);
        elements.tree.hidden = !(tree && seeded);
        elements.seed.hidden = !((board || tree) && !seeded);
        elements.views.board.setAttribute('aria-controls', seeded ? 'jh-shell' : 'jh-seed');
    }

    // 只画一颗种子：打开的不是这张卡，或者故事还没从创建向导里落笔。
    function showSeed(quiet = true) {
        seeded = false;
        layout();
        renderSeed();
        if (quiet) elements.alert.hidden = true;
    }

    // 种子下面的话与入口。这一局还没开：写上落笔时要带上哪几支，给出创意工坊与设计器的入口；
    // 打开的不是这张卡：说明这几样为什么用不上。一句一行。
    function renderSeed() {
        const other = phase === 'other';
        elements.seed.setAttribute('aria-label', other ? '一颗种子：这里不是这张卡的会话' : '一颗种子：故事还没有开始');
        elements.seedTitle.textContent = other ? '这里不是《进化长征》的会话' : '故事还没有开始';
        elements.seedText.textContent = other
            ? '时代盘、创意工坊与设计器都跟着这张卡的一局走，\n换到这张卡的会话才用得上。'
            : '在创建向导里落笔，时代盘就从这颗种子里长出来。\n想一开局就带着自己挑的东西，可以先启用几支分支，\n或者先做几件设计；落笔的时候，它们跟着进这一局。';
        elements.seedShop.hidden = phase !== 'seed';
        elements.seedDesign.hidden = phase !== 'seed';
        const names = phase === 'seed' ? Object.values(workshop.loaded()).map(item => item.名) : [];
        elements.seedQueue.hidden = !names.length;
        elements.seedQueue.textContent = names.length ? `落笔时带上 ${names.length} 支分支：${names.join('、')}。` : '';
    }

    function refresh() {
        if (!dialog?.open) return;
        clearTimeout(noteTimer);
        const snapshot = link.read();
        const statData = snapshot?.data.stat_data;
        // 这一局启用了工坊分支时，索引里带上它们的节点；没有启用就用自带的那一份。
        index = data && statData && Engine.workshopRows(statData).length ? indexFor(Engine, data, statData) : data?.index ?? index;
        const story = snapshot && index ? eraBoard(index, details, snapshot.data.stat_data) : null;
        if (!story?.era) {
            // 时代写着、却认不得：是卡与插件的数据对不上，不是还没开局。
            const named = story && (story.tree.科研.$时代 || story.tree.文明.时代);
            phase = cardBuild(getContext()) === '' ? 'other' : named ? 'live' : 'seed';
            if (named) notice(`认不出这一局的时代（${named}）：请确认卡与插件是配套的版本。`, 0, true);
            showSeed(!named);
            shop?.update({ ready: false, tree: story?.tree ?? null, phase, era: '', picked: null });
            designers?.update({ phase, statData: snapshot?.data.stat_data ?? null });
            return;
        }
        phase = 'live';
        seeded = true;
        layout();
        model = { ...snapshot, ...story };
        try {
            paint();
        } catch (error) {
            console.error(TAG, error);
            notice('算不出盘面：' + error.message, 0);
            return;
        }
        if (elements.alert.dataset.keep !== 'true') elements.alert.hidden = true;
        shop?.update({ ready: true, tree: model.tree, phase, era: model.era.id, picked: pickedNode() });
        designers?.update({ phase, statData: snapshot.data.stat_data });
    }

    // 到创意工坊，从树上的一个节点长一支自己的分支。
    function growFrom(id) {
        void setView('shop').then(() => shop.grow(id));
    }

    // 标题栏上换一块：时代盘、创意工坊，或者设计器。后两块的界面头一回换过去才搭。
    async function setView(view) {
        if (view === active) return;
        active = view;
        const tabs = Object.values(elements.views);
        for (const item of tabs) {
            item.setAttribute('aria-selected', String(item.dataset.view === view));
            item.tabIndex = item.dataset.view === view ? 0 : -1;
        }
        if (view === 'board') {
            shop?.close();
            designers?.close();
            layout();
            refresh();
            return;
        }
        if (view === 'shop') {
            designers?.close();
            layout();
            shop ??= createShop({ dialog, element, button, loadData, workshop, designer, notice, onEnabled: refresh, toBoard });
            // 这一局此刻的样子先送到：工坊搭起来之前时代盘已经读过快照了。
            shop.update({ ready: seeded, tree: model?.tree ?? null, phase, era: model?.era.id ?? '', picked: seeded ? pickedNode() : null });
            await shop.open();
            return;
        }
        if (view === 'tree') {
            shop?.close();
            designers?.close();
            layout();
            refresh();
            return;
        }
        shop?.close();
        layout();
        designers ??= createDesigners({ dialog, element, button, loadData, designer, workshop, ship, onChanged: () => refresh() });
        designers.update({ phase, statData: link.read()?.data.stat_data ?? null });
        await designers.open();
    }

    // 从创意工坊回到盘上看一支分支的节点：它的节点都不在这个时代就只说一声。
    function toBoard(ids, name) {
        void setView('board').then(() => {
            const on = ids.find(id => model?.nodes.some(item => item.id === id));
            if (!on) {
                const eras = [...new Set(ids.map(id => index.eras.get(index.byId.get(id)?.era)?.name).filter(Boolean))];
                notice(`「${name}」的节点挂在${eras.join('、')}，玩到那个时代才看得到。`, 7000, true);
                return;
            }
            select(on);
            graph.focus(on);
        });
    }

    function select(id) {
        showPanel();
        selected = id;
        renderHorizon();
        elements.detail.scrollTop = 0;
        graph.select(id);
        renderInspector();
    }

    // ---------- 动作 ----------

    function found(id) {
        const name = index.byId.get(id)?.name ?? id;
        return act([{ op: 'replace', path: '/科研/申报/立项', value: [id] }], [Engine.directive('立项', id), PROJECT_NOTE], `已立项「${name}」`);
    }

    // 买一件部件：经 MVU 递进申报，进化点当场扣、部件当场长成；指令填进输入框，随玩家的话进聊天记录。
    function bought(id) {
        const name = index.byId.get(id)?.name ?? id;
        const price = priceOf(model.tree, id);
        return act([{ op: 'replace', path: '/科研/申报/购买', value: [id] }], [Engine.directive('购买', id), PURCHASE_NOTE],
            `已买下「${name}」，花 ${price ?? '—'} 点进化点`);
    }

    function operate(kind, key, name) {
        const verb = kind === '留芽' ? '已留下' : '已丢下';
        return act([{ op: 'replace', path: '/科研/$操作', value: [{ 操作: kind, 芽: key }] }], Engine.directive(kind, key), `${verb}「${name}」`);
    }

    // 跃迁只填一行指令，不写变量：出路亮着，玩家把这行话发出去，脚本才换时代。时代盘与时代树的按钮走的是同一个口。
    function leap(view) {
        try {
            notice(fillLeap(document.querySelector('#send_textarea'), view), 6000, true);
        } catch (error) {
            console.error(TAG, error);
            notice('指令没有填进去：' + error.message, 9000, true);
        }
    }

    // 玩家的操作：经 MVU 写进快照，再把指令填进输入框。
    async function act(patch, lines, done) {
        if (busy) return;
        busy = true;
        for (const item of dialog.querySelectorAll('.jh-actions button, .jh-sprout-actions button')) item.disabled = true;
        try {
            const after = await link.write(patch);
            const filled = appendDirective(document.querySelector('#send_textarea'), lines);
            paint(after);
            notice(`${done}。${filled ? '指令已填进输入框，随你的下一句发出。' : ''}`, 6000, true);
        } catch (error) {
            console.error(TAG, error);
            notice('没有写成：' + error.message, 9000, true);
            try {
                refresh();
            } catch (ignored) {
                // 重画失败就留着原样，提示已经在上面了。
            }
        } finally {
            busy = false;
        }
    }

    // ---------- 外壳 ----------

    function build() {
        const box = element('dialog', '', 'stt-dialog jh-dialog');
        box.setAttribute('aria-labelledby', 'jh-title');
        box.innerHTML = `
            <header class="jh-header">
                <h1 id="jh-title">进化科研台</h1>
                <div class="jh-views" role="tablist" aria-label="面板上的几块">
                    <button type="button" class="jh-view" id="jh-view-board" role="tab" aria-selected="true" aria-controls="jh-shell" data-view="board">时代盘</button>
                    <button type="button" class="jh-view" id="jh-view-tree" role="tab" aria-selected="false" aria-controls="jh-tree" data-view="tree" tabindex="-1">时代树</button>
                    <button type="button" class="jh-view" id="jh-view-shop" role="tab" aria-selected="false" aria-controls="jh-shop" data-view="shop" tabindex="-1">创意工坊</button>
                    <button type="button" class="jh-view" id="jh-view-design" role="tab" aria-selected="false" aria-controls="jh-design" data-view="design" tabindex="-1">设计器</button>
                </div>
                <label class="jh-power" title="关掉之后入口收起，不再往会话里写入常驻条目。要再打开，到酒馆扩展设置里的「进化科研台」">
                    <input type="checkbox" class="jh-power-input">
                    <i class="jh-power-track" aria-hidden="true"></i>
                    <span>启用</span>
                </label>
                <button type="button" class="jh-refresh">刷新</button>
                <button type="button" class="jh-close stt-icon" aria-label="关闭科研台">×</button>
            </header>
            <div class="jh-alert" role="status" hidden></div>
            <section class="jh-seed" id="jh-seed" role="tabpanel" aria-labelledby="jh-view-board" aria-label="一颗种子：故事还没有开始">
                <svg class="jh-seed-art" viewBox="0 0 480 480" aria-hidden="true" focusable="false">
                    <defs>
                        <radialGradient id="jh-seed-halo">
                            <stop offset="0" stop-color="#f6eccb" stop-opacity=".5"/>
                            <stop offset=".4" stop-color="#9fe6cf" stop-opacity=".16"/>
                            <stop offset="1" stop-color="#9fe6cf" stop-opacity="0"/>
                        </radialGradient>
                        <linearGradient id="jh-seed-body" x1="0" y1="0" x2="1" y2="1">
                            <stop offset="0" stop-color="#fbf5df"/>
                            <stop offset=".55" stop-color="#e6d5a2"/>
                            <stop offset="1" stop-color="#b39a62"/>
                        </linearGradient>
                        <radialGradient id="jh-seed-sheen" cx="50%" cy="50%" r="50%">
                            <stop offset="0" stop-color="#fff" stop-opacity=".9"/>
                            <stop offset="1" stop-color="#fff" stop-opacity="0"/>
                        </radialGradient>
                        <filter id="jh-seed-soft" x="-40%" y="-40%" width="180%" height="180%">
                            <feGaussianBlur stdDeviation="9"/>
                        </filter>
                    </defs>
                    <circle class="jh-seed-aura" cx="240" cy="252" r="214" fill="url(#jh-seed-halo)"/>
                    <g class="jh-seed-rings" fill="none" stroke="#9fe6cf" stroke-width="1">
                        <circle class="jh-seed-ring" cx="240" cy="252" r="112"/>
                        <circle class="jh-seed-ring" cx="240" cy="252" r="112" style="animation-delay:-4s"/>
                    </g>
                    <g class="jh-seed-float">
                        <path d="M240 172 C 284 206, 300 250, 294 292 C 289 326, 268 346, 240 346 C 212 346, 191 326, 186 292 C 180 250, 196 206, 240 172 Z"
                              fill="#f2e2ae" opacity=".6" filter="url(#jh-seed-soft)"
                              transform="translate(240 259) scale(1.14) translate(-240 -259)"/>
                        <path d="M240 172 C 284 206, 300 250, 294 292 C 289 326, 268 346, 240 346 C 212 346, 191 326, 186 292 C 180 250, 196 206, 240 172 Z"
                              fill="url(#jh-seed-body)"/>
                        <path class="jh-seed-seam" d="M240 184 C 236 234 234 290 240 336"/>
                        <path class="jh-seed-vein" d="M240 262 C 226 272 216 290 212 310 M240 292 C 252 300 260 314 262 330"/>
                        <ellipse cx="219" cy="224" rx="25" ry="45" transform="rotate(-16 219 224)" fill="url(#jh-seed-sheen)"/>
                    </g>
                    <g class="jh-seed-motes" fill="#efe3bd">
                        <circle class="jh-seed-mote" cx="136" cy="322" r="2"/>
                        <circle class="jh-seed-mote" cx="176" cy="356" r="1.5" style="--drift:11s;--delay:-3s"/>
                        <circle class="jh-seed-mote" cx="310" cy="338" r="2" style="--drift:8.5s;--delay:-5s"/>
                        <circle class="jh-seed-mote" cx="344" cy="286" r="1.5" style="--drift:12s;--delay:-7s"/>
                        <circle class="jh-seed-mote" cx="256" cy="372" r="1.6" style="--drift:10s;--delay:-1.5s"/>
                        <circle class="jh-seed-mote" cx="112" cy="262" r="1.4" style="--drift:13s;--delay:-9s"/>
                    </g>
                </svg>
                <div class="jh-seed-words">
                    <h2 class="jh-seed-title"></h2>
                    <p class="jh-seed-text"></p>
                    <p class="jh-seed-queue" role="status" hidden></p>
                    <div class="jh-seed-links">
                        <button type="button" class="jh-primary jh-seed-shop">去创意工坊挑几支</button>
                        <button type="button" class="jh-seed-design">去设计器做几件</button>
                    </div>
                </div>
            </section>
            <section class="jh-tree" id="jh-tree" role="tabpanel" aria-labelledby="jh-view-tree" hidden>
                <div class="jh-era-tree"></div>
                <aside class="jh-era-side" data-open="false"></aside>
            </section>
            <div class="jh-shell" id="jh-shell" role="tabpanel" aria-labelledby="jh-view-board" hidden>
                <aside class="jh-horizon">
                    <div class="jh-landscape"></div>
                    <div class="jh-era-heading"><span class="jh-chapter"></span><h2 class="jh-epoch"></h2></div>
                    <div class="jh-metrics"></div>
                    <div class="jh-status"><section class="jh-exits-box" aria-label="出路"><div class="jh-exits"></div></section></div>
                    <nav class="jh-shortcuts">
                        <button type="button" data-toggle="facts">概况</button>
                        <button type="button" data-toggle="research">项目</button>
                        <button type="button" data-toggle="tray">新芽</button>
                    </nav>
                </aside>
                <div class="jh-main">
                    <section class="jh-board" aria-label="时代盘">
                        <div class="jh-boardbar">
                            <button type="button" data-toggle="list" class="jh-catalog">节点目录</button>
                            <div class="jh-board-actions">
                                <button type="button" class="stt-icon jh-minus" aria-label="缩小图面">−</button>
                                <button type="button" class="stt-icon jh-plus" aria-label="放大图面">+</button>
                                <button type="button" class="jh-fit" aria-label="适应图面">全览</button>
                            </div>
                        </div>
                        <div class="jh-graph" aria-label="可拖动和缩放的科技图"></div>
                        <footer class="jh-strip">
                            <div class="jh-medal"><img alt=""></div>
                            <div class="jh-brief"><strong></strong><b></b><p></p></div>
                            <button type="button" class="jh-archive">档案 ↗</button>
                        </footer>
                    </section>
                    <aside class="jh-inspector" aria-label="节点档案" data-open="false">
                        <div class="jh-inspector-top">
                            <div class="jh-inspector-title"></div>
                            <button type="button" class="jh-hide-detail stt-icon" aria-label="收起详情">×</button>
                        </div>
                        <div class="jh-detail"></div>
                        <footer class="jh-actions"></footer>
                    </aside>
                </div>
                <aside class="jh-drawer" hidden>
                    <header><h2></h2><button type="button" aria-label="收起面板">×</button></header>
                    <div class="jh-facts" data-pane="facts" hidden></div>
                    <section class="jh-research-box" data-pane="research" hidden><div class="jh-research"></div></section>
                    <section data-pane="list" hidden>
                        <div class="jh-board-name"></div>
                        <footer class="jh-legend">
                            <span><i class="jh-dot is-learned"></i>已掌握</span>
                            <span><i class="jh-dot is-active"></i>在研</span>
                            <span><i class="jh-dot is-ready"></i>可立项／可购买</span>
                            <span><i class="jh-dot is-queued"></i>排队</span>
                            <span><i class="jh-dot is-event"></i>等事件</span>
                            <span><i class="jh-dot is-grown"></i>新枝</span>
                            <span><i class="jh-dot is-workshop"></i>工坊</span>
                            <span><i class="jh-dot"></i>未放开</span>
                            <span class="jh-line-key">虚线表示任选前置</span>
                        </footer>
                        <input type="search" placeholder="搜索名称或编号" aria-label="搜索节点">
                        <div class="jh-node-list"></div>
                    </section>
                <footer class="jh-tray" data-pane="tray" hidden>
                    <section class="jh-tray-box" aria-label="新芽托盘">
                        <h3>新芽 <span class="jh-tray-note">叙事提议、等你决定留不留的东西</span></h3>
                        <div class="jh-sprouts"></div>
                    </section>
                    <section class="jh-tray-box" aria-label="新枝与结算记录">
                        <h3>这个时代留下的新枝</h3>
                        <div class="jh-grown"></div>
                        <details class="jh-logbox"><summary>结算记录</summary><ol class="jh-log"></ol></details>
                    </section>
                </footer>
                </aside>
            </div>`;
        document.body.append(box);
        const find = selector => box.querySelector(selector);
        elements = {
            chapter: find('.jh-chapter'), epoch: find('.jh-epoch'), stats: find('.jh-metrics'),
            trayBtn: find('[data-toggle="tray"]'), workBtn: find('[data-toggle="research"]'),
            drawer: find('.jh-drawer'), drawerTitle: find('.jh-drawer h2'), list: find('.jh-node-list'), filter: find('.jh-drawer input'),
            strip: find('.jh-strip'), badge: find('.jh-medal img'), subject: find('.jh-brief strong'), state: find('.jh-brief b'),
            summary: find('.jh-brief p'), archive: find('.jh-archive'),
            shell: find('.jh-shell'), seed: find('.jh-seed'), alert: find('.jh-alert'), power: find('.jh-power-input'),
            seedTitle: find('.jh-seed-title'), seedText: find('.jh-seed-text'), seedShop: find('.jh-seed-shop'), seedDesign: find('.jh-seed-design'), seedQueue: find('.jh-seed-queue'),
            facts: find('.jh-facts'), research: find('.jh-research'), exits: find('.jh-exits'),
            boardName: find('.jh-board-name'), inspector: find('.jh-inspector'), inspectorTitle: find('.jh-inspector-title'),
            detail: find('.jh-detail'), actions: find('.jh-actions'), sprouts: find('.jh-sprouts'), grown: find('.jh-grown'),
            log: find('.jh-log'), logOpen: find('.jh-logbox'),
            tree: find('#jh-tree'), eraTree: find('.jh-era-tree'), eraSide: find('.jh-era-side'),
            views: { board: find('#jh-view-board'), tree: find('#jh-view-tree'), shop: find('#jh-view-shop'), design: find('#jh-view-design') },
        };
        for (const toggle of box.querySelectorAll('[data-toggle]')) {
            toggle.setAttribute('aria-expanded', 'false');
            toggle.onclick = () => {
                const key = toggle.dataset.toggle;
                if (key === 'list') listNodes();
                showPanel(toggle.getAttribute('aria-expanded') === 'true' ? '' : key);
            };
        }
        elements.filter.oninput = listNodes;
        const dismiss = () => {
            const opener = find('[data-toggle][aria-expanded="true"]');
            showPanel();
            opener?.focus({ preventScroll: true });
        };
        find('.jh-drawer header button').onclick = dismiss;
        box.addEventListener('cancel', event => {
            if (active === 'board' && !elements.drawer.hidden) { event.preventDefault(); dismiss(); }
        });
        graph = createEraGraph(find('.jh-graph'), select);
        treeView = createEraTree({ element, leap });
        for (const item of Object.values(elements.views)) {
            item.addEventListener('click', () => void setView(item.dataset.view));
            item.addEventListener('keydown', event => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const tabs = Object.values(elements.views);
                const at = tabs.indexOf(item);
                const to = { ArrowLeft: (at + tabs.length - 1) % tabs.length, ArrowRight: (at + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
                tabs[to].focus();
                void setView(tabs[to].dataset.view);
            });
        }
        find('.jh-close').addEventListener('click', () => box.close());
        find('.jh-refresh').addEventListener('click', refresh);
        elements.power.addEventListener('change', async event => {
            const input = event.currentTarget;
            try {
                await power.set(input.checked);
            } catch (error) {
                console.error(TAG, error);
                input.checked = power.enabled();
                notice('开关没有存下来：' + error.message, 9000, true);
                return;
            }
            // 关掉之后这块面板就没有可看的了。
            if (!power.enabled()) {
                box.close();
                toast?.('进化科研台已关闭。要再打开，到酒馆扩展设置里的「进化科研台」。');
            }
        });
        find('.jh-hide-detail').addEventListener('click', () => {
            elements.inspector.dataset.open = 'false';
            find('.jh-close').focus({ preventScroll: true });
        });
        elements.seedShop.addEventListener('click', () => void setView('shop'));
        elements.seedDesign.addEventListener('click', () => void setView('design'));
        find('.jh-minus').addEventListener('click', () => graph.zoom(0.8));
        find('.jh-plus').addEventListener('click', () => graph.zoom(1.25));
        find('.jh-fit').addEventListener('click', () => graph.fit());
        box.addEventListener('close', () => {
            if (box.returnValue !== 'draft') openingButton?.focus();
        });
        return box;
    }

    async function open(event) {
        if (!power.enabled()) return;
        openingButton = event?.currentTarget;
        dialog ??= build();
        elements.power.checked = power.enabled();
        if (!dialog.open) {
            dialog.returnValue = '';
            dialog.showModal();
            dialog.querySelector('.jh-close').focus({ preventScroll: true });
        }
        // 打开的不是这张卡：没有快照可读，也不必等 MVU，画一颗种子就好。
        if (!link.linked() && cardBuild(getContext()) === '') {
            phase = 'other';
            showSeed();
            shop?.update({ ready: false, tree: null, phase });
            return;
        }
        notice('正在读取这一局…', 0);
        try {
            await link.mvu();
            const loaded = await loadData();
            data = loaded;
            index = loaded.index;
            details = loaded.details;
        } catch (error) {
            notice(error.message, 0);
            return;
        }
        refresh();
        if (active === 'board') graph.resize();
        else if (active === 'shop') shop?.open();
        else designers?.open();
        const built = cardBuild(getContext());
        if (built && built !== index.build && checked !== built + index.build) {
            checked = built + index.build;
            notice(`卡里的科技目录（${built}）与插件的数据（${index.build}）不是同一次生成的，请更新其中一边。`, 0, true);
        }
    }

    return { open, refresh, close: () => dialog?.close(), get visible() { return dialog?.open ?? false; } };
}
