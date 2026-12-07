// 进化科研台 · 工坊契约
//
// 从插件自带的卡内目录（data/catalog.json）与全树（data/tech-tree.json）生成 data/contract.json：
// 这棵树对外承诺的形状——时代、泳道、效果词表、已有的节点与已有之物的名字。
// 插件启用工坊分支、创意工坊的服务端核对上传，拿的都是这一份。组卡时由 build_card.py 跑，所以与那两份是同一次生成。
//
//   node tools/build-contract.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { contractOf } from '../branch.mjs';

const data = name => new URL('../data/' + name, import.meta.url);
const catalog = JSON.parse(readFileSync(data('catalog.json'), 'utf8'));
const tree = JSON.parse(readFileSync(data('tech-tree.json'), 'utf8'));
if (tree.catalogBuild !== catalog.build) {
    throw new Error('插件里的两份数据不是同一次生成的，先跑 build_tree.py all。');
}
const contract = contractOf(catalog, tree);
writeFileSync(data('contract.json'), JSON.stringify(contract) + '\n', 'utf8');
console.log(`已写出：data/contract.json（目录 ${contract.build}；时代 ${contract.eras.length}，词条 ${contract.terms.length}，`
    + `节点 ${Object.keys(contract.nodes).length}，已有之物 ${contract.reserved.length}）`);
