// 进化科研台 · 创意工坊的界面
//
// 面板上的第二块（第一块是时代盘，见 board.mjs）。与工坊站点往来、启用与停用、打包在 workshop.mjs；
// 一支分支排成什么样在 shop-model.mjs。
//
//   浏览   搜索、类别、排序、翻页；点「看详情」在右边读这一支的说明、节点与自带的条目
//   已启用 这一局装着哪几支、开关、早先启用过的（换了一局可以一键带进来）、从文件启用
//   导出   挑这一局留下的新枝 → 一支分支 → 下载成文件，或传到工坊
//   设置   工坊地址、作者名、作者密钥；放在右边那一栏，左边的列表照常可用
//
// 每一支分支一个开关。还没开局（时代盘上是一颗种子）这里照常能进，开关随便拨：装着的分支落笔的时候跟着进这一局。
// 开了局只能再开：已经开着的锁上，取不下，也不换版本。
// 启用之后请时代盘重读快照：分支的节点跟着出现在盘上，知识书里的条目也对齐了（记法见 workshop.mjs）。

import * as Engine from './engine.mjs';
import { LIMITS } from './branch.mjs';
import { KIND_NAMES, SORTS, describeBranch, listQuery, settingsPatch, when, whereText } from './shop-model.mjs';
import { createWorkshopApi, newAuthorKey, newBranchId, packageOf, readPackage, remember, validAuthorKey } from './workshop.mjs';

const NAME = '进化科研台';
const KIND_OPTIONS = [['', '全部类别'], ...Object.entries(KIND_NAMES)];
const joins = (list, separator = ' · ') => list.filter(Boolean).join(separator);

