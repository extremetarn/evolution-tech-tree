// 工坊主模块的单元测试：node --test tests/*.test.mjs
//
// 设置、与站点往来、分支的启用与停用、把这一局的新枝打包成一支分支。不碰酒馆：MVU 与网络都是这里现搭的假货。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { branchState, checkBranch, contractOf } from '../branch.mjs';
import { indexCatalog, normalize, openDirective, parseWorkshop, settle } from '../engine.mjs';
import {
    DEFAULT_SERVER, Refused, admit, cleanServer, createWorkshop, createWorkshopApi, enabledOf, newAuthorKey, newBranchId, packageOf, readPackage,
    readRecent, readWorkshop, remember, retract, validAuthorKey, writeRecent, writeWorkshop,
} from '../workshop.mjs';

const data = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const card = name => JSON.parse(readFileSync(new URL('../../02-开场白与向导/' + name, import.meta.url), 'utf8'));
const catalog = data('catalog.json');
const contract = contractOf(catalog, data('tech-tree.json'));
const index = indexCatalog(catalog);
const ID = 'a1b2c3d4e5f6';
const OTHER = '0f0f0f0f0f0f';
const KEY = 'a'.repeat(48);

// 一支合格的科技分支；extra 改分支名与节点名，免得几支之间重名。
const pkg = (extra = {}) => ({
    format: 'jinhua-branch', schema: 1,
    meta: { name: '试用分支', summary: '一句话简介。', author: '某作者', ...extra.meta },
    nodes: [{ id: 'kiln', name: '试用窑', type: 'tech', era: 'settled', lane: 'TECH', cost: 300, requires: [], effects: { 生产力: '小' }, summary: '烧得更匀。', ...extra.node }],
});

test('设置：工坊地址、作者名与作者密钥存在插件的设置里', () => {
    assert.deepEqual(readWorkshop(undefined), { server: DEFAULT_SERVER, name: '', key: '' });
    assert.deepEqual(readWorkshop({ jinhuaTechTree: { enabled: false } }), { server: DEFAULT_SERVER, name: '', key: '' });
    assert.deepEqual(readWorkshop({ jinhuaTechTree: { workshop: { server: '  https://mine.example/  ', name: ' 某作者 ', key: 'abc' } } }), { server: 'https://mine.example/', name: '某作者', key: 'abc' });
    const settings = { jinhuaTechTree: { enabled: true, other: 1 } };
    writeWorkshop(settings, { name: '某作者' });
    assert.deepEqual(settings, { jinhuaTechTree: { enabled: true, other: 1, workshop: { server: DEFAULT_SERVER, name: '某作者', key: '' } } });
    writeWorkshop(settings, { server: 'https://mine.example', key: KEY });
    assert.deepEqual(settings.jinhuaTechTree.workshop, { server: 'https://mine.example', name: '某作者', key: KEY });
    // 写得不对的不存：坏地址退回官方的那一个，不成样子的密钥不存，别的设置不丢。
    writeWorkshop(settings, { server: '不是网址', key: '太短' });
    assert.deepEqual(settings.jinhuaTechTree.workshop, { server: DEFAULT_SERVER, name: '某作者', key: '' });
    assert.equal(readWorkshop(settings).name, '某作者');
    assert.deepEqual(settings.jinhuaTechTree.other, 1);
});

test('工坊地址：只认完整网址，去掉末尾的斜杠', () => {
    assert.equal(cleanServer('https://jinhua-workshop.pages.dev'), 'https://jinhua-workshop.pages.dev');
    assert.equal(cleanServer(' https://mine.example/workshop/// '), 'https://mine.example/workshop');
    assert.equal(cleanServer('http://127.0.0.1:8788/'), 'http://127.0.0.1:8788');
    for (const bad of ['', '   ', 'jinhua-workshop.pages.dev', 'ftp://mine.example', '不是网址']) assert.throws(() => cleanServer(bad), /工坊地址/, bad);
});

