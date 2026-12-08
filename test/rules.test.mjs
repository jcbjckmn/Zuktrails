import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES, parseRanges, checkDates, evaluateFS, evaluateBLM, datesField } from '../js/rules.js';

const rig = (id) => VEHICLES.find((v) => v.id === id);
const day = (m, d) => new Date(2026, m - 1, d);

test('datesField maps MVUM field names', () => {
  assert.equal(datesField('fourwd_gt50inches'), 'fourwd_gt50_datesopen');
  assert.equal(datesField('atv'), 'atv_datesopen');
  assert.equal(datesField('other_ohv_lt50inches'), 'other_ohv_lt50_datesopen');
});

test('parseRanges reads one or many ranges', () => {
  assert.deepEqual(parseRanges('06/15-10/31'), [{ start: 615, end: 1031 }]);
  assert.deepEqual(parseRanges('5/1 - 11/15, 12/01-03/31'), [
    { start: 501, end: 1115 },
    { start: 1201, end: 331 },
  ]);
});

test('checkDates handles seasons, wrap-around and blanks', () => {
  assert.equal(checkDates('', day(1, 5)).openNow, true);
  assert.equal(checkDates('06/15-10/31', day(7, 4)).openNow, true);
  const winter = checkDates('06/15-10/31', day(12, 7));
  assert.equal(winter.openNow, false);
  assert.equal(winter.nextOpen.getFullYear(), 2027);
  assert.equal(checkDates('12/01-03/31', day(1, 10)).openNow, true);
  assert.equal(checkDates('call office', day(1, 10)).openNow, null);
});

test('Samurai on a seasonal 4WD trail', () => {
  const p = { fourwd_gt50inches: 'open', fourwd_gt50_datesopen: '06/15-10/31', atv: 'open', atv_datesopen: '' };
  assert.equal(evaluateFS(p, rig('street4x4'), day(7, 1)).status, 'open');
  const dec = evaluateFS(p, rig('street4x4'), day(12, 7));
  assert.equal(dec.status, 'seasonal');
  assert.equal(dec.nextOpen.getMonth(), 5);
  assert.equal(evaluateFS(p, rig('car'), day(7, 1)).status, 'no');
  assert.equal(evaluateFS(p, rig('atv'), day(12, 7)).status, 'open');
});

test('50-inch trail keeps a Samurai out', () => {
  const p = { atv: 'open', other_ohv_lt50inches: 'open', motorcycle: 'open' };
  assert.equal(evaluateFS(p, rig('street4x4'), day(7, 1)).status, 'no');
  assert.equal(evaluateFS(p, rig('sxs'), day(7, 1)).status, 'no');
  assert.equal(evaluateFS(p, rig('moto'), day(7, 1)).status, 'open');
});

test('BLM designations', () => {
  assert.equal(evaluateBLM({ PLAN_OHV_ROUTE_DSGNTN: 'CLOSED' }, rig('street4x4')).status, 'no');
  assert.equal(evaluateBLM({ PLAN_OHV_ROUTE_DSGNTN: 'OPEN', PLAN_MODE_TRNSPRT: 'MOTORIZED' }, rig('street4x4')).status, 'open');
  assert.equal(evaluateBLM({ PLAN_OHV_ROUTE_DSGNTN: 'LIMITED', OHV_ROUTE_DSGNTN_LIM: 'LIMITED BY SEASON' }, rig('street4x4')).status, 'check');
  const rocky = { PLAN_OHV_ROUTE_DSGNTN: 'OPEN', OBSRVE_ROUTE_USE_CLASS: '4WD HIGH CLEARANCE / SPECIALIZED' };
  assert.equal(evaluateBLM(rocky, rig('car')).status, 'rough');
  assert.equal(evaluateBLM(rocky, rig('street4x4')).status, 'open');
  assert.equal(evaluateBLM({ PLAN_OHV_ROUTE_DSGNTN: 'OPEN', PLAN_ACCESS_RSTRCT: 'ADMIN ONLY' }, rig('street4x4')).status, 'no');
});
