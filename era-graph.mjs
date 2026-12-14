// 进化科研台 · 时代盘的图面
//
// 泳道横着排开，节点按深度落在各列上。点节点回调界面；选中、定位、缩放给外面的按钮用。
// 用随包带的 Cytoscape，预设坐标，不让用户拖动。

import cytoscape from './vendor/cytoscape.esm.min.mjs';
import { glyph, mapBoard } from './horizon.mjs';

const LANE_COLORS = {
    TECH: '#81bdff', CIVIC: '#b9e08a', SPECIES: '#f2a6c0', LUCK: '#ffd479', TRUNK: '#9fd0ff', BLOOD: '#c7a6ff', ADAPT: '#8fd8c8',
    P: '#81bdff', S: '#84e1a8', E: '#f6b77c', ME: '#c19dff', G: '#ffcf7d', M: '#9ce2eb', A: '#a7b0c5',
};
const FALLBACK = ['#81bdff', '#b9e08a', '#f2a6c0', '#ffd479', '#c7a6ff', '#8fd8c8', '#f6b77c', '#9ce2eb'];
// 泳道名占左边一栏，宽度和时代盘模型里的留白对齐。
const LEFT_LABEL_WIDTH = 132;

const STYLE = [
    { selector: 'node', style: {
        label: 'data(label)', 'font-family': 'system-ui, Microsoft YaHei, sans-serif',
        'font-size': 16, 'font-weight': 600, color: '#f6f3ed',
        'text-valign': 'bottom', 'text-margin-y': 6, 'text-wrap': 'ellipsis', 'text-max-width': 138,
        'text-background-color': '#1c1c21', 'text-background-opacity': .94, 'text-background-padding': 2, 'text-events': 'yes',
    }},
    { selector: 'node.tech', style: {
        width: 54, height: 54, shape: 'diamond', 'background-color': '#203336', 'border-width': 2,
        'border-color': '#98ece6', 'background-image': 'data(icon)', 'background-width': '54%', 'background-height': '54%',
        'overlay-opacity': 0,
    }},
    { selector: 'node.major', style: { width: 84, height: 84, 'font-size': 19, 'text-margin-y': 9 } },
    { selector: 'node[status = "learned"]', style: { 'background-color': '#f8ead1', 'border-color': '#fff6e6' } },
    { selector: 'node[status = "locked"], node[status = "context"], node[status = "inherited"]', style: { 'background-color': '#28282e', 'border-color': '#68686d', color: '#aaa9b0' } },
    { selector: 'node[status = "active"]', style: { 'background-color': '#285783', 'border-color': '#86caff' } },
    { selector: 'node[status = "event"]', style: { 'border-color': '#dbacff', 'border-style': 'dashed' } },
    { selector: 'node[status = "queued"]', style: { 'border-color': '#ffc085', 'border-style': 'dashed' } },
    { selector: 'node.grown', style: { 'border-color': '#fdad66', 'border-width': 4 } },
    { selector: 'node.workshop', style: { 'border-color': '#98b8ff', 'border-width': 4 } },
    { selector: 'node.neighbor', style: { color: '#fff5e6', 'border-width': 3 } },
    { selector: 'node.current', style: {
        'background-color': '#c35421', 'border-color': '#ffdbac', 'border-width': 3,
        color: '#ffa263', 'underlay-color': '#ff8737', 'underlay-opacity': 0, 'underlay-padding': 5, 'z-index': 5,
    }},
    { selector: 'node.current[status = "learned"]', style: { 'background-color': '#ff8b43' } },
    { selector: 'node.lane', style: { width: LEFT_LABEL_WIDTH, height: 28, 'background-opacity': 0,
        'text-valign': 'center', 'text-margin-y': 0, 'border-width': 0, events: 'no', color: 'data(accent)' } },
    { selector: 'edge', style: {
        width: 1.6, 'curve-style': 'straight', opacity: .65, 'line-color': '#8b8988', 'target-arrow-color': '#c6bcae',
        'target-arrow-shape': 'triangle', 'arrow-scale': .85, events: 'no',
    }},
    { selector: 'edge.bundle', style: { 'curve-style': 'taxi', 'taxi-direction': 'rightward', 'taxi-turn': 188, 'taxi-turn-min-distance': 10 } },
    { selector: 'edge.past', style: { opacity: .95, 'line-color': '#efe0c8', 'target-arrow-color': '#efe0c8' } },
    { selector: 'edge[optional = 1]', style: { 'line-style': 'dashed' } },
    { selector: 'edge.lit', style: { width: 2.6, opacity: 1, 'line-color': '#ff944a', 'target-arrow-color': '#ff944a' } },
];

