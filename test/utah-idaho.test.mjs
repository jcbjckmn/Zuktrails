import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VEHICLES, classifyUtahLand, classifyIdahoLand, inIdahoHuntSeason, evaluateUtahTrail, evaluateUtahRoad,
  evaluateOSM, areaAt,
} from '../js/rules.js';
import { esriToGeoJSON } from '../js/sources.js';

const rig = (id) => VEHICLES.find((v) => v.id === id);

test('Utah land ownership classes', () => {
  assert.equal(classifyUtahLand({ owner: 'Private', agency: 'Private', admin: 'Private' }), 'private');
  assert.equal(classifyUtahLand({ owner: 'Tribal', agency: 'Tribal' }), 'tribal');
  assert.equal(classifyUtahLand({ owner: 'State', agency: 'SITLA', admin: 'SITLA' }), 'trustUT');
  assert.equal(classifyUtahLand({ owner: 'State', agency: 'DNR', admin: 'USP' }), 'park');
  assert.equal(classifyUtahLand({ owner: 'Federal', agency: 'NPS', admin: 'NPS' }), 'park');
  assert.equal(classifyUtahLand({ owner: 'Federal', agency: 'DOD', admin: 'DOD' }), 'closed');
  assert.equal(classifyUtahLand({ owner: 'Federal', agency: 'BLM', admin: 'BLM' }), null);
});

test('Idaho land status classes', () => {
  assert.equal(classifyIdahoLand({ MGMT_AGNCY: 'STATE' }), 'endowID');
  assert.equal(classifyIdahoLand({ MGMT_AGNCY: 'STATEFG' }), 'designated');
  assert.equal(classifyIdahoLand({ MGMT_AGNCY: 'IR' }), 'tribal');
  assert.equal(classifyIdahoLand({ MGMT_AGNCY: 'USFS' }), null);
});

test('unofficial tracks on Utah/Idaho land', () => {
  const t = { highway: 'track' };
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'private' }).status, 'no');
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'tribal' }).status, 'no');
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'trustUT' }).status, 'unknown');
  assert.equal(evaluateOSM(t, rig('street4x4'), { kind: 'endowID' }).status, 'likely');
  // private inholding inside a BLM open area: private wins
  const sq = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const areas = [
    { kind: 'open', geometry: sq(0, 0, 10, 10), bbox: [0, 0, 10, 10] },
    { kind: 'private', geometry: sq(4, 4, 5, 5), bbox: [4, 4, 5, 5] },
  ];
  assert.equal(areaAt([4.5, 4.5], areas).kind, 'private');
});

test('Idaho hunt season window', () => {
  assert.equal(inIdahoHuntSeason(new Date(2026, 7, 29)), false);
  assert.equal(inIdahoHuntSeason(new Date(2026, 7, 30)), true);
  assert.equal(inIdahoHuntSeason(new Date(2026, 11, 1)), true);
  assert.equal(inIdahoHuntSeason(new Date(2026, 11, 2)), false);
});

test('Utah trail systems and county roads', () => {
  const paiute = { SystemName: 'Paiute', CartoCode: '4 - Road-concurrent', MotorizedAllowed: 'Yes' };
  assert.equal(evaluateUtahTrail(paiute, rig('street4x4')).status, 'open');
  assert.equal(evaluateUtahTrail(paiute, rig('car')).status, 'check');
  const single = { CartoCode: '2 - Hiking and Biking Allowed', MotorizedAllowed: 'Yes' };
  assert.equal(evaluateUtahTrail(single, rig('moto')).status, 'open');
  assert.equal(evaluateUtahTrail(single, rig('street4x4')).status, 'check');

  assert.equal(evaluateUtahRoad({ DOT_CLASS: 'D' }, rig('street4x4')).status, 'open');
  assert.equal(evaluateUtahRoad({ DOT_CLASS: 'D', CARTOCODE: '16' }, rig('car')).status, 'rough');
  assert.equal(evaluateUtahRoad({ DOT_CLASS: 'D', CARTOCODE: '16' }, rig('street4x4')).status, 'open');
  assert.equal(evaluateUtahRoad({ ACCESSCODE: 'A' }, rig('street4x4')).status, 'no');
  assert.equal(evaluateUtahRoad({ ACCESSCODE: 'G' }, rig('street4x4')).status, 'check');
  assert.equal(evaluateUtahRoad({ DOT_CLASS: 'D' }, rig('atv')).status, 'check');
});

test('Esri JSON polygons convert with holes', () => {
  // Esri: outer ring clockwise, hole counter-clockwise
  const outer = [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]];
  const hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
  const g = esriToGeoJSON({ rings: [outer, hole] });
  assert.equal(g.type, 'Polygon');
  assert.equal(g.coordinates.length, 2);
  const two = esriToGeoJSON({ rings: [outer, [[20, 20], [20, 30], [30, 30], [30, 20], [20, 20]]] });
  assert.equal(two.type, 'MultiPolygon');
});
