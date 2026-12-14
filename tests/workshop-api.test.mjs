// 工坊主模块的单元测试：node --test tests/*.test.mjs
//
// 设置、与站点往来、分支的开关（记进这一局的模块，开了局的另写进变量树）、把这一局的新枝打包成一支分支。
// 不碰酒馆：MVU、网络与会话的元数据都是这里现搭的假货。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { branchState, checkBranch, contractOf } from '../branch.mjs';
import { indexCatalog, normalize, openDirective, settle } from '../engine.mjs';
import {
    DEFAULT_SERVER, Refused, admit, cleanServer, createWorkshop, createWorkshopApi, enabledOf, keepLocal, linkLocal, newAuthorKey, newBranchId, packageOf, readLocal,
    readPackage, readRecent, readWorkshop, remember, retract, validAuthorKey, writeLocal, writeRecent, writeWorkshop,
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

    // 管理：总览、读一支分支的内容、隐藏与删除。管理密钥只在请求头里，不带作者密钥，也不进正文。
    const ADMIN = 'f'.repeat(64);
    replies.push(json(200, { branches: [{ id: ID }], reports: [] }));
    assert.deepEqual(await api.adminOverview(ADMIN), { branches: [{ id: ID }], reports: [] });
    assert.deepEqual([calls[6].url, calls[6].init.method, calls[6].init.headers['X-Admin-Key'], calls[6].init.headers['X-Author-Key'], calls[6].init.body],
        ['https://shop.example/api/admin', 'GET', ADMIN, undefined, undefined]);
    replies.push(json(200, { branch: { id: ID, hidden: true }, pkg: { nodes: [1] } }));
    assert.deepEqual(await api.adminBranch(ADMIN, ID), { branch: { id: ID, hidden: true }, pkg: { nodes: [1] } });
    assert.deepEqual([calls[7].url, calls[7].init.method, calls[7].init.headers['X-Admin-Key'], calls[7].init.headers['X-Author-Key']],
        [`https://shop.example/api/admin/branches/${ID}`, 'GET', ADMIN, undefined]);
    replies.push(json(200, { ok: true }));
    assert.deepEqual(await api.adminAct(ADMIN, { action: 'hide', id: ID, hidden: true }), { ok: true });
    assert.deepEqual([calls[8].url, calls[8].init.method, JSON.parse(calls[8].init.body), calls[8].init.headers['X-Admin-Key'], calls[8].init.headers['X-Author-Key']],
        ['https://shop.example/api/admin', 'POST', { action: 'hide', id: ID, hidden: true }, ADMIN, undefined]);
    assert.ok(calls.every(call => !String(call.init?.body ?? '').includes(ADMIN) && !String(call.url).includes(ADMIN)), '管理密钥只走请求头');
    // 管理那边密钥不对：一样翻成一句话。
    replies.push(json(403, { error: '管理密钥不对。' }));
    await assert.rejects(api.adminOverview('wrong'), error => error instanceof Refused && error.message === '管理密钥不对。');

    // 组件与设计：与分支同一套路由，各是一套。列表可按设计器与部位（类别）筛，空着的筛选不进地址。
    const works = calls.length;
    replies.push(json(200, { items: [], total: 0 }));
    await api.listWorks('component', { q: '灯', designer: 'building', category: 'deco', sort: 'hot', page: 2 });
    assert.equal(calls[works].url, 'https://shop.example/api/components?q=%E7%81%AF&designer=building&category=deco&sort=hot&page=2');
    replies.push(json(200, { items: [], total: 0 }));
    await api.listWorks('design');
    assert.equal(calls[works + 1].url, 'https://shop.example/api/designs?sort=new&page=1');
    // 详情：带 count=0 是不算下载的读法（编辑器读回现有的封面用）。
    replies.push(json(200, { work: { id: ID } }));
    await api.work('design', ID, { count: false });
    assert.equal(calls[works + 2].url, `https://shop.example/api/designs/${ID}?count=0`);
    replies.push(json(200, { work: { id: ID } }));
    await api.work('component', ID);
    assert.equal(calls[works + 3].url, `https://shop.example/api/components/${ID}`);
    // 上传：设计与组件各走各的一套；封面放在正文里，密钥照旧只走请求头。id 写着时是传新版本。
    const cover = { cover: 'data:image/png;base64,AAAA', thumb: 'data:image/png;base64,BBBB' };
    replies.push(json(201, { id: ID, version: 1 }));
    assert.deepEqual(await api.uploadWork('design', { format: 'jinhua-design' }, KEY, { cover }), { id: ID, version: 1 });
    assert.deepEqual([calls[works + 4].url, calls[works + 4].init.method, JSON.parse(calls[works + 4].init.body), calls[works + 4].init.headers['X-Author-Key']],
        ['https://shop.example/api/designs', 'POST', { pkg: { format: 'jinhua-design' }, cover }, KEY]);
    replies.push(json(201, { id: ID, version: 2 }));
    await api.uploadWork('component', { format: 'jinhua-component' }, KEY, { id: ID });
    assert.deepEqual([calls[works + 5].url, JSON.parse(calls[works + 5].init.body)], ['https://shop.example/api/components', { pkg: { format: 'jinhua-component' }, id: ID }]);
    // 不带封面、不带编号：那两栏不进正文。
    assert.equal('cover' in JSON.parse(calls[works + 5].init.body), false);
    // 管理页读一样东西的内容：三样都走这一个接口，管理密钥只在请求头里。
    replies.push(json(200, { item: { id: ID }, pkg: {} }));
    await api.adminItem(ADMIN, 'component', ID);
    assert.deepEqual([calls[works + 6].url, calls[works + 6].init.method, calls[works + 6].init.headers['X-Admin-Key'], calls[works + 6].init.headers['X-Author-Key'], calls[works + 6].init.body],
        [`https://shop.example/api/admin/items/component/${ID}`, 'GET', ADMIN, undefined, undefined]);
    replies.push(json(200, { item: { id: ID }, pkg: {} }));
    await api.adminItem(ADMIN, 'design', ID);
    assert.equal(calls[works + 7].url, `https://shop.example/api/admin/items/design/${ID}`);
    // 封面：给已经传上去的那一件换一张、去掉。三样走同一套，正文是两张 data URL；分支的路径是不规则的那个复数。
    replies.push(json(200, { ok: true, cover: { v: 2 } }));
    assert.deepEqual(await api.setCover('design', ID, cover, KEY), { ok: true, cover: { v: 2 } });
    assert.deepEqual([calls[works + 8].url, calls[works + 8].init.method, JSON.parse(calls[works + 8].init.body), calls[works + 8].init.headers['X-Author-Key'], calls[works + 8].init.headers['Content-Type']],
        [`https://shop.example/api/designs/${ID}/cover`, 'POST', cover, KEY, 'application/json']);
    replies.push(json(200, { ok: true, cover: null }));
    await api.dropCover('branch', ID, KEY);
    assert.deepEqual([calls[works + 9].url, calls[works + 9].init.method, calls[works + 9].init.body, calls[works + 9].init.headers['Content-Type'], calls[works + 9].init.headers['X-Author-Key']],
        [`https://shop.example/api/branches/${ID}/cover`, 'DELETE', undefined, undefined, KEY]);
    // 三样的报错与分支同一套：站点拒收的带着逐条毛病。
    replies.push(json(400, { error: '这件设计有 1 处不合格。', problems: ['整体说明：还没有写。'] }));
    await assert.rejects(api.uploadWork('design', {}, KEY), error => error instanceof Refused && error.message === '这件设计有 1 处不合格。' && error.problems.join() === '整体说明：还没有写。');
    assert.ok(calls.every(call => !String(call.init?.body ?? '').includes(KEY) && !String(call.init?.body ?? '').includes(ADMIN) && !String(call.url).includes(ADMIN)), '两把密钥都不进正文与地址');
    // 密钥里带了中文：请求头发不出去，直接说清楚，不当成连不上，也不发请求。
    const sent = calls.length;
    await assert.rejects(api.adminOverview('一把中文的密钥'), /密钥里只能有英文字母、数字与符号，不能带中文。/);
    await assert.rejects(api.upload({ nodes: [1] }, '作者密钥'), /密钥里只能有英文字母/);
    await assert.rejects(api.uploadWork('design', {}, '作者密钥'), /密钥里只能有英文字母/);
    assert.equal(calls.length, sent);
});

