// 进化科研台 · 设计器
//
// 面板上的第三块（第一块是时代盘，第二块是创意工坊）。种族、建筑、奇观、节日、巨构五件设计器，跟舰船设计器同一个做法：
// 一张底板，上面一圈点位；点一下点位，这一处能选的东西列在点位旁边。各件的重点不一样，版面跟着变——
// 种族以点位为主；奇观与巨构以整体说明与加成为主，底板退到一旁；节日以时日、来历与习俗为主；建筑在两者之间。
//
//   写      底板上挑各处的样子，旁边写文字。写着的那一份每件设计器各留一份，关掉面板再打开还在
//   存      存进设计库（插件的设置，跟着酒馆的账号走），或存成文件，或传到工坊
//   编入    核对合格 → 门槛（这一局已掌握的节点）与件数 → 记进这一局的模块；开了局的另写进最新一楼的快照（designer.mjs）
//           还没开局随便编入、取下；开了局只能再编入
//
// 右边那一栏在 design-side.mjs，写着的那几栏在 design-form.mjs，点位旁边的那一块在 design-point.mjs，底板在 plate.mjs。
// 写着的那一份只管写：核对、存档、门槛都拿草稿直接去算（design.mjs），这里不另存一份状态。

import * as Engine from './engine.mjs';
import { checkComponent, checkDesign, lookOf, needsOf, packageOfComponent, packageOfDesign, unmetOf } from './design.mjs';
import { ID_PATTERN, Refused as DesignRefused, compiledOf, designerOf, drop, keep, linkRemote, masteredOf, newId, recordOf } from './designer.mjs';
import { EMPHASIS, blankDraft, carriedOf, draftOf, picked } from './designer-model.mjs';
import { createKit } from './jh-kit.mjs';
import { createPlate } from './plate.mjs';
import { createDesignForm } from './design-form.mjs';
import { createPointPanel } from './design-point.mjs';
import { createDesignSide } from './design-side.mjs';
import { createShipDesigner } from './ship-designer.mjs';
import { Refused as ShopRefused, createWorkshopApi, validAuthorKey } from './workshop.mjs';
import { takeCover } from './cover.mjs';
import { indexFor } from './catalog.mjs';

const NAME = '进化科研台';
// 每件设计器写着的那一份留在这个标签页里：关掉面板再打开还在。
const DRAFT = 'jinhuaTechTree.draft.';
const ORDER = ['species', 'building', 'wonder', 'festival', 'megastructure'];
const same = (one, two) => JSON.stringify(one) === JSON.stringify(two);

