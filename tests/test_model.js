import assert from 'node:assert/strict';
import { createSampleModel, getElementLength, validateModel } from '../js/model.js';

const sample = createSampleModel();
assert.equal(validateModel(sample).valid, true, '예시 모델은 유효해야 함');
assert.equal(getElementLength(sample, sample.elements[0]), 3000, '10-20 길이는 3000mm');
assert.equal(getElementLength(sample, sample.elements[1]), 4000, '20-30 길이는 4000mm');

sample.elements.push({ id: 99, from: 10, to: 999, type: 'PIPE', bendRadius: 0, weight: 0 });
const invalid = validateModel(sample);
assert.equal(invalid.valid, false, '존재하지 않는 노드 참조 시 실패해야 함');

console.log('model.js 테스트 통과');