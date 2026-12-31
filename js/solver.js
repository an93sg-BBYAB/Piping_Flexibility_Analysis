/**
 * 3단계 선형 3D 보 요소 강성법 솔버 (전단변형 고려)
 * - 입력 단위: 길이 mm, 하중 kg, 모멘트 kg·m, 탄성계수/응력 kg/cm², 온도 °C
 * - 내부 계산 단위: mm, kgf(≈kg), kgf·mm, kgf/mm²
 * - 자유도(DOF) 순서(노드당 6): [ux, uy, uz, rx, ry, rz] (병진 mm, 회전 rad)
 * - 참고: 계산 결과는 "자체 계산값, 검증 전 사전 검토용"
 */

const G_ACCEL = 1.0; // 질량(kg) -> 중력하중(kgf) 환산 계수
const KGCM2_TO_KGMM2 = 0.01; // 1 kg/cm² = 0.01 kg/mm²

function zeros(n) {
  return Array.from({ length: n }, () => 0);
}

function zerosMat(r, c) {
  return Array.from({ length: r }, () => zeros(c));
}

function transpose(M) {
  const r = M.length;
  const c = M[0].length;
  const T = zerosMat(c, r);
  for (let i = 0; i < r; i++) {
    for (let j = 0; j < c; j++) T[j][i] = M[i][j];
  }
  return T;
}

function matMul(A, B) {
  const r = A.length;
  const kMax = A[0].length;
  const c = B[0].length;
  const C = zerosMat(r, c);
  for (let i = 0; i < r; i++) {
    for (let k = 0; k < kMax; k++) {
      const aik = A[i][k];
      if (aik === 0) continue;
      for (let j = 0; j < c; j++) C[i][j] += aik * B[k][j];
    }
  }
  return C;
}

function matVec(A, x) {
  return A.map((row) => row.reduce((sum, v, j) => sum + v * x[j], 0));
}

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) {
      throw new Error('강성행렬이 특이(singular) 상태입니다. 구속(Anchor/Support) 조건을 확인하세요.');
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];

    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

export function computeSectionProps(pipe) {
  const od = Number(pipe?.od) || 609.6;
  const tNom = Number(pipe?.thickness) || 9.525;
  const ca = Number(pipe?.corrosion) || 0;
  const tEff = Math.max(tNom - ca, 0.5);
  const id = Math.max(od - 2 * tEff, 1);

  const area = (Math.PI / 4) * (od * od - id * id); // mm²
  const I = (Math.PI / 64) * (od ** 4 - id ** 4); // mm⁴
  const J = 2 * I; // mm⁴
  return { od, tEff, id, area, I, J };
}

export function computeUnitWeightKgPerMm(model) {
  const props = model.properties || {};
  const { od, id } = computeSectionProps(props.pipe);
  const steelDensityKgPerMm3 = 7.85e-6; // 탄소강 근사값
  const insT = Number(props.insulation?.thickness) || 0;
  const insRho = (Number(props.insulation?.density) || 0) * 1e-9; // kg/m³ -> kg/mm³
  const fluRho = (Number(props.fluid?.density) || 0) * 1e-9;

  const wSteel = (Math.PI / 4) * (od * od - id * id) * steelDensityKgPerMm3;
  const odIns = od + 2 * insT;
  const wIns = insT > 0 ? (Math.PI / 4) * (odIns * odIns - od * od) * insRho : 0;
  const wFluid = (Math.PI / 4) * (id * id) * fluRho;
  return wSteel + wIns + wFluid;
}

function localTimoshenkoStiffness(E_mm, nu, A, I, J, L, shearFactor = 0.5) {
  const G = E_mm / (2 * (1 + nu));
  const EA_L = (E_mm * A) / L;
  const GJ_L = (G * J) / L;
  const phi = (12 * E_mm * I) / (shearFactor * G * A * L * L);
  const c1 = (12 * E_mm * I) / (L ** 3 * (1 + phi));
  const c2 = (6 * E_mm * I) / (L ** 2 * (1 + phi));
  const c3 = ((4 + phi) * E_mm * I) / (L * (1 + phi));
  const c4 = ((2 - phi) * E_mm * I) / (L * (1 + phi));

  const k = zerosMat(12, 12);
  // Axial
  k[0][0] = k[6][6] = EA_L;
  k[0][6] = k[6][0] = -EA_L;
  // Torsion
  k[3][3] = k[9][9] = GJ_L;
  k[3][9] = k[9][3] = -GJ_L;

  // Bending in local xy plane (v1, rz1, v2, rz2)
  const bxy = [1, 5, 7, 11];
  const Kxy = [
    [c1, c2, -c1, c2],
    [c2, c3, -c2, c4],
    [-c1, -c2, c1, -c2],
    [c2, c4, -c2, c3]
  ];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) k[bxy[i]][bxy[j]] = Kxy[i][j];
  }

  // Bending in local xz plane (w1, ry1, w2, ry2)
  const bxz = [2, 4, 8, 10];
  const Kxz = [
    [c1, -c2, -c1, -c2],
    [-c2, c3, c2, c4],
    [-c1, c2, c1, c2],
    [-c2, c4, c2, c3]
  ];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) k[bxz[i]][bxz[j]] = Kxz[i][j];
  }
  return k;
}