test('本机的分支：存在插件的设置里，内容变了版本加一，传过工坊的记着那边的编号', () => {
    assert.deepEqual(readLocal(undefined), []);
    assert.deepEqual(readLocal({ jinhuaTechTree: { local: '不是名单' } }), []);
    // 读：编号不对的、没有节点的、重复的都不算；版本与时刻不对的回到起初；工坊那边的编号记得不全的不记。
    const settings = { jinhuaTechTree: { enabled: true, local: [
        { id: 'ABC', pkg: pkg() }, { id: ID, version: 0, saved: '不是时候', pkg: pkg(), remote: { id: '坏的', server: 'https://shop.example' }, extra: 1 },
        { id: ID, pkg: pkg({ node: { name: '重复的' } }) }, '不是一支', { id: OTHER, pkg: { nodes: '不是数组' } },
    ] } };
    assert.deepEqual(readLocal(settings), [{ id: ID, pkg: pkg(), version: 1, saved: 0, remote: null }]);
    assert.deepEqual(readLocal({ jinhuaTechTree: { local: [{ id: OTHER, version: 2, saved: 5, pkg: pkg(), remote: { id: ID, server: 'https://shop.example', extra: 1 } }] } }),
        [{ id: OTHER, version: 2, saved: 5, pkg: pkg(), remote: { id: ID, server: 'https://shop.example' } }]);
    // 存一支：新来的排最前，版本从一起；内容没变只改时刻；变了版本加一；工坊那边的编号留着。
    const first = keepLocal([], ID, pkg(), 1000);
    assert.deepEqual(first, [{ id: ID, version: 1, saved: 1000, pkg: pkg(), remote: null }]);
    const same = keepLocal(first, ID, structuredClone(pkg()), 2000);
    assert.deepEqual([same[0].version, same[0].saved], [1, 2000]);
    const linked = linkLocal(same, ID, { id: OTHER, server: 'https://shop.example', extra: 1 });
    assert.deepEqual(linked[0].remote, { id: OTHER, server: 'https://shop.example' });
    assert.deepEqual(linkLocal(linked, OTHER, { id: ID, server: 'x' })[0].remote, { id: OTHER, server: 'https://shop.example' });
    const changed = keepLocal(linked, ID, pkg({ node: { cost: 900 } }), 3000);
    assert.deepEqual([changed[0].version, changed[0].saved, changed[0].pkg.nodes[0].cost, changed[0].remote.id], [2, 3000, 900, OTHER]);
    // 存的是一份拷贝：往后再改手里的那一份，清单里的不跟着变。
    const mutable = structuredClone(pkg());
    const kept = keepLocal([], OTHER, mutable);
    mutable.nodes[0].name = '改了';
    assert.equal(kept[0].pkg.nodes[0].name, '试用窑');
    // 再存回清单里已有的那一支：挪到最前面。
    const two = keepLocal(kept, ID, pkg({ meta: { name: '另一支' }, node: { name: '另一座窑' } }));
    assert.deepEqual(keepLocal(two, OTHER, pkg()).map(item => item.id), [OTHER, ID]);
    // 写回设置只留那几样，别的设置不动。
    const out = { jinhuaTechTree: { enabled: true } };
    writeLocal(out, changed);
    assert.deepEqual(out, { jinhuaTechTree: { enabled: true, local: changed } });
    // 至多 30 支：已经在清单里的那一支再存不受这个限制。
    let list = [];
    for (let at = 0; at < 30; at++) list = keepLocal(list, at.toString(16).padStart(12, '0'), pkg({ meta: { name: '分支' + at }, node: { name: '窑' + at } }));
    assert.equal(list.length, 30);
    assert.throws(() => keepLocal(list, 'ffffffffffff', pkg()), /本机至多存 30 支分支：删掉几支不用的再存。/);
    assert.equal(keepLocal(list, list[3].id, pkg({ node: { cost: 901 } })).length, 30);
    // 合计至多 150 万字。
    const fat = at => pkg({ meta: { name: '大分支' + at, description: '字'.repeat(61000) } });
    let heavy = [];
    for (let at = 0; at < 24; at++) heavy = keepLocal(heavy, at.toString(16).padStart(12, '0'), fat(at));
    assert.throws(() => keepLocal(heavy, 'ffffffffffff', fat(99)), /本机的分支存满了（合计至多 150 万字）：删掉几支不用的再存。/);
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
    assert.deepEqual(swapped.warnings, ['已经装着这一支，换成了第 4 版。']);
    assert.equal(swapped.list[ID].节点[0][5], 900);
    assert.equal(swapped.list[OTHER].名, '另一支');
    // 对着另一版树做的：提醒一句。
    assert.deepEqual(admit(pkg({ meta: { contract: '000000000000' } }), { id: OTHER, contract, current: {} }).warnings, ['这支分支是对着另一版树（000000000000）做的，个别前置或词条可能对不上。']);
    // 新版允许超过 12 支。
    let current = {};
    for (let at = 0; at < 12; at++) {
        const id = at.toString(16).padStart(12, '0');
        current = admit(pkg({ meta: { name: '分支' + at }, node: { name: '窑' + at } }), { id, contract, current }).list;
    }
    assert.equal(Object.keys(current).length, 12);
    assert.equal(Object.keys(admit(pkg(), { id: 'cccccccccccc', contract, current }).list).length, 13);
    // 取走一支之后就读得进来；清单从快照里读出来也是规范过的那一份。
    assert.equal(Object.keys(admit(pkg(), { id: 'cccccccccccc', contract, current: retract(current, '000000000000') }).list).length, 12);
    assert.deepEqual(enabledOf({ 科研: { $工坊: current } }), current);
    assert.deepEqual(enabledOf(null), {});
    assert.deepEqual(enabledOf({ 科研: {} }), {});
    assert.deepEqual(retract({ a: 1, b: 2 }, 'a'), { b: 2 });
    assert.deepEqual(retract({ a: 1 }, '没有的'), { a: 1 });
});

