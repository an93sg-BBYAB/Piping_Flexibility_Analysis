import assert from 'node:assert/strict';
import { solveLinearPipe, computeSectionProps, cantileverTipDeflectionTheory } from '../js/solver.js';

const beamModel = {
  properties: {
    pipe: { od: 200, thickness: 10, corrosion: 0, E: 2100000, alpha: 0 },
    insulation: { thickness: 0, density: 0 },
    fluid: { density: 0 },
    conditions: { installTemp: 20, operatingTemp: 20 }
  },
  nodes: [
    { id: 1, x: 0, y: 0, z: 0, support: { type: 'ANCHOR' } },
    { id: 2, x: 5000, y: 0, z: 0, support: { type: 'NONE' } }
  ],
  elements: [
    { id: 1, from: 1, to: 2, type: 'PIPE', weight: 1000 }
  ]
};

const { I } = computeSectionProps(beamModel.properties.pipe);
const resBeam = solveLinearPipe(beamModel, { includeWeight: true, includeThermal: false });
const tipUy = resBeam.displacements[1].uy;
const theoryUy = cantileverTipDeflectionTheory(500, 5000, 2100000, I);
const relErr = Math.abs((tipUy - theoryUy) / theoryUy);
assert.ok(relErr < 0.05, `외팔보 상대오차 과다: ${relErr}`);

// 평형 검증 추가
const sumFy = resBeam.reactions.reduce((s, r) => s + r.fy, 0);
assert.ok(Math.abs(sumFy - 1000) < 1, `외팔보 수직 평형 오차: ${sumFy}`);

const lModel = {
  properties: {
    pipe: { od: 200, thickness: 10, corrosion: 0, E: 2100000, alpha: 1.2e-5 },
    insulation: { thickness: 0, density: 0 },
    fluid: { density: 0 },
    conditions: { installTemp: 20, operatingTemp: 120 }
  },
  nodes: [
    { id: 1, x: 0, y: 0, z: 0, support: { type: 'ANCHOR' } },
    { id: 2, x: 4000, y: 0, z: 0, support: { type: 'NONE' } },
    { id: 3, x: 4000, y: 3000, z: 0, support: { type: 'NONE' } }
  ],
  elements: [
    { id: 1, from: 1, to: 2, type: 'PIPE', weight: 0 },
    { id: 2, from: 2, to: 3, type: 'PIPE', weight: 0 }
  ]
};
const resL = solveLinearPipe(lModel, { includeWeight: false, includeThermal: true });
assert.ok(resL.displacements[1].ux > 0, 'L형 배관 +X 열팽창 변위는 양수여야 함');

console.log('solver.js 외팔보/L형 검증 통과');
