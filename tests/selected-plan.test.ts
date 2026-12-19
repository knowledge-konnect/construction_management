import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeSelectedPlan } from '../src/lib/selectedPlan.ts';

test('a known plan name is accepted whatever its case or spacing', () => {
    assert.equal(normalizeSelectedPlan('Builder'), 'Builder');
    assert.equal(normalizeSelectedPlan('  construction team '), 'Construction Team');
});

test('an unknown, empty or missing plan is ignored', () => {
    assert.equal(normalizeSelectedPlan('<script>alert(1)</script>'), null);
    assert.equal(normalizeSelectedPlan(''), null);
    assert.equal(normalizeSelectedPlan(null), null);
    assert.equal(normalizeSelectedPlan(undefined), null);
});