function elementTransform(p1, p2) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dz = p2.z - p1.z;
  const L = Math.hypot(dx, dy, dz);
  if (L === 0) throw new Error('요소 길이가 0입니다.');

  const xAxis = [dx / L, dy / L, dz / L];
  const ref = Math.abs(xAxis[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  let zAxis = [
    xAxis[1] * ref[2] - xAxis[2] * ref[1],
    xAxis[2] * ref[0] - xAxis[0] * ref[2],
    xAxis[0] * ref[1] - xAxis[1] * ref[0]
  ];
  const zLen = Math.hypot(...zAxis);
  zAxis = zAxis.map((v) => v / zLen);
  const yAxis = [
    zAxis[1] * xAxis[2] - zAxis[2] * xAxis[1],
    zAxis[2] * xAxis[0] - zAxis[0] * xAxis[2],
    zAxis[0] * xAxis[1] - zAxis[1] * xAxis[0]
  ];

  const r3 = [xAxis, yAxis, zAxis];
  const T = zerosMat(12, 12);
  for (let b = 0; b < 4; b++) {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) T[b * 3 + i][b * 3 + j] = r3[i][j];
    }
  }
  return { T, L };
}

export function solveLinearPipe(model, options = {}) {
  const includeWeight = options.includeWeight ?? true;
  const includeThermal = options.includeThermal ?? true;

  const props = model.properties || {};
  const E_cm2 = Number(props.pipe?.E) || 2074146; // kg/cm²
  const E_mm = E_cm2 * KGCM2_TO_KGMM2;          // kg/mm² (내부 단위 통일)
  const nu = 0.3;
  const alpha = Number(props.pipe?.alpha ?? 1.2e-5); // 1/°C (확인 필요 기본값)
  const dT = includeThermal
    ? (Number(props.conditions?.operatingTemp) || 20) - (Number(props.conditions?.installTemp) || 20)
    : 0;

  const { area, I, J } = computeSectionProps(props.pipe);
  const wUnit = includeWeight ? computeUnitWeightKgPerMm(model) : 0;

  const nodeIndex = new Map(model.nodes.map((n, idx) => [n.id, idx]));
  const dof = model.nodes.length * 6;

  const K = zerosMat(dof, dof);
  const F = zeros(dof);

  // 집중 밸브/플랜지 자중
  if (includeWeight) {
    for (const el of model.elements) {
      if (!el.weight) continue;
      const i1 = nodeIndex.get(el.from);
      const i2 = nodeIndex.get(el.to);
      const halfW = (Number(el.weight) * G_ACCEL) / 2;
      if (i1 !== undefined) F[i1 * 6 + 1] -= halfW;
      if (i2 !== undefined) F[i2 * 6 + 1] -= halfW;
    }
  }

  for (const el of model.elements) {
    const i1 = nodeIndex.get(el.from);
    const i2 = nodeIndex.get(el.to);
    if (i1 === undefined || i2 === undefined) continue;

    const p1 = model.nodes[i1];
    const p2 = model.nodes[i2];
    const { T, L } = elementTransform(p1, p2);
    const kLocal = localTimoshenkoStiffness(E_mm, nu, area, I, J, L);
    const kGlobal = matMul(transpose(T), matMul(kLocal, T));

    const map = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((localIdx) =>
      localIdx < 6 ? i1 * 6 + localIdx : i2 * 6 + (localIdx - 6)
    );

    for (let r = 0; r < 12; r++) {
      for (let c = 0; c < 12; c++) K[map[r]][map[c]] += kGlobal[r][c];
    }

    // 분포 자중 (-Y)
    if (includeWeight && wUnit > 0) {
      const fLocal = zeros(12);
      const totalW = wUnit * L * G_ACCEL;
      fLocal[1] = -totalW / 2;          // 시작 노드 전단력
      fLocal[5] = -(totalW * L) / 12;   // 시작 노드 모멘트 (local rz)
      fLocal[7] = -totalW / 2;          // 끝 노드 전단력
      fLocal[11] = (totalW * L) / 12;   // 끝 노드 모멘트 (local rz)
      const fGlobal = matVec(transpose(T), fLocal);
      for (let r = 0; r < 12; r++) F[map[r]] += fGlobal[r];
    }

    // 열팽창 등가 축력 (구속 시 압축력)
    if (includeThermal && dT !== 0) {
      const fThLocal = zeros(12);
      const fAxial = E_mm * area * alpha * dT;
      fThLocal[0] = -fAxial;
      fThLocal[6] = fAxial;
      const fThGlobal = matVec(transpose(T), fThLocal);
      for (let r = 0; r < 12; r++) F[map[r]] += fThGlobal[r];
    }
  }

  // 지지점 경계조건 (패널티법)
  const penalty = E_mm * area * 1e6;
  model.nodes.forEach((n, idx) => {
    const base = idx * 6;
    const type = n.support?.type || 'NONE';
    if (type === 'ANCHOR') {
      for (let d = 0; d < 6; d++) K[base + d][base + d] += penalty;
    } else if (type === 'Y-REST') {
      K[base + 1][base + 1] += penalty;
    } else if (type === 'GUIDE') {
      K[base + 0][base + 0] += penalty;
      K[base + 2][base + 2] += penalty;
    } else if (type === 'LINE_STOP') {
      K[base + 0][base + 0] += penalty;
    }
  });
// ... (앞부분 동일: G_ACCEL ~ solveLinearSystem ~ elementTransform ~ solveLinearPipe의 U 계산까지) ...

  const U = solveLinearSystem(K, F);

  const displacements = model.nodes.map((n, idx) => {
    const b = idx * 6;
    return {
      nodeId: n.id,
      ux: U[b],
      uy: U[b + 1],
      uz: U[b + 2],
      rx: U[b + 3],
      ry: U[b + 4],
      rz: U[b + 5]
    };
  });

  // 패널티 스프링 반력: 외력 방향으로 변위 U가 생기므로 지지 반력은 -penalty * U
  const reactions = [];
  model.nodes.forEach((n, idx) => {
    const type = n.support?.type || 'NONE';
    if (type === 'NONE') return;
    const b = idx * 6;

    const fx = (type === 'ANCHOR' || type === 'GUIDE' || type === 'LINE_STOP') ? -penalty * U[b] : 0;
    const fy = (type === 'ANCHOR' || type === 'Y-REST') ? -penalty * U[b + 1] : 0;
    const fz = (type === 'ANCHOR' || type === 'GUIDE') ? -penalty * U[b + 2] : 0;
    const mx = type === 'ANCHOR' ? (-penalty * U[b + 3]) / 1000 : 0; // kg·m
    const my = type === 'ANCHOR' ? (-penalty * U[b + 4]) / 1000 : 0;
    const mz = type === 'ANCHOR' ? (-penalty * U[b + 5]) / 1000 : 0;

    reactions.push({ nodeId: n.id, type, fx, fy, fz, mx, my, mz });
  });

  return { displacements, reactions, note: '자체 계산값, 검증 전 사전 검토용' };
}

