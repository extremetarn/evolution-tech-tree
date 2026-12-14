import { createPacks } from './packs.mjs';
import { createAtlas } from './atlas.mjs';
// 进化科研台 · 创意工坊的界面
//
// 面板上的第二块（第一块是时代盘，见 board.mjs）。与工坊站点往来、启用与停用、打包在 workshop.mjs；
// 一支分支排成什么样在 shop-model.mjs；自己写分支的那一页在 editor.mjs；审核那一页在 review.mjs。
//
//   浏览     搜索、类别、排序、翻页；点「看详情」在右边读这一支的说明、节点与自带的条目
//   我的分支 自己写的分支，存在插件的设置里：写完当场启用到这一局，不必先传到工坊；要给别人用再传上去
//   已启用   这一局装着哪几支、开关、早先启用过的（换了一局可以一键带进来）、从文件启用
//   导出     挑这一局留下的新枝 → 一支分支 → 下载成文件，或传到工坊
//   审核     平时看不见：在「设置」里用管理密钥认过身份才出现
//   设置     工坊地址、作者名、作者密钥；放在右边那一栏，左边的列表照常可用
//
// 每一支分支一个开关。还没开局（时代盘上是一颗种子）这里照常能进，开关随便拨：装着的分支落笔的时候跟着进这一局。
// 开了局只能再开：已经开着的锁上，取不下，也不换版本。
// 启用之后请时代盘重读快照：分支的节点跟着出现在盘上，知识书里的条目也对齐了（记法见 workshop.mjs）。

import * as Engine from './engine.mjs';
import { LIMITS, checkBranch, typeOf } from './branch.mjs';
import { KIND_NAMES, SORTS, describeBranch, listQuery, settingsPatch, when, whereText } from './shop-model.mjs';
import { createWorkshopApi, keepLocal, newAuthorKey, newBranchId, packageOf, readPackage, remember, validAuthorKey } from './workshop.mjs';
import { parentsFor } from './editor-model.mjs';
import { createEditor } from './editor.mjs';
import { createReview } from './review.mjs';
import { DESIGNER_NAMES, checkComponent, checkDesign, packageOfComponent, packageOfDesign } from './design.mjs';
import { keep as keepWork, newId } from './designer.mjs';
import { takeCover } from './cover.mjs';

const NAME = '进化科研台';
const KIND_OPTIONS = [['', '全部类别'], ...Object.entries(KIND_NAMES)];
const joins = (list, separator = ' · ') => list.filter(Boolean).join(separator);

