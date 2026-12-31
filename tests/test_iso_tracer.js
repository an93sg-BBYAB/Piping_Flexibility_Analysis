import assert from 'node:assert/strict';
import { detectIsoAxis, computeNextCoord } from '../js/iso_tracer.js';

assert.equal(detectIsoAxis(0, -100).axis.key, '+Y', '화면 위쪽은 +Y');
assert.equal(detectIsoAxis(0, 100).axis.key, '-Y', '화면 아래쪽은 -Y');
assert.equal(detectIsoAxis(86.6, 50).axis.key, '+X', '우하 30도는 +X');
assert.equal(detectIsoAxis(-86.6, 50).axis.key, '+Z', '좌하 150도는 +Z');
assert.deepEqual(
  computeNextCoord({ x: 0, y: 3000, z: 0 }, '+X', 1500),
  { x: 1500, y: 3000, z: 0 },
  '+X 1500mm 이동 좌표 검증'
);

console.log('iso_tracer.js 테스트 통과');