import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES, classifyBLMArea, pointInGeometry, areaAt, midpoint, evaluateOSM } from '../js/rules.js';

const rig = (id) => VEHICLES.find((v) => v.id === id);
const square = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });

test('classifyBLMArea handles both state schemas', () => {
  assert.equal(classifyBLMArea({ LUP_OHV_DSGNTN: 'Open' }), 'open');
  assert.equal(classifyBLMArea({ LUP_OHV_DSGNTN: 'Closed' }), 'closed');
  assert.equal(classifyBLMArea({ LUP_OHV_DSGNTN: 'Limited', OHV_LMTN_CD: 'Existing' }), 'existing');
  assert.equal(classifyBLMArea({ LUP_OHV_DSGNTN: 'Limited', OHV_LMTN_CD: 'Designated' }), 'designated');
  assert.equal(classifyBLMArea({ LUP_OHV_DSGNTN: 'Undesignated' }), null);
  assert.equal(classifyBLMArea({ OHV_DSG: 'Limited to Existing' }), 'existing');
  assert.equal(classifyBLMArea({ OHV_DSG: 'Limited to Designated' }), 'designated');
});

test('pointInGeometry respects holes and multipolygons', () => {
  const donut = { type: 'Polygon', coordinates: [square(0, 0, 10, 10).coordinates[0], square(4, 4, 6, 6).coordinates[0]] };
  assert.equal(pointInGeometry([1, 1], donut), true);
  assert.equal(pointInGeometry([5, 5], donut), false);
  const multi = { type: 'MultiPolygon', coordinates: [square(0, 0, 1, 1).coordinates, square(5, 5, 6, 6).coordinates] };
  assert.equal(pointInGeometry([5.5, 5.5], multi), true);
  assert.equal(pointInGeometry([3, 3], multi), false);
});

test('areaAt picks the most restrictive overlapping area', () => {
  const areas = [
    { kind: 'open', geometry: square(0, 0, 10, 10), bbox: [0, 0, 10, 10] },
    { kind: 'closed', geometry: square(2, 2, 4, 4), bbox: [2, 2, 4, 4] },
  ];
  assert.equal(areaAt([1, 1], areas).kind, 'open');
  assert.equal(areaAt([3, 3], areas).kind, 'closed');
  assert.equal(areaAt([20, 20], areas), null);
  assert.deepEqual(midpoint({ type: 'LineString', coordinates: [[0, 0], [1, 1], [2, 2]] }), [1, 1]);
});

test('unofficial tracks get judged by the land they are on', () => {
  const t = { highway: 'track', tracktype: 'grade3' };
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'open' }).status, 'open');
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'existing' }).status, 'likely');
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'fs' }).status, 'no');
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'closed' }).status, 'no');
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'designated' }).status, 'unknown');
  assert.equal(evaluateOSM(t, rig('street4x4'), null).status, 'unknown');
});

test('OSM access tags and roughness', () => {
  assert.equal(evaluateOSM({ access: 'private' }, rig('street4x4'), { kind: 'open' }).status, 'no');
  assert.equal(evaluateOSM({ access: 'no', motor_vehicle: 'yes' }, rig('street4x4'), { kind: 'open' }).status, 'open');
  assert.equal(evaluateOSM({ tracktype: 'grade5' }, rig('car'), { kind: 'existing' }).status, 'rough');
  assert.equal(evaluateOSM({ tracktype: 'grade5' }, rig('street4x4'), { kind: 'existing' }).status, 'likely');
  assert.equal(evaluateOSM({ width: '1.2' }, rig('street4x4'), { kind: 'open' }).status, 'rough');
  assert.equal(evaluateOSM({ width: '1.2' }, rig('atv'), { kind: 'open' }).status, 'open');
});
