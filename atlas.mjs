// 工坊的只读目录。沿默认时代来路计算可见范围，后置索引遍历整份目录。
import { scopeNodes, tendencyGateOf } from './engine.mjs';
import { arrange } from './era.mjs';
import { createEraGraph } from './era-graph.mjs';

export function atlasIndex(index) {
    const all = new Map(index.byId);
    const routes = new Map(index.catalog.ascension.map(row => [row.id, row]));
    for (const row of [...index.catalog.perks, ...routes.values()]) {
        const path = routes.get(row.id);
        const perks = path?.perks.filter(id => id !== row.id) ?? [];
        const requires = [...(path?.parent ? [[path.parent]] : []), ...(perks.length ? [perks] : [])];
        const notes = [...new Set([...(all.get(row.id)?.notes ?? []), ...(row.stages ?? []), ...row.details])];
        all.set(row.id, { id: row.id, name: row.name, field: path ? 'PATH' : 'PERK', era: 'ascension',
            laneName: path ? '飞升路线' : '飞升天赋', notes, requires });
    }
    const after = new Map();
    for (const node of all.values()) for (const group of node.requires) for (const id of group) {
        if (!after.has(id)) after.set(id, []);
        after.get(id).push({ node, optional: group.length > 1 });
    }
    function board(eraId) {
        const era = index.eras.get(eraId);
        const source = era.kind === 'ascension' ? [...all.values()].filter(n => n.era === eraId)
            : scopeNodes(index, { 科研: { $时代: eraId, $来路: [] } });
        const nodes = new Map(source.map(n => [n.id, {
            id: n.id, name: n.name, lane: n.field, cost: n.cost, requires: n.requires,
            kind: 'node', status: n.era === eraId || n.era === '@wasteland' ? 'native' : 'inherited',
        }]));
        return { era, lanes: arrange(index, era, nodes), nodes: [...nodes.values()] };
    }
    return { all, after, board };
}

export function createAtlas({ data, host, element, button, state, era }) {
    const { index, details } = data;
    const atlas = atlasIndex(index);
    host.innerHTML = `
        <div class="jh-atlas-tools">
            <select aria-label="预览时代"></select>
            <input type="search" placeholder="全时代搜索名称或 ID" aria-label="搜索全部时代">
            <button type="button" aria-label="缩小图面">−</button>
            <button type="button" aria-label="放大图面">+</button>
            <button type="button">全览</button>
        </div>
        <div class="jh-atlas-map"><div class="jh-graph" aria-label="只读关系图"></div>
            <small>本时代 · 灰色为继承节点 · 虚线为任选前置</small></div>
        <aside class="jh-atlas-side" aria-label="节点关系"></aside>`;
    const menu = host.querySelector('select');
    const search = host.querySelector('input');
    const pane = host.querySelector('aside');
    const graph = createEraGraph(host.querySelector('.jh-graph'), id => pick(id, false));
    const [minus, plus, fit] = host.querySelectorAll('button');
    minus.onclick = () => graph.zoom(.8);
    plus.onclick = () => graph.zoom(1.25);
    fit.onclick = graph.fit;
    for (const e of index.eras.values()) {
        const option = element('option', index.acts.get(e.act).name + ' · ' + e.name);
        option.value = e.id;
        menu.append(option);
    }
    const where = n => index.eras.get(n.era)?.name ?? '废土共用';
    let current;
    function ref(n, suffix = '') {
        return button(n.name + ' · ' + where(n) + suffix, () => pick(n.id, true), 'jh-reference');
    }
    function display(eraId) {
        state.eraId = menu.value = eraId;
        current = atlas.board(eraId);
        graph.draw(current);
    }
    function list() {
        const q = search.value.trim().toLowerCase();
        const hits = q ? [...atlas.all.values()].filter(n => (n.name + ' ' + n.id).toLowerCase().includes(q))
            : current.nodes.map(n => atlas.all.get(n.id));
        pane.replaceChildren(element('h3', (q ? '全部时代' : current.era.name) + ' · ' + hits.length + ' 件'));
        for (const n of hits) pane.append(ref(n));
        if (!hits.length) pane.append(element('p', '未找到匹配节点。'));
        pane.scrollTop = 0;
        state.id = '';
    }
    function pick(id, center) {
        const n = atlas.all.get(id);
        if (!n) return;
        if (!graph.has(id)) display(n.era === '@wasteland' ? index.catalog.eras.find(e => e.kind === 'wasteland').id : n.era);
        state.id = id;
        graph.select(id);
        if (center) graph.focus(id);
        const top = element('div', '', 'jh-atlas-title');
        top.append(button(search.value ? '返回搜索' : '节点目录', list), button('复制 ID', async event => {
            const target = event.currentTarget;
            try { await navigator.clipboard.writeText(id); target.textContent = '已复制'; }
            catch { target.textContent = '请选取下方编号'; }
        }));
        pane.replaceChildren(top, element('h2', n.name), element('code', id),
            element('small', [where(n), n.laneName, n.tier ? '阶位 ' + n.tier : '', n.cost ? '花费 ' + n.cost : ''].filter(Boolean).join(' · ')));
        const summary = details.get(id)?.summary;
        if (summary) pane.append(element('p', summary));
        pane.append(element('h3', '前置 · 各组均需满足'));
        if (!n.requires.length) pane.append(element('small', '无节点前置'));
        for (const group of n.requires) {
            const row = element('div', '', 'jh-atlas-group');
            if (group.length > 1) row.append(element('small', '任选其一'));
            for (const parent of group) row.append(atlas.all.has(parent) ? ref(atlas.all.get(parent)) : element('span', '外部条件 · ' + parent.replace(/^\?/, '')));
            pane.append(row);
        }
        const next = atlas.after.get(id) ?? [];
        pane.append(element('h3', '直接后置 · ' + next.length));
        for (const entry of next) pane.append(ref(entry.node, entry.optional ? '（任选）' : ''));
        for (const [axis, value] of Object.entries(tendencyGateOf(index, id))) pane.append(element('p', axis + ' ≥ ' + value));
        for (const note of n.notes ?? []) pane.append(element('p', note));
        pane.scrollTop = 0;
    }
    search.oninput = list;
    menu.onchange = () => { search.value = ''; display(menu.value); list(); };
    display(state.eraId || era || 'protoplasm');
    if (state.id) pick(state.id, true);
    else list();
    return graph;
}
