import assert from 'node:assert/strict';
import { computeSectionProps } from '../js/solver.js';
import { computeFlexibilityAndSIF, computePressureStresses } from '../js/b313.js';
import { runAllLoadCases } from '../js/nonlinear_solver.js';
import { createSampleModel } from '../js/model.js';

const sample = createSampleModel();
const sec = computeSectionProps(sample.properties.pipe);

// 1) Long Elbow(R=914.4) SIF > 1.0 확인
const elbow = sample.elements.find((e) => e.type === 'ELBOW');
const sif = computeFlexibilityAndSIF(elbow, sec);
assert.ok(sif.k > 1 && sif.ii > 1, 'Elbow 유연성 계수/SIF는 1.0보다 커야 함');

// 2) 내압 응력 양수 확인
const pStr = computePressureStresses(sample.properties.conditions.operatingPress, sec);
assert.ok(pStr.sHoop > pStr.sAxial && pStr.sAxial > 0, '원주응력 > 축방향응력 > 0');

// 3) SUS / OPE / EXP 일괄 실행 확인
const all = runAllLoadCases(sample);
assert.ok(all.OPE.displacements.length === sample.nodes.length, 'OPE 변위 노드 수 일치');
assert.ok(all.EXP.displacements.length === sample.nodes.length, 'EXP 변위 노드 수 일치');

console.log('4단계 b313 / nonlinear_solver 테스트 통과');