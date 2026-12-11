// 进化科研台 · 时代盘的图面
//
// 泳道横着排开，节点按深度落在各列上。点节点回调界面；选中、定位、缩放给外面的按钮用。
// 用随包带的 Cytoscape，预设坐标，不让用户拖动。

import cytoscape from './vendor/cytoscape.esm.min.mjs';
import { CARD } from './era.mjs';

const LANE_COLORS = {
    TECH: '#81bdff', CIVIC: '#b9e08a', SPECIES: '#f2a6c0', LUCK: '#ffd479', TRUNK: '#9fd0ff', BLOOD: '#c7a6ff', ADAPT: '#8fd8c8',
    P: '#81bdff', S: '#84e1a8', E: '#f6b77c', ME: '#c19dff', G: '#ffcf7d', M: '#9ce2eb', A: '#a7b0c5',
};
const FALLBACK = ['#81bdff', '#b9e08a', '#f2a6c0', '#ffd479', '#c7a6ff', '#8fd8c8', '#f6b77c', '#9ce2eb'];
// 泳道名占左边一栏，宽度和时代盘模型里的留白对齐。
const LEFT_LABEL_WIDTH = 132;

const STYLE = [
    {
        selector: 'node',
        style: {
            label: 'data(label)', 'font-family': 'system-ui, sans-serif',
            'font-size': 13, 'font-weight': 600, color: '#bed0e2',
            'text-valign': 'center', 'text-halign': 'center', 'text-wrap': 'wrap',
            'text-max-width': CARD.width - 22, 'text-margin-x': 10, 'line-height': 1.16,
        },
    },
    {
        selector: 'node.tech',
        style: {
            width: CARD.width, height: CARD.height, shape: 'round-rectangle',
            'background-color': '#142132', 'border-width': 1, 'border-color': '#3a4b64',
        },
    },
    // 工坊分支挂上来的：桶形，底色偏蓝，和树上原有的节点、长出来的新枝分开；状态照旧由后面的规则上色。
    { selector: 'node.workshop', style: { shape: 'barrel', 'background-color': '#182a45' } },
    // 可立项与可购买一个样子：亮边。排队的是暖色虚线（别的一样不缺，只差这条泳道空出来）。
    { selector: 'node[status = "ready"], node[status = "buy"]', style: { 'border-width': 2, 'border-color': 'data(accent)', color: '#f0f7ff' } },
    { selector: 'node[status = "event"]', style: { 'border-width': 2, 'border-color': '#e3b8ff', 'border-style': 'dashed', color: '#eed9ff' } },
    { selector: 'node[status = "queued"]', style: { 'border-style': 'dashed', 'border-color': '#ffb36b', color: '#ffd9b0' } },
    {
        selector: 'node[status = "active"]', style: {
            'background-color': '#15304d', 'border-width': 2, 'border-color': '#6cbfff', color: '#ffffff',
            'underlay-color': '#6cbfff', 'underlay-opacity': 0.16, 'underlay-padding': 6,
        },
    },
    { selector: 'node[status = "learned"]', style: { 'background-color': '#193c38', 'border-width': 2, 'border-color': '#72e6c5', color: '#dcfff4' } },
    { selector: 'node[status = "locked"]', style: { 'background-color': '#141f2e', color: '#9fb0c6', 'border-color': '#31435a' } },
    { selector: 'node[status = "context"]', style: { 'background-color': 'transparent', 'border-style': 'dotted', 'border-color': '#4b637b', color: '#8ca7c4' } },
    // 长出来的新枝：菱角、暖色边，和树上原有的节点分开。
    { selector: 'node.grown', style: { shape: 'cut-rectangle', 'border-color': '#ffb36b', color: '#ffe2c2' } },
    { selector: 'node.grown[status = "learned"]', style: { 'background-color': '#3a2a1c', 'border-color': '#ffc98a' } },
    { selector: 'node.grown[status = "active"]', style: { 'border-color': '#ffd9a8', 'background-color': '#3d2c18' } },
    {
        selector: 'node.current', style: {
            'border-color': '#ffffff', 'border-width': 3, color: '#ffffff',
            'underlay-color': '#a3dcff', 'underlay-opacity': 0.2, 'underlay-padding': 7, 'z-index': 5,
        },
    },
    { selector: 'node.neighbor', style: { color: '#f0f7ff', 'border-width': 2 } },
    {
        selector: 'node.lane', style: {
            width: LEFT_LABEL_WIDTH, height: 28, 'background-opacity': 0, 'border-width': 0, events: 'no',
            'text-max-width': LEFT_LABEL_WIDTH - 12, 'text-margin-x': 0, 'font-size': 13, 'font-weight': 700, color: 'data(accent)',
        },
    },
    {
        selector: 'edge',
        style: {
            width: 1, 'curve-style': 'bezier', opacity: 0.55,
            'line-color': '#4b637b', 'target-arrow-color': '#4b637b',
            'target-arrow-shape': 'triangle', 'arrow-scale': 0.85, events: 'no',
        },
    },
    { selector: 'edge[optional = 1]', style: { 'line-style': 'dashed' } },
    { selector: 'edge.lit', style: { width: 2.5, opacity: 0.94, 'line-color': '#89c7f4', 'target-arrow-color': '#89c7f4' } },
];