// 一局的样子。还没开局时快照是空白的种子，科研.$时代 写着时代的才是开了局；link.read 读不到时是 null。
// 模块（kept）在真的酒馆里是会话的元数据；take 为假时写快照不生效（卡内脚本没受理）。
function game({ era = '', snapshot = null, readable = true, take = true } = {}) {
    const state = { era, snapshot, readable, synced: 0, take };
    const kept = {};
    const writes = [];
    const link = {
        read: () => (state.readable ? { data: { stat_data: { 科研: { $时代: state.era, $工坊: state.snapshot ?? {} }, 文明: { 时代: '' } } } } : null),
        write: async patch => { writes.push(patch); if (state.take) state.snapshot = structuredClone(patch[0].value); },
    };
    const chat = {
        keep: async (id, value) => { kept[id] = structuredClone(value); },
        stored: () => kept,
        drop: async id => { delete kept[id]; },
    };
    const shop = createWorkshop({ link, contract, current: () => state.snapshot ?? {}, sync: async () => { state.synced++; }, chat });
    return { state, kept, writes, link, shop };
}

test('开关，还没开局：启用与停用只动这一局的模块，不写快照', async () => {
    const other = pkg({ meta: { name: '另一支' }, node: { name: '另一座窑' } });
    const early = game();
    const first = await early.shop.enable(pkg(), { id: ID, version: 2 });
    assert.deepEqual([first.warnings, Object.keys(first.list), first.list[ID].版本, Object.keys(early.kept)], [[], [ID], 2, [ID]]);
    // 核对对着这一局已经装着的：重名的现在就拦下。
    await assert.rejects(early.shop.enable(pkg({ meta: { name: '撞名的' } }), { id: OTHER, version: 1 }), /重名/);
    assert.deepEqual(Object.keys(early.kept), [ID]);
    await early.shop.enable(other, { id: OTHER, version: 1 });
    // 同一支换成工坊上的新版本；同一个版本再启用一次只当确认。
    const newer = await early.shop.enable(pkg({ node: { cost: 900 } }), { id: ID, version: 3 });
    assert.deepEqual([newer.warnings, early.kept[ID].版本, early.kept[ID].节点[0][5]], [['已经装着这一支，换成了第 3 版。'], 3, 900]);
    assert.deepEqual((await early.shop.enable(pkg({ node: { cost: 900 } }), { id: ID, version: 3 })).warnings, ['这一局里已经装着这一支。']);
    // 停用：从模块里去掉，别的不动；已经没有了的再停一次也无妨。
    const off = await early.shop.disable(ID);
    assert.deepEqual([off, Object.keys(early.kept)], [{ [OTHER]: early.kept[OTHER] }, [OTHER]]);
    assert.deepEqual(await early.shop.disable(ID), off);
    // 自始至终没写快照、没动知识书；兜底的那一道在没开局的会话里什么都不做。
    assert.deepEqual([early.writes.length, early.state.synced, await early.shop.merge()], [0, 0, false]);
    // 不合格的分支启用不了。
    await assert.rejects(early.shop.enable({ ...pkg(), nodes: [] }, { id: ID, version: 1 }), /不能启用/);
    assert.equal(ID in early.kept, false);
    // 模块存不进这段会话（没有打开的会话）：启用不了，缘由原样抛出，快照与知识书都不碰。
    const nowhere = createWorkshop({
        link: { read: () => null, write: async () => assert.fail('不该写快照') },
        contract, current: () => ({}), sync: async () => assert.fail('不该动知识书'),
        chat: { keep: async () => { throw new Error('没有打开的会话，存不下这一支分支。'); } },
    });
    await assert.rejects(nowhere.enable(pkg(), { id: ID, version: 1 }), /存不下这一支分支/);
    assert.equal(await nowhere.merge(), false);
});

