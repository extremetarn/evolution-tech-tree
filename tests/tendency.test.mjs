// 文明倾向与形态的单元测试：node --test tests/*.test.mjs
//
// 倾向由已掌握重算，不做累加；到了星海判一次形态，判过之后类型不再改。
// 目录用插件自带的 data/catalog.json，变量树用卡的那一份空白种子。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ascensionOpen, indexCatalog, settle, tendencyGateOf } from '../engine.mjs';
import { identityText } from '../resident.mjs';

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
const index = indexCatalog(catalog);
const seed = () => JSON.parse(readFileSync(new URL('../../02-开场白与向导/初始变量.json', import.meta.url), 'utf8'));

// 一份直接放在某个时代的变量树：已掌握什么、出身什么，都由调用处给。
function world({ era = 'interstellar', mastered = [], origin, focus, social, form } = {}) {
    const st = seed();
    st.文明.时代 = '';
    st.科研.$时代 = era;
    st.科研.$已掌握 = [...mastered];
    if (origin) st.种族.起源环境 = origin;
    if (focus) st.文明.起始侧重 = focus;
    if (social) st.文明.社会形态 = social;
    if (form) st.文明.形态 = { ...form };
    return st;
}
const run = st => settle(index, st).state;

// 六条路线各一组拿得出手的已掌握节点。
const ROUTES = {
    蜂群: ['seam_language', 'civic_code_of_laws', 'civic_recorded_history', 'punk_brain_network', 'tend_collective', 'bio_mind_3'],
    荒野: ['seam_language', 'civic_code_of_laws', 'civic_recorded_history', 'tend_collective', 'tend_symbiosis', 'civic_mysticism', 'civic_natural_history'],
    游牧: ['tech_sailing', 'opp_starfall', 'civic_exploration', 'civic_space_race', 'hyper_drive_1'],
    企业: ['tech_currency', 'tech_banking', 'civic_mercantilism', 'tend_charter'],
    机械: ['tech_industrialization', 'tech_robotics', 'punk_cyberware', 'tend_mechanism'],
    定居: [],
};

test('倾向：五条轴由已掌握重算，起源环境与起始侧重也在里头', () => {
    const st = run(world({ mastered: ['civic_code_of_laws', 'civic_mysticism'], origin: '海岛群礁', focus: '重商' }));
    assert.deepEqual(st.文明.倾向, { 集体: 12, 迁徙: 6, 造物: -12, 商贸: 14, 尚武: 0 });
});

test('倾向：重算幂等——同一份已掌握结算两次，数字不变', () => {
    const first = run(world({ mastered: ROUTES.蜂群 }));
    const twice = settle(index, structuredClone(first)).state;
    assert.deepEqual(twice.文明.倾向, first.文明.倾向);
    assert.deepEqual(twice.文明.形态, first.文明.形态);
});

test('倾向：钳在正负一百之间', () => {
    const st = run(world({ mastered: Object.values(ROUTES).flat() }));
    for (const value of Object.values(st.文明.倾向)) assert.ok(Math.abs(value) <= 100, String(value));
});

test('形态：六条路线各判一型', () => {
    for (const [name, mastered] of Object.entries(ROUTES)) {
        const st = run(world({ mastered }));
        assert.equal(st.文明.形态.类型, name, name);
        assert.equal(st.文明.形态.定于, '星际');
    }
});

test('形态：主轴与证据都要成立，才判得出那一型', () => {
    // 集体够高、也有心语，但没有群体意识、脑际网络里的任何一件：够不上蜂群。
    const st = run(world({ mastered: ['seam_language', 'civic_code_of_laws', 'civic_recorded_history', 'civic_nationalism', 'civic_mass_media', 'civic_totalitarianism'] }));
    assert.ok(st.文明.倾向.集体 >= 60);
    assert.equal(st.文明.形态.类型, '定居');
});

