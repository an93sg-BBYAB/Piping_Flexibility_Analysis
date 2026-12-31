import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export class PipeViewer3D {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d1117);

    const w = container.clientWidth || 800;
    const h = container.clientHeight || 600;
    this.camera = new THREE.PerspectiveCamera(45, w / h, 1, 200000);
    this.camera.position.set(8000, 6000, 9000);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(10000, 20000, 10000);
    this.scene.add(dirLight);

    this.grid = new THREE.GridHelper(20000, 20, 0x3b495e, 0x1f2733);
    this.scene.add(this.grid);
    this.scene.add(new THREE.AxesHelper(2000)); // X:Red, Y:Green(수직), Z:Blue

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);

    window.addEventListener('resize', () => this.resize());
    this.animate();
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  clearGroup() {
    while (this.modelGroup.children.length > 0) {
      const obj = this.modelGroup.children[0];
      this.modelGroup.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (obj.material.map) obj.material.map.dispose();
        obj.material.dispose();
      }
    }
  }

  createLabel(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(13,17,23,0.75)';
    ctx.fillRect(0, 0, 128, 64);
    ctx.font = 'bold 34px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 64, 32);

    const texture = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
    sprite.scale.set(600, 300, 1);
    return sprite;
  }

  renderModel(model) {
    this.clearGroup();
    const radius = (model.properties?.pipe?.od || 300) / 2;
    const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));

    // Elements
    for (const el of model.elements) {
      const n1 = nodeMap.get(el.from);
      const n2 = nodeMap.get(el.to);
      if (!n1 || !n2) continue;

      const p1 = new THREE.Vector3(n1.x, n1.y, n1.z);
      const p2 = new THREE.Vector3(n2.x, n2.y, n2.z);
      const dir = new THREE.Vector3().subVectors(p2, p1);
      const len = dir.length();
      if (len === 0) continue;

      let color = 0x4da3ff;
      if (el.type === 'ELBOW') color = 0xffb84d;
      if (el.type === 'VALVE') color = 0xc084fc;
      if (el.type === 'REDUCER' || el.type === 'TEE') color = 0xf472b6;

      const geom = new THREE.CylinderGeometry(radius, radius, len, 20);
      const mat = new THREE.MeshStandardMaterial({ color, metalness: 0.3, roughness: 0.5 });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.copy(p1).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      this.modelGroup.add(mesh);

      if (el.type === 'VALVE') {
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(radius * 2.6, radius * 2.6, radius * 2.6),
          new THREE.MeshStandardMaterial({ color: 0xc084fc, wireframe: true })
        );
        box.position.copy(mesh.position);
        this.modelGroup.add(box);
      }
    }

    // Nodes & Supports
    for (const n of model.nodes) {
      const pos = new THREE.Vector3(n.x, n.y, n.z);
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 1.05, 16, 16),
        new THREE.MeshStandardMaterial({ color: 0x9fb1c6 })
      );
      sphere.position.copy(pos);
      this.modelGroup.add(sphere);

      const label = this.createLabel(String(n.id));
      label.position.set(n.x, n.y + radius + 350, n.z);
      this.modelGroup.add(label);

      const st = n.support?.type || 'NONE';
      if (st !== 'NONE') {
        let sColor = 0x22d3ee;
        let sGeom = new THREE.OctahedronGeometry(radius * 1.6);
        if (st === 'ANCHOR') {
          sColor = 0xff5555;
          sGeom = new THREE.BoxGeometry(radius * 2.5, radius * 2.5, radius * 2.5);
        } else if (st === 'Y-REST') {
          sColor = 0x34d399;
          sGeom = new THREE.ConeGeometry(radius * 1.6, radius * 2.4, 4);
        }
        const sMesh = new THREE.Mesh(sGeom, new THREE.MeshStandardMaterial({ color: sColor, opacity: 0.85, transparent: true }));
        sMesh.position.set(n.x, n.y - (st === 'Y-REST' ? radius * 1.8 : 0), n.z);
        this.modelGroup.add(sMesh);
      }
    }
  }
}