import { createSampleModel, validateModel, getElementLength, SUPPORT_TYPES, ELEMENT_TYPES } from './model.js';
import { PipeViewer3D } from './viewer3d.js';

let model = createSampleModel();
const viewer = new PipeViewer3D(document.getElementById('viewport3d'));

const nodesTbody = document.querySelector('#nodesTable tbody');
const elemsTbody = document.querySelector('#elementsTable tbody');
const statusBox = document.getElementById('validationMsg');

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

document.getElementById('btnLoadSample').addEventListener('click', () => {
  model = createSampleModel();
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

render();