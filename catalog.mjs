// 进化科研台 · 数据
//
// 插件带三份同一次生成的数据：
//   data/catalog.json     卡内目录的紧凑版，和卡的角色脚本里内联的是同一份；规则引擎按它建索引
//   data/tech-tree.json   全树，带每个节点的档案文字（释义、解锁、提升条件）
//   data/contract.json    这棵树对外承诺的形状，启用与上传工坊分支时核对用（见 branch.mjs）
// 三份的版本号对不上就不用：那是构建到一半的数据。

// 卡内脚本带的目录版本：与插件的数据对不上时提示更新。卡上找不到时返回空串。
export function cardBuild(context) {
    const character = context.characters?.[context.characterId];
    const script = (character?.data?.extensions?.tavern_helper?.scripts ?? []).find(item => item.name === '科研引擎');
    return /"build":"([0-9a-f]{12})"/.exec(script?.content ?? '')?.[1] ?? '';
}

export async function loadCatalog(Engine) {
    const read = async name => {
        const response = await fetch(new URL('./data/' + name, import.meta.url));
        if (!response.ok) throw new Error(`数据文件载入失败（${name}，HTTP ${response.status}）。`);
        return await response.json();
    };
    const [catalog, tree, contract] = await Promise.all([read('catalog.json'), read('tech-tree.json'), read('contract.json')]);
    if (tree.catalogBuild !== catalog.build || contract.build !== catalog.build) throw new Error('插件里的几份数据不是同一次生成的，请重新运行构建脚本。');
    return {
        catalog,
        contract,
        index: Engine.indexCatalog(catalog),
        details: new Map(tree.nodes.map(node => [node.id, node])),
        build: String(catalog.build ?? ''),
    };
}

// 这一份快照上的索引：这一局启用了工坊分支时，把它的节点行排在目录后面；没有启用就用自带的那一份。
// 与卡内脚本每回结算时建的是同一个索引。
export function indexFor(Engine, data, statData) {
    const rows = Engine.workshopRows(statData);
    return rows.length ? Engine.indexCatalog(data.catalog, rows) : data.index;
}
