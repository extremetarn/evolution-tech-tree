// 进化科研台 · 底板
//
// 五件设计器共用的那张底板（舰船设计器另有自己的蓝图，见 ship-blueprint.mjs，做法相同）。
// 图上是一圈点位，每个点位旁边一行字：这一处是什么、眼下选的是什么。点一下点位，这一处能选的东西列在点位旁边，
// 一条引线从点位牵到那一块上。底板只是点位底板：选中的东西不往图上画。
//
// 底板图里烤着几条引线（从部位牵出去、末尾一段横线）：有引线的部位，点位摆在线尾，那条线就是这个点位的引线；
// 没有引线的部位，点位就摆在部位上。字摆在点位的哪一边由设计器定义写明（没写的按点位在图上的位置推）。
//
//   show    换一张底板：图的地址与点位（百分比坐标，原点在左上；side 是那行字摆在点位的哪一边）
//   mark    改一个点位的字与样子：眼下选的是什么、这一处是不是必选
//   select  选中哪一处；空串是都不选。选中的那一块由这里摆位置、牵线
// 宽的版面那一块浮在图上、摆在点位旁边；窄的版面排到图的下面——由样式决定，这里看叠层是不是浮着。

import { sideOf } from './designer-model.mjs';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// 那一块最少这么宽；两边的空当都比这窄时只好压着点位。
const LEAST = 160;
// 点位到那一块之间留的一段。
const REACH = 22;

