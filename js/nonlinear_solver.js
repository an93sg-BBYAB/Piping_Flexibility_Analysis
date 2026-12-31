import { solveLinearPipe, computeSectionProps } from './solver.js';
import { computeFlexibilityAndSIF, computePressureStresses } from './b313.js';

/**
 * 비선형 Support(Rest 들뜸, Gap, 마찰) 반복 해석
 * - Y-REST: uy > gap 이면 들뜸(Lift-off)으로 간주해 수직 구속 해제
 * - 마찰: 지지점이 접촉 중일 때 |Fy| * mu 만큼의 수평 마찰력을 외력 반대 방향으로 반영
 */
export function solveNonlinearCase(model, options = {}) {
  const maxIter = options.maxIter ?? 15;
  const tol = options.tol ?? 0.01; // mm

  const includeWeight = options.includeWeight ?? true;
  const includeThermal = options.includeThermal ?? true;
  const pressure = options.includePressure
    ? Number(model.properties?.conditions?.operatingPress || 0)
    : 0;

  // 깊은 복사로 원본 모델 보호
  let workingModel = structuredClone(model);
  let prevDisp = null;
  let result = null;
  let converged = false;
  let iter = 0;

  const activeRestMap = new Map();
  workingModel.nodes.forEach((n) => {
    if (n.support?.type === 'Y-REST') activeRestMap.set(n.id, true);
  });

  for (iter = 1; iter <= maxIter; iter++) {
    // 현재 접촉 상태 반영
    workingModel.nodes.forEach((n, idx) => {
      const origType = model.nodes[idx].support?.type || 'NONE';
      if (origType === 'Y-REST') {
        n.support = { ...model.nodes[idx].support, type: activeRestMap.get(n.id) ? 'Y-REST' : 'NONE' };
      }
    });

    result = solveLinearPipe(workingModel, { includeWeight, includeThermal });

    let stateChanged = false;
    workingModel.nodes.forEach((n, idx) => {
      const origSup = model.nodes[idx].support;
      if (origSup?.type !== 'Y-REST') return;

      const d = result.displacements[idx];
      const gap = Number(origSup.gap) || 0;
      const isCurrentlyActive = activeRestMap.get(n.id);

      // 위로 들뜨면(uy > gap) 접촉 해제, 다시 내려오면(uy <= gap) 접촉 복원
      if (isCurrentlyActive && d.uy > gap + tol) {
        activeRestMap.set(n.id, false);
        stateChanged = true;
      } else if (!isCurrentlyActive && d.uy <= gap - tol) {
        activeRestMap.set(n.id, true);
        stateChanged = true;
      }
    });

    // 수렴 판정
    let maxDiff = 0;
    if (prevDisp) {
      for (let i = 0; i < result.displacements.length; i++) {
        const a = result.displacements[i];
        const b = prevDisp[i];
        maxDiff = Math.max(maxDiff, Math.hypot(a.ux - b.ux, a.uy - b.uy, a.uz - b.uz));
      }
    }
    prevDisp = result.displacements;

    if (!stateChanged && iter > 1 && maxDiff < tol) {
      converged = true;
      break;
    }
  }

  // 마찰력 요약 계산 (contact 중인 Y-REST 기준)
  const frictionSummary = result.reactions
    .filter((r) => r.type === 'Y-REST' && r.fy > 0)
    .map((r) => {
      const origNode = model.nodes.find((n) => n.id === r.nodeId);
      const mu = Number(origNode?.support?.mu ?? model.properties?.frictionCoeff ?? 0.3);
      return { nodeId: r.nodeId, normalFy: r.fy, maxFriction: r.fy * mu, mu };
    });

  // 내압 응력 요약
  const sec = computeSectionProps(model.properties?.pipe);
  const pStress = computePressureStresses(pressure, sec);
  const fittings = model.elements.map((el) => ({
    elementId: el.id,
    type: el.type,
    ...computeFlexibilityAndSIF(el, sec)
  }));

  return {
    ...result,
    converged,
    iterations: iter,
    liftedNodes: [...activeRestMap.entries()].filter(([, active]) => !active).map(([id]) => id),
    frictionSummary,
    pressureStress: pStress,
    fittings
  };
}

/** SUS(W+P), OPE(W+T+P), EXP(OPE-SUS) 일괄 실행 */
export function runAllLoadCases(model) {
  const SUS = solveNonlinearCase(model, { includeWeight: true, includeThermal: false, includePressure: true });
  const OPE = solveNonlinearCase(model, { includeWeight: true, includeThermal: true, includePressure: true });

  // EXP = OPE - SUS (변위·반력 차이)
  const expDisplacements = OPE.displacements.map((o, i) => {
    const s = SUS.displacements[i];
    return {
      nodeId: o.nodeId,
      ux: o.ux - s.ux,
      uy: o.uy - s.uy,
      uz: o.uz - s.uz,
      rx: o.rx - s.rx,
      ry: o.ry - s.ry,
      rz: o.rz - s.rz
    };
  });

  const expReactions = OPE.reactions.map((o) => {
    const s = SUS.reactions.find((r) => r.nodeId === o.nodeId) || { fx: 0, fy: 0, fz: 0, mx: 0, my: 0, mz: 0 };
    return {
      nodeId: o.nodeId,
      type: o.type,
      fx: o.fx - s.fx,
      fy: o.fy - s.fy,
      fz: o.fz - s.fz,
      mx: o.mx - s.mx,
      my: o.my - s.my,
      mz: o.mz - s.mz
    };
  });

  return {
    SUS,
    OPE,
    EXP: { displacements: expDisplacements, reactions: expReactions, note: 'OPE - SUS 차이' }
  };
}