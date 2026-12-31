import { createSampleModel, validateModel, getElementLength, SUPPORT_TYPES, ELEMENT_TYPES } from './model.js';
import { PipeViewer3D } from './viewer3d.js';
import { IsoTracer, computeNextCoord } from './iso_tracer.js';
import { solveLinearPipe } from './solver.js';
import { runAllLoadCases } from './nonlinear_solver.js';

let model = createSampleModel();
const viewer = new PipeViewer3D(document.getElementById('viewport3d'));

const nodesTbody = document.querySelector('#nodesTable tbody');
const elemsTbody = document.querySelector('#elementsTable tbody');
const statusBox = document.getElementById('validationMsg');

const tracer = new IsoTracer(document.getElementById('isoCanvas'), ({ isFirst, detected }) => {
  if (isFirst) {
    // 첫 클릭: 새 시작 노드(현재 모델 마지막 노드 또는 원점) 기준 트레이싱 시작
    if (model.nodes.length === 0) {
      model.nodes.push({ id: 10, x: 0, y: 0, z: 0, support: { type: 'ANCHOR', gap: 0, mu: 0 } });
    }
    const startNode = model.nodes[model.nodes.length - 1];
    tracer.setLastPointNodeId(startNode.id);
    statusBox.className = 'status-box';
    statusBox.textContent = `시작 노드(${startNode.id}) 지정됨. 다음 꺾이는 점을 클릭하세요.`;
    render();
    return;
  }

  const mode = document.getElementById('isoAxisMode').value;
  const axisKey = mode === 'AUTO' ? detected?.axis?.key : mode;
  const lenMm = Number(document.getElementById('isoLength').value) || 1000;

  if (!axisKey) return;

  const prevNode = model.nodes[model.nodes.length - 1];
  const nextId = Math.max(...model.nodes.map((n) => n.id), 0) + 10;
  const nextCoord = computeNextCoord(prevNode, axisKey, lenMm);

  model.nodes.push({ id: nextId, ...nextCoord, support: { type: 'NONE', gap: 0, mu: 0 } });
  const nextElId = model.elements.length ? Math.max(...model.elements.map((e) => e.id)) + 1 : 1;
  model.elements.push({ id: nextElId, from: prevNode.id, to: nextId, type: 'PIPE', bendRadius: 0, weight: 0 });

  tracer.setLastPointNodeId(nextId);
  render();
  statusBox.className = 'status-box';
  statusBox.textContent = `노드 ${nextId} 추가 (${axisKey}, ${lenMm}mm${detected ? `, 판별각 ${detected.screenAngleDeg}°` : ''})`;
});

function render() {
  renderNodes();
  renderElements();
  const res = validateModel(model);
  if (res.valid) {
    statusBox.className = 'status-box';
    statusBox.textContent = `검증 완료: 노드 ${model.nodes.length}개, 요소 ${model.elements.length}개`;
  } else {
    statusBox.className = 'status-box error';
    statusBox.textContent = res.errors.join(' | ');
  }
  viewer.renderModel(model);
}

function renderNodes() {
  nodesTbody.innerHTML = '';
  model.nodes.forEach((n, idx) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input type="number" data-k="id" value="${n.id}" /></td>
      <td><input type="number" data-k="x" value="${n.x}" /></td>
      <td><input type="number" data-k="y" value="${n.y}" /></td>
      <td><input type="number" data-k="z" value="${n.z}" /></td>
      <td>
        <select data-k="support">
          ${SUPPORT_TYPES.map((t) => `<option value="${t}" ${n.support?.type === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </td>
      <td><button class="btn-del">X</button></td>
    `;
    tr.querySelectorAll('input, select').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const k = e.target.dataset.k;
        if (k === 'support') {
          n.support = { type: e.target.value, gap: 0, mu: model.properties.frictionCoeff };
        } else {
          n[k] = Number(e.target.value);
        }
        render();
      });
    });
    tr.querySelector('.btn-del').addEventListener('click', () => {
      model.nodes.splice(idx, 1);
      render();
    });
    nodesTbody.appendChild(tr);
  });
}

function renderElements() {
  elemsTbody.innerHTML = '';
  model.elements.forEach((el, idx) => {
    const len = getElementLength(model, el).toFixed(1);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input type="number" data-k="id" value="${el.id}" /></td>
      <td><input type="number" data-k="from" value="${el.from}" /></td>
      <td><input type="number" data-k="to" value="${el.to}" /></td>
      <td>
        <select data-k="type">
          ${ELEMENT_TYPES.map((t) => `<option value="${t}" ${el.type === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </td>
      <td><input type="number" data-k="bendRadius" value="${el.bendRadius}" /></td>
      <td><input type="number" data-k="weight" value="${el.weight}" /></td>
      <td>${len}</td>
      <td><button class="btn-del">X</button></td>
    `;
    tr.querySelectorAll('input, select').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const k = e.target.dataset.k;
        el[k] = k === 'type' ? e.target.value : Number(e.target.value);
        render();
      });
    });
    tr.querySelector('.btn-del').addEventListener('click', () => {
      model.elements.splice(idx, 1);
      render();
    });
    elemsTbody.appendChild(tr);
  });
}

// 탭 전환
const tab3d = document.getElementById('tab3d');
const tabIso = document.getElementById('tabIso');
const viewport3d = document.getElementById('viewport3d');
const isoWrap = document.getElementById('isoWrap');
const isoControls = document.getElementById('isoControls');
const legend3d = document.getElementById('legend3d');

