import test from 'node:test';
import assert from 'node:assert/strict';
import { indexCatalog } from '../engine.mjs';
import { atlasIndex } from '../atlas.mjs';
import { mapBoard, glyph } from '../horizon.mjs';
import catalog from '../data/catalog.json' with { type: 'json' };

test('全时代预览覆盖本体、继承、废土、飞升，无孤立编号或重叠坐标', () => {
    const index = indexCatalog(catalog);
    const before = JSON.stringify(index.nodes);
    const atlas = atlasIndex(index);
    const seen = new Set();
    assert.equal(index.eras.size, 28);
    for (const id of index.eras.keys()) {
        const board = mapBoard(atlas.board(id));
        assert.ok(board.nodes.length, id);
        const points = new Set();
        for (const n of board.nodes) {
            seen.add(n.id);
            assert.match(glyph(n), /^data:image/);
            const key = n.x + ',' + n.y;
            assert.ok(!points.has(key), id + ' ' + n.id);
            points.add(key);
        }
    }
    assert.deepEqual(seen, new Set(atlas.all.keys()));
    assert.equal(JSON.stringify(index.nodes), before);
    assert.equal(seen.size, 1050);
    assert.ok(atlas.after.get('bio_notochord').some(r => r.node.id === 'bio_tetrapod'));
    assert.equal(atlas.after.get('ASC-GEN').length, 3);
    for (const n of atlas.all.values()) for (const group of n.requires) for (const parent of group) {
        assert.notEqual(parent, n.id);
        assert.ok(atlas.after.get(parent).some(r => r.node.id === n.id && r.optional === (group.length>1)));
    }
});
