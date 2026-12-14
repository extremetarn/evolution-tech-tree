import { createWorkshopApi, newAuthorKey, validAuthorKey, Refused } from './workshop.mjs';
import { checkComponent, checkDesign, packageOfComponent, packageOfDesign } from './design.mjs';
import { newId } from './designer.mjs';

const labels = { branch: '分支', component: '组件', design: '设计' };
const identity = item => item.kind + ':' + item.id;
const valid = item => item && Object.hasOwn(labels, item.kind) && /^[a-z0-9]{12}$/.test(item.id)
    && Number.isSafeInteger(item.version) && item.version > 0;
const ref = ({ kind, id, version }) => ({ kind, id, version });

// 工坊只保留最新版本。先核对整份清单，再以有限并发取回，逐一复核实际响应，防止下载期间换版。
export async function downloadPack(api, pack, progress = () => {}) {
    const { item, pkg } = await api.pack(pack.id, true);
    if (item.id !== pack.id || item.version !== pack.version || pkg?.format !== 'jinhua-pack'
        || pkg.schema !== 1 || !Array.isArray(pkg.items) || !pkg.items.length
        || !pkg.items.every(valid) || new Set(pkg.items.map(identity)).size !== pkg.items.length)
        throw new Refused('整合包已更新或清单无效，请刷新后重试。');
    let cursor = 0, done = 0, failure;
    const loaded = [];
    async function fetchNext() {
        while (!failure && cursor < pkg.items.length) {
            const at = cursor++;
            const entry = pkg.items[at];
            const { id, kind, version } = entry;
            try {
                const response = kind === 'branch' ? await api.branch(id) : await api.work(kind, id);
                const record = kind === 'branch' ? response.branch : response.item;
                if (record?.id !== id || record.version !== version || (kind !== 'branch' && kind !== record.kind))
                    throw new Error('作品已更新，请联系整合包作者更新清单。');
                loaded[at] = { ...entry, pkg: response.pkg };
                progress(++done, pkg.items.length);
            } catch (error) {
                failure ??= new Refused(labels[kind] + ' ' + id + ' · ' + error.message);
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(5, pkg.items.length) }, fetchNext));
    if (failure) throw failure;
    return loaded;
}

// 只收进库里，不代玩家编入设计。相同作品重复应用时跳过，已有本地修改则拒绝覆盖。
export function prepareLibrary(entries, designer, context, server) {
    const before = {}, next = {};
    for (const kind of ['component', 'design']) {
        const field = kind + 's';
        const items = entries.filter(item => item.kind === kind);
        if (!items.length) continue;
        const old = designer[field]();
        const byRemote = new Map(old.filter(item => item.remote?.server === server).map(item => [item.remote.id, item]));
        const additions = [];
        for (const { id, pkg } of items) {
            const checked = (kind === 'component' ? checkComponent : checkDesign)(pkg, context);
            if (checked.problems.length) throw new Refused(labels[kind] + ' ' + id + ' 校验失败。', checked.problems);
            const normalized = (kind === 'component' ? packageOfComponent : packageOfDesign)(checked);
            const previous = byRemote.get(id);
            if (previous) {
                if (JSON.stringify(previous.pkg) !== JSON.stringify(normalized))
                    throw new Refused('库中已有不同内容的「' + checked.meta.name + '」，请先处理冲突。');
            } else additions.push({ id: newId(), pkg: normalized, saved: Date.now(), remote: { id, server } });
        }
        if (additions.length) {
            before[field] = old;
            next[field] = [...additions, ...old];
        }
    }
    if (!Object.keys(next).length) return undefined;
    return async () => {
        await designer.save(next);
        return () => designer.save(before);
    };
}

