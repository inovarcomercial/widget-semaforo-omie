'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { avaliar, cfopEsperado } = require('../server/regras');

const agora = '2026-11-30T12:00:00Z';
const hist = (sku, extra = {}) => ({ sku, qtd: 12, preco: 74.5, cfop: '5.403', data: '2026-10-01', ...extra });
const det = (extra = {}) => ({ produto: 'Detergente 5 L', sku: 'DET', tipo: 'quimico', qtd: 12, preco: 74.5, cfop: '5.403', ...extra });

test('CFOP esperado depende do tipo e da UF', () => {
  assert.equal(cfopEsperado('quimico', 'SP', 'SP'), '5.403');
  assert.equal(cfopEsperado('aparelho', 'MG', 'SP'), '6.908');
  assert.equal(cfopEsperado('bonificacao', 'SP', 'SP'), '5.910');
});

test('tudo confere → Verde', () => {
  const r = avaliar({ uf: 'SP', itens: [det()] }, { historico: [hist('DET')], agora });
  assert.equal(r.status, 'verde');
  assert.deepEqual(r.disparos, []);
});

test('R1: diluidor saindo como venda → Urgente', () => {
  const r = avaliar({ uf: 'SP', itens: [det({ sku: 'DIL', produto: 'Diluidor', tipo: 'aparelho', qtd: 1, preco: 0 })] }, {
    historico: [hist('DIL', { qtd: 1, preco: 0, cfop: '5.908' })], agora,
  });
  assert.equal(r.status, 'urgente');
  assert.equal(r.disparos[0].codigo, 'R1');
});

test('R2: CFOP fora da lista → Urgente', () => {
  const r = avaliar({ uf: 'SP', itens: [det({ cfop: '5.102' })] }, { historico: [hist('DET')], agora });
  assert.equal(r.disparos[0].codigo, 'R2');
  assert.equal(r.status, 'urgente');
});

test('R4, R5, R6, R7 → Atenção', () => {
  assert.equal(avaliar({ uf: 'SP', itens: [det({ sku: 'NOVO' })] }, { historico: [hist('DET')], agora }).disparos[0].codigo, 'R4');
  assert.equal(avaliar({ uf: 'SP', itens: [det({ qtd: 40 })] }, { historico: [hist('DET')], agora }).disparos[0].codigo, 'R5');
  assert.equal(avaliar({ uf: 'SP', itens: [det({ preco: 99 })] }, { historico: [hist('DET')], agora }).disparos[0].codigo, 'R6');
  const r7 = avaliar({ uf: 'SP', itens: [det()] }, { historico: [], agora });
  assert.equal(r7.status, 'atencao');
  assert.equal(r7.disparos[0].codigo, 'R7');
});

test('R4 ignora compras fora da janela de histórico', () => {
  const r = avaliar({ uf: 'SP', itens: [det()] }, { historico: [hist('DET', { data: '2024-01-01' }), hist('OUTRO')], agora });
  assert.equal(r.disparos[0].codigo, 'R4');
});

test('P1: vale o alerta mais grave', () => {
  const r = avaliar({ uf: 'SP', itens: [det({ qtd: 40 }), det({ sku: 'DIL', tipo: 'aparelho', cfop: '5.403' })] }, {
    historico: [hist('DET'), hist('DIL', { cfop: '5.908' })], agora,
  });
  assert.equal(r.status, 'urgente');
  assert.equal(r.disparos[0].cor, 'urgente');
  assert.ok(r.disparos.some((d) => d.codigo === 'R5'));
});
