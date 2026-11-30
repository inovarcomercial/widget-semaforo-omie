'use strict';

// Dados de exemplo (mesmas notas do quadro "Painel web") e um gerador de notas
// para ver o widget reagir sem o webhook real do Omie.

const store = require('./store');

const min = (n) => new Date(Date.now() - n * 60000).toISOString();

const evt = (m, tipo, texto) => ({ em: min(m), tipo, texto });

function chegou(m, status, regra) {
  const h = [evt(m + 1, 'neutro', 'NF-e autorizada no Omie (webhook recebido)')];
  if (status === 'verde') {
    h.push(evt(m, 'verde', 'Motor de regras: <b>Verde</b>, nenhuma regra disparou'));
  } else {
    h.push(evt(m, status, `Motor de regras: <b>${status === 'urgente' ? 'Urgente' : 'Atenção'}</b> pela regra ${regra}`));
    h.push(evt(m, 'neutro', 'Alerta enviado a Faturamento, Supervisor e Expedição'));
  }
  return h;
}

const R = {
  R1: { codigo: 'R1', cor: 'urgente', nome: 'CFOP × tipo de produto' },
  R4: { codigo: 'R4', cor: 'atencao', nome: 'Produto inédito para o CNPJ' },
  R5: { codigo: 'R5', cor: 'atencao', nome: 'Quantidade fora da média' },
  R6: { codigo: 'R6', cor: 'atencao', nome: 'Preço fora da média' },
};

const detergente = (cfop, qtd = 12) => ({ produto: 'Detergente concentrado 5 L', sku: 'DET-5L', qtd, un: 'un', cfop });

function semear() {
  const verde = (numero, m, cliente, uf, cfop, origem) => store.registrar({
    numero, emitidaEm: min(m), cliente, uf, cfop, origem, status: 'verde',
    itens: [detergente(cfop)], historico: chegou(m, 'verde'),
  });

  store.registrar({
    numero: '000122', emitidaEm: min(54), cliente: 'Cliente Exemplo C', uf: 'PR', cfop: '6.908', origem: 'CRM Velis', status: 'verde',
    itens: [{ produto: 'Diluidor automático', sku: 'DIL-AUT', qtd: 1, un: 'un', cfop: '6.908' }], historico: chegou(54, 'verde'),
  });
  store.registrar({
    numero: '000123', emitidaEm: min(45), cliente: 'Cliente Exemplo A', uf: 'SP', cfop: '5.403', origem: 'WhatsApp', status: 'atencao',
    disparos: [{ ...R.R4, sku: 'DES-5L', detalhe: 'Desengordurante 5 L: produto nunca comprado por este CNPJ.' }],
    itens: [detergente('5.403'), { produto: 'Desengordurante 5 L', sku: 'DES-5L', qtd: 4, un: 'un', cfop: '5.403', divergente: true }],
    resposta: { tipo: 'Conferido', por: 'Faturamento', em: min(42) },
    historico: [...chegou(45, 'atencao', 'R4'), evt(42, 'resposta', '<b>Conferido</b> — Faturamento')],
  });
  verde('000125', 38, 'Cliente Exemplo D', 'SP', '5.403', 'CRM Velis');
  store.registrar({
    numero: '000126', emitidaEm: min(31), cliente: 'Cliente Exemplo E', uf: 'SP', cfop: '5.403', origem: 'WhatsApp', status: 'atencao',
    disparos: [{ ...R.R5, sku: 'DET-5L', detalhe: 'Detergente concentrado 5 L: 40 un, média 12.0 (+233%).' }],
    itens: [{ ...detergente('5.403', 40), divergente: true }],
    resposta: { tipo: 'Conferido', por: 'Supervisor', em: min(28) },
    historico: [...chegou(31, 'atencao', 'R5'), evt(28, 'resposta', '<b>Conferido</b> — Supervisor')],
  });
  store.registrar({
    numero: '000127', emitidaEm: min(19), cliente: 'Cliente Exemplo F', uf: 'RJ', cfop: '5.910', origem: 'CRM Velis', status: 'urgente',
    disparos: [{ ...R.R1, sku: 'AMO-1L', detalhe: 'Amostra sanitizante 1 L saiu com 5.910. Esperado: 6.910 (cliente de fora do estado).' }],
    itens: [{ produto: 'Amostra sanitizante 1 L', sku: 'AMO-1L', qtd: 2, un: 'un', cfop: '5.910', divergente: true }],
    historico: chegou(19, 'urgente', 'R1'),
  });
  verde('000128', 14, 'Cliente Exemplo G', 'SP', '5.910', 'WhatsApp');
  store.registrar({
    numero: '000124', emitidaEm: min(10), cliente: 'Cliente Exemplo B', uf: 'SP', cfop: '5.403', origem: 'WhatsApp', status: 'urgente',
    disparos: [{ ...R.R1, sku: 'DIL-AUT', detalhe: 'Diluidor automático saiu com 5.403 (venda). Esperado: 5.908 (comodato).' }],
    itens: [detergente('5.403'), { produto: 'Diluidor automático', sku: 'DIL-AUT', qtd: 1, un: 'un', cfop: '5.403', divergente: true }],
    resposta: { tipo: 'Ciente', por: 'Faturamento', em: min(7) },
    historico: [...chegou(10, 'urgente', 'R1'), evt(7, 'resposta', '<b>Ciente</b> — Faturamento')],
  });
  store.registrar({
    numero: '000129', emitidaEm: min(7), cliente: 'Cliente Exemplo H', uf: 'SP', cfop: '5.908', origem: 'CRM Velis', status: 'verde',
    itens: [{ produto: 'Diluidor automático', sku: 'DIL-AUT', qtd: 1, un: 'un', cfop: '5.908' }], historico: chegou(7, 'verde'),
  });
  store.registrar({
    numero: '000130', emitidaEm: min(3), cliente: 'Cliente Exemplo I', uf: 'MG', cfop: '6.403', origem: 'CRM Velis', status: 'atencao',
    disparos: [{ ...R.R6, sku: 'DET-5L', detalhe: 'Detergente concentrado 5 L: preço 98.00, média 74.50 (+32%).' }],
    itens: [{ ...detergente('6.403', 10), divergente: true }],
    historico: chegou(3, 'atencao', 'R6'),
  });
  verde('000131', 1, 'Cliente Exemplo J', 'SP', '5.403', 'WhatsApp');
}