function colorFor(lane, position) {
    return LANE_COLORS[lane] ?? FALLBACK[position % FALLBACK.length];
}

export function createEraGraph(container, onSelect) {
    const cy = cytoscape({
        container, style: STYLE, elements: [], layout: { name: 'preset' },
        minZoom: 0.15, maxZoom: 2.6, boxSelectionEnabled: false, autoungrabify: true, autounselectify: true,
    });
    let initial = null;
    cy.on('tap', 'node.tech', event => onSelect(event.target.id()));
    const observer = new ResizeObserver(() => { cy.resize(); initial?.(); });
    observer.observe(container);
    cy.on('dragpan scrollzoom pinchzoom', () => { initial = null; });

    function select(id, related = true) {

        cy.batch(() => {
            cy.elements('.current, .neighbor, .lit').removeClass('current neighbor lit');
            if (!id) return;
            const node = cy.getElementById(id);
            node.addClass('current');
            if (!related) return;
            node.neighborhood('node.tech').addClass('neighbor');
            node.connectedEdges().addClass('lit');
        });
    }

    // 按模型重画整盘。activeId 是想保持选中的节点。
    function draw(board, activeId = '') {
        const { nodes, lanes } = mapBoard(board);
        const points = nodes.map((item, position) => ({
            data: {
                id: item.id, label: item.name, icon: glyph(item), status: item.status, accent: colorFor(item.lane, position),
                optional: 0,
            },
            position: { x: item.x, y: item.y },
            classes: 'tech' + (item.major ? ' major' : '') + (item.kind === 'grown' ? ' grown' : '') + (item.workshop ? ' workshop' : ''),
        }));
        for (const [position, lane] of lanes.entries()) {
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
            for (const [source, optional] of incoming) edges.push({ classes: board.era.id === 'protoplasm' && source === 'bio_tetrapod' && item.lane === 'ADAPT' ? 'bundle' : item.status === 'learned' ? 'past' : '', data: { id: source + '→' + item.id, source, target: item.id, optional } });
        }
        cy.batch(() => {
            cy.elements().remove();
            cy.add([...points, ...edges]);
        });
        cy.resize();
        initial = () => {
            if (!container.clientWidth || !nodes.length) return;
            const major = cy.nodes('.major');
            const start = board.era.id === 'protoplasm'
                ? major : cy.nodes('.tech').filter(n => ['active', 'buy', 'ready'].includes(n.data('status')));
            const active = cy.getElementById(activeId);
            const anchor = !active.empty() ? active : start.empty() ? cy.nodes('.tech').first() : start.first();
            if (board.era.id === 'protoplasm' && cy.width() > 630) {
                cy.zoom(Math.min(1.34, (cy.width() - 110) / 740, Math.max(.86, cy.height() / 570)));
                cy.center(major);
                cy.panBy({ x: -Math.min(85, cy.width() * .09), y: 10 });
            } else {
                cy.zoom(Math.min(1.08, Math.max(.86, cy.width() / 860)));
                cy.center(anchor);
                cy.panBy({ x: cy.width() * (anchor.id() === 'bio_tetrapod' ? .12 : -.22), y: -cy.height() * .05 });
            }
        };
        initial();
        select(activeId, false);
    }

    function fit() {
        initial = null;
        if (cy.elements().empty()) return;
        const bounds = cy.elements().boundingBox();
        cy.minZoom(Math.min(.15, Math.max(.001, (cy.width() - 72) / bounds.w), Math.max(.001, (cy.height() - 72) / bounds.h)));
        cy.fit(cy.elements(), 36);
        if (cy.zoom() > 1.1) cy.zoom({ level: 1.1, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
    }

    function focus(id) {
        initial = null;
        const node = cy.getElementById(id);
        if (node.empty()) return;
        if (cy.zoom() < 0.92) cy.zoom(0.92);
        cy.center(node);
    }

    function zoom(delta) {
        initial = null;
        cy.zoom({
            level: Math.max(cy.minZoom(), Math.min(cy.maxZoom(), cy.zoom() * delta)),
            renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
        });
    }

    return { destroy() { observer.disconnect(); cy.destroy(); }, draw, select, focus, fit, zoom, resize: () => cy.resize(), has: id => !cy.getElementById(id).empty() };
}