test('作者密钥与分支编号：本机起的随机数', () => {
    const fill = bytes => bytes.forEach((_, at, all) => { all[at] = at * 10; });
    const hex = Array.from({ length: 24 }, (_, at) => (at * 10).toString(16).padStart(2, '0')).join('');
    assert.equal(newAuthorKey(fill), hex);
    assert.equal(validAuthorKey(hex), true);
    assert.equal(newBranchId(fill), hex.slice(0, 12));
    const made = newAuthorKey();
    assert.match(made, /^[0-9a-f]{48}$/);
    assert.match(newBranchId(), /^[0-9a-f]{12}$/);
    assert.equal(validAuthorKey(made.toUpperCase()), false);
    assert.equal(validAuthorKey(''), false);
    assert.equal(validAuthorKey(undefined), false);
});

test('最近启用过的：只记编号、版本与名字，同一支只留最新的一条', () => {
    assert.deepEqual(readRecent(undefined), []);
    assert.deepEqual(readRecent({ jinhuaTechTree: { recent: '不是名单' } }), []);
    const item = (id, extra = {}) => ({ id, version: 2, name: '试用分支', author: '某作者', server: DEFAULT_SERVER, ...extra });
    const settings = {
        jinhuaTechTree: {
            enabled: true, recent: [
                item(ID), { id: 'ABC', version: 1, name: '编号不对' }, { id: OTHER, version: 0, name: '版本不对' }, '不是一支',
                item(ID, { version: 9, name: '重复的' }), item(OTHER, { version: 1, name: ' 另一支 ', author: ' 另一位 ', server: 7, extra: '多的不存' }),
            ],
        },
    };
    assert.deepEqual(readRecent(settings), [item(ID), { id: OTHER, version: 1, name: '另一支', author: '另一位', server: '' }]);
    // 启用一支：记到最前面；同一支只留最新的一条；至多 12 支。
    let recent = [];
    for (let at = 0; at < 12; at++) recent = remember(recent, item(at.toString(16).padStart(12, '0'), { version: 1, name: '分支' + at }));
    assert.equal(recent.length, 12);
    recent = remember(recent, item('000000000000', { version: 4, name: '换了个名字' }));
    assert.deepEqual([recent.length, recent[0].name, recent[0].version], [12, '换了个名字', 4]);
    assert.equal(recent.filter(one => one.id === '000000000000').length, 1);
    recent = remember(recent, item('cccccccccccc'));
    assert.deepEqual([recent.length, recent.at(-1).id], [12, '000000000002']);
    writeRecent(settings, recent);
    assert.deepEqual(settings.jinhuaTechTree.recent, recent);
    assert.equal(settings.jinhuaTechTree.enabled, true);
});

test('与工坊往来：列表、详情、上传、举报', async () => {
    const calls = [];
    const replies = [];
    const fetch = async (url, init) => {
        calls.push({ url, init });
        const next = replies.shift();
        if (next instanceof Error) throw next;
        return next;
    };
    const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
    const api = createWorkshopApi({ server: 'https://shop.example/', fetch });
    assert.equal(api.base, 'https://shop.example');

    replies.push(json(200, { items: [], page: 1, pages: 0, total: 0 }));
    assert.deepEqual(await api.list({ q: '窑', kind: 'tech' }), { items: [], page: 1, pages: 0, total: 0 });
    assert.equal(calls[0].url, 'https://shop.example/api/branches?q=%E7%AA%91&kind=tech&sort=new&page=1');
    assert.deepEqual([calls[0].init.method, calls[0].init.body, calls[0].init.headers.Accept, calls[0].init.headers['Content-Type']], ['GET', undefined, 'application/json', undefined]);

    replies.push(json(200, { format: 'jinhua-contract' }));
    assert.deepEqual(await api.contract(), { format: 'jinhua-contract' });
    assert.equal(calls[1].url, 'https://shop.example/api/contract');

    replies.push(json(200, { branch: { id: ID }, pkg: { nodes: [] } }));
    assert.equal((await api.branch(ID)).branch.id, ID);
    assert.equal(calls[2].url, `https://shop.example/api/branches/${ID}`);

    // 上传：给已有的那一支传新版本时带着编号；密钥走在请求头里，不进正文。
    replies.push(json(201, { id: ID, version: 2 }));
    assert.deepEqual(await api.upload({ nodes: [1] }, KEY, ID), { id: ID, version: 2 });
    assert.deepEqual([calls[3].url, calls[3].init.method, JSON.parse(calls[3].init.body)], ['https://shop.example/api/branches', 'POST', { pkg: { nodes: [1] }, id: ID }]);
    assert.deepEqual([calls[3].init.headers['X-Author-Key'], calls[3].init.headers['Content-Type'], calls[3].init.headers.Accept], [KEY, 'application/json', 'application/json']);
    replies.push(json(201, { id: OTHER, version: 1 }));
    await api.upload({ nodes: [1] }, KEY);
    assert.deepEqual(JSON.parse(calls[4].init.body), { pkg: { nodes: [1] } });
    assert.equal(calls[4].init.headers['X-Author-Key'], KEY);

    replies.push(json(200, { ok: true }));
    assert.deepEqual(await api.report(ID, '内容不合规矩'), { ok: true });
    assert.deepEqual([calls[5].url, calls[5].init.method, JSON.parse(calls[5].init.body), calls[5].init.headers['X-Author-Key']], [`https://shop.example/api/branches/${ID}/report`, 'POST', { text: '内容不合规矩' }, undefined]);
    assert.ok(calls.every(call => !String(call.init?.body ?? '').includes(KEY)), '密钥不进正文');
});