/** 외팔보 끝단 처짐 이론해 (단일 집중하중 P(kg) at L(mm), E_cm2(kg/cm²), I(mm⁴)) */
export function cantileverTipDeflectionTheory(P, L, E_cm2, I) {
  const E_mm = E_cm2 * KGCM2_TO_KGMM2;
  return -(P * L ** 3) / (3 * E_mm * I);
}

/** 브라우저/Node 공용 자가검증 함수 */
export function runSolverSelfTest() {
  const results = [];

  // 1) 외팔보 끝단 처짐 이론해 비교 (노드2 집중하중 500kg + 배관 등분포 자중 포함)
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
    elements: [{ id: 1, from: 1, to: 2, type: 'PIPE', weight: 1000 }]
  };

  const { I } = computeSectionProps(beamModel.properties.pipe);
  const wUnit = computeUnitWeightKgPerMm(beamModel); // kg/mm
  const E_mm = 2100000 * KGCM2_TO_KGMM2;
  const L = 5000;

  const resBeam = solveLinearPipe(beamModel, { includeWeight: true, includeThermal: false });
  const tipUy = resBeam.displacements[1].uy;

  const tipPointUy = cantileverTipDeflectionTheory(500, L, 2100000, I);
  const tipDistUy = -(wUnit * L ** 4) / (8 * E_mm * I);
  const theoryUy = tipPointUy + tipDistUy;

  const relErr = Math.abs((tipUy - theoryUy) / theoryUy);
  results.push({
    name: '외팔보 끝단 처짐(이론해 대비)',
    pass: relErr < 0.05,
    detail: `FEM=${tipUy.toFixed(2)}mm, 이론=${theoryUy.toFixed(2)}mm, 오차=${(relErr * 100).toFixed(2)}%`
  });

  // 2) 평형 검증 (수직 반력 합계 = 집중하중 1000kg + 배관 자중)
  const sumFy = resBeam.reactions.reduce((s, r) => s + r.fy, 0);
  const expectedFy = 1000 + wUnit * L;
  const eqErr = Math.abs(sumFy - expectedFy);
  results.push({
    name: '외팔보 수직 평형',
    pass: eqErr < 1,
    detail: `ΣFy_rx=${sumFy.toFixed(2)}kg (기대값 ${expectedFy.toFixed(2)}kg)`
  });

  // 3) L형 배관 열팽창 부호 검증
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
  const ux2 = resL.displacements[1].ux;
  const uy3 = resL.displacements[2].uy;
  results.push({
    name: 'L형 배관 열팽창 방향',
    pass: ux2 > 0 && uy3 > 0,
    detail: `N2 ux=${ux2.toFixed(2)}mm, N3 uy=${uy3.toFixed(2)}mm`
  });

  const allPass = results.every((r) => r.pass);
  return { allPass, results };
}