// ---- Gerador: uma nota nova a cada intervalo, passando pelo motor de regras ----

const CATALOGO = [
  { produto: 'Detergente concentrado 5 L', sku: 'DET-5L', tipo: 'quimico', preco: 74.5 },
  { produto: 'Desengordurante 5 L', sku: 'DES-5L', tipo: 'quimico', preco: 89.9 },
  { produto: 'Sanitizante 1 L', sku: 'SAN-1L', tipo: 'quimico', preco: 32.0 },
  { produto: 'Diluidor automático', sku: 'DIL-AUT', tipo: 'aparelho', preco: 0 },
  { produto: 'Amostra sanitizante 1 L', sku: 'AMO-1L', tipo: 'bonificacao', preco: 0 },
];
const UFS = ['SP', 'SP', 'SP', 'MG', 'RJ', 'PR'];
const sorteio = (arr) => arr[Math.floor(Math.random() * arr.length)];

let proximoNumero = 132;
let letra = 10; // "Cliente Exemplo K" em diante

function gerarNota() {
  const uf = sorteio(UFS);
  const pref = uf === 'SP' ? '5' : '6';
  const final = { quimico: '403', aparelho: '908', bonificacao: '910' };
  const escolhidos = [...CATALOGO].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * 2));
  const sorte = Math.random();
  const itens = escolhidos.map((p) => ({
    produto: p.produto, sku: p.sku, tipo: p.tipo,
    qtd: p.tipo === 'aparelho' ? 1 : 12, preco: p.preco,
    cfop: `${pref}.${final[p.tipo]}`,
  }));
  // ~25% das notas com algum problema, para o widget ter o que mostrar.
  if (sorte < 0.1) itens[0].cfop = `${pref}.403` === itens[0].cfop ? `${pref}.908` : `${pref}.403`; // R1 → Urgente
  else if (sorte < 0.25) itens[0].qtd = itens[0].qtd * 3; // R5 → Atenção
  const historicoCliente = escolhidos.map((p) => ({
    sku: p.sku, qtd: p.tipo === 'aparelho' ? 1 : 12, preco: p.preco,
    cfop: `${pref}.${final[p.tipo]}`, data: min(60 * 24 * 30),
  }));
  const nome = `Cliente Exemplo ${String.fromCharCode(65 + (letra++ % 26))}`;
  return store.analisar({
    numero: String(proximoNumero++).padStart(6, '0'),
    cliente: nome,
    uf,
    origem: Math.random() < 0.5 ? 'WhatsApp' : 'CRM Velis',
    itens,
    historicoCliente,
  });
}

function iniciarGerador(segundos) {
  return setInterval(gerarNota, segundos * 1000).unref();
}

module.exports = { semear, gerarNota, iniciarGerador };