test('与工坊往来：站点报错、应答读不懂、连不上、等太久，都翻成一句话', async () => {
    const replies = [];
    const fetch = async () => {
        const next = replies.shift();
        if (next instanceof Error) throw next;
        return next;
    };
    const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
    const api = createWorkshopApi({ server: 'https://shop.example', fetch, timeout: 2000 });

    replies.push(json(400, { error: '这支分支有 2 处不合格。', problems: ['甲：还没有写。', '乙：类型不对。'] }));
    await assert.rejects(api.upload({ nodes: [] }, KEY), error => error instanceof Refused && error.message === '这支分支有 2 处不合格。' && error.problems.join() === '甲：还没有写。,乙：类型不对。');
    replies.push(json(403, { error: '作者密钥不对：这一支不是这把密钥传的。' }));
    await assert.rejects(api.upload({ nodes: [] }, KEY, ID), /作者密钥不对/);
    replies.push(json(429, { error: '传得太勤了，过一会儿再来。' }));
    await assert.rejects(api.report(ID, 'x'), error => error instanceof Refused && error.problems.length === 0);
    replies.push(json(502, 'Bad Gateway'));
    await assert.rejects(api.list(), /工坊出错（HTTP 502）/);
    replies.push({ ok: false, status: 502, json: async () => { throw new Error('not json'); } });
    await assert.rejects(api.list(), /应答读不懂（HTTP 502）/);
    replies.push(new Error('Failed to fetch'));
    await assert.rejects(api.list(), error => error.message === '连不上工坊（https://shop.example）：Failed to fetch');
    // 等到超时。
    const slow = createWorkshopApi({
        server: 'https://shop.example', timeout: 1000,
        fetch: (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })))),
    });
    await assert.rejects(slow.list(), /没有应答（等了 1 秒）：https:\/\/shop\.example/);
    // 地址本身不对：往来的头一步就说清楚。
    assert.throws(() => createWorkshopApi({ server: '不是网址', fetch }), /工坊地址/);
});