test('开关，开了局：启用先记进模块，再把并进主干的那一份经 MVU 写进 科研.$工坊；只能再开，取不下、不换版本', async () => {
    const other = pkg({ meta: { name: '另一支' }, node: { name: '另一座窑' } });
    const live = game({ era: 'settled' });
    const done = await live.shop.enable(pkg(), { id: ID, version: 2 });
    // 内容先记进模块，再写变量树，再把知识书对齐。add 是 insert 的意思：键还没有的旧局里也写得进。
    assert.deepEqual([done.warnings, Object.keys(live.kept), live.writes, Object.keys(live.state.snapshot), live.state.synced],
        [[], [ID], [[{ op: 'add', path: '/科研/$工坊', value: { [ID]: live.kept[ID] } }]], [ID], 1]);
    await live.shop.enable(other, { id: OTHER, version: 1 });
    assert.deepEqual([Object.keys(live.state.snapshot), live.writes.at(-1)[0].value, live.state.synced], [[ID, OTHER], live.kept, 2]);
    // 只能再开：取不下，也不换版本。模块、快照、知识书都不动。
    const before = [structuredClone(live.kept), live.writes.length, live.state.synced];
    await assert.rejects(live.shop.disable(ID), error => error instanceof Refused && error.message === '开了局只能再开，分支取不下：要换装哪几支，新开一局。');
    await assert.rejects(live.shop.enable(pkg({ node: { cost: 900 } }), { id: ID, version: 3 }),
        error => error.message === '这一局里已经开着「试用分支」的第 2 版。开了局只能再开，不换版本：要用第 3 版，新开一局。');
    assert.deepEqual([live.kept, live.writes.length, live.state.synced], before);
    // 同一个版本再启用一次：只当确认，不重复写。
    assert.deepEqual([(await live.shop.enable(pkg(), { id: ID, version: 2 })).warnings, live.writes.length], [['这一局里已经装着这一支。'], before[1]]);
    // 早先的版本启用的一局：分支在变量树里、不在模块里。再启用一次把它记进模块，不必写。
    const old = game({ era: 'settled', snapshot: { [ID]: branchState(ID, 1, checkBranch(pkg(), contract)) } });
    assert.deepEqual([(await old.shop.enable(pkg(), { id: ID, version: 1 })).warnings, Object.keys(old.kept), old.writes.length], [['这一局里已经装着这一支。'], [ID], 0]);
    // 读不到快照（MVU 没就绪、或者不是这张卡的会话）：当作还没开局，只记进模块。
    const blind = game({ readable: false });
    await blind.shop.enable(pkg(), { id: ID, version: 1 });
    assert.deepEqual([Object.keys(blind.kept), blind.writes.length], [[ID], 0]);

    // 这一回没写进变量树：不算启用失败——这一支已经在模块里了，带着缘由提醒一句，下一回结算卡内脚本照样并进来。
    const stuck = game({ era: 'settled', take: false });
    const quiet = await stuck.shop.enable(pkg(), { id: ID, version: 1 });
    assert.deepEqual([Object.keys(stuck.kept), quiet.warnings, stuck.state.synced],
        [[ID], ['这一局的变量这一回没有写进去（卡内脚本没有受理）：这一支已经装在这一局里，下一回结算时并进来。'], 1]);
    const told = [];
    const warn = console.warn;
    console.warn = (...args) => told.push(args.join(' '));
    try {
        const broken = game({ era: 'settled' });
        broken.link.write = async () => { throw new Error('MVU 没有就绪'); };
        const late = await broken.shop.enable(pkg(), { id: ID, version: 1 });
        assert.deepEqual([Object.keys(broken.kept), late.warnings, broken.state.synced],
            [[ID], ['这一局的变量这一回没有写进去（MVU 没有就绪）：这一支已经装在这一局里，下一回结算时并进来。'], 0]);
    } finally {
        console.warn = warn;
    }
    assert.deepEqual(told, ['进化科研台 Error: MVU 没有就绪']);
    // 这一段会话给不出模块的几样（没有打开的会话）：开了局照旧能启用，只是记不进模块。
    const bare = game({ era: 'settled' });
    const plain = await createWorkshop({ link: bare.link, contract, current: () => bare.state.snapshot, sync: async () => {} }).enable(pkg(), { id: ID, version: 1 });
    assert.deepEqual([plain.warnings, Object.keys(bare.state.snapshot), bare.writes.length], [[], [ID], 1]);
});

