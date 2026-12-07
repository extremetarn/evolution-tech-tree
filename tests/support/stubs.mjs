// 给 node 的模块加载挂两个桩：酒馆的 /script.js 与 /scripts/world-info.js 在 node 里不存在，
// 测试里换成下面两个文件，index.js 与 lorebook.mjs 里的动态导入才落得到实地。
export async function resolve(specifier, context, next) {
    const stubs = {
        '/script.js': './script-stub.mjs',
        '/scripts/world-info.js': './world-info-stub.mjs',
    };
    if (stubs[specifier]) return { url: new URL(stubs[specifier], import.meta.url).href, shortCircuit: true };
    return next(specifier, context);
}