// ship 是舰船设计器那一样：{ store, getConversation, getResearch, ensure }。它的界面是上一版就做完整的那一件（ship-designer.mjs），
// 点标签栏最末的「舰船」打开：它整页排在面板里，自己的题头上有「‹ 科研台」回到这一栏。
export function createDesigners({ dialog, element, button, loadData, designer, workshop, onChanged, ship = null }) {
    const kit = createKit({ element, button });
    const host = element('section', '', 'jh-design');
    host.id = 'jh-design';
    host.hidden = true;
    host.setAttribute('role', 'tabpanel');
    host.setAttribute('aria-labelledby', 'jh-view-design');
    host.innerHTML = `
        <div class="jh-shop-bar jh-design-bar">
            <div class="jh-tabs" role="tablist" aria-label="设计器"></div>
            <div class="jh-shop-tools"><button type="button" class="jh-design-toggle" aria-expanded="true" aria-controls="jh-design-side">设计库</button></div>
        </div>
        <p class="jh-shop-note jh-design-note" role="status" hidden></p>
        <div class="jh-shop-report jh-design-report" role="alert" hidden></div>
        <div class="jh-design-body">
            <div class="jh-design-main" id="jh-design-main" role="tabpanel" tabindex="0"></div>
            <aside class="jh-shop-side jh-design-side" id="jh-design-side" aria-label="这一局的、设计库与自建的部件"></aside>
        </div>`;
    dialog.append(host);
    const find = selector => host.querySelector(selector);
    const ui = { tabs: find('.jh-tabs'), toggle: find('.jh-design-toggle'), note: find('.jh-design-note'), report: find('.jh-design-report'), main: find('.jh-design-main'), side: find('.jh-design-side') };

    // 插件自带的两份数据：设计器的定义与底板图（loaded），契约、索引与全树（data）。这一刻的变量树由时代盘每回重读快照时送过来。
    let loaded = null;
    let data = null;
    let index = null;
    let statData = null;
    let tree = null;
    // 这一会话的处境：seed 是这张卡、还没开局；live 是开了局；other 是打开的不是这张卡；loading 是还没读出来。
    let phase = 'loading';
    let current = '';
    // 正开着的那一件设计器的页面：底板、写着的那几栏、底下的一行，与写着的那一份。
    let page = null;
    let busy = false;
    let sideOpen = globalThis.matchMedia?.('(min-width: 1100px)').matches ?? true;
    let reportTimer;
    let storeTimer;
    const held = new Map();

    // ---------- 说给玩家听的 ----------

    function report(text, problems = [], keep = false) {
        clearTimeout(reportTimer);
        ui.report.replaceChildren();
        if (text) ui.report.append(element('p', text, 'jh-report-text'));
        if (problems.length) ui.report.append(kit.list(problems.slice(0, 10)));
        ui.report.hidden = !(text || problems.length);
        if (!keep && !problems.length) reportTimer = setTimeout(hideReport, 9000);
    }

    function hideReport() {
        clearTimeout(reportTimer);
        ui.report.hidden = true;
    }

    function fail(text, error) {
        console.warn(NAME, error);
        report(text + '：' + (error?.message ?? error), Array.isArray(error?.problems) ? error.problems : [], true);
    }

    // 规矩拒了这一下（设计器的或工坊的）：一句总的话，底下逐条的毛病，等着玩家改。
    function refused(error, text) {
        if (error instanceof DesignRefused || error instanceof ShopRefused) report(`${text}：${error.message}`, error.problems ?? [], true);
        else fail(text, error);
    }

    // 编入、上传这一类要等的动作：等着的时候哪儿都不接操作，颜色也淡一层。
    function lock(on) {
        busy = on;
        host.classList.toggle('is-busy', on);
        for (const node of [ui.main, ui.side, ...ui.tabs.children]) node.inert = on;
    }

    // ---------- 这一刻的处境 ----------

    // 几块界面都从这里取这一局的处境。
    function game() {
        const named = tree?.种族?.起源环境 ?? '';
        return {
            phase,
            // 已掌握的节点。开了局才看掌握：还没开局时这一局什么都没有，设计照常写，编入的时候再核对门槛。
            mastered: phase === 'live' && statData ? masteredOf(statData) : null,
            // 起源环境：变量树里写的是名字，色域按编号认，所以先换成编号。
            origin: designerOf(loaded?.context, 'species')?.palettes?.find(item => item.name === named)?.id ?? named,
            scope: statData && index ? Engine.bonusScope(index, statData) : '',
            nameOf,
            nodes: () => index.nodes.filter(node => !node.workshop).map(node => ({ id: node.id, name: node.name, era: index.eras.get(node.era)?.name ?? '', lane: node.laneName })),
            grown: () => Object.entries(tree?.科研?.$新枝 ?? {}).map(([id, item]) => ({ id, name: item.名称 ?? id })),
            compiled: designsNow(),
        };
    }

    function nameOf(ref) {
        return index?.byId.get(ref)?.name ?? tree?.科研?.$新枝?.[ref]?.名称 ?? loaded?.context?.contract?.nodes?.[ref]?.[0] ?? ref;
    }

    // 这一刻这一局装着的设计：变量树里已经并进来的，加上模块里装着的（同一件以模块为准）。
    function designsNow() {
        return { ...(statData ? compiledOf(statData) : {}), ...(designer.module().designs ?? {}) };
    }

    // 舰装的槽是它所属的系统：舰船设计器是上一版的那一件，定义里没有 slots，叫法在这里补上。
    const SHIP_SLOTS = { power: '供能', weapon: '武器', armor: '装甲', shield: '护盾', device: '设备' };
    const slotName = (designerId, slot) => designerOf(loaded?.context, designerId)?.slots?.find(item => item.id === slot)?.name
        ?? (designerId === 'ship' ? SHIP_SLOTS[slot] : null) ?? slot;
    const adoptLabel = designerId => (designerId === 'ship' ? '到舰船设计器里'
        : designerOf(loaded?.context, designerId)?.adopt ?? '编入本局');

    // ---------- 写着的那一份 ----------

    // 新建一件：作者名取工坊设置里的那一个。种族的色域先照这一局的起源环境套上。
    function fresh(defn) {
        const draft = blankDraft(defn, { author: workshop.settings().name, build: data.build });
        const home = defn.palettes?.find(item => item.name === (tree?.种族?.起源环境 ?? ''));
        if (home) draft.design.colors = structuredClone(home.colors);
        return draft;
    }

    // 这件设计器写着的那一份：内存里有就用它；刚打开面板，从这个标签页存下的那一份读回来。
    function read(defn) {
        if (held.has(defn.id)) return held.get(defn.id);
        let saved = null;
        try {
            saved = JSON.parse(globalThis.sessionStorage?.getItem(DRAFT + defn.id) ?? 'null');
        } catch {
            // 读不出来就当没有：这一份重新写。
        }
        const state = saved?.draft?.design?.designer === defn.id ? { draft: saved.draft, libraryId: ID_PATTERN.test(String(saved.libraryId)) ? saved.libraryId : '' } : { draft: fresh(defn), libraryId: '' };
        held.set(defn.id, state);
        return state;
    }

    // 写着的那几份隔一会儿存进这个标签页：关掉面板再打开还在。
    function remember() {
        clearTimeout(storeTimer);
        storeTimer = setTimeout(flush, 300);
    }

    function flush() {
        clearTimeout(storeTimer);
        for (const [id, state] of held) {
            try {
                globalThis.sessionStorage?.setItem(DRAFT + id, JSON.stringify(state));
            } catch {
                // 存不进去的标签页：这一份只在内存里。
            }
        }
    }

    // 这一份改过没有：与新建的那一件不一样，也与它在设计库里的那一件不一样。
    function dirty(state, defn) {
        if (same(state.draft, fresh(defn))) return false;
        const item = designer.designs().find(one => one.id === state.libraryId);
        return !item || !same(item.pkg, packageOfDesign(checkDesign(state.draft, loaded.context)));
    }

    // ---------- 页面 ----------

    function show(id) {
        const defn = designerOf(loaded.context, id);
        if (!defn) return;
        current = id;
        page = build(defn);
        ui.main.replaceChildren(page.root);
        drawFrame();
        changed();
        side.draw();
    }

    function build(defn) {
        const state = read(defn);
        const root = element('div', '', 'jh-dpage');
        root.dataset.emphasis = EMPHASIS[defn.id] ?? 'points';

        // 底板与点位旁边的那一块。
        const stage = element('section', '', 'jh-stage-box');
        stage.setAttribute('aria-label', `${defn.name}的底板`);
        stage.innerHTML = `
            <div class="jh-stage"><div class="jh-plate"><img alt=""><div class="jh-plate-points"></div></div></div>
            <canvas class="jh-plate-lines" aria-hidden="true"></canvas>
            <div class="jh-plate-overlay" hidden><section class="jh-point-panel" tabindex="-1"></section></div>`;
        const panelBox = createPointPanel({
            designer: defn, kit, panel: stage.querySelector('.jh-point-panel'), get: () => state.draft, game,
            customs: () => designer.components(), context: () => loaded.context, saveComponent, close: closePoint, changed,
        });
        const plate = createPlate({
            stage, dots: stage.querySelector('.jh-plate-points'), image: stage.querySelector('img'), overlay: stage.querySelector('.jh-plate-overlay'),
            canvas: stage.querySelector('.jh-plate-lines'), panel: stage.querySelector('.jh-point-panel'), button,
            onSelect: id => (id ? panelBox.show(id) : panelBox.hide()),
        });
        plate.show({
            src: loaded.blueprint(defn.blueprint.image), alt: `${defn.name}底板`,
            points: Object.entries(defn.blueprint.points).map(([slot, [x, y]]) => ({ id: slot, x, y, side: defn.blueprint.sides?.[slot] ?? sideOf(x, y) })),
        });

        // 旁边写着的几栏：顶上一句这件设计器的重点，底下是名字、说明、文字与配色；再底下是出件的一行。
        const detail = element('section', '', 'jh-dpage-detail');
        detail.setAttribute('aria-label', `${defn.name}的写法`);
        const brief = element('p', '', 'jh-dpage-brief');
        brief.append(element('b', `重点：${defn.focus}`), ` ${defn.brief}`);
        const form = createDesignForm({ designer: defn, kit, get: () => state.draft, game, changed });
        detail.append(brief, form.el);
        const foot = buildFoot(defn);
        // 底板与写法并排在一起，窄的版面里两块一起滚；出件的一行留在外头，窄屏上也一直在底下看得见。
        const body = element('div', '', 'jh-dpage-body');
        body.append(stage, detail);
        root.append(body, foot.el);
        return { root, defn, draft: state.draft, state, plate, panel: panelBox, form, foot };
    }

    // 草稿改了一下：底板上的字、核对的话、出件的按钮跟着变；写着的那一份一会儿存。
    function changed() {
        if (!page) return;
        drawPlate();
        page.form.redraw();
        drawFoot();
        remember();
    }

    // 底板上每个点位旁边的那行字：这一处是什么，眼下选的是什么。必选的还没选，字是暖色的。
    function drawPlate() {
        for (const slot of page.defn.slots) {
            const choice = picked(page.defn, page.draft, slot.id);
            const state = choice.kind === 'none' ? (slot.optional ? 'none' : 'required') : choice.kind;
            page.plate.mark(slot.id, {
                label: choice.name || choice.text || slot.name, state, name: slot.name, note: slot.note ?? '',
                picked: choice.kind === 'default' ? (choice.text ? `默认的样子（${choice.text}）` : '默认的样子') : choice.text,
            });
        }
    }

    // 收起点位旁边的那一块，焦点回到那个点位上。
    function closePoint() {
        const slot = page?.panel.slot();
        page?.plate.select('');
        if (slot) page.plate.focus(slot);
    }

    // 这一件眼下编不编得进这一局：pkg 是存下来的样子（不合格时是 null），problems 是设计本身的毛病，
    // missing 是门槛还缺的，full 是这一局同类已经到了上限，inside 是这一件已经在这一局里。
    function judge() {
        const checked = checkDesign(page.draft, loaded.context);
        const pkg = packageOfDesign(checked);
        if (!pkg) return { pkg: null, problems: checked.problems, missing: [], full: false, inside: false };
        // 门槛照这一局眼下的快照核对：还没开局时这一局还什么都没掌握。
        const missing = statData ? unmetOf(needsOf(checked, loaded.context), masteredOf(statData), game().origin) : [];
        const cap = page.defn.effects?.cap ?? 0;
        const compiled = game().compiled;
        const count = Object.values(compiled).filter(record => record.类 === page.defn.id).length;
        const look = lookOf(checked);
        const inside = page.defn.id === 'species'
            ? Object.keys(look).length > 0 && same(designer.module().look ?? {}, look)
            : Boolean(compiled[page.state.libraryId]) && same(compiled[page.state.libraryId], recordOf(checked));
        return { pkg, problems: [], missing, full: Boolean(cap) && count >= cap, inside };
    }

    function buildFoot(defn) {
        const foot = element('footer', '', 'jh-design-foot');
        const verdict = element('p', '', 'jh-shop-verdict');
        verdict.setAttribute('role', 'status');
        const box = element('details', '', 'jh-edit-problem-box');
        box.hidden = true;
        const list = element('ul', '', 'jh-report-list');
        box.append(element('summary', '逐条看'), list);
        const note = element('div', '', 'jh-design-foot-note');
        note.append(verdict, box);

        // 新建：写着的那一份改过又没存进设计库时，点两下才换。
        const start = kit.marked('新建', () => {
            if (!dirty(page.state, page.defn) || start.dataset.armed) return renew();
            start.dataset.armed = 'true';
            start.textContent = '还没存进设计库，真的不要了？';
            start.classList.add('is-danger');
            setTimeout(() => {
                delete start.dataset.armed;
                start.textContent = '新建';
                start.classList.remove('is-danger');
            }, 4000);
        }, 'jh-action', 'start');
        const save = kit.marked('存进设计库', () => void saveDraft(), 'jh-action', 'save');
        const send = kit.marked('传到工坊', () => void uploadDraft(), 'jh-action', 'send');
        const adopt = kit.marked(defn.adopt, () => void adoptDraft(), 'jh-action jh-primary', 'adopt');
        const actions = element('div', '', 'jh-shop-actions');
        actions.append(start, save, send, adopt);
        foot.append(note, actions);
        return { el: foot, verdict, box, list, save, send, adopt, label: defn.adopt };
    }

    function renew() {
        held.set(page.defn.id, { draft: fresh(page.defn), libraryId: '' });
        show(page.defn.id);
        page.form.focus();
    }

    function drawFoot() {
        const { pkg, problems, missing, full, inside } = judge();
        const foot = page.foot;
        foot.verdict.classList.remove('is-ok', 'is-warn', 'is-bad');
        foot.list.replaceChildren(...problems.map(line => element('li', line)));
        foot.box.hidden = problems.length < 2;
        if (problems.length) {
            foot.verdict.textContent = problems[0];
            foot.verdict.classList.add('is-bad');
        } else if (phase === 'other') {
            foot.verdict.textContent = '设计是合格的。这里不是《进化长征》的会话，编入不了这一局；可以存进设计库，也可以传到工坊。';
        } else if (missing.length) {
            foot.verdict.textContent = `${phase === 'seed' ? '还没开局。' : ''}还编不进这一局：${missing.join('；')}。`;
            foot.verdict.classList.add('is-warn');
        } else if (full) {
            foot.verdict.textContent = `这一局的${page.defn.name}已经到了上限，再编不进去了。`;
            foot.verdict.classList.add('is-warn');
        } else if (inside) {
            foot.verdict.textContent = '这一件已经在这一局里了。';
            foot.verdict.classList.add('is-ok');
        } else {
            foot.verdict.textContent = phase === 'seed' ? '设计是合格的。现在编入的记在这一局里，落笔的时候跟着进来。' : '设计是合格的，编得进这一局。';
            foot.verdict.classList.add('is-ok');
        }
        foot.save.disabled = foot.send.disabled = busy || !pkg;
        foot.adopt.disabled = busy || !pkg || phase === 'other' || missing.length > 0 || full || inside;
        foot.adopt.textContent = inside ? '已在这一局里' : foot.label;
        foot.adopt.title = foot.adopt.disabled && phase === 'other' ? '这里不是这张卡的会话。' : '';
    }

    // ---------- 存、传、编入 ----------

    // 存进设计库。state 是写着的那一份：存下了就记下它在库里的编号（省了就是眼下的这一页）。
    async function store(pkg, id, state = page?.state) {
        const mine = id || state?.libraryId || newId();
        await designer.save({ designs: keep(designer.designs(), mine, pkg) });
        if (state && state.libraryId !== mine) {
            state.libraryId = mine;
            remember();
        }
        return mine;
    }

    async function saveDraft() {
        const { pkg, problems } = judge();
        if (!pkg) return report('还存不进设计库：先改好这几处。', problems, true);
        if (busy) return;
        lock(true);
        try {
            await store(pkg);
            report(`存进设计库了：「${pkg.meta.name}」。`);
        } catch (error) {
            fail('没有存进设计库', error);
        } finally {
            lock(false);
        }
        side.draw();
        drawFoot();
    }

    // 编入这一局：先存进设计库（往后在这一局里找得回来、改得动），再核对门槛与件数，记进这一局的模块。
    async function adoptDraft() {
        const { pkg, problems } = judge();
        if (!pkg) return report('还编不进去：先改好这几处。', problems, true);
        if (busy) return;
        lock(true);
        try {
            await apply(pkg, await store(pkg));
        } catch (error) {
            refused(error, '没有编进去');
        } finally {
            lock(false);
        }
    }

    // 设计库里的一件直接编入。舰船的设计不在这里编入：到舰船设计器里服役（点它就到那一页）。
    async function adoptItem(item) {
        if (item?.pkg?.design?.designer === 'ship') return void openShip();
        if (busy) return;
        lock(true);
        try {
            await apply(item.pkg, item.id);
        } catch (error) {
            refused(error, '没有编进去');
        } finally {
            lock(false);
        }
    }

    async function apply(pkg, id) {
        const service = await designer.open();
        const done = await service.adopt(pkg, { id, mastered: statData ? masteredOf(statData) : new Set(), origin: game().origin, scope: game().scope });
        const look = pkg.design.designer === 'species';
        report(`「${pkg.meta.name}」${look ? '的样子应用到了这一局' : '编进了这一局'}。${phase === 'seed' ? '还没开局：落笔的时候跟着进来。' : ''}`, done.warnings ?? []);
        after();
    }

    async function remove(id) {
        if (busy) return;
        lock(true);
        try {
            await (await designer.open()).remove(id);
            report('取下了。');
            after();
        } catch (error) {
            refused(error, '没有取下');
        } finally {
            lock(false);
        }
    }

    async function unlook() {
        if (busy) return;
        lock(true);
        try {
            await (await designer.open()).unlook();
            report('样貌收回了。');
            after();
        } catch (error) {
            refused(error, '没有收回');
        } finally {
            lock(false);
        }
    }

    // 编入、取下之后：右边那一栏、标签上的计数跟着变，时代盘重读一遍快照（奇观与巨构的加成并进了修正）。
    function after() {
        side.draw();
        drawFrame();
        if (page) drawFoot();
        onChanged?.();
    }

    // 传到工坊：组件与设计各是一套接口。传过的记着那边的编号与地址，再传就是给它传新版本。
    async function upload(kind, item) {
        if (busy) return;
        lock(true);
        try {
            const settings = workshop.settings();
            if (!validAuthorKey(settings.key)) throw new Error('传到工坊要有一把作者密钥：到创意工坊的「设置」里点「起一把新的」，再点「存下来」。');
            const api = createWorkshopApi({ server: item.remote?.server || settings.server });
            const reply = await api.uploadWork(kind, item.pkg, settings.key, { id: item.remote?.id ?? '' });
            const remote = { id: reply.id, server: item.remote?.server || settings.server };
            if (kind === 'design') await designer.save({ designs: linkRemote(designer.designs(), item.id, remote) });
            else await designer.save({ components: designer.components().map(one => (one.id === item.id ? { ...one, remote } : one)) });
            report(`传上来了：「${item.pkg.meta.name}」的编号是 ${reply.id}。编号和作者密钥一起收好：往后在工坊的网页上改它要这两样。`, [], true);
        } catch (error) {
            refused(error, '没有传上去');
        } finally {
            lock(false);
        }
        side.draw();
        drawFoot();
    }

    // 正写着的那一件传到工坊：先存进设计库。
    async function uploadDraft() {
        const { pkg, problems } = judge();
        if (!pkg) return report('还传不上去：先改好这几处。', problems, true);
        if (busy) return;
        lock(true);
        try {
            await store(pkg);
        } catch (error) {
            fail('没有存进设计库', error);
            lock(false);
            return;
        }
        lock(false);
        await upload('design', designer.designs().find(item => item.id === page.state.libraryId));
    }

    // 换封面：只给已经传上工坊的那一件（工坊那边有编号，钥匙也还在）。图缩成封面与缩略图两张，存上去；
    // 没选图就当没这回事。
    async function cover(kind, item, file) {
        if (busy) return;
        let picture;
        try {
            if (!validAuthorKey(workshop.settings().key)) throw new Error('换封面要有一把作者密钥：到创意工坊的「设置」里点「起一把新的」，再点「存下来」。');
            if (!item.remote?.id) throw new Error('这一件还没有传上工坊：先点「传到工坊」。');
            picture = await takeCover(file);
        } catch (error) {
            return refused(error, '没有换上封面');
        }
        if (!picture) return;
        lock(true);
        try {
            const settings = workshop.settings();
            const api = createWorkshopApi({ server: item.remote.server || settings.server });
            await api.setCover(kind, item.remote.id, picture, settings.key);
            report(`封面换好了：「${item.pkg.meta.name}」。工坊上的列表与详情页都跟着换。`, [], true);
        } catch (error) {
            refused(error, '没有换上封面');
        } finally {
            lock(false);
        }
        side.draw();
    }

    // 去掉封面：工坊上的那一件回到没有封面的样子。图不在本机留底，去掉之后要换得重新挑一张。
    async function uncover(kind, item) {
        if (busy) return;
        lock(true);
        try {
            const settings = workshop.settings();
            if (!validAuthorKey(settings.key)) throw new Error('去掉封面要有一把作者密钥：到创意工坊的「设置」里填上原来那一把。');
            const api = createWorkshopApi({ server: item.remote?.server || settings.server });
            await api.dropCover(kind, item.remote.id, settings.key);
            report(`封面去掉了：「${item.pkg.meta.name}」。`, [], true);
        } catch (error) {
            refused(error, '没有去掉封面');
        } finally {
            lock(false);
        }
        side.draw();
    }

    // 写一个自己的部件：存进自建的部件库，新写的 or 改过的。返回库里那一件。
    async function saveComponent(pkg, libraryId) {
        const id = libraryId || newId();
        await designer.save({ components: keep(designer.components(), id, pkg) });
        side.draw();
        return designer.components().find(item => item.id === id);
    }

    // 设计里带着的组件并进自建的部件库：库里还没有的才收。
    async function take(customs, author) {
        let list = designer.components();
        let grown = false;
        for (const custom of customs) {
            if (list.some(item => item.pkg.component.id === custom.id)) continue;
            const pkg = carriedOf(custom);
            pkg.meta.author = author;
            list = keep(list, ID_PATTERN.test(custom.id) ? custom.id : newId(), pkg);
            grown = true;
        }
        if (grown) await designer.save({ components: list });
    }

    function download(kind, item) {
        const url = URL.createObjectURL(new Blob([JSON.stringify(item.pkg, null, 2)], { type: 'application/json' }));
        const link = element('a');
        link.href = url;
        link.download = `${item.pkg.meta.name || '未命名'}.${kind === 'design' ? 'design' : 'component'}.json`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        report(`文件下载好了：把它传给别人，或者自己留着。`);
    }

    // 从文件读进一件设计或部件：核对合格就收进库；设计另在设计器里打开。
    async function importFile(file) {
        if (busy) return;
        let pkg;
        try {
            pkg = JSON.parse(await file.text());
        } catch {
            return report(`「${file.name}」读不出来：不是一份写对了的 JSON 文件。`, [], true);
        }
        lock(true);
        try {
            if (pkg?.format === 'jinhua-design') {
                const checked = checkDesign(pkg, loaded.context);
                if (checked.problems.length) return report(`「${file.name}」里的设计不合格，没有收`, checked.problems, true);
                const stored = packageOfDesign(checked);
                const id = newId();
                await designer.save({ designs: keep(designer.designs(), id, stored) });
                await take(stored.design.customs ?? [], stored.meta.author);
                held.set(stored.design.designer, { draft: draftOf(stored), libraryId: id });
                show(stored.design.designer);
                report(`读进来了：「${stored.meta.name}」，已经存进设计库。`);
            } else if (pkg?.format === 'jinhua-component') {
                const checked = checkComponent(pkg, loaded.context);
                if (checked.problems.length) return report(`「${file.name}」里的部件不合格，没有收`, checked.problems, true);
                await designer.save({ components: keep(designer.components(), newId(), packageOfComponent(checked)) });
                side.draw();
                report(`读进来了：「${checked.meta.name}」，已经存进自建的部件。`);
            } else {
                report(`「${file.name}」不是一件设计或部件的文件。`, [], true);
            }
        } catch (error) {
            fail('没有读进来', error);
        } finally {
            lock(false);
        }
    }

    async function dropItem(kind, item) {
        if (busy) return;
        lock(true);
        try {
            if (kind === 'design') {
                await designer.save({ designs: drop(designer.designs(), item.id) });
                if (page?.state.libraryId === item.id) page.state.libraryId = '';
            } else await designer.save({ components: drop(designer.components(), item.id) });
            report(`删掉了：「${item.pkg.meta.name}」。`);
        } catch (error) {
            fail('没有删掉', error);
        } finally {
            lock(false);
        }
        side.draw();
        if (page) drawFoot();
    }

    // 设计库里的一件拿到设计器里改。那件设计器名下正在写的一份改过又没存：合格的替它存进设计库，不合格的问一句。
    function open(item) {
        const defn = designerOf(loaded.context, item.pkg.design.designer);
        if (!defn?.blueprint) return report('舰船的设计到舰船设计器里打开。', [], true);
        const working = held.get(defn.id) ?? { draft: fresh(defn), libraryId: '' };
        held.set(defn.id, working);
        if (dirty(working, defn)) {
            const pkg = packageOfDesign(checkDesign(working.draft, loaded.context));
            if (pkg) void store(pkg, '', working).catch(error => fail('正在写的那一份没有替它存进设计库', error));
            else if (!globalThis.confirm('那件设计器里正在写的一份还没改好，也没存进设计库：换掉就不要了。真的换？')) return;
        }
        held.set(defn.id, { draft: draftOf(item.pkg), libraryId: item.id });
        show(defn.id);
    }

    // 改自建的部件：到它用的那个部位上，打开写着的那一块。
    function editComponent(item) {
        const id = item.pkg.component.designer;
        if (!designerOf(loaded.context, id)?.blueprint) return report('舰船的自建设备到舰船设计器里改。', [], true);
        show(id);
        page.plate.select(item.pkg.component.slot);
        page.panel.edit(item);
    }

    // ---------- 框 ----------

    function buildTabs() {
        for (const id of ORDER) {
            const defn = designerOf(loaded.context, id);
            if (!defn) continue;
            const tab = button(defn.name, () => show(id), 'jh-tab');
            tab.id = 'jh-design-tab-' + id;
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-selected', 'false');
            tab.setAttribute('aria-controls', 'jh-design-main');
            const count = element('b', '', 'jh-tab-count');
            count.dataset.count = id;
            count.hidden = true;
            tab.append(count);
            ui.tabs.append(tab);
        }
        // 舰船：上一版就做完整的那一件，另开一整页（它的题头上有「‹ 科研台」回来）。
        if (ship) {
            const tab = button('舰船', () => void openShip(), 'jh-tab');
            tab.id = 'jh-design-tab-ship';
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-selected', 'false');
            tab.setAttribute('aria-controls', 'jh-design-main');
            tab.title = '重点：自由度与组合度';
            ui.tabs.append(tab);
        }
    }

    // 舰船那一页开着时，标签栏最末那一颗是选中的；回到五个设计器里时它灭掉。
    function markShipTab(on) {
        const tab = ui.tabs.querySelector('#jh-design-tab-ship');
        if (!tab) return;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on) for (const other of ui.tabs.children) if (other !== tab) other.setAttribute('aria-selected', 'false');
    }

    function drawFrame() {
        for (const tab of ui.tabs.children) {
            const on = tab.id === 'jh-design-tab-' + current;
            const defn = designerOf(loaded.context, tab.id.slice('jh-design-tab-'.length));
            tab.setAttribute('aria-selected', String(on));
            tab.tabIndex = on ? 0 : -1;
            tab.title = defn?.focus ? `重点：${defn.focus}` : '';
        }
        ui.main.setAttribute('aria-labelledby', 'jh-design-tab-' + current);
        ui.toggle.setAttribute('aria-expanded', String(sideOpen));
        ui.side.hidden = !sideOpen;
        // 顶上那一行：这一局的处境。
        const note = phase === 'other' ? '打开的不是《进化长征》：设计器照常能用，设计存进设计库或传到工坊；编入不了这一局。'
            : phase === 'seed' ? '故事还没开始：现在编入的设计与样貌记在这一局里，落笔的时候跟着进来，取下也随你。这一局还什么都没掌握，要节点的样式与题目开局之后掌握了才编得进来。'
                : phase === 'live' ? '故事已经开始：编入的设计留在这一局里，取不下。' : '';
        ui.note.textContent = note;
        ui.note.hidden = !note;
        // 标签上的计数：这一局编入了几件。
        const compiled = designsNow();
        for (const count of ui.tabs.querySelectorAll('[data-count]')) {
            const id = count.dataset.count;
            const total = id === 'species' ? Object.keys(designer.module().look ?? {}).length
                : Object.values(compiled).filter(record => record.类 === id).length;
            count.textContent = String(total);
            count.hidden = !total;
        }
    }

    // 舰船设计器：头一回打开时才搭起来；它自己拼页面、自己排题头，这里只把它叫出来、把这一局服役着的舰船送过去。
    let shipService = null;
    let leaving = false;

    async function openShip() {
        if (!ship) return;
        try {
            await ship.ensure?.();
        } catch (error) {
            fail('舰船设计器的数据读不出来', error);
            return;
        }
        shipService ??= createShipDesigner({
            dialog, element, button, store: ship.store,
            getConversation: ship.getConversation, getResearch: ship.getResearch,
            returnToResearch: () => {
                if (leaving) return;
                host.hidden = false;
                markShipTab(false);
                drawFrame();
                ui.tabs.querySelector('#jh-design-tab-ship')?.focus({ preventScroll: true });
            },
        });
        host.hidden = true;
        markShipTab(true);
        shipService.open();
        const { key } = ship.getConversation();
        if (key) {
            ship.store.prepare(key).then(items => shipService.setFleet(key, items)).catch(error => shipService.setFleet(key, [], error));
        }
    }

    const side = createDesignSide({
        kit, side: ui.side, order: ORDER, designer, game,
        actions: {
            open, adopt: adoptItem, remove, unlook, importFile, download, upload, cover, uncover, drop: dropItem, editComponent, adoptLabel, slotName, nameOf,
        },
    });

    // ---------- 外面调的 ----------

    async function enter() {
        if (loaded && data) return true;
        try {
            [loaded, data] = await Promise.all([designer.data(), loadData()]);
            index = data.index;
            if (!ui.tabs.children.length) buildTabs();
            return true;
        } catch (error) {
            fail('设计器的定义读不出来', error);
            return false;
        }
    }

    // 切到设计器：头一回先把定义读出来，再画眼下的这一件。上一次停在舰船那一页的，回来时先收起它。
    async function open() {
        host.hidden = false;
        if (shipService?.visible) {
            leaving = true;
            shipService.close();
            leaving = false;
        }
        if (!(await enter())) return;
        show(current || ORDER[0]);
    }

    function close() {
        flush();
        host.hidden = true;
        if (shipService?.visible) {
            leaving = true;
            shipService.close();
            leaving = false;
        }
    }

    // 时代盘每回重读快照之后送来最新的：这一会儿是什么处境、这一刻的变量树。
    function update({ phase: place = 'loading', statData: snapshot = null }) {
        const flip = phase !== place;
        phase = place;
        statData = snapshot;
        tree = snapshot && data ? Engine.normalize(snapshot) : null;
        index = data && snapshot && Engine.workshopRows(snapshot).length ? indexFor(Engine, data, snapshot) : data?.index ?? index;
        if (!loaded || host.hidden) return;
        drawFrame();
        if (page) changed();
        if (flip) side.draw();
        // 舰船那一页开着的时候：研究状态变了，未解锁的舰体与舰装跟着变灰。
        if (shipService?.visible) shipService.refreshResearch();
    }

    ui.tabs.addEventListener('keydown', event => {
        const tabs = [...ui.tabs.children];
        const at = tabs.indexOf(document.activeElement);
        if (at < 0) return;
        const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        tabs[to].focus();
        if (tabs[to].id === 'jh-design-tab-ship') void openShip();
        else show(tabs[to].id.slice('jh-design-tab-'.length));
    });
    ui.toggle.addEventListener('click', () => {
        sideOpen = !sideOpen;
        drawFrame();
    });
    // 点位旁边的那一块开着时，Esc 先收它；面板照旧留着。
    host.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !page?.panel.slot()) return;
        event.preventDefault();
        event.stopPropagation();
        closePoint();
    });
    dialog.addEventListener('close', close);

    return { open, close, update, visible: () => !host.hidden };
}