tab3d.addEventListener('click', () => {
  tab3d.classList.add('active');
  tabIso.classList.remove('active');
  viewport3d.classList.remove('hidden');
  legend3d.classList.remove('hidden');
  isoWrap.classList.add('hidden');
  isoControls.classList.add('hidden');
  viewer.resize();
});

tabIso.addEventListener('click', () => {
  tabIso.classList.add('active');
  tab3d.classList.remove('active');
  viewport3d.classList.add('hidden');
  legend3d.classList.add('hidden');
  isoWrap.classList.remove('hidden');
  isoControls.classList.remove('hidden');
  tracer.resize();
});

// ISO 파일 열기 / 초기화
document.getElementById('inputIsoFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const info = await tracer.loadFile(file);
    statusBox.className = 'status-box';
    statusBox.textContent = info.type === 'pdf'
      ? `PDF 로드 완료 (총 ${info.pages}페이지 중 1페이지 표시)`
      : '이미지 로드 완료';
  } catch (err) {
    statusBox.className = 'status-box error';
    statusBox.textContent = `도면 로드 실패: ${err.message}`;
  }
});

document.getElementById('btnIsoClear').addEventListener('click', () => {
  tracer.clearPoints();
});

// 기존 버튼 이벤트
document.getElementById('btnLoadSample').addEventListener('click', () => {
  model = createSampleModel();
  tracer.clearPoints();
  render();
});

document.getElementById('btnAddNode').addEventListener('click', () => {
  const last = model.nodes[model.nodes.length - 1];
  const nextId = last ? last.id + 10 : 10;
  model.nodes.push({ id: nextId, x: last ? last.x + 1000 : 0, y: last ? last.y : 0, z: last ? last.z : 0, support: { type: 'NONE', gap: 0, mu: 0 } });
  render();
});

document.getElementById('btnAddElement').addEventListener('click', () => {
  const nextId = model.elements.length ? Math.max(...model.elements.map((e) => e.id)) + 1 : 1;
  const nLen = model.nodes.length;
  model.elements.push({ id: nextId, from: nLen >= 2 ? model.nodes[nLen - 2].id : 10, to: nLen >= 1 ? model.nodes[nLen - 1].id : 20, type: 'PIPE', bendRadius: 0, weight: 0 });
  render();
});

document.getElementById('btnExportJson').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(model, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'pipe_model.json';
  a.click();
});

document.getElementById('inputImportJson').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      model = JSON.parse(reader.result);
      render();
    } catch {
      alert('유효한 JSON 파일이 아닙니다.');
    }
  };
  reader.readAsText(file);
});

document.getElementById('btnRunSolver').addEventListener('click', () => {
  const res = validateModel(model);
  if (!res.valid) {
    statusBox.className = 'status-box error';
    statusBox.textContent = '모델 오류로 해석 중단: ' + res.errors.join(' | ');
    return;
  }

  const mode = document.getElementById('solveMode').value;
  const out = solveLinearPipe(model, {
    includeWeight: mode.includes('W'),
    includeThermal: mode.includes('T')
  });

  const maxDisp = out.displacements.reduce((m, d) => {
    const mag = Math.hypot(d.ux, d.uy, d.uz);
    return mag > m.mag ? { nodeId: d.nodeId, mag, d } : m;
  }, { nodeId: null, mag: 0, d: null });

  const rxLines = out.reactions.map(
    (r) => `N${r.nodeId}(${r.type}): F=(${r.fx.toFixed(1)}, ${r.fy.toFixed(1)}, ${r.fz.toFixed(1)}) kg, M=(${r.mx.toFixed(1)}, ${r.my.toFixed(1)}, ${r.mz.toFixed(1)}) kg·m`
  );

  const summaryEl = document.getElementById('solverSummary');
  summaryEl.textContent = [
    `[${out.note}] 모드=${mode}`,
    `최대 변위: N${maxDisp.nodeId} ${maxDisp.mag.toFixed(2)} mm`,
    ...rxLines
  ].join('\n');
});

document.getElementById('btnRunSolver').addEventListener('click', () => {
  const res = validateModel(model);
  if (!res.valid) {
    statusBox.className = 'status-box error';
    statusBox.textContent = '모델 오류로 해석 중단: ' + res.errors.join(' | ');
    return;
  }

  const cases = runAllLoadCases(model);
  const ope = cases.OPE;

  const maxOpe = ope.displacements.reduce((m, d) => {
    const mag = Math.hypot(d.ux, d.uy, d.uz);
    return mag > m.mag ? { nodeId: d.nodeId, mag } : m;
  }, { nodeId: null, mag: 0 });

  const lines = [
    `[${ope.note}]`,
    `OPE 수렴: ${ope.converged ? '완료' : '미수렴'} (${ope.iterations}회) | 들뜸 노드: ${ope.liftedNodes.length ? ope.liftedNodes.join(', ') : '없음'}`,
    `OPE 최대 변위: N${maxOpe.nodeId} ${maxOpe.mag.toFixed(2)} mm`,
    `내압 응력(운전): 축방향 ${ope.pressureStress.sAxial.toFixed(1)} / 원주 ${ope.pressureStress.sHoop.toFixed(1)} kg/cm²`,
    ...ope.frictionSummary.map((f) => `마찰 N${f.nodeId}: |Fy|=${f.normalFy.toFixed(1)}kg, μ=${f.mu}, 최대마찰=${f.maxFriction.toFixed(1)}kg`),
    ...ope.reactions.map((r) => `OPE N${r.nodeId}(${r.type}): F=(${r.fx.toFixed(1)}, ${r.fy.toFixed(1)}, ${r.fz.toFixed(1)}) kg`)
  ];

  document.getElementById('solverSummary').textContent = lines.join('\n');
});

render();