test('启用之前的核对：格式与规矩、这一局装不装得下', () => {
    const ok = admit(pkg(), { id: ID, version: 3, contract, current: {} });
    assert.deepEqual(Object.keys(ok.list), [ID]);
    assert.equal(ok.list[ID].版本, 3);
    assert.deepEqual(ok.warnings, []);
    assert.deepEqual(ok.checked.problems, []);
    // 文件里的文字也认（带着 BOM）；读不出 JSON 的说清楚。
    assert.deepEqual(admit('\uFEFF' + JSON.stringify(pkg()), { id: ID, version: 3, contract, current: {} }).list, ok.list);
    assert.deepEqual(readPackage(pkg()), pkg());
    assert.throws(() => readPackage('{不是 json'), error => error instanceof Refused && error.message === '这个文件读不出分支：它不是一份写得完整的 JSON。');
    assert.throws(() => readPackage(42), error => error.message === '这不是一支分支。');
    // 不合格的拒收，逐条的毛病带着。
    assert.throws(() => admit({ ...pkg(), nodes: [] }, { id: ID, contract, current: {} }), error => error instanceof Refused && error.message === '这支分支有 1 处不合格，不能启用。'
        && error.problems.join() === '分支：至少要有一个节点。');
    assert.throws(() => admit({ schema: 1, nodes: [] }, { id: ID, contract, current: {} }), error => error instanceof Refused
        && error.problems.join() === '这不是一支工坊分支：缺少格式标记。');
    assert.throws(() => admit(pkg(), { id: 'ABC', contract, current: {} }), error => error.message === '分支的编号不对，启用不了。' && error.problems.length === 0);
    assert.throws(() => admit(pkg(), { id: ID, version: 0, contract, current: {} }), /分支的版本号不对。/);
    // 已经启用着别的分支：并进去，原来的不动；同一支再启用是换版本。
    const other = admit(pkg({ meta: { name: '另一支' }, node: { name: '另一座窑' } }), { id: OTHER, contract, current: ok.list });
    assert.deepEqual(Object.keys(other.list).sort(), [OTHER, ID]);
    assert.deepEqual(other.list[ID], ok.list[ID]);
    const swapped = admit(pkg({ node: { cost: 900 } }), { id: ID, version: 4, contract, current: other.list });
    assert.deepEqual(swapped.warnings, ['这一局里已经有这一支，换成了第 4 版。']);
    assert.equal(swapped.list[ID].节点[0][5], 900);
    assert.equal(swapped.list[OTHER].名, '另一支');
    // 对着另一版树做的：提醒一句。
    assert.deepEqual(admit(pkg({ meta: { contract: '000000000000' } }), { id: OTHER, contract, current: {} }).warnings, ['这支分支是对着另一版树（000000000000）做的，个别前置或词条可能对不上。']);
    // 装满了：第 13 支不收。
    let current = {};
    for (let at = 0; at < 12; at++) {
        const id = at.toString(16).padStart(12, '0');
        current = admit(pkg({ meta: { name: '分支' + at }, node: { name: '窑' + at } }), { id, contract, current }).list;
    }
    assert.equal(Object.keys(current).length, 12);
    assert.throws(() => admit(pkg(), { id: 'cccccccccccc', contract, current }), error => error.message === '这一局的工坊分支已经满了（至多 12 支、240 个节点、40 万字），先停用几支再试。');
    // 停用一支之后就读得进来；清单从快照里读出来也是规范过的那一份。
    assert.equal(Object.keys(admit(pkg(), { id: 'cccccccccccc', contract, current: retract(current, '000000000000') }).list).length, 12);
    assert.deepEqual(enabledOf({ 科研: { $工坊: current } }), current);
    assert.deepEqual(enabledOf(null), {});
    assert.deepEqual(enabledOf({ 科研: {} }), {});
    assert.deepEqual(retract({ a: 1, b: 2 }, 'a'), { b: 2 });
    assert.deepEqual(retract({ a: 1 }, '没有的'), { a: 1 });
});