export function createPlate({ stage, dots, image, overlay, canvas, panel, button, onSelect }) {
    const marks = new Map();
    let selected = '';
    let frame;
    const context = canvas.getContext('2d');

    function show({ src, alt, points }) {
        image.src = src;
        image.alt = alt;
        marks.forEach(mark => mark.remove());
        marks.clear();
        selected = '';
        overlay.hidden = true;
        for (const point of points) {
            const mark = button('', () => select(mark.dataset.slot === selected ? '' : mark.dataset.slot), 'jh-point');
            mark.dataset.slot = point.id;
            mark.dataset.side = point.side ?? sideOf(point.x, point.y);
            mark.dataset.state = 'none';
            mark.style.setProperty('--jh-x', point.x + '%');
            mark.style.setProperty('--jh-y', point.y + '%');
            mark.setAttribute('aria-expanded', 'false');
            mark.setAttribute('aria-controls', panel.id);
            mark.append(Object.assign(document.createElement('span'), { className: 'jh-point-label' }));
            dots.append(mark);
            marks.set(point.id, mark);
        }
        requestLayout();
    }

    // 点位旁边的那行字与它的名字。state 是 none（没选）、default（默认的样子）、picked（选了）、required（必选，还没有选）；
    // name 是这一处的名字，picked 是眼下选的那个名字。
    function mark(id, { label, state = 'none', name = '', note = '', picked = '' }) {
        const control = marks.get(id);
        if (!control) return;
        control.dataset.state = state;
        control.querySelector('.jh-point-label').textContent = label;
        const now = picked ? `现在选的是${picked}` : state === 'required' ? '必选，还没有选' : '还没有选';
        control.setAttribute('aria-label', `${name}：${now}${note ? `。${note}` : ''}`);
        control.title = note ? `${name} · ${note}` : name;
    }

    // 选中哪一处（空串是都不选）。那一块里画什么由外面管：这里先把它叫出来，下一帧再摆位置、牵线。
    function select(id) {
        selected = id;
        for (const [slot, control] of marks) control.setAttribute('aria-expanded', String(Boolean(id) && slot === id));
        overlay.hidden = !id;
        onSelect?.(id);
        requestLayout();
    }

    function requestLayout() {
        if (frame != null) return;
        frame = requestAnimationFrame(() => {
            frame = undefined;
            layout();
        });
    }

    // 那行字伸出底板的，截到板边，末尾省略；全名在 title 与 aria-label 里。
    function fit() {
        const board = dots.getBoundingClientRect();
        for (const control of marks.values()) {
            const label = control.querySelector('.jh-point-label');
            label.style.removeProperty('--jh-most');
            const text = label.getBoundingClientRect();
            const over = control.dataset.side === 'right' ? text.right - (board.right - 4) : control.dataset.side === 'left' ? board.left + 4 - text.left : 0;
            if (over > 0) label.style.setProperty('--jh-most', `${text.width - over}px`);
        }
    }

    function layout() {
        fit();
        const surface = canvas.getBoundingClientRect();
        if (!surface.width || !surface.height) return;
        const ratio = Math.min(devicePixelRatio || 1, 2);
        const { width, height } = surface;
        const pixelWidth = Math.round(width * ratio);
        const pixelHeight = Math.round(height * ratio);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
            canvas.width = pixelWidth;
            canvas.height = pixelHeight;
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);

        const active = selected && marks.get(selected);
        if (!active || overlay.hidden) return;
        const relative = node => {
            const box = node.getBoundingClientRect();
            return { x: box.left - surface.left, y: box.top - surface.top, w: box.width, h: box.height };
        };
        const origin = relative(active);
        const spot = { x: origin.x + origin.w / 2, y: origin.y + origin.h / 2 };
        const narrow = getComputedStyle(overlay).position !== 'absolute';

        // 那一块浮在图上：摆在点位的哪一边，看哪一边压着的别的点位少（压住选中的点位最要紧），一样多就挑宽绰的一边；
        // 离点位一小段，至多缩到 LEAST 那么窄；两边都窄时出不了界就好。
        const reach = origin.w / 2 + REACH;
        const wanted = clamp(Math.round(width * 0.42), 200, 320);
        const under = (box, rect) => rect.x < box.r && rect.x + rect.w > box.l && rect.y < box.b && rect.y + rect.h > box.t;
        const place = toRight => {
            const spare = toRight ? width - 8 - (spot.x + reach) : spot.x - reach - 8;
            const room = spare >= LEAST ? Math.min(wanted, spare) : wanted;
            const wish = toRight ? spot.x + reach : spot.x - reach - room;
            const tall = Math.min(panel.scrollHeight + 2, height - 16);
            const top = clamp(spot.y - 16, 8, height - tall - 8);
            const left = spare >= LEAST ? wish : clamp(wish, 8, width - room - 8);
            const box = { l: left, r: left + room, t: top, b: top + tall };
            let count = 0;
            for (const [slot, control] of marks) if (slot !== selected && under(box, relative(control))) count += 1;
            if (under(box, origin)) count += marks.size;
            return { spare, room, left, top, tall, count };
        };
        if (!narrow) {
            const right = place(true);
            const left = place(false);
            const best = right.count !== left.count ? (right.count < left.count ? right : left) : (right.spare >= left.spare ? right : left);
            overlay.style.setProperty('--jh-panel-left', best.left + 'px');
            overlay.style.setProperty('--jh-panel-top', best.top + 'px');
            overlay.style.setProperty('--jh-panel-width', best.room + 'px');
            overlay.style.setProperty('--jh-panel-most', best.tall + 'px');
        }

        context.strokeStyle = '#74ddea';
        context.fillStyle = '#a2edf2';
        context.lineWidth = 1.35;
        context.lineJoin = 'round';
        const path = (...vertices) => {
            context.beginPath();
            context.moveTo(...vertices[0]);
            for (const vertex of vertices.slice(1)) context.lineTo(...vertex);
            context.stroke();
        };
        const end = (x, y) => {
            context.beginPath();
            context.arc(x, y, 2.2, 0, 2 * Math.PI);
            context.fill();
        };

        if (narrow) {
            // 窄的版面：从点位沿着边走下去，走到那一块顶上靠边的那一处。
            const box = relative(panel);
            const top = Math.max(box.y, relative(overlay).y);
            const rail = spot.x < width / 2 ? 10 : width - 10;
            const target = clamp(rail, box.x + 16, box.x + box.w - 16);
            path([spot.x, spot.y], [rail, spot.y], [rail, top - 6], [target, top - 6], [target, top]);
            end(target, top);
            return;
        }

        const box = relative(panel);
        const edge = relative(overlay).x >= spot.x ? box.x : box.x + box.w;
        const midway = (spot.x + edge) / 2;
        const y = clamp(spot.y, box.y + 16, box.y + box.h - 16);
        path([spot.x, spot.y], [midway, spot.y], [midway, y], [edge, y]);
        end(edge, y);
    }

    const resize = new ResizeObserver(requestLayout);
    [stage, overlay, panel].forEach(node => resize.observe(node));
    overlay.addEventListener('scroll', requestLayout, { passive: true });
    image.addEventListener('load', requestLayout);
    // 点在那一块里面不算点在外面。这里拦在那一块自己身上，不靠 stage 上那一道看 event.target：
    // 那一块里的按钮常常点一下就把自己重画掉（选了一行、「写一个自己的」），事件冒上去时按钮已经从树上摘下来了，
    // 那时再看 target 就认不出它是从面板里点出来的，刚打开的那一块会被自己关掉。
    panel.addEventListener('click', event => event.stopPropagation());
    stage.addEventListener('click', event => {
        if (!event.target.closest('.jh-point, .jh-point-panel')) select('');
    });

    return { show, mark, select, requestLayout, focus: id => marks.get(id)?.focus({ preventScroll: true }), selected: () => selected };
}
