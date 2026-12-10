// 进化科研台 · 舰船设计器的适配层
//
// 舰船设计器（ship-designer.mjs）是上一版就做完整的那一件，它要的几样都在这里接上：
//   设计库   自己存的舰船设计，与新加的几件设计器共用同一个库（插件的设置 jinhuaTechTree.designs，设计包的格式一样）
//   自建设备 与新加的几件设计器共用自建部件库（jinhuaTechTree.components），舰装写的是一份设备数值
//   服役     本会话的知识书（ship-lore.mjs）：每艘一条绿灯、一张总表；退出服役就撤下
//   研究状态 getResearch 给出这一局已掌握的节点（从最新一楼的快照算，与时代盘同一个来源）
// 老设计器使的是旧写法（hullId / parts 里内嵌自建设备），收发都在这里换算，界面一行不改。

import { COMPONENT_FORMAT, COMPONENT_SCHEMA, DESIGN_FORMAT, DESIGN_SCHEMA, checkComponent, checkDesign, packageOfComponent, packageOfDesign } from './design.mjs';
import { ID_PATTERN, keep, readComponents, readDesigns } from './designer.mjs';
import { MAX_CLASS_NAME, designUnlockError, normalizeName, totalDesign } from './ship-model.mjs';
import { putShips, shipsOf } from './ship-lore.mjs';

// 舰船的那一份设计：旧写法 { id, hullId, name, parts } ↔ 设计包（与其它几件设计器同一个格式）。
export function packageOfShip(design, { author = '', contract = '' } = {}) {
    const customs = [];
    const parts = [];
    for (const row of design.parts ?? []) {
        const part = row.customEquipment;
        if (part) {
            if (!customs.some(item => item.id === part.id)) customs.push(componentOfPart(part));
            // 自建设备没有规格：规格是出厂就定死的。
            parts.push({ customEquipment: part.id, quantity: row.quantity });
        } else {
            parts.push({ id: row.id, size: row.size ?? '', quantity: row.quantity });
        }
    }
    return {
        format: DESIGN_FORMAT, schema: DESIGN_SCHEMA,
        meta: { name: design.name ?? '', summary: '', author, ...(contract ? { contract } : {}) },
        design: { designer: 'ship', hull: design.hullId ?? 'corvette', parts, customs },
    };
}

// 设计包读回旧写法：编号用库里那一条的编号（设计包里不带编号）。
export function shipOfPackage(pkg, id) {
    const bodies = new Map((pkg?.design?.customs ?? []).map(item => [item.id, item]));
    const parts = (pkg?.design?.parts ?? []).map(row => (row.customEquipment
        ? { id: row.customEquipment, size: '', quantity: row.quantity, customEquipment: partOfComponent(bodies.get(row.customEquipment)) }
        : { id: row.id, size: row.size ?? '', quantity: row.quantity })).filter(row => row.id);
    return { id, hullId: pkg?.design?.hull ?? 'corvette', name: pkg?.meta?.name ?? '', parts };
}

// 一件自建设备：旧写法 { id, name, category, custom, effect, research, specs: { '': { load, heat, capacity } } }
// ↔ 组件包（舰装的槽就是它所属的系统，数值在 equipment 里）。
export function partOfComponent(component) {
    if (!component) return null;
    const gear = component.equipment ?? {};
    const spec = { load: gear.load ?? 0, heat: gear.heat ?? 0 };
    if (component.slot === 'power' && gear.capacity) spec.capacity = gear.capacity;
    return {
        id: component.id, name: component.name ?? '', category: component.slot, custom: true,
        effect: gear.effect ?? '', stats: [], research: [...(component.requires ?? [])], specs: { '': spec },
    };
}

export function componentOfPart(part, summary = '') {
    const spec = part.specs?.[''] ?? {};
    return {
        id: part.id, designer: 'ship', slot: part.category, requires: [...(part.research ?? [])],
        equipment: { category: part.category, load: spec.load ?? 0, heat: spec.heat ?? 0, capacity: spec.capacity ?? 0, effect: part.effect ?? '' },
        name: part.name ?? '', summary,
    };
}

