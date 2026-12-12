// 进化科研台 · 与 MVU 的接口
//
// 变量是唯一事实源，卡与插件都只经 MVU 的官方入口读写：
//   读  Mvu.getMvuData 取某条消息上的快照（副本）
//   写  补丁文本交给 Mvu.parseMessage，再 Mvu.replaceMvuData 写回同一条消息
// 写进去的补丁照样过一遍 MVU 的全套事件，卡内脚本的预检看得见。补丁带记号（科研.$令牌）时，
// 卡内脚本认出这是插件的写入：只受理申报与操作，不推进时间。
//
// MVU 作为酒馆助手的全局脚本运行，比扩展晚启动：扩展加载时 window.Mvu 还不存在，
// 就绪时它发出 global_Mvu_initialized。监听要在模块加载时挂上，用的时候再等。

const TAG = '进化科研台';
const TIMEOUT = 15000;

const context = () => globalThis.SillyTavern.getContext();
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// 一份快照是不是《进化长征》的：变量树里有 文明 与 科研 两支。
export function owns(statData) {
    return isObject(statData) && isObject(statData.文明) && isObject(statData.科研);
}

// 写入用的补丁文本。带记号时写在最前面。
export function patchText(patch, token = '') {
    return `${token ? `<!--jinhua:${token}-->\n` : ''}<JSONPatch>\n${JSON.stringify(patch)}\n</JSONPatch>`;
}

// 把一份指令填进输入框：传一行，或者传一个行数组——指令行打头，后面是跟着它的说明。每一行各自单独成行；
// 输入框里已经有这份指令的指令行时整份不再填。返回是否填了。
// 指令随玩家的话进了聊天记录，日后重放、重生成，这一步照样成立。
export function appendDirective(input, lines) {
    if (!input || input.disabled || input.readOnly) throw new Error('酒馆输入框现在不可编辑。');
    const block = Array.isArray(lines) ? lines : [lines];
    if (input.value.split('\n').includes(block[0])) return false;
    input.value = (input.value.trimEnd() ? input.value.trimEnd() + '\n' : '') + block.join('\n');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}

// 把一份指令填进输入框，替掉同一种指令的旧选择：传一行，或者传一个行数组——指令行打头，后面是跟着它的说明。
// 同一种指令认 head 起头的行（例如「【科研台·跃迁】」）：框里以它起头的行都算旧选择，先摘掉，
// 在头一行原来的位置填上这一份，没有旧选择才接在末尾；其余的话与其余指令原样留着，次序也不动。
// 只认一个选择的指令（跃迁去哪里）用它：连着点了几处，框里留下的、发出去生效的是最后点的那一处。
// 框里本来就只有这一份、没有别的旧选择时返回 false，不动框。
export function replaceDirective(input, lines, head) {
    if (!input || input.disabled || input.readOnly) throw new Error('酒馆输入框现在不可编辑。');
    const block = Array.isArray(lines) ? lines : [lines];
    const rows = input.value.split('\n');
    const old = rows.filter(line => line.trim().startsWith(head));
    if (old.length === block.length && old.every((line, at) => line === block[at])) return false;
    const next = [];
    let placed = false;
    for (const line of rows) {
        if (line.trim().startsWith(head)) {
            if (!placed) next.push(...block);
            placed = true;
        } else {
            next.push(line);
        }
    }
    if (!placed) {
        // 没有旧选择：接在末尾，前面的话去掉尾巴上的空行再接。
        while (next.length && !next.at(-1).trim()) next.pop();
        next.push(...block);
    }
    input.value = next.join('\n');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}

export function createMvuLink() {
    let waiting;

    function listen() {
        waiting ??= new Promise(resolve => {
            context().eventSource.on('global_Mvu_initialized', () => {
                if (globalThis.Mvu) resolve();
            });
        });
        return waiting;
    }

    // MVU 的顶层对象；超时或一直没就绪时抛错，由界面提示。
    async function mvu() {
        if (!globalThis.Mvu) {
            let timer;
            await Promise.race([
                listen(),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error('MVU 没有就绪：请确认酒馆助手里启用了 MVU，再刷新页面。')), TIMEOUT);
                }),
            ]).finally(() => clearTimeout(timer));
        }
        return globalThis.Mvu;
    }

    // 最新一条非系统消息的楼层号。
    function latestId() {
        const chat = context().chat;
        for (let id = (chat?.length ?? 0) - 1; id >= 0; id--) {
            if (!chat[id].is_system) return id;
        }
        return null;
    }

    // 最新一条消息上的快照。不是本卡的会话、或 MVU 还没就绪，返回 null。
    function read() {
        if (!globalThis.Mvu) return null;
        const id = latestId();
        if (id === null) return null;
        let data;
        try {
            data = globalThis.Mvu.getMvuData({ type: 'message', message_id: id });
        } catch (error) {
            console.warn(TAG, '读快照失败', error);
            return null;
        }
        return owns(data?.stat_data) ? { id, data } : null;
    }

    // 把一份补丁写进最新一条消息的快照，返回写后的快照。补丁路径相对变量根，不带 /stat_data。
    async function write(patch) {
        const api = await mvu();
        const current = read();
        if (!current) throw new Error('最新一条消息上没有本卡的变量快照。');
        const token = String(current.data.stat_data.科研.$令牌 ?? '');
        const next = await api.parseMessage(patchText(patch, token), current.data);
        if (next) await api.replaceMvuData(next, { type: 'message', message_id: current.id });
        const after = read();
        if (!after) throw new Error('写入后读不到快照。');
        return after;
    }

    return { mvu, latestId, read, linked: () => read() !== null, write };
}
