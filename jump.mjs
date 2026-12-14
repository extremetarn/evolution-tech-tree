// 进化科研台 · 跃迁的按钮
//
// 时代盘的出路与时代树的详情里各有一枚「跃迁」按钮，两处认的是同一份判断：规则引擎给每条出路算出的 lit。
// 这里不另算亮不亮，只在 lit 之外配上按钮要用的几句话——走的是哪一种出路、要什么、没亮是为什么。
// 按钮做的事只有一件：把一行指令填进输入框。时代换不换，等玩家把这行话发出去之后由脚本照规矩结算——
// 出路还亮不亮、时代停没停，那时再判一次。这里不改时代，也不替玩家发话。
//
//   时代盘 出路那一栏：亮着的出路带一枚按钮，没亮的写着还差什么
//   时代树 点开一个时代：它是亮着的出路要去的地方，就带同一枚按钮

import * as Engine from './engine.mjs';
import { replaceDirective } from './mvu-link.mjs';

// 走跃迁的四种出路。复兴与归零另有规则（复兴要稳定、人口与一把钥匙，由叙事申报；归零是废土里再坠一次），不走跃迁。
export const JUMP_KINDS = ['main', 'fork', 'leap', 'return'];
export const LEAP_HINT = '换时代，当前的人跟着换代。指令填进输入框，由你发出。';
const STALLED_WHY = '时代停着，出路冻着：先破局。';
// 跃迁的指令行都这样起头。输入框里这样起头的行是上一次的选择，点另一处时由它换掉。
export const LEAP_HEAD = '【科研台·跃迁】';

const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);

// 现在这个时代每条出路的按钮说明。exits 是规则引擎 exitProgress 算出来的出路：lit、done、total、label 都在它那里算；
// 时代盘与时代树传进来的都是它的结果，所以两处亮不亮是同一份判断。
export function leapViews(index, tree, exits) {
    const era = tree?.科研?.$时代 ? index.eras.get(tree.科研.$时代) : null;
    if (!era) return [];
    return exits.map(exit => leapView(index, tree, era, exit));
}

// 去得了某个时代的出路：通常只有一条。
export const leapsTo = (views, eraId) => views.filter(view => view.to === eraId);

function leapView(index, tree, era, exit) {
    const leap = JUMP_KINDS.includes(exit.kind);
    const view = {
        ...exit, leap,
        // 能不能发起跃迁：只认 lit，并且是走跃迁的那四种。
        can: leap && exit.lit === true,
        line: leap ? Engine.directive('跃迁', exit.name) : '',
        // 这条出路要什么，照目录里写着的条件说一遍；满了没有不在这里判。
        rule: leap ? ruleOf(index, tree, era, exit) : '',
    };
    view.why = view.can ? ''
        : !leap ? (exit.kind === 'revival'
            ? `废土的出路是复兴，不走跃迁：稳定回到 ${Engine.REVIVE_STABLE}、人口养回坠落时的数，再有一把旧世界的钥匙（由叙事申报复兴）。`
            : `归零，不走跃迁：推进力连着 ${Engine.STAGNATION_YEARS} 年压在 ${Engine.ZEROING_PRESSURE} 以下，就退回${exit.name}。`)
            : tree.文明.状态 === '停滞' ? STALLED_WHY
                : view.rule ? `还差：${view.rule}。` : '出路还没亮。';
    return view;
}

function ruleOf(index, tree, era, exit) {
    const when = (era.exits ?? []).find(item => item.kind === exit.kind && item.to === exit.to)?.when ?? {};
    const named = ids => (ids ?? []).map(id => index.byId.get(id)?.name ?? id).join('、');
    const need = [];
    if (exit.kind === 'main') {
        if (exit.total > 0 && num(era.threshold) > 0) need.push(`掌握这个时代的 ${Math.round(num(era.threshold) * 100)}%（现在 ${exit.done} / ${exit.total}）`);
        const milestones = named(era.milestones);
        if (milestones) need.push(`掌握里程碑 ${milestones}`);
        if (num(era.sprouts) > 0) {
            const kept = Object.values(tree.科研.$新枝 ?? {}).filter(grown => grown?.时代 === era.id).length;
            need.push(`留下至少 ${num(era.sprouts)} 件新芽（现在 ${kept} 件）`);
        }
    } else if (exit.kind === 'fork') {
        const side = index.sides.get(when.side);
        need.push(`掌握「${side?.name ?? '岔路'}」一线的 ${num(when.count)} 件`);
        if ((when.not ?? []).length) need.push(`还没掌握 ${named(when.not)}`);
        if (when.lead) need.push(`时代倾向以${when.lead}为先`);
    } else {
        const all = named(when.all);
        if (all) need.push(`掌握 ${all}`);
        if ((when.social_any ?? []).length) need.push(`社会形态是${when.social_any.join('或')}`);
    }
    return need.join('，');
}

// ---------- 画 ----------

// 时代盘出路那一栏里的一条。
export function drawExit(host, view, { element, leap }) {
    const box = element('span', '', 'jh-exit is-' + view.kind + (view.can ? ' is-lit' : ''));
    box.append(element('i', view.label), element('b', view.name));
    const count = view.kind === 'main' && view.total > 0 ? `${view.done} / ${view.total}` : view.can ? '已亮' : '';
    if (count) box.append(element('span', count, 'jh-exit-count'));
    if (view.can) box.append(leapButton(element, view, '跃迁至' + view.name, leap));
    box.append(element('span', view.can ? LEAP_HINT : view.why, 'jh-exit-why'));
    host.append(box);
}

// 时代树详情里的一块：选中的时代是出路要去的地方才画。亮着的给同一枚按钮，没亮的说一声还差什么。
export function drawLeapBox(side, view, { element, leap }) {
    const box = element('div', '', 'jh-leap-box' + (view.can ? ' is-lit' : ''));
    box.append(element('i', `${view.label} → ${view.name}`, 'jh-leap-route'));
    if (view.can) {
        box.append(leapButton(element, view, `跃迁到${view.name}`, leap), element('p', LEAP_HINT, 'jh-exit-why'));
    } else {
        box.append(element('p', view.why, 'jh-exit-why'));
    }
    side.append(box);
}

function leapButton(element, view, text, leap) {
    const go = element('button', text, 'jh-primary jh-leap');
    go.type = 'button';
    go.dataset.era = view.to;
    go.setAttribute('aria-label', `跃迁到${view.name}：把「${view.line}」填进输入框`);
    go.addEventListener('click', () => leap(view));
    return go;
}

// ---------- 动作 ----------

// 把跃迁的指令填进输入框，返回给玩家看的一句话。输入框里只留这一处选择：上一次填的去别处的跃迁那一行由它换掉，
// 原先写着的话与别的指令原样留着；框里本来就只有这一行时不再动。
export function fillLeap(input, view) {
    const before = String(input?.value ?? '').split('\n').map(text => text.trim()).filter(text => text.startsWith(LEAP_HEAD) && text !== view.line);
    if (!replaceDirective(input, [view.line], LEAP_HEAD)) return `「${view.line}」已经在输入框里，发出去就动身。`;
    return before.length
        ? `已改去「${view.name}」：原先填的「${before[0]}」那一行换掉了，指令在输入框里，随你的下一句发出。`
        : `已把「${view.line}」填进输入框，随你的下一句发出。`;
}