test('形态：造物往哪一头，把蜂群与荒野分开', () => {
    const bulk = ['seam_language', 'civic_code_of_laws', 'civic_recorded_history', 'tend_collective'];
    const hive = run(world({ mastered: [...bulk, 'punk_brain_network'] }));
    const wild = run(world({ mastered: [...bulk, 'tend_symbiosis', 'civic_mysticism'] }));
    assert.equal(hive.文明.形态.类型, '蜂群');
    assert.equal(wild.文明.形态.类型, '荒野');
});

test('形态：判定一次定死，之后改了已掌握也不改', () => {
    const judged = run(world({ mastered: ROUTES.蜂群 }));
    assert.equal(judged.文明.形态.类型, '蜂群');
    judged.科研.$已掌握 = [...ROUTES.企业];
    const after = run(judged);
    assert.equal(after.文明.倾向.商贸, 60, '倾向照常重算');
    assert.equal(after.文明.形态.类型, '蜂群', '类型不动');
    assert.equal(after.文明.形态.定于, '星际');
});

test('形态：没进星海之前不判，还是一片空白', () => {
    const st = run(world({ era: 'information', mastered: ROUTES.蜂群 }));
    assert.ok(st.文明.倾向.集体 >= 60);
    assert.deepEqual(st.文明.形态, { 类型: '', 底色: '', 定于: '' });
});

test('底色：尚武够高是军国，够低是平和', () => {
    const hawk = run(world({ mastered: ['civic_military_tradition', 'civic_mercenaries', 'civic_cold_war', 'punk_armored_train'] }));
    const dove = run(world({ mastered: ['civic_drama_poetry', 'civic_games_recreation', 'civic_diplomatic_service', 'civic_the_enlightenment', 'civic_opera_ballet', 'civic_environmentalism', 'civic_cultural_hegemony', 'civic_smart_power_doctrine'] }));
    assert.equal(hawk.文明.倾向.尚武, 44);
    assert.equal(hawk.文明.形态.底色, '军国');
    assert.ok(dove.文明.倾向.尚武 <= -40);
    assert.equal(dove.文明.形态.底色, '平和');
});

test('形态：独占的那几族，别型看不见', () => {
    const settled = run(world({ mastered: [] }));
    const hive = run(world({ mastered: ROUTES.蜂群 }));
    const wild = run(world({ mastered: ROUTES.荒野 }));
    const ready = state => state.科研.可立项.map(item => item.ID);
    assert.ok(!ready(settled).includes('hive_node'));
    assert.ok(ready(hive).includes('hive_node'));
    assert.ok(!ready(hive).includes('wilderness_node'));
    assert.ok(ready(wild).includes('wilderness_node'));
});

test('星海天罚：尚武 59 点不出来，60 可以', () => {
    assert.deepEqual(tendencyGateOf(index, 'ap_become_the_crisis'), { 尚武: 60 });
    const before = world({ mastered: [] });
    before.文明.倾向 = { 尚武: 59 };
    const enough = world({ mastered: [] });
    enough.文明.倾向 = { 尚武: 60 };
    assert.equal(ascensionOpen(index, before, 'ap_become_the_crisis'), false);
    assert.equal(ascensionOpen(index, enough, 'ap_become_the_crisis'), true);
    // 没有门槛的路线不受影响。
    assert.equal(ascensionOpen(index, before, 'ASC-GEN'), true);
});

test('常驻：气质一行跟着倾向走，判过形态之后改写形态本身', () => {
    const before = run(world({ era: 'information', mastered: ROUTES.蜂群 }));
    const text = identityText(before, index);
    assert.match(text, /气质：偏集体 \d+/);
    assert.match(text, /进星海会是蜂群/);
    const after = run(world({ mastered: ROUTES.蜂群 }));
    assert.match(identityText(after, index), /形态：蜂群（星际时定的，此后不改）/);
});

test('变量树：空白种子里就有 倾向 与 形态 两支', () => {
    const blank = seed();
    assert.deepEqual(blank.文明.倾向, { 集体: 0, 迁徙: 0, 造物: 0, 商贸: 0, 尚武: 0 });
    assert.deepEqual(blank.文明.形态, { 类型: '', 底色: '', 定于: '' });
});