test('启用、更新与停用：经 MVU 整份写进 科研.$工坊，再把知识书对齐；内容存进会话，一行指令填进输入框', async () => {
    const writes = [];
    let stored = {};
    let synced = 0;
    // 这段会话存下来的分支内容与输入框：真的酒馆里是会话的元数据与输入框，这里用两个变量顶着。
    const kept = {};
    const said = [];
    const chat = {
        keep: async (id, state) => { kept[id] = structuredClone(state); },
        stored: () => kept,
        say: line => said.push(line),
        pending: () => [],
    };
    const link = { write: async patch => { writes.push(patch); stored = patch[0].value; } };
    const shop = createWorkshop({ link, contract, current: () => stored, sync: async () => { synced++; }, chat });
    const done = await shop.enable(pkg(), { id: ID, version: 2 });
    // 内容先存进会话，再写变量树，指令填进输入框。add 是 insert 的意思：键还没有的旧局里也写得进。
    assert.deepEqual([done.said, done.warnings, Object.keys(kept), kept[ID].版本, said], [true, [], [ID], 2, [`【科研台·工坊】启用 ${ID}`]]);
    assert.deepEqual(writes, [[{ op: 'add', path: '/科研/$工坊', value: stored }]]);
    assert.deepEqual([Object.keys(stored), synced], [[ID], 1]);
    await shop.enable(pkg(), { id: ID, version: 5 });
    assert.equal(stored[ID].版本, 5);
    assert.equal(said.length, 2, '换版本也填一行同样的指令');
    await shop.enable(pkg({ meta: { name: '另一支' }, node: { name: '另一座窑' } }), { id: OTHER, version: 1 });
    assert.equal(Object.keys(stored).length, 2);
    const off = await shop.disable(ID);
    assert.deepEqual([off.said, off.warnings, Object.keys(stored), synced, said.at(-1)], [true, [], [OTHER], 4, `【科研台·工坊】停用 ${ID}`]);
    // 停用之后存下来的内容留着：早先那句「启用」重演时还要它。
    assert.deepEqual(Object.keys(kept), [ID, OTHER]);
    await shop.disable(ID);
    assert.deepEqual([writes.length, synced, said.length], [4, 4, 4], '已经没有了的不再写、不再填');
    await shop.disable(OTHER);
    assert.deepEqual([stored, synced], [{}, 5]);
    // 不合格的分支写不进变量树。
    await assert.rejects(shop.enable({ ...pkg(), nodes: [] }, { id: ID, version: 1 }), /不能启用/);
    assert.equal(writes.length, 5);
    // 内容存不进这段会话：变量树不动，指令也不填。
    const refused = createWorkshop({
        link: { write: async () => { throw new Error('不该走到这里'); } },
        contract, current: () => ({}), sync: async () => { synced = 99; },
        chat: { keep: async () => { throw new Error('没有打开的会话，存不下这一支分支。'); }, say: line => said.push(line) },
    });
    await assert.rejects(refused.enable(pkg(), { id: ID, version: 1 }), /存不下这一支分支/);
    assert.deepEqual([writes.length, synced, said.length], [5, 5, 5]);
    // 指令填不进输入框（酒馆正在生成）：变量已经写进去了，带着缘由提醒一句。
    const mute = createWorkshop({
        link, contract, current: () => stored, sync: async () => {},
        chat: { keep: async () => {}, say: () => { throw new Error('酒馆输入框现在不可编辑。'); } },
    });
    const quiet = await mute.enable(pkg(), { id: ID, version: 1 });
    assert.deepEqual([quiet.said, quiet.warnings], [false, [
        `指令「【科研台·工坊】启用 ${ID}」没能填进输入框（酒馆输入框现在不可编辑。）：把它自己填进输入框、随下一句发出；不然重新生成最新一楼之后，这一步要再做一次。`,
    ]]);
    assert.equal(Object.keys(stored).length, 1);
    const quietOff = await mute.disable(ID);
    assert.deepEqual([quietOff.said, quietOff.warnings.length], [false, 1]);
    assert.match(quietOff.warnings[0], /^指令「【科研台·工坊】停用 a1b2c3d4e5f6」没能填进输入框/);
    assert.deepEqual(stored, {});
    // 这一段会话给不出那四样：照旧能启用、停用，只是没有指令。
    const bare = createWorkshop({ link, contract, current: () => stored, sync: async () => {} });
    const plain = await bare.enable(pkg(), { id: ID, version: 1 });
    assert.deepEqual([plain.said, plain.warnings, Object.keys(stored)], [true, [], [ID]]);
    // MVU 那边写不进去：原样抛出，知识书不动。
    const broken = createWorkshop({
        link: { write: async () => { throw new Error('最新一条消息上没有本卡的变量快照。'); } },
        contract, current: () => ({}), sync: async () => { synced = 99; }, chat: { keep: async () => {}, say: line => said.push(line) },
    });
    await assert.rejects(broken.enable(pkg(), { id: ID, version: 1 }), /没有本卡的变量快照/);
    assert.equal(said.length, 5);
    assert.equal(synced, 5);
});

