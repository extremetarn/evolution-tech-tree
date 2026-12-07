// 开关的单元测试：node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { createPower, readPower, writePower } from '../power.mjs';

test('开关存在酒馆的扩展设置里：没存过的算开着', () => {
    assert.equal(readPower(undefined), true);
    assert.equal(readPower({}), true);
    assert.equal(readPower({ jinhuaTechTree: {} }), true);
    assert.equal(readPower({ jinhuaTechTree: { enabled: false } }), false);
    assert.equal(readPower({ jinhuaTechTree: { enabled: true } }), true);
    const settings = { jinhuaTechTree: { other: 1 } };
    writePower(settings, false);
    assert.deepEqual(settings, { jinhuaTechTree: { other: 1, enabled: false } });
    writePower(settings, 'yes');
    assert.equal(settings.jinhuaTechTree.enabled, false);
    assert.deepEqual(settings, { jinhuaTechTree: { other: 1, enabled: false } });
});

function fixture(saved) {
    const settings = { jinhuaTechTree: { enabled: true } };
    const calls = [];
    const power = createPower({
        getContext: () => ({ extensionSettings: settings }),
        onChange: on => calls.push(['界面', on]),
        save: async () => {
            calls.push(['存盘']);
            if (!saved.ok) throw new Error('磁盘写不进去');
        },
    });
    return { power, settings, calls, saved };
}

test('拨开关：先改界面再存盘；拨到原来那一侧什么都不做', async () => {
    const { power, settings, calls } = fixture({ ok: true });
    assert.equal(await power.set(false), false);
    assert.equal(power.enabled(), false);
    assert.equal(settings.jinhuaTechTree.enabled, false);
    assert.deepEqual(calls, [['界面', false], ['存盘']]);

    calls.length = 0;
    assert.equal(await power.set(false), false);
    assert.deepEqual(calls, []);

    assert.equal(await power.set(true), true);
    assert.deepEqual(calls, [['界面', true], ['存盘']]);
    // 只认布尔值：别的值一律当作关。
    assert.equal(await power.set(1), false);
});

test('存盘失败：设置退回原状，界面也跟着退回，错误抛给调用处', async () => {
    const { power, settings, calls } = fixture({ ok: false });
    await assert.rejects(power.set(false), /磁盘写不进去/);
    assert.equal(settings.jinhuaTechTree.enabled, true);
    assert.equal(power.enabled(), true);
    assert.deepEqual(calls, [['界面', false], ['存盘'], ['界面', true]]);
});
