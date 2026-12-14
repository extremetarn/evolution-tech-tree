// 进化科研台 · 时代盘的模型
//
// 给一份快照，算出盘上要画的东西：这个时代范围内的节点、长出来的新枝、各自的状态、各在哪一格。
// 横向是深度（离起点的层数），纵向是泳道。只读快照与目录，不改任何东西；
// 状态、范围、出路都取自规则引擎，与卡内脚本的判定同源。

import { exitProgress, grownOnBoard, nodeStates, resolve, scopeNodes } from './engine.mjs';

export const STATUS_NAMES = {
    learned: '已掌握', active: '在研', ready: '可立项', buy: '可购买', event: '等事件', queued: '排队', context: '来路', locked: '未放开',
};

// 盘面尺寸：一格的宽高、列距、行距、留白。左边留出一栏写泳道名。
export const CARD = { width: 136, height: 50 };
const COLUMN = 188;
const ROW = 74;
const LEFT = 240;
const TOP = 56;
const LANE_GAP = 40;

// 各节点的深度：盘上前置里最深的那个加一。盘上没有前置的算零。环状前置按零算，防住脏数据。
function depths(nodes) {
    const memo = new Map();
    const depthOf = (id, trail) => {
        if (memo.has(id)) return memo.get(id);
        const item = nodes.get(id);
        const parents = [...new Set(item.requires.flat())].filter(parent => nodes.has(parent) && parent !== id);
        trail.add(id);
        const value = parents.length ? 1 + Math.max(...parents.map(parent => (trail.has(parent) ? 0 : depthOf(parent, trail)))) : 0;
        trail.delete(id);
        memo.set(id, value);
        return value;
    };
    for (const id of nodes.keys()) depthOf(id, new Set());
    return memo;
}

// 盘上要画的东西。
export function eraBoard(index, details, statData) {
    const { tree, era } = resolve(index, statData);
    if (!era) return { tree, era: null, act: '', lanes: [], nodes: [], exits: [] };
    const states = nodeStates(index, tree);
    const nodes = new Map();
    for (const node of scopeNodes(index, tree)) {
        nodes.set(node.id, {
            id: node.id, name: node.name, lane: node.field, kind: 'node', status: states.get(node.id),
            cost: node.cost, requires: node.requires, parent: '', workshop: node.workshop === true,
        });
    }
    for (const grown of grownOnBoard(index, tree, era)) {
        nodes.set(grown.id, {
            id: grown.id, name: grown.name, lane: grown.lane, kind: 'grown', status: grown.status,
            cost: tree.科研.$新枝[grown.id].花费, requires: [[grown.parent]], parent: grown.parent,
        });
    }
    // 新枝的父节点不在盘上（更早的时代留下的）时补画一件，放在新枝前面一格，标成来路。
    for (const item of [...nodes.values()]) {
        if (item.kind !== 'grown' || nodes.has(item.parent)) continue;
        const source = index.byId.get(item.parent);
        const earlier = tree.科研.$新枝[item.parent];
        if (!source && !earlier) continue;
        const id = '来路·' + item.parent;
        nodes.set(id, {
            id, name: source?.name ?? earlier.名称, lane: item.lane, kind: 'context', status: 'context',
            cost: null, requires: [], parent: '', ref: item.parent,
        });
        item.requires = [[id]];
    }
    const lanes = arrange(index, era, nodes);
    return {
        tree, era, act: index.acts.get(era.act)?.name ?? era.act, lanes, nodes: [...nodes.values()], exits: exitProgress(index, tree),
        // 节点的档案文字（释义、解锁、提升条件）；新枝与来路没有。
        detail: id => details?.get(nodes.get(id)?.ref ?? id),
    };
}

// 预览与本局共用排布，仅修改传入的展示副本。
export function arrange(index, era, nodes) {
    const depth = depths(nodes);
    const laneCodes = [...new Set([...nodes.values()].map(item => item.lane))];
    const order = new Map((era.scope ?? []).map((code, position) => [code, position]));
    laneCodes.sort((first, second) => (order.get(first) ?? 99) - (order.get(second) ?? 99) || first.localeCompare(second));
    const cells = new Map();
    for (const item of nodes.values()) {
        const key = item.lane + ':' + depth.get(item.id);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(item);
    }
    const stacks = new Map([...cells].map(([key, list]) => [key, list.length]));
    let top = TOP;
    const lanes = laneCodes.map(code => {
        const tallest = Math.max(3, ...[...stacks].filter(([key]) => key.startsWith(code + ':')).map(([, size]) => size));
        const lane = { code, name: index.catalog.lanes?.[code]?.name ?? code, y: top, height: tallest * ROW };
        top += lane.height + LANE_GAP;
        return lane;
    });
    const laneOf = new Map(lanes.map(lane => [lane.code, lane]));
    for (const list of cells.values()) {
        list.sort((first, second) => Number(second.kind === 'context') - Number(first.kind === 'context') || (first.cost ?? 0) - (second.cost ?? 0) || first.name.localeCompare(second.name));
        const lane = laneOf.get(list[0].lane);
        list.forEach((item, position) => {
            item.x = LEFT + depth.get(item.id) * COLUMN;
            item.y = lane.y + position * ROW;
        });
    }
    return lanes;
}