test('兜底：这一局装着、最新一楼的快照里却没有的分支，补着并进去；写不进去的同一份不反复试', async () => {
    const other = pkg({ meta: { name: '另一支' }, node: { name: '另一座窑' } });
    const live = game({ era: 'settled' });
    await live.shop.enable(pkg(), { id: ID, version: 1 });
    await live.shop.enable(other, { id: OTHER, version: 1 });
    assert.equal(await live.shop.merge(), false, '快照里都有了：不必补');
    // 删掉最新一楼：新的最新一楼是早先算下的快照，少了一支。
    live.state.snapshot = retract(live.state.snapshot, OTHER);
    assert.deepEqual([await live.shop.merge(), live.state.snapshot, live.writes.length, live.state.synced], [true, live.kept, 3, 3]);
    assert.equal(await live.shop.merge(), false, '补过了：不重复写');
    assert.equal(live.writes.length, 3);
    // 读不到快照（MVU 没就绪、或者不是这张卡的会话）：不补。
    const blind = game({ era: 'settled', readable: false });
    blind.kept[ID] = branchState(ID, 1, checkBranch(pkg(), contract));
    assert.deepEqual([await blind.shop.merge(), blind.writes.length], [false, 0]);

    // 写不进去（卡内脚本没受理）：兜底的那一道遇上同一份不再试；玩家打开面板时再来一回，写得进去了就补上。
    const stuck = game({ era: 'settled', take: false });
    stuck.kept[ID] = branchState(ID, 1, checkBranch(pkg(), contract));
    assert.equal(await stuck.shop.merge(), false);
    assert.equal(stuck.writes.length, 1);
    assert.equal(await stuck.shop.merge(), false);
    assert.equal(stuck.writes.length, 1);
    // 模块变了（又启用一支）才再试。
    await stuck.shop.enable(other, { id: OTHER, version: 1 });
    assert.equal(await stuck.shop.merge(), false);
    assert.deepEqual([stuck.writes.length, Object.keys(stuck.writes.at(-1)[0].value)], [2, [ID, OTHER]]);
    stuck.state.take = true;
    assert.equal(await stuck.shop.merge(), false);
    assert.deepEqual([await stuck.shop.merge(true), stuck.state.snapshot, stuck.writes.length], [true, stuck.kept, 3]);
    assert.equal(await stuck.shop.merge(), false);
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

test('整合包整批校验和落盘，兼容老卡，重复应用及失败无半包', async () => {
    const entries = Array.from({ length: 25 }, (_, i) => ({
        id: String(i).padStart(12,'0'), version: 1, pkg: pkg({ node: { name: '窑台' + i } }),
    }));
    let state = {}, saves = 0, upgraded = false, failed = false, library = false;
    const service = createWorkshop({ contract, link: {}, current: () => ({}), chat: {
        stored: () => state, supportsPacks: () => upgraded, session: () => 'A',
        keepAll: async list => { if (failed) throw new Error('写入失败'); state = list; saves++; },
    } });
    const options = { session: 'A', saveLibrary: async () => { library = true; return () => { library = false; }; } };
    await assert.rejects(service.enablePack(entries, options), /V1.2/);
    assert.equal(library,false);
    upgraded = true;
    await assert.rejects(service.enablePack(entries, {session:'B'}), /切换/);
    await assert.rejects(service.enablePack([...entries, entries[0]], options), /重复/);
    await assert.rejects(service.enablePack([...entries, { ...entries[0], id:ID }], options), /重名/);
    assert.equal(saves,0);
    failed = true;
    await assert.rejects(service.enablePack(entries, options), /写入失败/);
    assert.equal(library,false);
    failed = false;
    await service.enablePack(entries, options);
    assert.equal(Object.keys(state).length,25);
    await service.enablePack(entries, options);
    assert.equal(saves,1);
});
