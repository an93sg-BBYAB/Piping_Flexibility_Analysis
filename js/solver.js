/**
 * 3단계 선형 3D 보 요소 강성법 솔버 (전단변형 고려, 단위: mm, kg, kg·m, kg/cm², °C)
 * - 자유도(DOF) 순서(노드당 6): [ux, uy, uz, rx, ry, rz] (병진 mm, 회전 rad)
 * - 참고: 계산 결과는 "자체 계산값, 검증 전 사전 검토용"
 */

const G_ACCEL = 1.0; // 질량(kg) -> 중력하중(kgf) 환산 계수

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

// Gaussian elimination with partial pivoting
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
  const { od, tEff, id } = computeSectionProps(props.pipe);
  const steelDensityKgPerMm3 = 7.85e-6; // 탄소강 근사값 (필요 시 재질별 확인)
  const insT = Number(props.insulation?.thickness) || 0;
  const insRho = (Number(props.insulation?.density) || 0) * 1e-9; // kg/m³ -> kg/mm³
  const fluRho = (Number(props.fluid?.density) || 0) * 1e-9;

  const wSteel = (Math.PI / 4) * (od * od - id * id) * steelDensityKgPerMm3;
  const odIns = od + 2 * insT;
  const wIns = insT > 0 ? (Math.PI / 4) * (odIns * odIns - od * od) * insRho : 0;
  const wFluid = (Math.PI / 4) * (id * id) * fluRho;
  return wSteel + wIns + wFluid;
}

function localTimoshenkoStiffness(E, nu, A, I, J, L, shearFactor = 0.5) {
  const G = E / (2 * (1 + nu));
  const EA_L = (E * A) / L;
  const GJ_L = (G * J) / L;
  const phi = (12 * E * I) / (shearFactor * G * A * L * L);
  const c1 = (12 * E * I) / (L ** 3 * (1 + phi));
  const c2 = (6 * E * I) / (L ** 2 * (1 + phi));
  const c3 = ((4 + phi) * E * I) / (L * (1 + phi));
  const c4 = ((2 - phi) * E * I) / (L * (1 + phi));

  const k = zerosMat(12, 12);
  // Axial (u1, u7)
  k[0][0] = k[6][6] = EA_L;
  k[0][6] = k[6][0] = -EA_L;
  // Torsion (rx1, rx7)
  k[3][3] = k[9][9] = GJ_L;
  k[3][9] = k[9][3] = -GJ_L;

  // Bending in local xy plane (v1, rz1, v2, rz2 -> idx 1, 5, 7, 11)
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

  // Bending in local xz plane (w1, ry1, w2, ry2 -> idx 2, 4, 8, 10)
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
  // z = x × ref
  let zAxis = [
    xAxis[1] * ref[2] - xAxis[2] * ref[1],
    xAxis[2] * ref[0] - xAxis[0] * ref[2],
    xAxis[0] * ref[1] - xAxis[1] * ref[0]
  ];
  const zLen = Math.hypot(...zAxis);
  zAxis = zAxis.map((v) => v / zLen);
  // y = z × x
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
  return { T, L, xAxis };
}

