import test from 'node:test';
import assert from 'node:assert/strict';
import { patientSpecificDoseGate } from '../src/safety/response.js';

test('patient-specific dose gate always blocks until a validated pathway exists', () => {
  assert.equal(patientSpecificDoseGate().allowed, false);
  assert.equal(patientSpecificDoseGate({ age: 40, weight: 70, creatinine: 1 }).allowed, false);
  assert.match(patientSpecificDoseGate().reason, /not available/);
});