test('补写：输入框里还挂着的指令与这一局的快照对不上时，照指令把快照补回来', async () => {
    // 启用之后最新一楼重新生成：新的一份快照从上一楼起算，分支没带过来；输入框里那行指令还在。
    let snapshot = {};
    let synced = 0;
    const input = { value: '' };
    const kept = {};
    const writes = [];
    let readable = true;
    const link = {
        read: () => (readable ? { data: { stat_data: { 科研: { $工坊: snapshot } } } } : null),
        write: async patch => { writes.push(patch); snapshot = patch[0].value; },
    };
    const chat = {
        keep: async (id, state) => { kept[id] = structuredClone(state); },
        stored: () => kept,
        say: line => { input.value += line + '\n'; },
        pending: () => parseWorkshop(input.value),
    };
    const shop = createWorkshop({ link, contract, current: () => snapshot, sync: async () => { synced++; }, chat });
    assert.equal(await shop.catchUp(), false, '输入框里没有工坊的指令');
    await shop.enable(pkg(), { id: ID, version: 1 });
    assert.equal(await shop.catchUp(), false, '快照里有它：不必补');
    assert.deepEqual(writes.length, 1);
    snapshot = {};
    assert.deepEqual([await shop.catchUp(), Object.keys(snapshot), synced], [true, [ID], 2]);
    assert.equal(await shop.catchUp(), false);
    // 内容存的是新的版本：补上去的也是新的。
    kept[ID] = branchState(ID, 2, checkBranch(pkg({ node: { cost: 900 } }), contract));
    assert.deepEqual([await shop.catchUp(), snapshot[ID].版本, snapshot[ID].节点[0][5]], [true, 2, 900]);
    // 指令随一句话发出去了（输入框清空）：快照里没有也不补。
    input.value = '';
    snapshot = {};
    assert.equal(await shop.catchUp(), false);
    // 停用：指令还挂着、快照里又有了，照指令拿掉。
    input.value = `就这么办。\n【科研台·工坊】停用 ${ID}\n`;
    snapshot = { [ID]: kept[ID] };
    assert.deepEqual([await shop.catchUp(), snapshot], [true, {}]);
    // 启用的指令还挂着，内容却没存下来：补不了，不写。
    input.value = `【科研台·工坊】启用 ${OTHER}`;
    assert.deepEqual([await shop.catchUp(), snapshot], [false, {}]);
    delete kept[ID];
    input.value = `【科研台·工坊】启用 ${ID}`;
    assert.equal(await shop.catchUp(), false);
    // MVU 没就绪、或者不是这张卡的会话：读不到快照，不补。
    kept[ID] = branchState(ID, 1, checkBranch(pkg(), contract));
    readable = false;
    assert.equal(await shop.catchUp(), false);
    // 启用那一次，加上三回补写。
    assert.equal(writes.length, 4);
});