export function createPacks({ workshop, designer, element, button, main, lock, fail, hideReport, notice, usable, onEnabled, show, openSettings }) {
    const server = () => workshop.settings().server;
    const api = () => createWorkshopApi({ server: server() });
    const drafts = new Map();
    const draft = () => {
        if (!drafts.has(server())) drafts.set(server(), { name: '', author: workshop.settings().name, summary: '', items: new Map(), id: '' });
        return drafts.get(server());
    };
    let ticket = 0, page = 1, query = '', activeServer;
    const tab = () => main.closest('.jh-shop').querySelector('[data-tab="packs"]');
    function count() {
        const total = draft().items.size;
        tab().textContent = '整合包' + (total ? ' · ' + total : '');
    }
    function toggle(item, kind) {
        const entry = { ...item, kind };
        const id = identity(entry);
        const selected = draft().items;
        const label = () => selected.has(id) ? '移出整合包' : '加入整合包';
        const control = button(label(), () => {
            if (selected !== draft().items) return;
            if (selected.has(id)) selected.delete(id);
            else selected.set(id, entry);
            control.textContent = label();
            control.setAttribute('aria-pressed', String(selected.has(id)));
            count();
        }, 'jh-action jh-pack-add');
        control.setAttribute('aria-pressed', String(selected.has(id)));
        return control;
    }
    async function action(task) {
        hideReport();
        lock(true);
        try { await task(); }
        catch (error) { fail('整合包操作未完成', error); }
        finally { lock(false); }
    }
    const row = () => element('div', '', 'jh-shop-actions');
    function render() {
        const token = ++ticket;
        if (activeServer !== server()) { activeServer = server(); page = 1; query = ''; }
        const active = () => ticket === token && activeServer === server() && root.isConnected;
        const root = element('div', '', 'jh-packs');
        const library = element('section', '', 'jh-pack-library');
        const edit = element('section', '', 'jh-pack-edit');
        main.replaceChildren(root);
        root.append(library, edit);
        count();
        function composer() {
            const writing = draft();
            const { items } = writing;
            const controls = row();
            controls.append(button('去挑选 MOD', () => show('browse'), 'jh-action'));
            edit.replaceChildren(element('h2', (writing.id ? '更新整合包' : '创建整合包') + ' · ' + items.size), controls);
            edit.append(element('p', '在浏览页跨页选取任意作者的分支、组件和设计。清单保留原作署名和版本。', 'jh-hint'));
            for (const [field, title, max] of [['name','包名',24], ['author','整理者',24], ['summary','简介',120]]) {
                const input = element('input');
                input.type = 'text';
                input.placeholder = title;
                input.setAttribute('aria-label', title);
                input.maxLength = max;
                input.value = writing[field];
                input.oninput = () => { writing[field] = input.value; };
                edit.append(input);
            }
            for (const [key, entry] of items) {
                const line = row();
                line.append(element('span', [entry.name || entry.id, labels[entry.kind], entry.author, 'v' + entry.version].join(' · ')),
                    button('移除', () => { items.delete(key); count(); composer(); }, 'jh-action'));
                edit.append(line);
            }
            const send = button(writing.id ? '发布新版本' : '发布整合包', () => action(async () => {
                if (!active()) throw new Error('工坊已经切换，请刷新。');
                const meta = { name: writing.name.trim(), author: writing.author.trim(), summary: writing.summary.trim() };
                if (Object.values(meta).some(v => !v)) throw new Error('请填写包名、整理者和简介。');
                const client = api();
                const { key } = workshop.settings();
                if (key && !validAuthorKey(key)) { openSettings(); throw new Error('请检查作者密钥。'); }
                const authorKey = key || newAuthorKey();
                if (!key) await workshop.save({ key: authorKey });
                const pkg = { format: 'jinhua-pack', schema: 1, meta, items: [...items.values()].map(ref) };
                const made = await client.publishPack(pkg, authorKey, writing.id);
                if (!active()) return;
                drafts.delete(activeServer);
                notice('已发布「' + meta.name + '」 · ' + made.id + ' · 第 ' + made.version + ' 版。请在设置中备份作者密钥。', 10000, true);
                page = 1; query = ''; render();
            }), 'jh-primary jh-pack-publish');
            send.disabled = !items.size;
            edit.append(send);
            if (writing.id) edit.append(button('另存为新包', () => { writing.id = ''; composer(); }));
            if (items.size) edit.append(button('清空草稿', () => { drafts.delete(server()); count(); composer(); }));
            if (!workshop.settings().key) edit.append(element('small', '首次发布将自动生成作者密钥并保存在本机。'));
        }
        composer();
        function apply(item) {
            const control = button('一键应用', () => action(async () => {
                if (!active() || !usable()) throw new Error('请先打开《进化长征》的目标会话。');
                const session = workshop.session();
                const client = api();
                const entries = await downloadPack(client, item, (i, n) => { control.textContent = i + ' / ' + n; });
                const context = (await designer.data()).context;
                const service = await workshop.open();
                if (!active() || !usable()) throw new Error('目标工坊或会话已切换。');
                const saveLibrary = prepareLibrary(entries, designer, context, client.base);
                const branches = entries.filter(entry => entry.kind === 'branch');
                const result = await service.enablePack(branches, { session, saveLibrary });
                notice('已应用「' + item.name + '」 · ' + branches.length + ' 支分支，' + (entries.length - branches.length)
                    + ' 件库内作品。' + result.warnings.join(' '), result.warnings.length ? 0 : 9000, true);
                await onEnabled();
            }).finally(() => { control.textContent = '一键应用'; }), 'jh-primary jh-pack-apply');
            control.disabled = !usable();
            return control;
        }
        async function detail(item) {
            const data = await api().pack(item.id);
            if (!active()) return;
            const members = data.members;
            const tools = row();
            tools.append(button('返回列表', render), apply(data.item));
            library.replaceChildren(tools, element('h2', data.item.name), element('p', data.item.summary),
                element('p', '整理者 ' + data.item.author + ' · ' + item.id + ' · v' + data.item.version, 'jh-hint'));
            for (const m of members) library.append(element('p', [m.name || m.id, labels[m.kind], m.author, 'v' + m.version,
                !m.current ? '已下架' : m.current !== m.version ? '已更新到 v' + m.current : ''].filter(Boolean).join(' · '),
                m.current !== m.version ? 'jh-shop-verdict is-bad' : 'jh-pack-member'));
            const revise = button('编辑清单', () => {
                const entries = new Map(members.filter(m => m.current).map(m => [identity(m), { ...m, version: m.current }]));
                drafts.set(server(), { ...data.pkg.meta, items: entries, id: data.item.id });
                count(); composer(); edit.scrollIntoView({ block: 'nearest' });
            });
            library.append(element('p', '编辑会替换当前草稿，移除下架作品并选用最新版本。只有原整理者能更新，其他人可另存为新包。', 'jh-hint'), revise);
            const report = element('input');
            report.placeholder = '举报理由';
            library.append(report, button('举报', () => action(async () => {
                await api().reportPack(item.id, report.value);
                notice('举报已提交。');
            })));
            main.scrollTop = 0;
        }
        async function browse() {
            const filters = row();
            const input = element('input');
            input.type = 'search'; input.placeholder = '搜索包名、整理者或 MOD 编号'; input.value = query;
            const find = () => { query = input.value.trim(); page = 1; render(); };
            input.onkeydown = event => { if (event.key === 'Enter') find(); };
            filters.append(input, button('搜索', find));
            library.replaceChildren(filters, element('p', '分支会启用到当前会话，开局后无法撤下。组件和设计会收进库中。', 'jh-hint'));
            const status = element('p', '正在读取整合包…');
            library.append(status);
            try {
                const found = await api().packs({ page, q: query });
                if (!active()) return;
                page = found.page;
                status.textContent = found.total ? '共 ' + found.total + ' 个整合包' : '还没有符合条件的整合包。';
                for (const item of found.items) {
                    const card = element('article', '', 'jh-shop-card');
                    const actions = row();
                    actions.append(button('查看清单', () => action(() => detail(item)), 'jh-action'), apply(item));
                    card.append(element('h3', item.name + ' · ' + item.category + ' 件'), element('small', item.author + ' · v' + item.version + ' · ' + item.id),
                        element('p', item.summary), actions);
                    library.append(card);
                }
                const pager = row();
                for (const [delta, title] of [[-1,'上一页'],[1,'下一页']]) {
                    if (page + delta > 0 && page + delta <= found.pages) pager.append(button(title, () => { page += delta; render(); }));
                }
                library.append(pager);
            } catch (error) { status.textContent = '整合包列表读取失败。' + error.message; }
        }
        void browse();
    }
    return { render, toggle, count };
}
