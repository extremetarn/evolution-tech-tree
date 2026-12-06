// 进化科研台 · 数据
//
// 插件带两份同一次生成的数据：
//   data/catalog.json    卡内目录的紧凑版，和卡的角色脚本里内联的是同一份；规则引擎按它建索引
//   data/tech-tree.json  全树，带每个节点的档案文字（释义、解锁、提升条件）
// 两份的版本号对不上就不用：那是构建到一半的数据。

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
    const [catalog, tree] = await Promise.all([read('catalog.json'), read('tech-tree.json')]);
    if (tree.catalogBuild !== catalog.build) throw new Error('插件里的两份数据不是同一次生成的，请重新运行构建脚本。');
    return {
        index: Engine.indexCatalog(catalog),
        details: new Map(tree.nodes.map(node => [node.id, node])),
        build: String(catalog.build ?? ''),
    };
}