export function createShop({ dialog, element, button, loadData, workshop, designer, notice, onEnabled, toBoard }) {
    // ---------- 骨架 ----------

    const host = element('section', '', 'jh-shop');
    host.id = 'jh-shop';
    host.hidden = true;
    host.setAttribute('aria-label', '创意工坊');
    host.innerHTML = `
        <div class="jh-shop-bar">
            <div class="jh-tabs" role="tablist" aria-label="创意工坊的几页">
                <button type="button" class="jh-tab" id="jh-shop-tab-browse" role="tab" aria-selected="true" aria-controls="jh-shop-main" data-tab="browse">浏览</button>
                <button type="button" class="jh-tab" id="jh-shop-tab-packs" role="tab" aria-selected="false" aria-controls="jh-shop-main" data-tab="packs" tabindex="-1">整合包</button>
                <button type="button" class="jh-tab" id="jh-shop-tab-atlas" role="tab" aria-selected="false" aria-controls="jh-shop-main" data-tab="atlas" tabindex="-1">时代盘预览</button>
                <button type="button" class="jh-tab" id="jh-shop-tab-mine" role="tab" aria-selected="false" aria-controls="jh-shop-main" data-tab="mine" tabindex="-1">我的分支<b class="jh-tab-count" data-count="mine" hidden></b></button>
                <button type="button" class="jh-tab" id="jh-shop-tab-enabled" role="tab" aria-selected="false" aria-controls="jh-shop-main" data-tab="enabled" tabindex="-1">已启用<b class="jh-tab-count" data-count="enabled" hidden></b></button>
                <button type="button" class="jh-tab" id="jh-shop-tab-export" role="tab" aria-selected="false" aria-controls="jh-shop-main" data-tab="export" tabindex="-1">导出<b class="jh-tab-count" data-count="export" hidden></b></button>
                <button type="button" class="jh-tab" id="jh-shop-tab-review" role="tab" aria-selected="false" aria-controls="jh-shop-main" data-tab="review" tabindex="-1" hidden>审核</button>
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
        <input type="file" class="jh-shop-file" accept=".json,application/json" hidden>
        <input type="file" class="jh-shop-import" accept=".json,application/json" hidden aria-label="读进一支分支文件">
        <input type="file" class="jh-shop-cover" accept="image/png,image/jpeg,image/webp" hidden aria-label="给工坊上的这一支选一张封面">`;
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
        import: find('.jh-shop-import'),
        cover: find('.jh-shop-cover'),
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
    // 盘上眼下的时代，与盘上最后选中的那个节点：从它长一支分支时用。
    let era = '';
    let picked = null;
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
    // 浏览的那一栏看的是什么：分支、组件还是设计；组件与设计可按设计器筛。三者共用搜索与排序。
    const SHELVES = [['branch', '分支'], ['component', '组件'], ['design', '设计']];
    const shelf = { view: 'branch', maker: '' };
    // 设计器的定义（部位叫什么）：收组件与设计时要核对，列表上也要拿它把部位写成名字。头一回用到时读一次。
    let defs = null;
    const slotName = (designerId, slot) => defs?.designers?.find(one => one.id === designerId)?.slots?.find(one => one.id === slot)?.name
        ?? (designerId === 'ship' ? { power: '供能', weapon: '武器', armor: '装甲', shield: '护盾', device: '设备' }[slot] : null) ?? slot;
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

    // 两步的删除：头一下点成「真的删掉？」，四秒内再点才删；过了一会儿自己变回去。
    function armed(text, action, key, confirmText = '真的删掉？') {
        const control = marked(text, () => {
            if (control.dataset.armed) return action();
            control.dataset.armed = 'true';
            control.textContent = confirmText;
            control.classList.add('is-danger');
            setTimeout(() => {
                delete control.dataset.armed;
                control.textContent = text;
                control.classList.remove('is-danger');
            }, 4000);
        }, 'jh-action', key);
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
        for (const node of [ui.main, ui.side, ui.settings, ui.reload, ...ui.tabs]) node.inert = on;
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

    // 每一支分支一个开关，跟着这一局里这一支的状态变。item 是 { 编号, 版本 }；on 是启用它的动作。
    // 还没开局随便拨：启用、停用、更新到更新的版本。开了局只能再开：已经开着这一支的，开关锁上。
    function switchButtons(item, on) {
        const state = stateOf(item.id);
        if (state && state.版本 === item.version) {
            return [fresh() ? marked('停用', () => disable(item.id), 'jh-action', 'drop-' + item.id) : held('这一局里开着', 'held-' + item.id)];
        }
        // 开了局，这一局里已经开着这一支的另一个版本：换不了。
        const locked = Boolean(state) && !fresh();
        const add = marked(state ? `更新到第 ${item.version} 版` : '启用到这一局', on, 'jh-action jh-primary', 'add-' + item.id);
        add.disabled = !usable() || locked;
        add.title = locked ? LOCKED : usable() ? '' : whyNot();
        return [add];
    }

    // ---------- 右边那一栏 ----------

    function openSide(which, opener = document.activeElement) {
        sideOpener = opener;
        side = which;
        ui.side.hidden = false;
        drawFrame();
    }

    function closeSide() {
        side = '';
        ui.side.replaceChildren();
        review.fold();
        drawFrame();
        // 焦点回到打开这一栏的那一颗按钮上；它没有了（比如换了页），就落到「设置」上。
        (sideOpener?.isConnected ? sideOpener : ui.settings).focus({ preventScroll: true });
    }

    function sideHead(title, label) {
        const head = element('div', '', 'jh-shop-side-head');
        const close = button('×', closeSide, 'stt-icon');
        close.setAttribute('aria-label', label);
        head.append(element('h2', title), close);
        return head;
    }

    // ---------- 框 ----------

    function drawFrame() {
        for (const item of ui.tabs) {
            item.setAttribute('aria-selected', String(item.dataset.tab === tab));
            item.tabIndex = item.dataset.tab === tab ? 0 : -1;
        }
        ui.main.setAttribute('aria-labelledby', 'jh-shop-tab-' + tab);
        packs.count();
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
        ui.note.hidden = !note || tab === 'atlas';
        ui.note.textContent = note;
        // 审核那一页：认过身份、而且工坊地址没换才在。
        ui.tabs.find(item => item.dataset.tab === 'review').hidden = !review.armed();
        for (const [name, count] of [['enabled', Object.keys(enabledNow()).length], ['export', Object.keys(tree?.科研?.$新枝 ?? {}).length], ['mine', workshop.local().length]]) {
            ui.counts[name].textContent = String(count);
            ui.counts[name].hidden = !count;
        }
        ui.side.hidden = !side;
        ui.side.setAttribute('aria-label', { settings: '工坊的设置', detail: '分支详情', review: '审核：分支的内容' }[side] ?? '');
    }

    // ---------- 浏览 ----------

    const packs = createPacks({ workshop, designer, element, button, main: ui.main, lock, fail, hideReport, notice, usable, onEnabled, show, openSettings });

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
        const shape = select(shelf.view, SHELVES, '看什么', value => {
            browse.items = [];
            shelf.view = value;
            shelf.maker = '';
            terms.kind = '';
            browse.page = 1;
            renderBrowse();
            void loadBrowse();
        });
        form.append(q, shape);
        if (shelf.view === 'branch') {
            form.append(select(terms.kind, KIND_OPTIONS, '类别', value => {
                terms.kind = value;
                browse.page = 1;
                void loadBrowse();
            }));
        } else {
            form.append(select(shelf.maker, [['', '全部设计器'], ...Object.entries(DESIGNER_NAMES)], '设计器', value => {
                shelf.maker = value;
                browse.page = 1;
                void loadBrowse();
            }));
        }
        form.append(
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
            const api = createWorkshopApi({ server: serverOf() });
            const page = shelf.view === 'branch'
                ? await api.list(listQuery({ ...terms, page: browse.page }))
                : await api.listWorks(shelf.view, { q: terms.q, designer: shelf.maker, sort: terms.sort, page: browse.page });
            if (mine !== listTicket) return;
            Object.assign(browse, { status: 'ready', items: page.items, page: page.page, pages: page.pages, total: page.total });
            if (!defs) {
                defs = (await designer.data()).context.designers;
                if (mine !== listTicket) return;
            }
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
        // 作者自己传的封面（在插件里或工坊网页上设的）：有就画，没有的话这一行自己挪上来。
        // 地址带着封面的版本号：换过封面之后列表里拿到的不会是缓存里的旧图。
        const thumb = element('img', '', 'jh-shop-thumb');
        thumb.src = serverOf() + (item.cover?.thumb ?? `/api/branches/${item.id}/cover/thumb`);
        thumb.alt = '';
        thumb.loading = 'lazy';
        thumb.addEventListener('error', () => thumb.remove());
        card.append(thumb);
        const actions = element('div', '', 'jh-shop-card-actions');
        actions.append(marked('看详情', () => showDetail(item), 'jh-action', 'look-' + item.id), ...switchButtons(item, () => enable({ id: item.id })), packs.toggle(item, 'branch'));
        card.append(
            head,
            element('p', joins([item.author, `第 ${item.version} 版`, `${item.nodes} 个节点`, `下载 ${Number(item.downloads || 0).toLocaleString('en-US')}`, when(item.updated)]), 'jh-sprout-note'),
            element('p', item.summary, 'jh-shop-summary'),
        );
        if (item.spread?.eras?.length) card.append(element('p', '长在 ' + whereText(item.spread.eras, data.contract), 'jh-sprout-note'));
        card.append(actions);
        return card;
    }

    // 一件组件或设计：缩略图（有的话）、名字、设计器与部位、作者、简介，底下是「收进库里」。
    function workCard(item) {
        const card = element('li', '', 'jh-shop-card');
        const head = element('div', '', 'jh-shop-card-head');
        head.append(element('strong', item.name), element('span', DESIGNER_NAMES[item.designer] ?? item.designer, 'jh-tag'));
        if (item.category && shelf.view === 'component') head.append(element('span', slotName(item.designer, item.category), 'jh-tag'));
        const thumb = element('img', '', 'jh-shop-thumb');
        thumb.src = serverOf() + (item.cover?.thumb ?? `/api/${shelf.view}s/${item.id}/cover/thumb`);
        thumb.alt = '';
        thumb.loading = 'lazy';
        thumb.addEventListener('error', () => thumb.remove());
        card.append(
            thumb,
            head,
            element('p', joins([item.author, `第 ${item.version} 版`, `下载 ${Number(item.downloads || 0).toLocaleString('en-US')}`, when(item.updated)]), 'jh-sprout-note'),
        );
        if (item.summary) card.append(element('p', item.summary, 'jh-shop-summary'));
        const actions = element('div', '', 'jh-shop-actions');
        actions.append(marked('收进库里', () => void receive(item), 'jh-action', 'take-' + item.id), packs.toggle(item, shelf.view));
        card.append(actions);
        return card;
    }

    // 收一件组件或设计进库里：取回来、按与服务端同一套规矩核对、存进自建部件库或设计库。
    async function receive(item) {
        if (kit.busy()) return;
        const kind = shelf.view;
        kit.lock(true);
        try {
            const { pkg } = await createWorkshopApi({ server: serverOf() }).work(kind, item.id);
            const context = (await designer.data()).context;
            const remote = { id: item.id, server: serverOf() };
            if (kind === 'component') {
                const checked = checkComponent(pkg, context);
                if (checked.problems.length) return fail('这一件收不进来', { message: '核对没通过。', problems: checked.problems });
                await designer.save({ components: keepWork(designer.components(), newId(), packageOfComponent(checked), { remote }) });
                notice(`收进自建部件库了：「${item.name}」。`, 6000, true);
            } else {
                const checked = checkDesign(pkg, context);
                if (checked.problems.length) return fail('这一件收不进来', { message: '核对没通过。', problems: checked.problems });
                await designer.save({ designs: keepWork(designer.designs(), newId(), packageOfDesign(checked), { remote }) });
                notice(`收进设计库了：「${item.name}」。到设计器里打开它。`, 6000, true);
            }
            onEnabled?.();
        } catch (error) {
            fail('没有收进来', error);
        } finally {
            kit.lock(false);
        }
    }

    function drawBrowse() {
        if (!parts.list) return;
        const filtered = terms.q || terms.kind || shelf.maker;
        const unit = shelf.view === 'branch' ? '支分支' : `件${shelf.view === 'component' ? '组件' : '设计'}`;
        parts.count.textContent = browse.status === 'ready'
            ? [`找到 ${browse.total} ${unit}`, terms.q ? `搜的是「${terms.q}」` : '', terms.kind ? `只看${KIND_NAMES[terms.kind]}` : '', shelf.maker ? `只看${DESIGNER_NAMES[shelf.maker] ?? shelf.maker}` : ''].filter(Boolean).join('，') + '。'
            : browse.status === 'loading' ? `正在读取${shelf.view === 'branch' ? '分支' : '工坊'}…` : '';
        parts.list.replaceChildren();
        if (browse.status === 'error') {
            const box = element('li', '', 'jh-shop-state');
            const row = element('div', '', 'jh-shop-actions');
            row.append(marked('再试一次', () => loadBrowse(), 'jh-action', 'retry'), marked('去设置里看地址', () => openSettings(), 'jh-action', 'goto-settings'));
            box.append(element('p', '分支列表没有读出来：' + browse.message, 'jh-report-text'), row);
            parts.list.append(box);
        } else if (browse.status === 'ready' && !browse.items.length) {
            const box = element('li', '', 'jh-shop-state');
            box.append(element('p', filtered ? `这个条件下没有${shelf.view === 'branch' ? '分支' : '这一类的'}。`
                : shelf.view === 'branch' ? '工坊里还没有分支。头一支可以是你的：到「我的分支」里写一支，传上来。'
                    : `工坊里还没有${shelf.view === 'component' ? '组件' : '设计'}：在设计器里做一件，点「传到工坊」。`, 'jh-empty'));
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
            for (const item of browse.items) parts.list.append(shelf.view === 'branch' ? branchCard(item) : workCard(item));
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
        openSide('detail');
        Object.assign(detail, { id: item.id, status: 'loading', branch: null, shown: null });
        drawSide();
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
        if (side === 'detail') drawSide();
    }

    // 一支分支的内容：说明、节点、自带的条目。浏览页的详情与审核页的审读都照这个画。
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

    function branchContent(pane, shown, { notes = [], actions = null } = {}) {
        if (shown.meta.summary) pane.append(element('p', shown.meta.summary, 'jh-hint'));
        if (shown.meta.description) pane.append(element('p', shown.meta.description, 'jh-hint'));
        for (const note of notes) pane.append(element('p', note, 'jh-hint'));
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
        if (actions) pane.append(actions);
    }

    function drawSide() {
        const pane = ui.side;
        pane.replaceChildren();
        if (side === 'review') return review.drawSide(pane);
        if (side !== 'detail' || !detail.id) return;
        pane.append(sideHead(detail.shown?.meta.name || detail.branch?.name || (detail.status === 'loading' ? '正在读取…' : '这一支分支'), '收起详情'));
        if (detail.status === 'loading') return pane.append(element('p', '正在读取这一支分支…', 'jh-empty'));
        if (detail.status === 'error') {
            return pane.append(
                element('p', '这一支分支读不出来：' + detail.message, 'jh-report-text'),
                marked('再读一次', () => {
                    Object.assign(detail, { status: 'loading' });
                    drawSide();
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
        const actions = element('footer', '', 'jh-actions');
        actions.append(...switchButtons(item, () => enable({ id: item.id })));
        const visit = element('a', '在浏览器里打开', 'jh-action');
        visit.href = createWorkshopApi({ server: serverOf() }).base + '/?id=' + encodeURIComponent(item.id);
        visit.target = '_blank';
        visit.rel = 'noopener';
        actions.append(visit);
        branchContent(pane, shown, { actions });
    }

    // ---------- 设置 ----------

    function openSettings() {
        openSide('settings');
        drawSettings();
        ui.side.querySelector('input')?.focus({ preventScroll: true });
    }

    function drawSettings() {
        const saved = workshop.settings();
        const pane = ui.side;
        pane.replaceChildren();
        pane.append(sideHead('工坊的设置', '收起设置'));
        const form = element('form', '', 'jh-shop-form');
        // 地址写得对不对由这里自己来说：浏览器自带的那句英文提示不要。
        form.noValidate = true;
        const server = input('url', saved.server, '工坊地址', { placeholder: 'https://', spellcheck: 'false' });
        const name = input('text', saved.name, '作者名', { maxlength: String(LIMITS.author) });
        const secret = input('password', saved.key, '作者密钥', { autocomplete: 'off', spellcheck: 'false' });
        const fresh = element('p', '起了一把新的：点「存下来」它才记进插件的设置。', 'jh-field-hint');
        fresh.setAttribute('role', 'status');
        fresh.hidden = true;
        const reveal = button('显示', () => {
            const shown = secret.type === 'password';
            secret.type = shown ? 'text' : 'password';
            reveal.textContent = shown ? '藏起来' : '显示';
            reveal.setAttribute('aria-pressed', String(shown));
        }, 'jh-action');
        reveal.setAttribute('aria-pressed', 'false');
        const make = button('起一把新的', () => {
            secret.value = newAuthorKey();
            secret.type = 'text';
            reveal.textContent = '藏起来';
            reveal.setAttribute('aria-pressed', 'true');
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
        tools.append(reveal, make, copy);
        const save = button('存下来', () => form.requestSubmit(), 'jh-action jh-primary');
        save.type = 'submit';

        // 站点的管理：收着的一栏。认过管理密钥，面板里才多出「审核」那一页。
        const admin = element('details', '', 'jh-shop-admin');
        admin.append(element('summary', '站点管理'));
        const why = element('p', '这一栏是给站点的管理员用的：填管理密钥、认过身份，这个标签页里多出一页「审核」。密钥只留到标签页关掉，不记进插件的设置。', 'jh-field-hint');
        const key = input('password', '', '管理密钥', { autocomplete: 'off', spellcheck: 'false' });
        const said = element('p', '', 'jh-field-hint');
        said.setAttribute('role', 'status');
        const enter = button('进入审核', async () => {
            const value = key.value.trim();
            if (!value) {
                said.textContent = '把管理密钥填进来。';
                return key.focus();
            }
            enter.disabled = true;
            const refused = await review.unlock(value);
            enter.disabled = false;
            if (refused) {
                said.textContent = refused;
                key.select();
                return;
            }
            key.value = '';
            closeSide();
            void show('review');
        }, 'jh-action');
        const row = element('div', '', 'jh-shop-actions');
        row.append(key, enter);
        admin.append(why, row, said);
        if (review.armed()) said.textContent = '这个标签页里已经认过身份：要换一把，先到「审核」里退出。';

        form.append(
            field('工坊地址', server, '官方的是 https://jinhua-workshop.pages.dev；自己搭的填自己的地址。'),
            field('作者名', name, '上传时署在分支上的名字，至多 24 个字。'),
            field('作者密钥', secret, '上传时带着它；往后改这一支、传新版本也要它。它记在插件的设置里，换一台设备要自己带过去。'),
            fresh,
            tools,
            save,
            admin,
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
            if (tab === 'packs') packs.render();
            if (tab === 'browse') {
                browse.page = 1;
                browse.items = [];
                void loadBrowse();
            }
            ui.settings.focus({ preventScroll: true });
        });
        pane.append(form);
    }

    // ---------- 启用与停用 ----------

    // 等着的动作做完之后，焦点回到原先那一块里原先那一颗按钮上；它没有了（启用之后「启用」换成了「停用」），就落到那一块的头一颗。
    function place() {
        const active = document.activeElement;
        return { home: [parts.list, parts.mine, parts.enabled, parts.exportActions, ui.side].find(node => node?.contains(active)), key: active?.dataset.key ?? '' };
    }

    function settle({ home, key }) {
        if (!home?.isConnected) return;
        (home.querySelector(`[data-key="${CSS.escape(key)}"]`) ?? home.querySelector('[data-key]'))?.focus({ preventScroll: true });
    }

    // 启用一支到这一局。target 是工坊上的一支（编号，也许还带着它在哪个工坊），一份读进来的分支包，或者本机的一支（local）。
    async function enable(target) {
        if (busy || !usable()) return;
        const back = place();
        lock(true);
        try {
            let pkg = target.pkg;
            let branch = target.branch;
            let server = target.server || '';
            // 本机的一支：内容就在手边，编号与版本是本机清单上的。
            if (target.local) {
                pkg = target.local.pkg;
                branch = { id: target.local.id, version: target.local.version, name: String(pkg.meta?.name ?? ''), author: String(pkg.meta?.author ?? '') };
            }
            server ||= serverOf();
            if (!pkg) ({ branch, pkg } = await createWorkshopApi({ server }).branch(target.id));
            const service = await workshop.open();
            const { warnings } = await service.enable(pkg, { id: branch.id, version: branch.version });
            // 工坊上的那一支记进「早先启用过的」只是顺手的事：存不下也不算启用失败。本机的一支不用记，它一直在「我的分支」里。
            if (!target.local) {
                try {
                    await workshop.save({ recent: remember(workshop.recent(), { id: branch.id, version: branch.version, name: branch.name, author: branch.author, server }) });
                } catch (error) {
                    console.warn(NAME, error);
                }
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
        if (side === 'detail') drawSide();
        if (tab === 'browse' && parts.list) drawBrowse();
        if (tab === 'mine' && parts.mine) keepFocus(parts.mine, drawMine);
        settle(back);
    }

    // 还没开局时本机的一支改了：装着的跟着换成最新的一版，不用再点一回。换不了（改得不合法了）就留着原先那一版。
    async function renew(item) {
        try {
            await (await workshop.open()).enable(item.pkg, { id: item.id, version: item.version });
            return true;
        } catch (error) {
            console.warn(NAME, error);
            return false;
        }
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
        if (side === 'detail') drawSide();
        if (tab === 'browse' && parts.list) drawBrowse();
        if (tab === 'mine' && parts.mine) keepFocus(parts.mine, drawMine);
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

    // 传一支分支到工坊。remote 是这一支在工坊那边的编号与地址（给同一支传新版本）；没有就是传一支新的。
    async function sendPackage(pkg, remote = null) {
        const settings = workshop.settings();
        if (!validAuthorKey(settings.key)) {
            openSettings();
            throw new Error('传到工坊要有一把作者密钥：在设置里点「起一把新的」，再点「存下来」。');
        }
        return createWorkshopApi({ server: remote?.server || settings.server }).upload(pkg, settings.key, remote?.id || '');
    }

    // 给已经传上去的一支分支换封面：选一张图，缩成封面与缩略图两张存上去。没选图就当没这回事。
    let covering = null;
    async function pickCover(item) {
        covering = item;
        ui.cover.click();
    }

    async function sendCover(file) {
        const item = covering;
        covering = null;
        if (!item || !file) return;
        let picture;
        try {
            const settings = workshop.settings();
            if (!validAuthorKey(settings.key)) throw new Error('换封面要有一把作者密钥：在设置里填上原来那一把。');
            picture = await takeCover(file);
        } catch (error) {
            return report('没有换上封面：' + error.message, [], true);
        }
        try {
            const settings = workshop.settings();
            await createWorkshopApi({ server: item.remote?.server || settings.server }).setCover('branch', item.remote.id, picture, settings.key);
            notice(`封面换好了：「${item.pkg.meta?.name ?? item.id}」。工坊上的列表与详情页都跟着换。`, 7000, true);
        } catch (error) {
            fail('没有换上封面', error);
        }
        if (tab === 'mine') renderMine();
        if (tab === 'browse' && parts.list) drawBrowse();
    }

    async function dropCover(item) {
        try {
            const settings = workshop.settings();
            if (!validAuthorKey(settings.key)) throw new Error('去掉封面要有一把作者密钥：在设置里填上原来那一把。');
            await createWorkshopApi({ server: item.remote?.server || settings.server }).dropCover('branch', item.remote.id, settings.key);
            notice(`封面去掉了：「${item.pkg.meta?.name ?? item.id}」。`, 7000, true);
        } catch (error) {
            fail('没有去掉封面', error);
        }
        if (tab === 'mine') renderMine();
        if (tab === 'browse' && parts.list) drawBrowse();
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

    // ---------- 我的分支 ----------

    // 本机的分支：清单在这里，写的那一页在 editor.mjs。正在写着的时候这一页就是编写页。
    function renderMine() {
        if (editor.open) return editor.render();
        const main = ui.main;
        main.replaceChildren();
        parts.mine = element('div', '', 'jh-shop-stack');
        main.append(element('p', '自己写的分支存在插件的设置里，跟着酒馆的账号走：写完当场启用到这一局，不必先传到工坊；要给别人用，再传上去。', 'jh-hint'), parts.mine);
        drawMine();
    }

    // 盘上最后选中的那个节点，能从它长出一支分支时才给。
    const pickable = () => {
        const node = data?.index.byId.get(picked?.id);
        return node && parentsFor(typeOf(node), data.contract).some(item => item.id === node.id) ? node : null;
    };

    function drawMine() {
        if (!parts.mine) return;
        keepFocus(parts.mine, () => {
            const box = parts.mine;
            box.replaceChildren();
            const tools = element('div', '', 'jh-shop-actions jh-shop-file-row');
            tools.append(marked('新写一支', () => editor.start(null), 'jh-action jh-primary', 'write-new'));
            const node = pickable();
            if (node) tools.append(marked(`从盘上选中的「${node.name}」写起`, () => editor.start(null, node.id), 'jh-action', 'write-from'));
            tools.append(marked('从文件读进来接着改', () => ui.import.click(), 'jh-action', 'write-import'));
            const items = workshop.local();
            const cards = element('ul', '', 'jh-shop-list');
            if (!items.length) cards.append(stateBox('本机还没有自己的分支。写一支：给树上的某个节点长出一样新的东西——科技、进化部件或思想，写完当场启用。'));
            for (const item of items) cards.append(localCard(item));
            box.append(tools, cards);
        });
    }

    function localCard(item) {
        const pkg = item.pkg;
        const checked = checkBranch(pkg, data.contract);
        const state = stateOf(item.id);
        const card = element('li', '', 'jh-shop-card');
        const head = element('div', '', 'jh-shop-card-head');
        head.append(element('strong', String(pkg.meta?.name || '还没有名字的分支')), badge(checked.kind));
        if (state) head.append(element('span', `${fresh() ? '落笔时带上' : '这一局里'} · 第 ${state.版本} 版`, 'jh-tag is-on'));
        if (item.remote) head.append(element('span', '传过工坊', 'jh-tag'));
        const actions = element('div', '', 'jh-shop-card-actions');
        if (state && !fresh()) actions.append(marked('在盘上看', () => toBoard(state.节点.map(row => row[0]), state.名), 'jh-action', 'look-' + item.id));
        actions.append(marked('接着写', () => editor.start(item), 'jh-action', 'write-' + item.id));
        actions.append(...switchButtons(item, () => enable({ local: item })));
        if (item.remote) {
            actions.append(marked('换封面', () => void pickCover(item), 'jh-action', 'cover-' + item.id));
            actions.append(armed('去掉封面', () => void dropCover(item), 'uncover-' + item.id, '真的去掉？'));
        }
        actions.append(armed('删掉', () => dropLocal(item.id), 'erase-' + item.id));
        card.append(head, element('p', joins([pkg.meta?.author, `第 ${item.version} 版`, `${pkg.nodes?.length ?? 0} 个节点`, '存于 ' + when(item.saved)]), 'jh-sprout-note'));
        if (pkg.meta?.summary) card.append(element('p', pkg.meta.summary, 'jh-shop-summary'));
        const notes = [];
        if (!checked.nodes.length) notes.push('还没有节点。');
        else if (checked.problems.length) notes.push(`还有 ${checked.problems.length} 处要补。`);
        if (item.remote) notes.push(`工坊上的编号是 ${item.remote.id}。`);
        if (state && state.版本 !== item.version && !fresh()) notes.push(`这一局里开着的是第 ${state.版本} 版：开了局不换版本，新开一局才用得上新改的。`);
        if (notes.length) card.append(element('p', notes.join(' '), 'jh-hint'));
        card.append(actions);
        return card;
    }

    // 删掉本机的一支。这一局里已经启用的不受影响：装着的那一份跟着这一局走。
    async function dropLocal(id) {
        const name = stateOf(id)?.名 ?? workshop.local().find(item => item.id === id)?.pkg?.meta?.name ?? id;
        // 正在写着的就是这一支：排着队还没存的那一回作罢，写完这一页换回清单。
        const writing = editor.open && editor.editing(id);
        if (writing) await editor.discard();
        try {
            await workshop.save({ local: workshop.local().filter(item => item.id !== id) });
        } catch (error) {
            console.warn(NAME, error);
            return report('没有删掉：' + error.message, [], true);
        }
        hideReport();
        notice(`已从本机删掉「${name}」。${stateOf(id) ? '这一局里启用着的那一份不受影响。' : ''}`, 7000, true);
        drawFrame();
        if (tab === 'mine') renderMine();
    }

    // 读进来一支分支文件，存进本机，接着改。
    async function importFile(file) {
        let pkg;
        try {
            pkg = readPackage(await file.text());
        } catch (error) {
            return fail('这个文件读不出分支', error);
        }
        const id = newBranchId();
        try {
            await workshop.save({ local: keep(id, pkg) });
        } catch (error) {
            return fail('没有存进本机', error);
        }
        drawFrame();
        editor.start(workshop.local().find(item => item.id === id));
    }

    const keep = (id, pkg) => keepLocal(workshop.local(), id, pkg);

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
                const own = workshop.local().find(one => one.id === id);
                const card = element('li', '', 'jh-shop-card');
                const head = element('div', '', 'jh-shop-card-head');
                head.append(element('strong', item.名), badge(item.类型));
                if (own) head.append(element('span', '本机写的', 'jh-tag'));
                const actions = element('div', '', 'jh-shop-card-actions');
                // 还没开局时盘还没长出来，没有什么可看的。
                if (!fresh()) actions.append(marked('在盘上看', () => toBoard(item.节点.map(row => row[0]), item.名), 'jh-action', 'look-' + id));
                if (own) actions.append(marked('接着写', () => editor.start(own), 'jh-action', 'write-' + id));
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
        if (busy) return;
        const back = place();
        lock(true);
        const send = parts.exportActions.querySelector('[data-key="export-send"]');
        if (send) send.textContent = '正在传…';
        try {
            const reply = await sendPackage(result.pkg);
            sent = { id: reply.id, server: serverOf() };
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

    // ---------- 两块子页 ----------

    const kit = {
        element, button, marked, armed, input, select, field, group, list, badge, report, hideReport, fail, notice, lock, keepFocus,
        workshop, fresh, usable, stateOf, enabledNow, whyNot, LOCKED, held, switchButtons,
        contract: () => data.contract, index: () => data.index, era: () => era, pickable,
        // 本机的清单变了（存了一支、删了一支）：标签上的计数、右边那一栏跟着变。
        frame: drawFrame,
        enable, onEnabled, sendPackage, download, openSide, sideHead, branchContent,
        busy: () => busy,
        sideIs: which => side === which,
        // 编写页收起：回到本机的清单。
        backToList: () => {
            if (tab === 'mine') renderMine();
            drawFrame();
        },
        // 正在写的那一支存在本机之后，清单上的那一份。
        renew,
    };
    const editor = createEditor({ main: ui.main, kit });
    const review = createReview({ main: ui.main, side: ui.side, kit });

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

    let atlas;
    const atlasState = {};
    function renderTab() {
        atlas?.destroy();
        atlas = null;
        ui.main.classList.toggle('is-atlas', tab === 'atlas');
        if (tab === 'atlas') {
            atlas = createAtlas({ data, host: ui.main, element, button, state: atlasState, era });
            return;
        }
        parts.list = parts.mine = parts.enabled = parts.pick = null;
        if (tab === 'packs') packs.render();
        else if (tab === 'browse') renderBrowse();
        else if (tab === 'mine') renderMine();
        else if (tab === 'enabled') renderEnabled();
        else if (tab === 'review') review.render();
        else renderExport();
    }

    // 右边那一栏收起来但不挪焦点：换页的时候用它。
    function foldSide() {
        side = '';
        ui.side.replaceChildren();
        review.fold();
        drawFrame();
    }

    async function show(name) {
        if (tab === name) return;
        // 离开编写页：写着的内容先存进本机。右边开着审核的内容时一并收起。
        editor.flush();
        if (side === 'review' || name === 'atlas' || name === 'packs') foldSide();
        tab = name;
        drawFrame();
        if (!(await enter())) return;
        renderTab();
        ui.main.scrollTop = 0;
        // 回到浏览页就重读一遍列表：刚传上去的、别人刚传的都看得见；旧的那一份先留着，不闪一下空白。
        if (tab === 'browse') void loadBrowse();
        // 审核页每回都重读：别人刚传的、刚举报的都要看得见。
        if (tab === 'review') void review.reload();
    }

    // 切到创意工坊：头一回先把插件自带的数据读出来，再画当前这一页。
    async function open() {
        host.hidden = false;
        if (!(await enter())) return;
        renderTab();
        drawFrame();
        if (tab === 'browse') void loadBrowse();
        if (tab === 'review') void review.reload();
    }

    // 面板收起：写着的内容存进本机，免得丢了。
    function flush() {
        editor.flush();
    }

    // 时代盘每回重读快照之后送来最新的：这一会儿是什么处境、这一刻的变量树。只重画跟着变的那几块。
    function update({ ready: on, tree: next, phase: place = 'loading', era: now = '', picked: chosen = null }) {
        // 还没开局与开了局之间换了：已启用那一页开头的话与开关也跟着换。
        const flip = phase !== place;
        ready = on;
        tree = next;
        phase = place;
        era = now;
        picked = chosen;
        if (!data || host.hidden) return;
        drawFrame();
        if (tab === 'browse' && parts.list) keepFocus(parts.list, drawBrowse);
        if (tab === 'mine') editor.open ? editor.update() : drawMine();
        if (tab === 'enabled') (flip ? renderEnabled : drawEnabled)();
        if (tab === 'export' && parts.pick) {
            adopt();
            drawPicks();
            previewStamp = '';
            preview();
        }
        if (side === 'detail' && detail.shown) drawSide();
    }

    // 从树上长一支分支：时代盘上点了「从这里长一支」。正在写着就往这支分支里加一个节点，不然新写一支。
    async function grow(id) {
        if (!(await enter())) return;
        if (tab !== 'mine') await show('mine');
        else if (side) closeSide();
        editor.grow(id);
    }

    const tabsNow = () => ui.tabs.filter(item => !item.hidden);

    for (const item of ui.tabs) {
        item.addEventListener('click', () => void show(item.dataset.tab));
        item.addEventListener('keydown', event => {
            const tabs = tabsNow();
            const at = tabs.indexOf(item);
            const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
            if (to === undefined) return;
            event.preventDefault();
            tabs[to].focus();
            void show(tabs[to].dataset.tab);
        });
    }
    ui.settings.addEventListener('click', openSettings);
    ui.reload.addEventListener('click', () => {
        hideReport();
        if (tab === 'browse') {
            browse.items = [];
            void loadBrowse();
        } else if (tab === 'review') {
            void review.reload();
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
    ui.import.addEventListener('change', () => {
        const file = ui.import.files[0];
        ui.import.value = '';
        if (file) void importFile(file);
    });
    ui.cover.addEventListener('change', () => {
        const file = ui.cover.files[0];
        ui.cover.value = '';
        if (file) void sendCover(file);
    });
    // 认过的身份有了、没了（密钥换了、退出了）：标签跟着（画框架时写）；正开着审核页而身份没了，就回到浏览页。
    review.watch(() => {
        drawFrame();
        if (tab === 'review' && !review.armed()) {
            if (side === 'review') closeSide();
            void show('browse');
        }
    });
    dialog.addEventListener('close', flush);

    return { open, close: () => { flush(); host.hidden = true; }, update, grow, visible: () => !host.hidden };
}
