/**
 * 2D 등각(Isometric) 도면 트레이서
 * - PDF(pdf.js) 또는 이미지(PNG/JPG)를 로컬 브라우저 Canvas에 렌더링
 * - 두 점의 화면 벡터 각도를 분석해 +X/-X, +Y/-Y(수직), +Z/-Z 축 판별
 *   기준(표준 30/90/150° ISO):
 *     +Y (Up)    :  -90° (화면 위쪽)
 *     -Y (Down)  :   90° (화면 아래쪽)
 *     +X (Right-Down):  30°
 *     -X (Left-Up)   : -150°
 *     +Z (Left-Down) : 150°
 *     -Z (Right-Up)  : -30°
 */

export const ISO_AXES = [
  { key: '+X', vec: [1, 0, 0],  angleDeg: 30,   label: '+X (우하 30°)' },
  { key: '-X', vec: [-1, 0, 0], angleDeg: -150, label: '-X (좌상 150°)' },
  { key: '+Y', vec: [0, 1, 0],  angleDeg: -90,  label: '+Y (수직 상)' },
  { key: '-Y', vec: [0, -1, 0], angleDeg: 90,   label: '-Y (수직 하)' },
  { key: '+Z', vec: [0, 0, 1],  angleDeg: 150,  label: '+Z (좌하 150°)' },
  { key: '-Z', vec: [0, 0, -1], angleDeg: -30,  label: '-Z (우상 30°)' }
];

export function detectIsoAxis(dx, dy) {
  if (dx === 0 && dy === 0) return null;
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  let best = ISO_AXES[0];
  let minDiff = Infinity;

  for (const ax of ISO_AXES) {
    let diff = Math.abs(deg - ax.angleDeg);
    if (diff > 180) diff = 360 - diff;
    if (diff < minDiff) {
      minDiff = diff;
      best = ax;
    }
  }
  return { axis: best, screenAngleDeg: Number(deg.toFixed(1)), errorDeg: Number(minDiff.toFixed(1)) };
}

export function computeNextCoord(prevNode, axisKey, lengthMm) {
  const ax = ISO_AXES.find((a) => a.key === axisKey);
  if (!ax) throw new Error(`알 수 없는 축: ${axisKey}`);
  const len = Number(lengthMm) || 0;
  return {
    x: Math.round((prevNode.x + ax.vec[0] * len) * 10) / 10,
    y: Math.round((prevNode.y + ax.vec[1] * len) * 10) / 10,
    z: Math.round((prevNode.z + ax.vec[2] * len) * 10) / 10
  };
}

export class IsoTracer {
  constructor(canvas, onPointAdded) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPointAdded = onPointAdded;

    this.bgImage = null;       // Image 또는 offscreen Canvas
    this.points = [];          // { px, py, nodeId }
    this.zoom = 1;
    this.pdfjsLib = null;

    this.canvas.addEventListener('click', (e) => this.handleClick(e));
    this.resize();
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    if (!this.bgImage) {
      this.canvas.width = parent.clientWidth || 800;
      this.canvas.height = parent.clientHeight || 600;
    }
    this.redraw();
  }

  clearPoints() {
    this.points = [];
    this.redraw();
  }

  async loadFile(file) {
    this.clearPoints();
    const ext = file.name.split('.').pop().toLowerCase();

    if (ext === 'pdf') {
      if (!this.pdfjsLib) {
        // 고정 버전 pdf.js (4.2.67) 지연 로드
        this.pdfjsLib = await import('https://unpkg.com/pdfjs-dist@4.2.67/build/pdf.mjs');
        this.pdfjsLib.GlobalWorkerOptions.workerSrc =
          'https://unpkg.com/pdfjs-dist@4.2.67/build/pdf.worker.mjs';
      }
      const buffer = await file.arrayBuffer();
      const pdf = await this.pdfjsLib.getDocument({ data: buffer }).promise;
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 1.5 });

      const off = document.createElement('canvas');
      off.width = viewport.width;
      off.height = viewport.height;
      await page.render({ canvasContext: off.getContext('2d'), viewport }).promise;

      this.bgImage = off;
      this.canvas.width = off.width;
      this.canvas.height = off.height;
      this.redraw();
      return { type: 'pdf', pages: pdf.numPages };
    }

    // PNG / JPG 등 이미지
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        this.bgImage = img;
        this.canvas.width = img.width;
        this.canvas.height = img.height;
        this.redraw();
        URL.revokeObjectURL(url);
        resolve({ type: 'image' });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('이미지 로드 실패'));
      };
      img.src = url;
    });
  }

  handleClick(e) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    const px = (e.clientX - rect.left) * scaleX;
    const py = (e.clientY - rect.top) * scaleY;

    let detected = null;
    if (this.points.length > 0) {
      const prev = this.points[this.points.length - 1];
      detected = detectIsoAxis(px - prev.px, py - prev.py);
    }

    this.points.push({ px, py, nodeId: null });
    this.redraw();

    if (this.onPointAdded) {
      this.onPointAdded({ px, py, isFirst: this.points.length === 1, detected });
    }
  }

  setLastPointNodeId(nodeId) {
    if (this.points.length > 0) {
      this.points[this.points.length - 1].nodeId = nodeId;
      this.redraw();
    }
  }

  redraw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (this.bgImage) {
      ctx.drawImage(this.bgImage, 0, 0);
    } else {
      ctx.fillStyle = '#0d1117';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.fillStyle = '#6e7f91';
      ctx.font = '15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ISO 도면(PDF / PNG / JPG)을 불러오거나 바로 클릭해 시작하세요.', this.canvas.width / 2, this.canvas.height / 2);
    }

    // 트레이싱 선
    if (this.points.length > 1) {
      ctx.strokeStyle = '#ff5555';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(this.points[0].px, this.points[0].py);
      for (let i = 1; i < this.points.length; i++) {
        ctx.lineTo(this.points[i].px, this.points[i].py);
      }
      ctx.stroke();
    }

    // 점 및 노드 번호 표시
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      ctx.fillStyle = '#f0b429';
      ctx.beginPath();
      ctx.arc(p.px, p.py, 6, 0, Math.PI * 2);
      ctx.fill();

      if (p.nodeId !== null) {
        ctx.fillStyle = '#111827';
        ctx.fillRect(p.px + 8, p.py - 18, 38, 18);
        ctx.fillStyle = '#7ee787';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(String(p.nodeId), p.px + 12, p.py - 5);
      }
    }
  }
}