export function createShop({ dialog, element, button, loadData, workshop, notice, onEnabled, toBoard }) {
    // ---------- 骨架 ----------

    const host = element('section', '', 'jh-shop');
    host.id = 'jh-shop';
    host.hidden = true;
    host.setAttribute('aria-label', '创意工坊');
    host.innerHTML = `
        <div class="jh-shop-bar">
            <div class="jh-tabs" role="tablist" aria-label="创意工坊的几页">
                <button type="button" class="jh-tab" id="jh-shop-tab-browse" role="tab" aria-selected="true" aria-controls="jh-shop-main" data-tab="browse">浏览</button>
                <button type="button" class="jh-tab" id="jh-shop-tab-enabled" role="tab" aria-selected="false" aria-controls="jh-shop-main" data-tab="enabled" tabindex="-1">已启用<b class="jh-tab-count" data-count="enabled" hidden></b></button>
                <button type="button" class="jh-tab" id="jh-shop-tab-export" role="tab" aria-selected="false" aria-controls="jh-shop-main" data-tab="export" tabindex="-1">导出<b class="jh-tab-count" data-count="export" hidden></b></button>
            </div>
            <span class="jh-shop-host" title="现在连着的工坊；在「设置」里换">工坊 <b class="jh-shop-server"></b></span>
            <div class="jh-shop-tools">
                <button type="button" class="jh-shop-settings">设置</button>
                <button type="button" class="jh-shop-reload">刷新</button>
            </div>
        </div>
        <p class="jh-shop-note" role="status" hidden></p>
        <div class="jh-shop-report" role="alert" hidden></div>
        <div class="jh-shop-body">
            <div class="jh-shop-main" id="jh-shop-main" role="tabpanel" tabindex="0" aria-labelledby="jh-shop-tab-browse"></div>
            <aside class="jh-shop-side" aria-label="分支详情" hidden></aside>
        </div>
        <input type="file" class="jh-shop-file" accept=".json,application/json" hidden>`;
    dialog.append(host);
    const find = selector => host.querySelector(selector);
    const ui = {
        tabs: [...host.querySelectorAll('[role="tab"]')],
        main: find('.jh-shop-main'),
        side: find('.jh-shop-side'),
        server: find('.jh-shop-server'),
        note: find('.jh-shop-note'),
        report: find('.jh-shop-report'),
        settings: find('.jh-shop-settings'),
        reload: find('.jh-shop-reload'),
        file: find('.jh-shop-file'),
        counts: Object.fromEntries([...host.querySelectorAll('[data-count]')].map(node => [node.dataset.count, node])),
    };

    // 插件自带的数据；这一刻的变量树。后者由时代盘每次重读快照时送过来。
    let data = null;
    // 这一会话的处境，时代盘每回送过来：seed 是这张卡、还没开局；live 是开了局；other 是打开的不是这张卡；
    // loading 是还没读出来。能拨开关的是 seed 与 live；live 里已经开着的分支锁上。
    // ready 是开了局、时代盘认得出这一局的时代。
    let phase = 'loading';
    let ready = false;
    let tree = null;
    let tab = 'browse';
    let side = '';
    let busy = false;
    // 正在读的那一趟的号：慢的那一趟回来时对不上号就丢掉，不盖掉新的。列表与详情各记各的。
    let listTicket = 0;
    let detailTicket = 0;
    let reportTimer;
    let sideOpener = null;
    const browse = { status: 'idle', items: [], page: 1, pages: 1, total: 0, message: '' };
    const terms = { q: '', kind: '', sort: 'new' };
    const detail = { id: '', status: 'idle', branch: null, shown: null, message: '' };
    // 导出页写到一半的：挑中的新枝、见过的编号、这一支分支的几栏字。
    let draft = null;
    let sent = null;
    let grownStamp = '';
    let previewStamp = '';
    // 当前这一页上的几块，重画时往里填。
    const parts = {};

    // ---------- 小零件 ----------

    function input(type, value, label, extra = {}) {
        const control = element('input');
        control.type = type;
        control.value = value ?? '';
        control.setAttribute('aria-label', label);
        for (const [name, attr] of Object.entries(extra)) control.setAttribute(name, attr);
        return control;
    }

    function select(value, entries, label, onChange) {
        const control = element('select');
        control.setAttribute('aria-label', label);
        for (const [optionValue, text] of entries) {
            const option = element('option', text);
            option.value = optionValue;
            control.append(option);
        }
        control.value = value;
        control.addEventListener('change', () => onChange(control.value));
        return control;
    }

    // 一栏：名字在上，控件在下，底下跟一句提示。
    function field(labelText, control, hint = '') {
        const wrap = element('label', '', 'jh-field');
        wrap.append(element('span', labelText, 'jh-field-label'), control);
        if (hint) wrap.append(element('span', hint, 'jh-field-hint'));
        return wrap;
    }

    function group(title, className = '') {
        const box = element('section', '', 'jh-shop-group ' + className);
        box.append(element('h3', title, 'jh-section-title'));
        return box;
    }

    function list(items, className = '') {
        const box = element('ul', '', 'jh-report-list' + (className ? ' ' + className : ''));
        for (const line of items) box.append(element('li', line));
        return box;
    }

    const badge = kind => (kind ? element('span', KIND_NAMES[kind] ?? kind, 'jh-tag jh-kind-' + kind) : null);

    // 一颗按钮，记下焦点记号：重画之后焦点还落得到它上面。
    function marked(text, action, className, key) {
        const control = button(text, action, className);
        control.dataset.key = key;
        return control;
    }

    // 重画一块时保住键盘焦点：焦点在这一块里的哪一颗按钮上，重画之后还落到它上面；没有了就落到这一块的头一颗。
    function keepFocus(container, redraw) {
        const key = container.contains(document.activeElement) ? document.activeElement.dataset.key : '';
        redraw();
        if (!key) return;
        const again = container.querySelector(`[data-key="${CSS.escape(key)}"]`);
        (again ?? container.querySelector('[data-key]') ?? container).focus?.({ preventScroll: true });
    }

    // 工坊里的事说给玩家听：一句总的话，底下跟着逐条的缘由。等着玩家动手的不收。
    function report(text, problems = [], keep = false) {
        clearTimeout(reportTimer);
        ui.report.replaceChildren();
        if (text) ui.report.append(element('p', text, 'jh-report-text'));
        if (problems.length) ui.report.append(list(problems.slice(0, 10)));
        ui.report.hidden = !(text || problems.length);
        if (!keep && !problems.length) reportTimer = setTimeout(hideReport, 9000);
    }

    function hideReport() {
        clearTimeout(reportTimer);
        ui.report.hidden = true;
    }

    const fail = (text, error) => {
        console.warn(NAME, error);
        report(text + '：' + (error?.message ?? error), Array.isArray(error?.problems) ? error.problems : [], true);
    };

    // 启用、上传这一类要等的动作：等着的时候左边右边都不接操作，免得重复点。
    function lock(on) {
        busy = on;
        host.classList.toggle('is-busy', on);
        for (const node of [ui.main, ui.side, ...ui.tabs]) node.inert = on;
    }

    const fresh = () => phase === 'seed';
    const usable = () => fresh() || ready;
    // 这一刻这一局装着的清单：变量树里已经并进来的，加上模块里装着的（还没开局时前一半是空的）。
    const enabledNow = () => Engine.workshopOf({ ...tree?.科研?.$工坊, ...workshop.loaded() });
    const serverOf = () => workshop.settings().server;

    // 这一刻这一局装着的分支。
    const stateOf = id => enabledNow()[id];

    // 分支现在启用不了的原因，一句话；启用得了是空串。
    const whyNot = () => (phase === 'other' ? '打开的不是《进化长征》，分支启用不进来。' : '认不出这一局的时代，分支启用不了。');
    // 开了局之后锁上的那一档要说的话。
    const LOCKED = '开了局只能再开：这一支留在这一局里，取不下，也不换版本。要换装哪几支，新开一局。';
    const LOCK_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

    // 锁上的开关：看得见，拨不动。
    function held(text, key) {
        const control = marked(text, () => {}, 'jh-action is-locked', key);
        control.disabled = true;
        control.title = LOCKED;
        control.insertAdjacentHTML('afterbegin', LOCK_ICON);
        return control;
    }

    // 每一支分支一个开关，跟着这一局里这一支的状态变。item 是工坊列表上的那一条（编号、版本、名字）。
    // 还没开局随便拨：启用、停用、更新到工坊上的版本。开了局只能再开：已经开着这一支的，开关锁上。
    function switchButtons(item) {
        const state = stateOf(item.id);
        if (state && state.版本 === item.version) {
            return [fresh() ? marked('停用', () => disable(item.id), 'jh-action', 'drop-' + item.id) : held('这一局里开着', 'held-' + item.id)];
        }
        // 开了局，这一局里已经开着这一支的另一个版本：换不了。
        const locked = Boolean(state) && !fresh();
        const add = marked(state ? `更新到第 ${item.version} 版` : '启用到这一局', () => enable({ id: item.id }), 'jh-action jh-primary', 'add-' + item.id);
        add.disabled = !usable() || locked;
        add.title = locked ? LOCKED : usable() ? '' : whyNot();
        return [add];
    }

    // ---------- 框 ----------

    function drawFrame() {
        for (const item of ui.tabs) {
            item.setAttribute('aria-selected', String(item.dataset.tab === tab));
            item.tabIndex = item.dataset.tab === tab ? 0 : -1;
        }
        ui.main.setAttribute('aria-labelledby', 'jh-shop-tab-' + tab);
        const settings = workshop.settings();
        let where = settings.server;
        try {
            where = new URL(settings.server).host;
        } catch (error) {
            // 地址存坏了也照原样写出来。
        }
        ui.server.textContent = where;
        ui.server.title = settings.server;
        // 顶上那一行：有话要说才出现。
        const note = phase === 'other' ? '打开的不是《进化长征》：这里只看得见分支，启用不进来。'
            : fresh() ? '故事还没开始：现在启用、停用都随你，装着的分支落笔的时候跟着进这一局。'
                : phase === 'live' && !ready ? '认不出这一局的时代，分支启用不了。'
                    : phase === 'live' ? '故事已经开始：分支启用之后就留在这一局里，取不下，也不换版本。' : '';
        ui.note.hidden = !note;
        ui.note.textContent = note;
        const count = Object.keys(enabledNow()).length;
        ui.counts.enabled.textContent = String(count);
        ui.counts.enabled.hidden = !count;
        const grown = Object.keys(tree?.科研?.$新枝 ?? {}).length;
        ui.counts.export.textContent = String(grown);
        ui.counts.export.hidden = !grown;
        ui.side.hidden = !side;
        ui.side.setAttribute('aria-label', side === 'settings' ? '工坊的设置' : '分支详情');
    }

    // ---------- 浏览 ----------

    function renderBrowse() {
        const main = ui.main;
        main.replaceChildren();
        const form = element('form', '', 'jh-shop-filters');
        form.addEventListener('submit', event => {
            event.preventDefault();
            browse.page = 1;
            void loadBrowse();
        });
        const q = input('search', terms.q, '搜索分支', { placeholder: '搜分支、作者、节点、别名、解锁出来的东西' });
        let typing;
        q.addEventListener('input', () => {
            terms.q = q.value;
            clearTimeout(typing);
            typing = setTimeout(() => {
                browse.page = 1;
                void loadBrowse();
            }, 350);
        });
        form.append(
            q,
            select(terms.kind, KIND_OPTIONS, '类别', value => {
                terms.kind = value;
                browse.page = 1;
                void loadBrowse();
            }),
            select(terms.sort, SORTS, '排序', value => {
                terms.sort = value;
                void loadBrowse();
            }),
        );
        parts.count = element('p', '', 'jh-shop-count');
        parts.count.id = 'jh-shop-count';
        parts.count.setAttribute('role', 'status');
        parts.count.tabIndex = -1;
        parts.list = element('ul', '', 'jh-shop-list');
        parts.pager = element('nav', '', 'jh-shop-pager');
        parts.pager.setAttribute('aria-label', '翻页');
        main.append(form, parts.count, parts.list, parts.pager);
        drawBrowse();
    }

    async function loadBrowse() {
        const mine = ++listTicket;
        if (!browse.items.length) {
            browse.status = 'loading';
            drawBrowse();
        }
        try {
            const page = await createWorkshopApi({ server: serverOf() }).list(listQuery({ ...terms, page: browse.page }));
            if (mine !== listTicket) return;
            Object.assign(browse, { status: 'ready', items: page.items, page: page.page, pages: page.pages, total: page.total });
        } catch (error) {
            if (mine !== listTicket) return;
            console.warn(NAME, error);
            browse.status = 'error';
            browse.message = error?.message ?? String(error);
        }
        if (tab === 'browse' && parts.list) keepFocus(parts.list, drawBrowse);
    }

    function branchCard(item) {
        const state = stateOf(item.id);
        const card = element('li', '', 'jh-shop-card');
        const head = element('div', '', 'jh-shop-card-head');
        head.append(element('strong', item.name), badge(item.kind));
        if (state) head.append(element('span', `${fresh() ? '落笔时带上' : '这一局里'} · 第 ${state.版本} 版`, 'jh-tag is-on'));
        const actions = element('div', '', 'jh-shop-card-actions');
        actions.append(marked('看详情', () => showDetail(item), 'jh-action', 'look-' + item.id), ...switchButtons(item));
        card.append(
            head,
            element('p', joins([item.author, `第 ${item.version} 版`, `${item.nodes} 个节点`, `下载 ${Number(item.downloads || 0).toLocaleString('en-US')}`, when(item.updated)]), 'jh-sprout-note'),
            element('p', item.summary, 'jh-shop-summary'),
        );
        if (item.spread?.eras?.length) card.append(element('p', '长在 ' + whereText(item.spread.eras, data.contract), 'jh-sprout-note'));
        card.append(actions);
        return card;
    }

    function drawBrowse() {
        if (!parts.list) return;
        const filtered = terms.q || terms.kind;
        parts.count.textContent = browse.status === 'ready'
            ? [`找到 ${browse.total} 支分支`, terms.q ? `搜的是「${terms.q}」` : '', terms.kind ? `只看${KIND_NAMES[terms.kind]}` : ''].filter(Boolean).join('，') + '。'
            : browse.status === 'loading' ? '正在读取分支…' : '';
        parts.list.replaceChildren();
        if (browse.status === 'error') {
            const box = element('li', '', 'jh-shop-state');
            const row = element('div', '', 'jh-shop-actions');
            row.append(marked('再试一次', () => loadBrowse(), 'jh-action', 'retry'), marked('去设置里看地址', () => openSettings(), 'jh-action', 'goto-settings'));
            box.append(element('p', '分支列表没有读出来：' + browse.message, 'jh-report-text'), row);
            parts.list.append(box);
        } else if (browse.status === 'ready' && !browse.items.length) {
            const box = element('li', '', 'jh-shop-state');
            box.append(element('p', filtered ? '这个条件下没有分支。' : '工坊里还没有分支。头一支可以是你的：在工坊的网页上写几个节点传上来，或者在这一局留下新枝，到「导出」里传。', 'jh-empty'));
            if (filtered) {
                const clear = marked('清空条件', () => {
                    terms.q = '';
                    terms.kind = '';
                    browse.page = 1;
                    renderBrowse();
                    void loadBrowse();
                }, 'jh-action', 'clear');
                box.append(clear);
            }
            parts.list.append(box);
        } else {
            for (const item of browse.items) parts.list.append(branchCard(item));
        }
        parts.pager.replaceChildren();
        if (browse.pages > 1) {
            const turn = async to => {
                browse.page = to;
                await loadBrowse();
                parts.count.focus({ preventScroll: true });
            };
            const before = marked('上一页', () => turn(browse.page - 1), 'jh-action', 'page-prev');
            before.disabled = browse.page <= 1;
            const after = marked('下一页', () => turn(browse.page + 1), 'jh-action', 'page-next');
            after.disabled = browse.page >= browse.pages;
            parts.pager.append(before, element('span', `第 ${browse.page} / ${browse.pages} 页`, 'jh-sprout-note'), after);
        }
    }

    // ---------- 详情 ----------

    function showDetail(item) {
        sideOpener = document.activeElement;
        side = 'detail';
        Object.assign(detail, { id: item.id, status: 'loading', branch: null, shown: null });
        ui.side.hidden = false;
        drawDetail();
        void loadDetail(item.id);
    }

    async function loadDetail(id) {
        const mine = ++detailTicket;
        try {
            const { branch, pkg } = await createWorkshopApi({ server: serverOf() }).branch(id);
            if (mine !== detailTicket || detail.id !== id) return;
            Object.assign(detail, { status: 'ready', branch, shown: describeBranch(pkg, data.contract) });
        } catch (error) {
            if (mine !== detailTicket || detail.id !== id) return;
            console.warn(NAME, error);
            Object.assign(detail, { status: 'error', message: error?.message ?? String(error) });
        }
        if (side === 'detail') drawDetail();
    }

    function nodeBlock(node) {
        const box = element('article', '', 'jh-shop-node');
        const head = element('div', '', 'jh-shop-node-head');
        head.append(element('strong', node.name || node.id), badge(node.type));
        if (node.subtype) head.append(element('span', node.subtype, 'jh-tag'));
        box.append(
            head,
            element('p', joins([node.eraName, node.laneName, `${node.type === 'part' ? '进化点' : '研究量'} ${node.cost || '—'}`]), 'jh-sprout-note'),
        );
        if (node.aliases.length) box.append(element('p', '别名：' + node.aliases.join('、'), 'jh-sprout-note'));
        if (node.summary) box.append(element('p', node.summary, 'jh-hint'));
        // 前置：几组都要满足，一组里任选一个。
        if (node.parents.length) box.append(element('p', '前置：' + node.parents.map(group => group.map(parent => parent.name).join(' 或 ')).join('；并且 '), 'jh-hint'));
        if (node.effectsText) box.append(element('p', '效果：' + node.effectsText, 'jh-hint'));
        for (const thing of node.unlock) {
            box.append(element('p', `${thing.name}${thing.aliases.length ? '（又叫 ' + thing.aliases.join('、') + '）' : ''}：${thing.text}`, 'jh-sprout-line'));
        }
        if (node.entry) box.append(element('p', node.entry, 'jh-sprout-line'));
        return box;
    }

    function drawDetail() {
        const pane = ui.side;
        pane.replaceChildren();
        if (side !== 'detail' || !detail.id) return;
        const head = element('div', '', 'jh-shop-side-head');
        const close = button('×', closeSide, 'stt-icon');
        close.setAttribute('aria-label', '收起详情');
        head.append(element('h2', detail.shown?.meta.name || detail.branch?.name || (detail.status === 'loading' ? '正在读取…' : '这一支分支')), close);
        pane.append(head);
        if (detail.status === 'loading') return pane.append(element('p', '正在读取这一支分支…', 'jh-empty'));
        if (detail.status === 'error') {
            return pane.append(
                element('p', '这一支分支读不出来：' + detail.message, 'jh-report-text'),
                marked('再读一次', () => {
                    Object.assign(detail, { status: 'loading' });
                    drawDetail();
                    void loadDetail(detail.id);
                }, 'jh-action', 'detail-retry'),
            );
        }
        const item = detail.branch;
        const shown = detail.shown;
        const kind = element('p', '', 'jh-shop-kinds');
        kind.append(badge(shown.kind) ?? element('span', ''), element('span', '长在 ' + (shown.where || '读不出挂在哪个时代'), 'jh-sprout-note'));
        pane.append(
            element('p', joins([item.author, `第 ${item.version} 版`, `${item.nodes} 个节点`, `下载 ${Number(item.downloads || 0).toLocaleString('en-US')}`, when(item.updated)]), 'jh-sprout-note'),
            kind,
        );
        if (shown.meta.summary) pane.append(element('p', shown.meta.summary, 'jh-hint'));
        if (shown.meta.description) pane.append(element('p', shown.meta.description, 'jh-hint'));
        if (shown.problems.length) {
            const faults = group('对不上这一版树的地方', 'is-fault');
            faults.append(element('p', '这一支启用不了。', 'jh-hint'), list(shown.problems.slice(0, 12)));
            pane.append(faults);
        }
        const nodes = group('节点');
        for (const node of shown.nodes) nodes.append(nodeBlock(node));
        pane.append(nodes);
        if (shown.lore.length) {
            const lore = group('自带的条目');
            for (const entry of shown.lore) lore.append(element('p', `写到「${entry.keys.join('」「')}」时：${entry.text}`, 'jh-hint'));
            pane.append(lore);
        }
        const actions = element('footer', '', 'jh-actions');
        actions.append(...switchButtons(item));
        const visit = element('a', '在浏览器里打开', 'jh-action');
        visit.href = createWorkshopApi({ server: serverOf() }).base + '/?id=' + encodeURIComponent(item.id);
        visit.target = '_blank';
        visit.rel = 'noopener';
        actions.append(visit);
        pane.append(actions);
    }

    function closeSide() {
        side = '';
        ui.side.replaceChildren();
        drawFrame();
        // 焦点回到打开这一栏的那一颗按钮上；它没有了（比如换了页），就落到「设置」上。
        (sideOpener?.isConnected ? sideOpener : ui.settings).focus({ preventScroll: true });
    }

    // ---------- 设置 ----------

    function openSettings() {
        sideOpener = document.activeElement;
        side = 'settings';
        drawSettings();
        drawFrame();
        ui.side.querySelector('input')?.focus({ preventScroll: true });
    }

    function drawSettings() {
        const saved = workshop.settings();
        const pane = ui.side;
        pane.replaceChildren();
        const head = element('div', '', 'jh-shop-side-head');
        const close = button('×', closeSide, 'stt-icon');
        close.setAttribute('aria-label', '收起设置');
        head.append(element('h2', '工坊的设置'), close);
        const form = element('form', '', 'jh-shop-form');
        // 地址写得对不对由这里自己来说：浏览器自带的那句英文提示不要。
        form.noValidate = true;
        const server = input('url', saved.server, '工坊地址', { placeholder: 'https://', spellcheck: 'false' });
        const name = input('text', saved.name, '作者名', { maxlength: String(LIMITS.author) });
        const secret = input('password', saved.key, '作者密钥', { autocomplete: 'off', spellcheck: 'false' });
        const fresh = element('p', '起了一把新的：点「存下来」它才记进插件的设置。', 'jh-field-hint');
        fresh.setAttribute('role', 'status');
        fresh.hidden = true;
        const show = button('显示', () => {
            const reveal = secret.type === 'password';
            secret.type = reveal ? 'text' : 'password';
            show.textContent = reveal ? '藏起来' : '显示';
            show.setAttribute('aria-pressed', String(reveal));
        }, 'jh-action');
        show.setAttribute('aria-pressed', 'false');
        const make = button('起一把新的', () => {
            secret.value = newAuthorKey();
            secret.type = 'text';
            show.textContent = '藏起来';
            show.setAttribute('aria-pressed', 'true');
            fresh.hidden = false;
            secret.select();
        }, 'jh-action');
        const copy = button('复制密钥', async () => {
            secret.select();
            let done = true;
            try {
                await navigator.clipboard.writeText(secret.value);
            } catch (error) {
                // 浏览器不让网页写剪贴板：密钥已经选上，让玩家自己按一下复制。
                done = false;
            }
            copy.textContent = done ? '已复制' : '按 Ctrl+C 复制';
            setTimeout(() => {
                copy.textContent = '复制密钥';
            }, done ? 2000 : 5000);
        }, 'jh-action');
        const tools = element('div', '', 'jh-shop-actions');
        tools.append(show, make, copy);
        const save = button('存下来', () => form.requestSubmit(), 'jh-action jh-primary');
        save.type = 'submit';
        form.append(
            field('工坊地址', server, '官方的是 https://jinhua-workshop.pages.dev；自己搭的填自己的地址。'),
            field('作者名', name, '上传时署在分支上的名字，至多 24 个字。'),
            field('作者密钥', secret, '上传时带着它；往后改这一支、传新版本也要它。它记在插件的设置里，换一台设备要自己带过去。'),
            fresh,
            tools,
            save,
        );
        form.addEventListener('submit', async event => {
            event.preventDefault();
            let patch;
            try {
                patch = settingsPatch({ server: server.value, name: name.value, key: secret.value });
            } catch (error) {
                return report(error.message, [], true);
            }
            try {
                await workshop.save(patch);
            } catch (error) {
                console.warn(NAME, error);
                return report('设置没有存下来：' + error.message, [], true);
            }
            side = '';
            ui.side.replaceChildren();
            drawFrame();
            report('工坊的设置存好了。');
            if (tab === 'browse') {
                browse.page = 1;
                browse.items = [];
                void loadBrowse();
            }
            ui.settings.focus({ preventScroll: true });
        });
        pane.append(head, form);
    }

    // ---------- 启用与停用 ----------

    // 等着的动作做完之后，焦点回到原先那一块里原先那一颗按钮上；它没有了（启用之后「启用」换成了「停用」），就落到那一块的头一颗。
    function place() {
        const active = document.activeElement;
        return { home: [parts.list, parts.enabled, parts.exportActions, ui.side].find(node => node?.contains(active)), key: active?.dataset.key ?? '' };
    }

    function settle({ home, key }) {
        if (!home?.isConnected) return;
        (home.querySelector(`[data-key="${CSS.escape(key)}"]`) ?? home.querySelector('[data-key]'))?.focus({ preventScroll: true });
    }

    // 启用一支到这一局。target 是工坊上的一支（编号，也许还带着它在哪个工坊），或者是一份读进来的分支包。
    async function enable(target) {
        if (busy || !usable()) return;
        const back = place();
        lock(true);
        try {
            const server = target.server || serverOf();
            let pkg = target.pkg;
            let branch = target.branch;
            if (!pkg) ({ branch, pkg } = await createWorkshopApi({ server }).branch(target.id));
            const service = await workshop.open();
            const { warnings } = await service.enable(pkg, { id: branch.id, version: branch.version });
            // 记进「早先启用过的」只是顺手的事：存不下也不算启用失败。
            try {
                await workshop.save({ recent: remember(workshop.recent(), { id: branch.id, version: branch.version, name: branch.name, author: branch.author, server }) });
            } catch (error) {
                console.warn(NAME, error);
            }
            hideReport();
            // 没有要提醒的事就过一会儿自己收起；有（对着另一版树做的、这一回没写进变量）就留着等玩家看。
            const done = `已启用「${branch.name}」（第 ${branch.version} 版，${pkg.nodes.length} 个节点）：${fresh() ? '落笔的时候它跟着进这一局。' : '它的节点、档案与详解进了这一局。'}`;
            notice(done + warnings.join(' '), warnings.length ? 0 : 9000, true);
            await onEnabled();
        } catch (error) {
            fail('没有启用', error);
        } finally {
            lock(false);
        }
        if (side === 'detail') drawDetail();
        if (tab === 'browse' && parts.list) drawBrowse();
        settle(back);
    }

    async function disable(id) {
        if (busy) return;
        const back = place();
        lock(true);
        try {
            const name = stateOf(id)?.名 ?? id;
            await (await workshop.open()).disable(id);
            hideReport();
            notice(`已停用「${name}」：落笔时不再带它。`, 7000, true);
            await onEnabled();
        } catch (error) {
            fail('没有停用', error);
        } finally {
            lock(false);
        }
        if (side === 'detail') drawDetail();
        if (tab === 'browse' && parts.list) drawBrowse();
        settle(back);
    }

    // 从文件启用：读进来、过同一套核对，编号由这里起。
    async function enableFile(file) {
        let pkg;
        try {
            pkg = readPackage(await file.text());
        } catch (error) {
            return fail('这个文件读不出分支', error);
        }
        await enable({
            pkg,
            branch: { id: newBranchId(), version: 1, name: String(pkg?.meta?.name ?? ''), author: String(pkg?.meta?.author ?? '') },
        });
    }

    async function forget(id) {
        try {
            await workshop.save({ recent: workshop.recent().filter(item => item.id !== id) });
        } catch (error) {
            console.warn(NAME, error);
            return report('没有忘掉：' + error.message, [], true);
        }
        drawEnabled();
    }

    // ---------- 已启用 ----------

    function renderEnabled() {
        const main = ui.main;
        main.replaceChildren();
        main.append(element('p', fresh()
            ? '现在启用的分支跟着这一局走：落笔之后，它的节点出现在时代盘上，档案与详解写进这一局的知识书。'
            : '启用的分支跟着这一局走：它的节点出现在时代盘上，档案与详解写进这一局的知识书。开了局只能再开，取不下；换了一局，要重新启用。', 'jh-hint'));
        parts.enabled = element('div', '', 'jh-shop-stack');
        main.append(parts.enabled);
        drawEnabled();
    }

    function drawEnabled() {
        if (!parts.enabled) return;
        keepFocus(parts.enabled, () => {
            const box = parts.enabled;
            box.replaceChildren();
            const entries = Object.entries(enabledNow());
            const total = entries.reduce((sum, [, item]) => sum + item.节点.length, 0);
            const cards = element('ul', '', 'jh-shop-list');
            if (!entries.length) cards.append(stateBox(fresh() ? '还没有启用的分支。' : '这一局还没有启用工坊的分支。'));
            for (const [id, item] of entries) {
                const card = element('li', '', 'jh-shop-card');
                const head = element('div', '', 'jh-shop-card-head');
                head.append(element('strong', item.名), badge(item.类型));
                const actions = element('div', '', 'jh-shop-card-actions');
                // 还没开局时盘还没长出来，没有什么可看的。
                if (!fresh()) actions.append(marked('在盘上看', () => toBoard(item.节点.map(row => row[0]), item.名), 'jh-action', 'look-' + id));
                actions.append(fresh() ? marked('停用', () => disable(id), 'jh-action', 'drop-' + id) : held('这一局里开着', 'held-' + id));
                card.append(head, element('p', joins([item.作者, `第 ${item.版本} 版`, `${item.节点.length} 个节点`, fresh() ? '落笔时带上' : '']), 'jh-sprout-note'));
                if (item.简介) card.append(element('p', item.简介, 'jh-shop-summary'));
                card.append(actions);
                cards.append(card);
            }
            const count = element('p', '', 'jh-shop-count');
            count.setAttribute('role', 'status');
            count.textContent = !entries.length ? ''
                : `${fresh() ? '落笔时带上' : '这一局启用了'} ${entries.length} 支分支，共 ${total} 个节点（至多 ${Engine.WORKSHOP.branches} 支、${Engine.WORKSHOP.nodes} 个节点）。`;
            const earlier = group('早先启用过的');
            const recent = workshop.recent();
            if (!recent.length) earlier.append(element('p', '启用过的分支记在这里：换了一局，点一下就带进来。', 'jh-empty'));
            const rows = element('ul', '', 'jh-shop-rows');
            for (const item of recent) rows.append(recentRow(item));
            earlier.append(rows);
            const file = element('div', '', 'jh-shop-actions jh-shop-file-row');
            const pick = marked('从文件启用', () => ui.file.click(), 'jh-action', 'file');
            file.append(pick, element('span', '别人给的分支文件（.branch.json）：启用了同样进这一局的知识书。', 'jh-field-hint'));
            box.append(count, cards, earlier, file);
        });
    }

    // 空的、出错的、等着人的那几块。
    function stateBox(text, ...controls) {
        const box = element('li', '', 'jh-shop-state');
        box.append(element('p', text, 'jh-empty'));
        if (controls.length) {
            const row = element('div', '', 'jh-shop-actions');
            row.append(...controls);
            box.append(row);
        }
        return box;
    }

    function recentRow(item) {
        const on = stateOf(item.id);
        const row = element('li', '', 'jh-shop-row');
        row.append(element('strong', item.name || item.id), element('span', joins([item.author, `第 ${item.version} 版`]), 'jh-sprout-note'));
        const actions = element('div', '', 'jh-shop-actions');
        // 开了局，这一局里已经开着这一支的另一个版本：换不了。
        const locked = Boolean(on) && !fresh() && on.版本 !== item.version;
        const add = marked(on && on.版本 === item.version ? `${fresh() ? '落笔时带上' : '这一局里'}已是第 ${on.版本} 版` : on ? `更新到第 ${item.version} 版` : '启用到这一局',
            () => enable({ id: item.id, server: item.server }), 'jh-action jh-primary', 'recent-add-' + item.id);
        add.disabled = !usable() || Boolean(on && on.版本 === item.version) || locked;
        add.title = locked ? LOCKED : usable() ? '' : whyNot();
        actions.append(add, marked('忘掉', () => forget(item.id), 'jh-action', 'recent-forget-' + item.id));
        row.append(actions);
        return row;
    }

    // ---------- 导出 ----------

    function renderExport() {
        const main = ui.main;
        main.replaceChildren();
        draft ??= { picked: new Set(), known: {}, meta: { name: '', summary: '', author: workshop.settings().name, description: '' } };
        adopt();
        main.append(element('p', '把这一局留下的新枝打包成一支分支：传到工坊给别人用，或者只下载成文件自己用。传上来的内容要全年龄、不带个人信息。', 'jh-hint'));
        const pick = group('挑要带走的新枝');
        parts.pick = element('div', '', 'jh-shop-stack');
        pick.append(parts.pick);
        const meta = group('这一支分支');
        const grid = element('div', '', 'jh-shop-fields');
        const bind = (control, keyName) => control.addEventListener('input', () => {
            draft.meta[keyName] = control.value;
            previewStamp = '';
            preview();
        });
        const name = input('text', draft.meta.name, '分支的名字', { maxlength: String(LIMITS.name), placeholder: '至多 24 个字' });
        const author = input('text', draft.meta.author, '作者名', { maxlength: String(LIMITS.author), placeholder: '至多 24 个字' });
        const summary = input('text', draft.meta.summary, '一句话简介', { maxlength: String(LIMITS.summary), placeholder: '这支分支讲的是什么，至多 120 个字' });
        const description = element('textarea');
        description.rows = 4;
        description.value = draft.meta.description;
        description.setAttribute('aria-label', '说明');
        description.setAttribute('maxlength', String(LIMITS.description));
        for (const [control, keyName] of [[name, 'name'], [author, 'author'], [summary, 'summary'], [description, 'description']]) bind(control, keyName);
        grid.append(
            field('分支的名字', name), field('作者', author),
            field('一句话简介', summary, '给别人看的一句话。'),
            field('说明', description, '可省。写给用的人看：怎么想出来的、适合什么样的局面。'),
        );
        meta.append(grid);
        parts.outcome = element('section', '', 'jh-shop-outcome');
        // 核对的一句话是读屏软件要念的，单独放一块不重画的；逐条的缘由在它底下。
        parts.verdict = element('p', '', 'jh-shop-verdict');
        parts.verdict.setAttribute('role', 'status');
        parts.verdictDetail = element('div', '', 'jh-shop-verdict-detail');
        parts.outcome.append(element('h3', '核对', 'jh-section-title'), parts.verdict, parts.verdictDetail);
        parts.exportActions = element('footer', '', 'jh-actions jh-shop-export-actions');
        main.append(pick, meta, parts.outcome, parts.exportActions);
        grownStamp = '';
        previewStamp = '';
        drawPicks();
        preview();
    }

    // 新长出来的新枝默认挑上；写过的几栏字不动。
    function adopt() {
        for (const key of Object.keys(tree?.科研?.$新枝 ?? {})) {
            if (draft.known[key]) continue;
            draft.known[key] = true;
            draft.picked.add(key);
        }
    }

    function drawPicks() {
        const grown = tree?.科研?.$新枝 ?? {};
        const stamp = Object.entries(grown).map(([key, item]) => `${key}:${item.阶段}:${item.名称}`).join('|');
        if (stamp === grownStamp) return;
        grownStamp = stamp;
        keepFocus(parts.pick, () => {
            parts.pick.replaceChildren();
            const entries = Object.entries(grown);
            if (!entries.length) return parts.pick.append(element('p', '这一局还没有留下新枝。叙事提出新芽、你点「留下」之后才会长出来。', 'jh-empty'));
            for (const [key, item] of entries) {
                const era = data.index.eras.get(item.时代);
                const parent = data.index.byId.get(item.父节点)?.name ?? grown[item.父节点]?.名称 ?? item.父节点;
                const check = element('input');
                check.type = 'checkbox';
                check.checked = draft.picked.has(key);
                check.addEventListener('change', () => {
                    if (check.checked) draft.picked.add(key);
                    else draft.picked.delete(key);
                    previewStamp = '';
                    preview();
                });
                const row = element('label', '', 'jh-check-row');
                row.append(
                    check,
                    element('strong', item.名称 || key),
                    element('span', joins([`${item.类型}${item.小类 ? ' · ' + item.小类 : ''}`, era?.name ?? item.时代, `挂在「${parent}」下`, item.阶段]), 'jh-sprout-note'),
                );
                parts.pick.append(row);
            }
        });
    }

    const resultOf = () => packageOf(tree, [...draft.picked], draft.meta, data.index, data.contract);

    // 核对的结果与出件的两颗按钮。内容没变就不重画，写着字的时候焦点不丢。
    function preview() {
        if (!parts.outcome) return;
        const result = resultOf();
        const stamp = JSON.stringify([result.pkg, result.skipped, sent]);
        if (stamp === previewStamp) return;
        previewStamp = stamp;
        const whole = result.pkg.nodes.length > 0 && !result.problems.length;
        parts.verdict.textContent = !result.pkg.nodes.length
            ? draft.picked.size ? '挑中的新枝都挂不上工坊的分支。' : '还没有挑新枝。'
            : result.problems.length ? `${result.pkg.nodes.length} 个节点，还有 ${result.problems.length} 处要补。` : `${result.pkg.nodes.length} 个节点，都合格，可以传了。`;
        parts.verdict.classList.toggle('is-ok', whole);
        const told = parts.verdictDetail;
        told.replaceChildren();
        if (result.pkg.nodes.length) told.append(element('p', `节点：${result.pkg.nodes.map(node => node.name).join('、')}。`, 'jh-hint'));
        if (result.problems.length) told.append(list(result.problems));
        if (result.skipped.length) told.append(element('p', '这几颗带不走：', 'jh-hint'), list(result.skipped, 'is-warn'));
        keepFocus(parts.exportActions, () => {
            const actions = parts.exportActions;
            actions.replaceChildren();
            const save = marked('下载成分支文件', () => download(result.pkg), 'jh-action', 'export-save');
            save.disabled = !result.pkg.nodes.length;
            const send = marked('传到工坊', upload, 'jh-action jh-primary', 'export-send');
            send.disabled = !whole;
            actions.append(save, send);
            if (sent) {
                const visit = element('a', '去工坊看看这一支', 'jh-action');
                visit.href = sent.server.replace(/\/+$/, '') + '/?id=' + encodeURIComponent(sent.id);
                visit.target = '_blank';
                visit.rel = 'noopener';
                actions.append(visit);
            }
        });
    }

    function download(pkg) {
        const url = URL.createObjectURL(new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' }));
        const link = element('a');
        link.href = url;
        link.download = `${pkg.meta.name || '未命名的分支'}.branch.json`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        report('分支文件下载好了：把它传给别人，或者自己留着。');
    }

    async function upload() {
        const result = resultOf();
        if (!result.pkg.nodes.length || result.problems.length) return;
        const settings = workshop.settings();
        if (!validAuthorKey(settings.key)) {
            openSettings();
            return report('传到工坊要有一把作者密钥：在设置里点「起一把新的」，再点「存下来」。', [], true);
        }
        if (busy) return;
        const back = place();
        lock(true);
        const send = parts.exportActions.querySelector('[data-key="export-send"]');
        if (send) send.textContent = '正在传…';
        try {
            const reply = await createWorkshopApi({ server: settings.server }).upload(result.pkg, settings.key);
            sent = { id: reply.id, server: settings.server };
            hideReport();
            notice(`传上来了：「${result.pkg.meta.name}」的编号是 ${reply.id}。编号和作者密钥一起收好：往后在工坊的网页上改它要这两样。`, 0, true);
        } catch (error) {
            fail('没有传上去', error);
        } finally {
            lock(false);
        }
        previewStamp = '';
        preview();
        settle(back);
    }

    // ---------- 外面调的 ----------

    async function enter() {
        if (data) return true;
        try {
            data = await loadData();
            return true;
        } catch (error) {
            fail('插件的数读不出来', error);
            return false;
        }
    }

    function renderTab() {
        if (tab === 'browse') renderBrowse();
        else if (tab === 'enabled') renderEnabled();
        else renderExport();
    }

    async function show(name) {
        if (tab === name) return;
        tab = name;
        drawFrame();
        if (!(await enter())) return;
        renderTab();
        ui.main.scrollTop = 0;
        // 回到浏览页就重读一遍列表：刚传上去的、别人刚传的都看得见；旧的那一份先留着，不闪一下空白。
        if (tab === 'browse') void loadBrowse();
    }

    // 切到创意工坊：头一回先把插件自带的数据读出来，再画当前这一页。
    async function open() {
        host.hidden = false;
        if (!(await enter())) return;
        renderTab();
        drawFrame();
        if (tab === 'browse') void loadBrowse();
    }

    // 时代盘每回重读快照之后送来最新的：这一会儿是什么处境、这一刻的变量树。只重画跟着变的那几块。
    function update({ ready: on, tree: next, phase: place = 'loading' }) {
        // 还没开局与开了局之间换了：已启用那一页开头的话与开关也跟着换。
        const flip = phase !== place;
        ready = on;
        tree = next;
        phase = place;
        if (!data || host.hidden) return;
        drawFrame();
        if (tab === 'browse' && parts.list) keepFocus(parts.list, drawBrowse);
        if (tab === 'enabled') (flip ? renderEnabled : drawEnabled)();
        if (tab === 'export' && parts.pick) {
            adopt();
            drawPicks();
            previewStamp = '';
            preview();
        }
    }

    for (const item of ui.tabs) {
        item.addEventListener('click', () => void show(item.dataset.tab));
        item.addEventListener('keydown', event => {
            const at = ui.tabs.indexOf(item);
            const to = { ArrowRight: (at + 1) % ui.tabs.length, ArrowLeft: (at + ui.tabs.length - 1) % ui.tabs.length, Home: 0, End: ui.tabs.length - 1 }[event.key];
            if (to === undefined) return;
            event.preventDefault();
            ui.tabs[to].focus();
            void show(ui.tabs[to].dataset.tab);
        });
    }
    ui.settings.addEventListener('click', openSettings);
    ui.reload.addEventListener('click', () => {
        hideReport();
        if (tab === 'browse') {
            browse.items = [];
            void loadBrowse();
        } else {
            renderTab();
            drawFrame();
        }
    });
    ui.file.addEventListener('change', () => {
        const file = ui.file.files[0];
        ui.file.value = '';
        if (file) void enableFile(file);
    });

    return { open, close: () => { host.hidden = true; }, update, visible: () => !host.hidden };
}
