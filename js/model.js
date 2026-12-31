export const SUPPORT_TYPES = ['NONE', 'ANCHOR', 'Y-REST', 'GUIDE', 'LINE_STOP'];
export const ELEMENT_TYPES = ['PIPE', 'ELBOW', 'TEE', 'REDUCER', 'VALVE', 'FLANGE'];

export function createSampleModel() {
  return {
    meta: {
      title: '24" 검증용 예시 배관',
      code: 'ASME B31.3 (판본/수식 4단계 확정 - 확인 필요)',
      units: { length: 'mm', force: 'kg', moment: 'kg·m', stress: 'kg/cm2', temp: 'C' },
      note: '자체 계산값, 검증 전 사전 검토용'
    },
    properties: {
      pipe: {
        od: 609.6,
        thickness: 9.525,
        corrosion: 1.3,
        material: 'A672 C60',
        E: 2074146,          // kg/cm2
        alpha: null,         // 열팽창계수: 적용 코드/온도별 값 확인 필요
        allowableStress: null // 허용응력: 적용 코드/온도별 값 확인 필요
      },
      insulation: { thickness: 50, density: 135 },
      fluid: { density: 970.4 },
      conditions: {
        installTemp: 20,
        operatingTemp: 82.9,
        operatingPress: 10.14,
        designTemp: 131,
        designPress: 16.8
      },
      frictionCoeff: 0.3
    },
    nodes: [
      { id: 10, x: 0,    y: 0,    z: 0,    support: { type: 'ANCHOR', gap: 0, mu: 0 } },
      { id: 20, x: 0,    y: 3000, z: 0,    support: { type: 'NONE',   gap: 0, mu: 0 } },
      { id: 30, x: 4000, y: 3000, z: 0,    support: { type: 'Y-REST', gap: 0, mu: 0.3 } },
      { id: 40, x: 4000, y: 3000, z: 3000, support: { type: 'GUIDE',  gap: 0, mu: 0.3 } },
      { id: 50, x: 7000, y: 3000, z: 3000, support: { type: 'ANCHOR', gap: 0, mu: 0 } }
    ],
    elements: [
      { id: 1, from: 10, to: 20, type: 'PIPE',  bendRadius: 0,     weight: 0 },
      { id: 2, from: 20, to: 30, type: 'ELBOW', bendRadius: 914.4, weight: 0 },
      { id: 3, from: 30, to: 40, type: 'VALVE', bendRadius: 0,     weight: 1638 },
      { id: 4, from: 40, to: 50, type: 'PIPE',  bendRadius: 0,     weight: 0 }
    ]
  };
}

export function getElementLength(model, element) {
  const n1 = model.nodes.find((n) => n.id === element.from);
  const n2 = model.nodes.find((n) => n.id === element.to);
  if (!n1 || !n2) return 0;
  const dx = n2.x - n1.x;
  const dy = n2.y - n1.y;
  const dz = n2.z - n1.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function validateModel(model) {
  const errors = [];
  const nodeIds = new Set();

  for (const n of model.nodes) {
    if (nodeIds.has(n.id)) errors.push(`중복 노드 ID: ${n.id}`);
    nodeIds.add(n.id);
    if (![n.x, n.y, n.z].every(Number.isFinite)) {
      errors.push(`노드 ${n.id} 좌표에 유효하지 않은 숫자가 있습니다.`);
    }
  }

  for (const el of model.elements) {
    if (!nodeIds.has(el.from)) errors.push(`요소 ${el.id}: 시작 노드(${el.from}) 없음`);
    if (!nodeIds.has(el.to)) errors.push(`요소 ${el.id}: 끝 노드(${el.to}) 없음`);
    if (el.from === el.to) errors.push(`요소 ${el.id}: 시작/끝 노드가 같습니다.`);
    if (getElementLength(model, el) === 0 && nodeIds.has(el.from) && nodeIds.has(el.to)) {
      errors.push(`요소 ${el.id}: 길이가 0 mm 입니다.`);
    }
  }

  return { valid: errors.length === 0, errors };
}