test('导出：把这一局长出来的新枝打包成一支分支', () => {
    const tree = settle(index, card('初始变量.json'), { directives: openDirective(card('开局样例.json')) }).state;
    const record = (类型, 小类, 名称, 父节点, 时代, effects, extra = {}) => ({
        类型, 小类, 名称, 父节点, 缘起: '', 说明: '一句话说明。', 效果: effects, 留于纪年: '', 时代, 种子: false, 阶段: '长成', 花费: 0, ...extra,
    });
    Object.assign(tree.科研.$新枝, {
        枝3: record('科技', '', '八百里驿', '枝2', 'settled', { 生产力: 5 }, { 花费: 600, 缘起: '两座城为了送信争执', 留于纪年: '定居历三年', 说明: '隔八十里一驿，信走得不比马慢。' }),
        // 局里的新枝可以跨类挂：这颗思想挂在上面那颗科技的新枝下面。
        枝4: record('思想', '制度', '火塘议事', '枝3', 'settled', { 稳定: 3 }, { 说明: '大事在火塘边议定。' }),
        // 同类的才指着：另一颗科技挂在头一颗下面。
        枝9: record('科技', '', '夜驿', '枝3', 'settled', { 生产力: 5 }, { 说明: '夜里也递信。' }),
        枝5: record('部件', '', '冬绒耳', 'bio_ear_3', 'settled', { 感知: 1 }, { 缘起: '第一个长冬', 说明: '耳廓里长出一层绒。' }),
        枝6: record('科技', '', '星槎', '枝1', 'interstellar', { 研究: 5 }, { 说明: '木壳的小船。', 留于纪年: '星历一年', 阶段: '在研' }),
        枝7: record('思想', '学派', '归一学', '枝6', 'ascension', { 凝聚力: 5 }, { 说明: '万法归一。' }),
        枝8: record('思想', '节庆', '废土学堂', '枝3', 'lost_settlements', { 食物: 5 }, { 说明: '废墟里重新开学。' }),
    });
    const meta = { name: '河阳的独门东西', summary: '一局里长出来的几样。', author: '某作者', description: '第一段。' };
    const out = packageOf(tree, ['枝3', '枝4', '枝5', '枝6', '枝7', '枝8', '枝9', '枝99'], meta, index, contract);
    assert.deepEqual(out.problems, []);
    assert.equal(out.kind, 'mixed');
    assert.deepEqual(out.skipped, ['「归一学」所在的时代挂不上工坊的分支。', '「废土学堂」在失落的聚落没有合适的泳道。']);
    assert.deepEqual(out.pkg, {
        format: 'jinhua-branch', schema: 1,
        meta: { ...meta, contract: contract.build },
        lore: [],
        nodes: [
            // 科技：挂在另一颗收下的新枝下面时指它；花费照这一局排定的。
            { id: 'g3', name: '八百里驿', type: 'tech', subtype: '', era: 'settled', lane: 'TECH', cost: 600, requires: [], effects: { 生产力: 5 },
                summary: '隔八十里一驿，信走得不比马慢。', entry: '缘起：两座城为了送信争执\n留于定居历三年。', unlock: [] },
            // 思想：局里挂在科技的新枝下面，分支里的前置要同类，所以没有前置；没排过花费的按市政基准产出的一倍半。
            { id: 'g4', name: '火塘议事', type: 'thought', subtype: '制度', era: 'settled', lane: 'CIVIC', cost: 525, requires: [], effects: { 稳定: 3 },
                summary: '大事在火塘边议定。', entry: '', unlock: [] },
            // 部件：定种之后长在种族泳道上，前置是树上那一件部件；价钱按部件的惯例。
            { id: 'g5', name: '冬绒耳', type: 'part', subtype: '', era: 'settled', lane: 'SPECIES', cost: 30, requires: [['bio_ear_3']], effects: { 感知: 1 },
                summary: '耳廓里长出一层绒。', entry: '缘起：第一个长冬', unlock: [] },
            // 星海的科技归工程学；它的父节点是一颗种在开局里的种子，指不着，就没有前置。
            { id: 'g6', name: '星槎', type: 'tech', subtype: '', era: 'interstellar', lane: 'E', cost: 1200, requires: [], effects: { 研究: 5 },
                summary: '木壳的小船。', entry: '留于星历一年。', unlock: [] },
            // 同类的新枝：前置指着它。
            { id: 'g9', name: '夜驿', type: 'tech', subtype: '', era: 'settled', lane: 'TECH', cost: 600, requires: [['g3']], effects: { 生产力: 5 },
                summary: '夜里也递信。', entry: '', unlock: [] },
        ],
    });
    assert.deepEqual(checkBranch(out.pkg, contract).problems, []);
    // 导出的这一支原样就能启用。
    assert.deepEqual(Object.keys(admit(out.pkg, { id: ID, contract, current: {} }).list), [ID]);
    // 一颗都不挑：没有节点的毛病会报出来。
    const empty = packageOf(tree, [], { name: '空的', summary: 'x', author: 'y' }, index, contract);
    assert.deepEqual([empty.kind, empty.skipped, empty.problems], ['', [], ['分支：至少要有一个节点。']]);
});