function colorFor(lane, position) {
    return LANE_COLORS[lane] ?? FALLBACK[position % FALLBACK.length];
}

export function createEraGraph(container, onSelect) {
    const cy = cytoscape({
        container, style: STYLE, elements: [], layout: { name: 'preset' },
        minZoom: 0.15, maxZoom: 2.6, boxSelectionEnabled: false, autoungrabify: true, autounselectify: true,
    });
    let current = '';
    cy.on('tap', 'node.tech', event => onSelect(event.target.id()));
    new ResizeObserver(() => cy.resize()).observe(container);

    function select(id) {
        current = id;
        cy.batch(() => {
            cy.elements('.current, .neighbor, .lit').removeClass('current neighbor lit');
            if (!id) return;
            const node = cy.getElementById(id);
            node.addClass('current');
            node.neighborhood('node.tech').addClass('neighbor');
            node.connectedEdges().addClass('lit');
        });
    }

    // 按模型重画整盘。activeId 是想保持选中的节点。
    function draw(board, activeId = '') {
        const points = board.nodes.map((item, position) => ({
            data: {
                id: item.id, label: item.name, status: item.status, accent: colorFor(item.lane, position),
                optional: 0,
            },
            position: { x: item.x, y: item.y },
            classes: 'tech' + (item.kind === 'grown' ? ' grown' : '') + (item.workshop ? ' workshop' : ''),
        }));
        for (const [position, lane] of board.lanes.entries()) {
            points.push({
                data: { id: 'lane·' + lane.code, label: lane.name, accent: colorFor(lane.code, position), optional: 0 },
                position: { x: LEFT_LABEL_WIDTH / 2 + 8, y: lane.y }, classes: 'lane',
            });
        }
        const included = new Set(board.nodes.map(item => item.id));
        const edges = [];
        for (const item of board.nodes) {
            const incoming = new Map();
            for (const group of item.requires) {
                for (const parent of group) {
                    if (!included.has(parent)) continue;
                    incoming.set(parent, Math.min(Number(group.length > 1), incoming.get(parent) ?? 1));
                }
            }
            for (const [source, optional] of incoming) edges.push({ data: { id: source + '→' + item.id, source, target: item.id, optional } });
        }
        cy.batch(() => {
            cy.elements().remove();
            cy.add([...points, ...edges]);
        });
        current = '';
        cy.resize();
        fit();
        select(activeId);
    }

    function fit() {
        if (cy.elements().empty()) return;
        cy.fit(cy.elements(), 36);
        if (cy.zoom() > 1.1) cy.zoom({ level: 1.1, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
    }

    function focus(id) {
        const node = cy.getElementById(id);
        if (node.empty()) return;
        if (cy.zoom() < 0.75) cy.zoom(0.75);
        cy.center(node);
    }

    function zoom(delta) {
        cy.zoom({
            level: Math.max(cy.minZoom(), Math.min(cy.maxZoom(), cy.zoom() * delta)),
            renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
        });
    }

    return { draw, select, focus, fit, zoom, resize: () => cy.resize(), has: id => !cy.getElementById(id).empty() };
}
