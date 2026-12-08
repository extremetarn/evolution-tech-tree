// 进化科研台 · 审核
//
// 创意工坊里平时看不见的一页：站点的管理员在这里看所有分支（隐藏着的也在）与待处理的举报，隐藏、放开、删除、处理举报，
// 不必另开工坊的网页。在「设置 → 站点管理」里填管理密钥、向工坊认过身份才出现。
// 管理密钥只留在这个标签页里（关掉就忘），不进插件的设置；换了一个工坊地址也不带着走。

import { describeBranch, when } from './shop-model.mjs';
import { createWorkshopApi } from './workshop.mjs';

// 这个标签页里认过的身份存在 sessionStorage 的这一项：{ server, key }。
const STORE = 'jinhuaTechTree.admin';
const FILTERS = [['', '全部分支'], ['hidden', '隐藏着的'], ['reported', '有举报的']];
const joins = (list, separator = ' · ') => list.filter(Boolean).join(separator);

export function createReview({ main, side, kit }) {
    const { element, marked, input, select, group, badge, fail, notice, hideReport, workshop } = kit;
    const arm = kit.armed;
    const busy = kit.lock;
    const state = { key: '', server: '', status: 'idle', overview: null, message: '', q: '', only: '', ticket: 0, item: null, itemStatus: 'idle', itemTicket: 0 };
    let parts = {};
    let changed = () => {};

    // 记着这个标签页里认过的身份。存不下（浏览器不让）就只在这一个页面里有效。
    function remember() {
        try {
            globalThis.sessionStorage?.setItem(STORE, JSON.stringify({ server: state.server, key: state.key }));
        } catch (error) {
            // 存不下就只在这个页面里有效。
        }
    }

    function forget() {
        try {
            globalThis.sessionStorage?.removeItem(STORE);
        } catch (error) {
            // 同上。
        }
    }

    // 上回在这个标签页里认过的：地址没换才算数。认不认得过，进这一页时再向工坊问一回。
    try {
        const saved = JSON.parse(globalThis.sessionStorage?.getItem(STORE) ?? 'null');
        if (saved && typeof saved.key === 'string' && saved.key && typeof saved.server === 'string') {
            state.key = saved.key;
            state.server = saved.server;
        }
    } catch (error) {
        // 读不出来就当没认过。
    }

    const api = () => createWorkshopApi({ server: state.server || workshop.settings().server });
    // 认过身份、而且工坊地址没换，审核页才在。
    const armed = () => Boolean(state.key) && state.server === workshop.settings().server;
    // 工坊说密钥不对，或者这个工坊根本没设管理密钥。
    const refused = error => /密钥/.test(error?.message ?? '');

    // 用管理密钥向工坊认身份：认下了记进这个标签页，返回空串；认不下返回工坊说的话。
    async function unlock(key) {
        const server = workshop.settings().server;
        try {
            await createWorkshopApi({ server }).adminOverview(key);
        } catch (error) {
            return error?.message ?? String(error);
        }
        state.key = key;
        state.server = server;
        state.status = 'idle';
        remember();
        return '';
    }

    // 退出审核：忘掉管理密钥，这一页跟着收起。
    function leave() {
        state.key = '';
        state.server = '';
        state.overview = null;
        state.status = 'idle';
        state.item = null;
        forget();
        changed();
    }

    // 重读一遍：别人刚传的、刚举报的都要看得见。
    async function reload() {
        if (!armed() || kit.busy()) return;
        const mine = ++state.ticket;
        state.status = 'loading';
        draw();
        try {
            const data = await api().adminOverview(state.key);
            if (mine !== state.ticket) return;
            state.overview = data;
            state.status = 'ready';
        } catch (error) {
            if (mine !== state.ticket) return;
            if (refused(error)) return leave();
            console.warn('进化科研台', error);
            state.status = 'error';
            state.message = error?.message ?? String(error);
        }
        draw();
    }

    // 一个管理操作：做成了重读一遍，说一声做成了什么。
    async function act(body, done) {
        try {
            await api().adminAct(state.key, body);
        } catch (error) {
            if (refused(error)) return leave();
            return fail('没有做成', error);
        }
        hideReport();
        notice(done + '。', 5000, true);
        await reload();
        // 右边那一栏正开着这一支：内容不变，状态与按钮要跟着变。
        if (state.item && kit.sideIs('review')) drawSide(side);
    }

    // ---------- 画 ----------

    function render() {
        parts = {};
        main.replaceChildren();
        const bar = element('div', '', 'jh-edit-bar');
        parts.actions = element('div', '', 'jh-shop-actions');
        bar.append(element('h2', '审核', 'jh-edit-title'), parts.actions);
        parts.summary = element('p', '', 'jh-shop-count');
        parts.summary.setAttribute('role', 'status');
        parts.summary.tabIndex = -1;
        // 挑选：搜名字、作者、编号；只看隐藏着的或有举报的。这两样不重画，写着字焦点不丢。
        const filters = element('div', '', 'jh-shop-filters');
        const q = input('search', state.q, '搜分支、作者、编号', { placeholder: '搜分支、作者、编号' });
        q.addEventListener('input', () => {
            state.q = q.value;
            if (state.overview) drawLists();
        });
        filters.append(q, select(state.only, FILTERS, '只看', value => {
            state.only = value;
            if (state.overview) drawLists();
        }));
        parts.reports = group('待处理的举报', 'jh-review-reports');
        parts.reportList = element('div', '', 'jh-shop-stack');
        parts.reports.append(parts.reportList);
        parts.branches = group('分支', 'jh-review-branches');
        parts.branchList = element('div', '', 'jh-shop-stack');
        parts.branches.append(parts.branchList);
        main.append(bar, parts.summary, filters, parts.reports, parts.branches);
        draw();
    }

    function draw() {
        if (!parts.summary) return;
        const data = state.overview;
        kit.keepFocus(parts.actions, () => {
            parts.actions.replaceChildren(
                marked('刷新', () => void reload(), 'jh-action', 'review-reload'),
                marked('退出审核', leave, 'jh-action', 'review-leave'),
            );
        });
        parts.summary.textContent = state.status === 'loading' && !data ? '正在读取…'
            : state.status === 'error' ? '没有读出来：' + state.message
                : data ? `共 ${data.branches.length} 支分支（隐藏着 ${data.branches.filter(item => item.hidden).length} 支），待处理的举报 ${data.reports.length} 条。` : '';
        if (!data) return;
        drawLists();
    }

    function drawLists() {
        const data = state.overview;
        const titleOf = (box, title) => box.querySelector('.jh-section-title').replaceChildren(title);
        titleOf(parts.reports, `待处理的举报（${data.reports.length}）`);
        parts.reportList.replaceChildren(...(data.reports.length
            ? data.reports.map(item => reportCard(item))
            : [element('p', '没有待处理的举报。', 'jh-empty')]));
        const words = state.q.trim().toLowerCase();
        const rows = data.branches.filter(item => (!words || [item.name, item.author, item.id, item.summary].some(value => String(value ?? '').toLowerCase().includes(words)))
            && (state.only !== 'hidden' || item.hidden) && (state.only !== 'reported' || item.reports > 0));
        titleOf(parts.branches, `分支（${rows.length} / ${data.branches.length}）`);
        parts.branchList.replaceChildren(...(rows.length
            ? rows.map(item => branchCard(item))
            : [element('p', words || state.only ? '这个条件下没有分支。' : '工坊里还没有分支。', 'jh-empty')]));
    }

    function branchCard(item) {
        const card = element('article', '', 'jh-shop-card');
        const head = element('div', '', 'jh-shop-card-head');
        head.append(element('strong', item.name), badge(item.kind), element('span', item.hidden ? '已隐藏' : '正常', 'jh-tag' + (item.hidden ? ' is-off' : '')));
        if (item.reports) head.append(element('span', `举报 ${item.reports}`, 'jh-tag is-warn'));
        card.append(
            head,
            element('p', joins([item.author, `编号 ${item.id}`, `第 ${item.version} 版`, `${item.nodes} 个节点`, `下载 ${Number(item.downloads || 0).toLocaleString('en-US')}`, '更新于 ' + when(item.updated)]), 'jh-sprout-note'),
        );
        if (item.summary) card.append(element('p', item.summary, 'jh-shop-summary'));
        const actions = element('div', '', 'jh-shop-card-actions');
        const shown = item.hidden ? '放开' : '隐藏';
        actions.append(
            marked('看内容', () => void openItem(item), 'jh-action', 'review-look-' + item.id),
            marked(shown, () => void act({ action: 'hide', id: item.id, hidden: !item.hidden }, `${item.hidden ? '放开了' : '隐藏了'}「${item.name}」`), 'jh-action', 'review-hide-' + item.id),
            arm('删除', () => void act({ action: 'delete', id: item.id }, `删除了「${item.name}」`), 'review-erase-' + item.id, '真的删除？'),
        );
        card.append(actions);
        return card;
    }

    function reportCard(item) {
        const branch = state.overview.branches.find(one => one.id === item.branch_id);
        const card = element('article', '', 'jh-shop-card jh-report');
        const head = element('div', '', 'jh-shop-card-head');
        head.append(element('strong', item.branch_name || (branch?.name ?? '已经删掉的分支')), element('span', `第 ${item.id} 条 · ${when(item.created)} 提交`, 'jh-sprout-note'));
        const actions = element('div', '', 'jh-shop-card-actions');
        actions.append(marked('处理完了', () => void act({ action: 'resolve', id: item.id }, `第 ${item.id} 条举报处理完了`), 'jh-action', 'review-resolve-' + item.id));
        if (branch) {
            actions.append(
                marked(branch.hidden ? '放开这一支' : '隐藏这一支', () => void act({ action: 'hide', id: branch.id, hidden: !branch.hidden }, `${branch.hidden ? '放开了' : '隐藏了'}「${branch.name}」`), 'jh-action', 'review-hide-' + item.id),
                marked('看内容', () => void openItem(branch), 'jh-action', 'review-look-' + item.id),
            );
        }
        card.append(head, element('p', item.text, 'jh-report-text'), actions);
        return card;
    }

    // 看一支分支的内容：隐藏着的也读得到，不算下载。开右边那一栏。
    async function openItem(item) {
        const mine = ++state.itemTicket;
        state.item = { id: item.id, name: item.name };
        state.itemStatus = 'loading';
        kit.openSide('review');
        try {
            const { pkg } = await api().adminBranch(state.key, item.id);
            if (mine !== state.itemTicket) return;
            state.item = { id: item.id, name: item.name, shown: describeBranch(pkg, kit.contract()) };
            state.itemStatus = 'ready';
        } catch (error) {
            if (mine !== state.itemTicket) return;
            if (refused(error)) return leave();
            console.warn('进化科研台', error);
            state.itemStatus = 'error';
            state.message = error?.message ?? String(error);
        }
        if (state.item) drawSide(side);
    }

    function drawSide(pane) {
        // 每一回都整栏重画：看内容、操作之后的刷新都走这里。
        pane.replaceChildren();
        const item = state.item;
        if (!item) return;
        pane.append(kit.sideHead(item.name || '这一支分支', '收起内容'));
        if (state.itemStatus === 'loading') return pane.append(element('p', '正在读取这一支分支…', 'jh-empty'));
        if (state.itemStatus === 'error' || !item.shown) {
            return pane.append(element('p', '这一支分支读不出来：' + state.message, 'jh-report-text'),
                marked('再读一次', () => void openItem(item), 'jh-action', 'review-retry'));
        }
        const branch = state.overview?.branches.find(one => one.id === item.id);
        const facts = element('p', joins([branch?.author, `编号 ${item.id}`, `第 ${branch?.version} 版`, `${branch?.nodes} 个节点`, `下载 ${Number(branch?.downloads || 0).toLocaleString('en-US')}`, '更新于 ' + when(branch?.updated)]), 'jh-sprout-note');
        const kind = element('p', '', 'jh-shop-kinds');
        kind.append(badge(item.shown.kind) ?? element('span', ''), element('span', (branch?.hidden ? '已隐藏 · ' : '') + '长在 ' + (item.shown.where || '读不出挂在哪个时代'), 'jh-sprout-note'));
        const actions = element('footer', '', 'jh-actions');
        if (branch) {
            actions.append(
                marked(branch.hidden ? '放开' : '隐藏', () => void act({ action: 'hide', id: branch.id, hidden: !branch.hidden }, `${branch.hidden ? '放开了' : '隐藏了'}「${branch.name}」`), 'jh-action', 'review-hide-' + item.id),
                arm('删除', () => void act({ action: 'delete', id: branch.id }, `删除了「${branch.name}」`), 'review-erase-' + item.id, '真的删除？'),
            );
        }
        pane.append(facts, kind);
        kit.branchContent(pane, item.shown, { actions });
    }

    // 右边那一栏收起了。
    function fold() {
        state.item = null;
        state.itemStatus = 'idle';
    }

    return {
        render, reload, unlock, leave, drawSide, fold, armed,
        watch: done => { changed = done; },
    };
}
