// 进化科研台 · 开关
//
// 不玩这张卡的时候不必卸载：关掉之后入口收起，不再往提示词里注入任何东西，也不往会话里写知识书。
// 重新打开的地方在酒馆的扩展设置里。开关存在酒馆的扩展设置里，刷新页面、换会话都记得。

const KEY = 'jinhuaTechTree';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// 没存过的算开着：装上就能用。
export function readPower(settings) {
    return settings?.[KEY]?.enabled !== false;
}

export function writePower(settings, enabled) {
    settings[KEY] = { ...(isObject(settings?.[KEY]) ? settings[KEY] : {}), enabled: enabled === true };
}

const persist = context => import('/script.js').then(module => module.saveSettings());

export function createPower({ getContext, onChange, save = persist }) {
    let enabled = readPower(getContext().extensionSettings);
    return {
        enabled: () => enabled,

        // 先改界面，再落盘。落盘失败就退回原状，把错误抛给调用处去提示。
        set(value) {
            const next = value === true;
            if (next === enabled) return Promise.resolve(enabled);
            const context = getContext();
            const before = context.extensionSettings[KEY];
            writePower(context.extensionSettings, next);
            enabled = next;
            const applied = onChange?.(next);
            return Promise.resolve(applied)
                .then(() => save(context))
                .then(() => enabled, error => {
                    if (before === undefined) delete context.extensionSettings[KEY];
                    else context.extensionSettings[KEY] = before;
                    enabled = readPower(context.extensionSettings);
                    onChange?.(enabled);
                    throw error;
                });
        },
    };
}
