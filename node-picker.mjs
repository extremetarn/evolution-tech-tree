// 进化科研台 · 从树上挑节点的那一行
//
// 写一个自建的部件要写明需要哪些节点；自拟的奇观与巨构要写明解锁它的节点。这里是一个搜索框：打名字或编号，
// 对得上的节点列出来，点一下挑上；挑上的成一颗能点掉的小牌。树上的节点与这一局长出来的新枝都挑得到。
//
//   many 为真：挑几个都行（部件需要的节点）；为假：只挑一个（设计的门槛），挑上新的就换掉旧的。
//   nodes() 与 grown() 给出此刻挑得到的：树上的节点 [{ id, name, era, lane }]（era 是时代的名字），新枝 [{ id, name }]。

const SHOW = 8;

export function createNodePicker({ kit, nodes, grown, value = [], change = () => {}, many = true, label = '挑一个节点' }) {
    const { element, button } = kit;
    const root = element('div', '', 'jh-pick');
    const picked = [...value];
    const chips = element('div', '', 'jh-pick-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', `${label}：已挑上的`);
    const search = kit.input('search', '', label, { placeholder: '打节点的名字或编号', autocomplete: 'off' });
    const hits = element('div', '', 'jh-pick-hits');
    hits.setAttribute('role', 'group');
    hits.setAttribute('aria-label', '对得上的节点');
    let shown = [];

    const fold = text => String(text).normalize('NFKC').toLocaleLowerCase();
    const nameOf = ref => grown().find(item => item.id === ref)?.name ?? nodes().find(item => item.id === ref)?.name ?? ref;

    // 挑上的：一颗能点掉的小牌。
    function drawChips() {
        chips.replaceChildren(...picked.map(ref => {
            const drop = button(`${nameOf(ref)}（${ref}）`, () => {
                picked.splice(picked.indexOf(ref), 1);
                drawChips();
                change([...picked]);
                search.focus({ preventScroll: true });
            }, 'jh-chip-x');
            drop.setAttribute('aria-label', `不挑「${nameOf(ref)}」`);
            return drop;
        }));
        chips.hidden = !picked.length;
    }

    function drawHits() {
        const needle = fold(search.value.trim());
        hits.replaceChildren();
        shown = [];
        if (!needle) return;
        const rank = item => {
            const name = fold(item.name);
            return name.startsWith(needle) ? 0 : name.includes(needle) || fold(item.id).includes(needle) ? 1 : -1;
        };
        // 名字打头的排前面，其次是对得上的；树上的在前，新枝在后。
        shown = [...nodes(), ...grown()].filter(item => !picked.includes(item.id))
            .map(item => [item, rank(item)]).filter(([, at]) => at >= 0)
            .sort((one, two) => one[1] - two[1]).slice(0, SHOW).map(([item]) => item);
        if (!shown.length) hits.append(element('p', '没有对得上的节点。', 'jh-empty'));
        for (const item of shown) {
            const control = button('', () => take(item.id), 'jh-pick-hit');
            control.append(element('b', item.name), element('small', [item.id, item.lane].filter(Boolean).join(' · ')), kit.tag(item.era || '新枝'));
            hits.append(control);
        }
    }

    function take(id) {
        if (many) picked.push(id);
        else picked.splice(0, picked.length, id);
        drawChips();
        change([...picked]);
        search.focus({ preventScroll: true });
        if (many) drawHits();
        else {
            search.value = '';
            hits.replaceChildren();
        }
    }

    search.addEventListener('input', drawHits);
    // 回车就是挑头一个对得上的。
    search.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || !shown.length) return;
        event.preventDefault();
        take(shown[0].id);
    });
    root.append(chips, search, hits);
    drawChips();

    return { el: root, value: () => [...picked], focus: () => search.focus({ preventScroll: true }) };
}
