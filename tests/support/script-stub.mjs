// 酒馆 /script.js 的桩：只数存盘的次数，以及要不要照测试的吩咐假装存盘失败。
export async function saveSettings() {
    const state = globalThis.__jinhuaSaves;
    if (!state) return;
    state.count++;
    if (!state.ok) throw new Error('磁盘写不进去');
}