// 舰船设计器的 store：library／customEquipment／saveCustomEquipment／activate／retire／prepare。
// getConversation 给出这段会话（key 与 context）；loreStore 是会话知识书的入口；designer 是设计器的底座；
// context 是核对要的设计器定义、舰装索引与契约；getResearch 给出这一局的研究状态：
// { civilization, unlocked(id), name(id) }；loadEquipment 读出舰装目录（退出服役时重写总表要用）。
export function createShipStore({ getConversation, loreStore, designer, context, getResearch, loadEquipment }) {
    const settings = () => getConversation().context.extensionSettings;

    function library() {
        return readDesigns(settings())
            .filter(item => item.pkg?.design?.designer === 'ship')
            .map(item => shipOfPackage(item.pkg, item.id));
    }

    function customEquipment() {
        return readComponents(settings())
            .filter(item => item.pkg?.component?.designer === 'ship')
            .map(item => partOfComponent({ ...item.pkg.component, name: item.pkg.meta?.name ?? '' }));
    }

    async function saveCustomEquipment(id, part) {
        const list = readComponents(settings()).filter(item => item.id !== id);
        if (part) {
            const pkg = {
                format: COMPONENT_FORMAT, schema: COMPONENT_SCHEMA,
                // 舰船设计器没有作者一栏：用工坊设置里的名字，没填就署「佚名」。
                meta: { name: part.name, summary: '', author: settings()?.jinhuaTechTree?.workshop?.name || '佚名' },
                component: { id: part.id, designer: 'ship', slot: part.category, requires: [...(part.research ?? [])], equipment: { ...componentOfPart(part).equipment } },
            };
            const checked = checkComponent(pkg, context());
            if (checked.problems.length) throw new Error(checked.problems.join(' '));
            list.unshift({ id, saved: Date.now(), pkg: packageOfComponent(checked), remote: null });
        }
        await designer.save({ components: list });
    }

    async function activate(key, design, equipment, saveDesign) {
        const research = getResearch();
        const copy = { ...structuredClone(design), name: normalizeName(design.name) };
        if (!copy.name || copy.name.length > MAX_CLASS_NAME || /[\p{Cc}\p{Cf}{}]/u.test(copy.name) || /^\/.*\/[a-z]*$/iu.test(copy.name)) {
            throw new Error('请输入 1–48 个字的舰级名。');
        }
        if (!copy.parts.length) throw new Error('请至少配置一件舰装。');
        const lock = designUnlockError(copy, equipment, research);
        if (lock) throw new Error(lock + '。');
        const totals = totalDesign(copy, equipment, research.civilization);
        if (totals.errors.length) throw new Error(totals.errors.join(' '));

        // 与其它几件设计器同一个规矩：存进库里、传上工坊的都先过 checkDesign。
        // 舰船设计器没有作者一栏：用工坊设置里的名字，没填就署「佚名」（传上工坊时再改）。
        const author = settings()?.jinhuaTechTree?.workshop?.name || '佚名';
        const pkg = packageOfShip(copy, { author, contract: context()?.contract?.build ?? '' });
        const checked = checkDesign(pkg, context());
        if (checked.problems.length) throw new Error(checked.problems.join(' '));

        const fleet = shipsOf((await loreStore.edit(key, () => false)).book);
        const fold = value => normalizeName(value).toLocaleLowerCase();
        const conflicting = [...fleet, ...(saveDesign ? library() : [])].some(other => other.id !== copy.id && fold(other.name) === fold(copy.name));
        if (conflicting) throw new Error('已有同名舰级，请换一个名字。');

        let libraryError;
        if (saveDesign) {
            try {
                const list = readDesigns(settings());
                const id = ID_PATTERN.test(copy.id) ? copy.id : newId();
                await designer.save({ designs: keep(list, id, packageOfDesign(checked), { remote: list.find(item => item.id === id)?.remote ?? null }) });
            } catch (error) {
                libraryError = error;
            }
        }
        const next = [...fleet.filter(ship => ship.id !== copy.id), copy];
        await loreStore.edit(key, (book, template) => putShips(book, template, next, equipment));
        return { design: copy, fleet: next, libraryError };
    }

    async function retire(key, id) {
        const fleet = shipsOf((await loreStore.edit(key, () => false)).book);
        const next = fleet.filter(ship => ship.id !== id);
        const equipment = await loadEquipment();
        const { book } = await loreStore.edit(key, (current, template) => putShips(current, template, next, equipment));
        return shipsOf(book);
    }

    async function prepare(key) {
        if (!key) return [];
        return shipsOf((await loreStore.edit(key, () => false)).book);
    }

    return { library, customEquipment, saveCustomEquipment, activate, retire, prepare };
}

function newId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(6)), byte => byte.toString(16).padStart(2, '0')).join('');
}
