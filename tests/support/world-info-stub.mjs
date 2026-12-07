// 酒馆 /scripts/world-info.js 的桩：条目模板照酒馆的样子，读与列表都走测试挂上去的假货。
export const newWorldInfoEntryTemplate = {
    uid: 0, key: [], keysecondary: [], comment: '', content: '', constant: false, selective: true, order: 100,
    position: 0, disable: false, excludeRecursion: false, preventRecursion: false, delayUntilRecursion: false,
    probability: 100, useProbability: true, depth: 4, group: '', groupOverride: false, groupWeight: 100,
    scanDepth: null, caseSensitive: null, matchWholeWords: null, useGroupScoring: null, automationId: '',
    role: 0, vectorized: false, sticky: 0, cooldown: 0, delay: 0, triggers: [],
};

export const worldInfoCache = new Map();

export async function loadWorldInfo(name) {
    return await globalThis.__jinhuaBooks.read(name);
}

export async function updateWorldInfoList() {
    globalThis.__jinhuaListed = (globalThis.__jinhuaListed ?? 0) + 1;
}
