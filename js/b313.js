/**
 * ASME B31.3 유연성 계수(k), SIF(i) 및 응력 계산 모듈
 * 단위: mm, kg, kg·m, kg/cm², °C
 * - 주의: 적용 판본(2020/2022/2024 등)에 따라 B31J 적용 여부가 달라질 수 있으므로 확인 필요
 */

export function computeFlexibilityAndSIF(el, sectionProps) {
  const { od, tEff } = sectionProps;
  const rm = (od - tEff) / 2; // 평균 반경 (mm)
  const type = el.type || 'PIPE';

  if (type === 'ELBOW' && el.bendRadius > 0) {
    const R = Number(el.bendRadius);
    // 유연성 특성계수 h = t * R / rm^2
    const h = (tEff * R) / (rm * rm);
    // 전통적 ASME B31.3 Appendix D 근사식 (k >= 1.0, i >= 1.0)
    const k = Math.max(1.0, 1.65 / h);
    const i = Math.max(1.0, 0.9 / Math.pow(h, 2 / 3));
    return { h, k, ii: i, io: i, note: 'Appendix D 근사식 (판본별 B31J 확인 필요)' };
  }

  if (type === 'TEE') {
    const h = 4.4 * (tEff / rm);
    const i = Math.max(1.0, 0.9 / Math.pow(h, 2 / 3));
    return { h, k: 1.0, ii: i, io: i, note: 'Unreinforced Tee 근사식 (확인 필요)' };
  }

  return { h: null, k: 1.0, ii: 1.0, io: 1.0, note: 'Straight/Fitting 기본값' };
}

/** 내압에 의한 축방향/원주방향 응력 (kg/cm²) */
export function computePressureStresses(pressureKgCm2, sectionProps) {
  const P = Number(pressureKgCm2) || 0;
  const { od, tEff, id } = sectionProps;
  const area = (Math.PI / 4) * (od * od - id * id);
  const internalArea = (Math.PI / 4) * id * id;

  // 보수적 축방향 내압 응력: P * Ai / A_metal
  const sAxial = area > 0 ? (P * internalArea) / area : 0;
  // 단순 박육 원주응력: P * OD / (2 * t)
  const sHoop = tEff > 0 ? (P * od) / (2 * tEff) : 0;
  return { sAxial, sHoop };
}

/**
 * Load Case별 간이 응력 및 응력비 계산
 * - Z (단면계수, mm³) = 2 * I / OD
 */
export function evaluateElementStress(el, momentKgM, pressureKgCm2, sectionProps, allowable) {
  const { od, I } = sectionProps;
  const Z = (2 * I) / od; // mm³
  const { ii, io, k } = computeFlexibilityAndSIF(el, sectionProps);
  const { sAxial } = computePressureStresses(pressureKgCm2, sectionProps);

  // momentKgM -> kg·mm (×1000), kg/mm² -> kg/cm² (×100)
  const M_mm = Math.abs(momentKgM) * 1000;
  const sBendKgCm2 = Z > 0 ? ((Math.max(ii, io) * M_mm) / Z) * 100 : 0;
  const stress = sAxial + sBendKgCm2;

  const allow = Number(allowable) || null;
  const ratio = allow ? stress / allow : null;
  return { stress, sAxial, sBend: sBendKgCm2, k, sif: Math.max(ii, io), allowable: allow, ratio };
}