export function solveLinearPipe(model, options = {}) {
  const includeWeight = options.includeWeight ?? true;
  const includeThermal = options.includeThermal ?? true;

  const props = model.properties || {};
  const E = Number(props.pipe?.E) || 2074146; // kg/cm² (참고: 1 kg/cm² = 1 kgf/cm² 근사)
  const nu = 0.3;
  const alpha = Number(props.pipe?.alpha ?? 1.2e-5); // 1/°C (확인 필요 기본값)
  const dT = includeThermal
    ? (Number(props.conditions?.operatingTemp) || 20) - (Number(props.conditions?.installTemp) || 20)
    : 0;

  const { area, I, J } = computeSectionProps(props.pipe);
  const wUnit = includeWeight ? computeUnitWeightKgPerMm(model) : 0;

  const nodeIndex = new Map(model.nodes.map((n, idx) => [n.id, idx]));
  const nNodes = model.nodes.length;
  const dof = nNodes * 6;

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
    const { T, L, xAxis } = elementTransform(p1, p2);
    const kLocal = localTimoshenkoStiffness(E, nu, area, I, J, L);
    const kGlobal = matMul(transpose(T), matMul(kLocal, T));

    const map = [
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
    ].map((localIdx) => (localIdx < 6 ? i1 * 6 + localIdx : i2 * 6 + (localIdx - 6)));

    for (let r = 0; r < 12; r++) {
      for (let c = 0; c < 12; c++) K[map[r]][map[c]] += kGlobal[r][c];
    }

    // 분포 자중 (-Y)
    if (includeWeight && wUnit > 0) {
      const fLocal = zeros(12);
      const totalW = wUnit * L * G_ACCEL;
      fLocal[1] = fLocal[7] = -totalW / 2;
      const fGlobal = matVec(transpose(T), fLocal);
      for (let r = 0; r < 12; r++) F[map[r]] += fGlobal[r];
    }

    // 열팽창 등가 축력 (구속 시 압축력 발생 -> 외력 벡터에 인장 방향 보정)
    if (includeThermal && dT !== 0) {
      const fThLocal = zeros(12);
      const fAxial = E * area * alpha * dT;
      fThLocal[0] = -fAxial;
      fThLocal[6] = fAxial;
      const fThGlobal = matVec(transpose(T), fThLocal);
      for (let r = 0; r < 12; r++) F[map[r]] += fThGlobal[r];
      void xAxis;
    }
  }

  // 지지점 경계조건 (패널티법)
  const penalty = E * area * 1e6;
  const restrainedDofs = new Set();

  model.nodes.forEach((n, idx) => {
    const base = idx * 6;
    const type = n.support?.type || 'NONE';
    if (type === 'ANCHOR') {
      for (let d = 0; d < 6; d++) {
        K[base + d][base + d] += penalty;
        restrainedDofs.add(base + d);
      }
    } else if (type === 'Y-REST') {
      K[base + 1][base + 1] += penalty;
      restrainedDofs.add(base + 1);
    } else if (type === 'GUIDE') {
      K[base + 0][base + 0] += penalty;
      K[base + 2][base + 2] += penalty;
      restrainedDofs.add(base + 0);
      restrainedDofs.add(base + 2);
    } else if (type === 'LINE_STOP') {
      K[base + 0][base + 0] += penalty;
      restrainedDofs.add(base + 0);
    }
  });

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

  const reactions = [];
  model.nodes.forEach((n, idx) => {
    const type = n.support?.type || 'NONE';
    if (type === 'NONE') return;
    const b = idx * 6;
    const fx = K[b].reduce((s, v, j) => s + v * U[j], 0) - F[b];
    const fy = K[b + 1].reduce((s, v, j) => s + v * U[j], 0) - F[b + 1];
    const fz = K[b + 2].reduce((s, v, j) => s + v * U[j], 0) - F[b + 2];
    const mx = (K[b + 3].reduce((s, v, j) => s + v * U[j], 0) - F[b + 3]) / 1000; // kg·m
    const my = (K[b + 4].reduce((s, v, j) => s + v * U[j], 0) - F[b + 4]) / 1000;
    const mz = (K[b + 5].reduce((s, v, j) => s + v * U[j], 0) - F[b + 5]) / 1000;
    reactions.push({ nodeId: n.id, type, fx, fy, fz, mx, my, mz });
  });

  return { displacements, reactions, note: '자체 계산값, 검증 전 사전 검토용' };
}

/** 외팔보 끝단 처짐 이론해 (단일 집중하중 P at L, -Y 방향) */
export function cantileverTipDeflectionTheory(P, L, E, I) {
  return -(P * L ** 3) / (3 * E * I);
}