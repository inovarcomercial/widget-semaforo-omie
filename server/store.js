'use strict';

// Armazenamento em memória das notas analisadas + eventos para quem estiver ouvindo.
// Troque por um banco quando o motor for para a nuvem (Frente B).

const { EventEmitter } = require('node:events');
const { avaliar } = require('./regras');

const eventos = new EventEmitter();
eventos.setMaxListeners(0);

const notas = new Map();
let seq = 0;

const PAPEIS = ['Faturamento', 'Supervisor', 'Expedição'];

function listar() {
  return [...notas.values()].sort((a, b) => b.emitidaEm.localeCompare(a.emitidaEm));
}

function obter(id) {
  return notas.get(id) || null;
}

function salvar(nota) {
  notas.set(nota.id, nota);
  eventos.emit('nota', nota);
  return nota;
}

/**
 * Registra uma nota já classificada (usado pela carga de exemplo).
 */
function registrar(dados) {
  const id = dados.id || `n${++seq}`;
  const nota = {
    id,
    numero: dados.numero,
    emitidaEm: dados.emitidaEm || new Date().toISOString(),
    cliente: dados.cliente,
    cnpj: dados.cnpj || '',
    uf: dados.uf,
    origem: dados.origem,
    cfop: dados.cfop || (dados.itens && dados.itens[0] && dados.itens[0].cfop) || '',
    status: dados.status || 'verde',
    disparos: dados.disparos || [],
    itens: dados.itens || [],
    resposta: dados.resposta || null,
    historico: dados.historico || [],
  };
  return salvar(nota);
}

/**
 * Recebe um pedido/NF-e, roda o motor de regras e registra o resultado.
 * @param {object} entrada { numero, cliente, cnpj, uf, origem, itens, historicoCliente? }
 */
function analisar(entrada, ctx = {}) {
  const agora = ctx.agora ? new Date(ctx.agora) : new Date();
  const { status, disparos } = avaliar(entrada, {
    ufEmpresa: ctx.ufEmpresa || process.env.UF_EMPRESA || 'SP',
    historico: entrada.historicoCliente || [],
    agora,
  });
  const skusComProblema = new Set(disparos.filter((d) => d.cor === status).map((d) => d.sku));
  const itens = (entrada.itens || []).map((i) => ({
    produto: i.produto,
    sku: i.sku,
    qtd: i.qtd,
    un: i.un || 'un',
    cfop: i.cfop,
    divergente: status !== 'verde' && skusComProblema.has(i.sku),
  }));
  const principal = disparos[0];
  const historico = [{ em: agora.toISOString(), tipo: 'neutro', texto: 'NF-e autorizada no Omie (webhook recebido)' }];
  if (status === 'verde') {
    historico.push({ em: agora.toISOString(), tipo: 'verde', texto: 'Motor de regras: <b>Verde</b>, nenhuma regra disparou' });
  } else {
    const rotulo = status === 'urgente' ? 'Urgente' : 'Atenção';
    historico.push({ em: agora.toISOString(), tipo: status, texto: `Motor de regras: <b>${rotulo}</b> pela regra ${principal.codigo}` });
    historico.push({ em: agora.toISOString(), tipo: 'neutro', texto: `Alerta enviado a ${PAPEIS.join(', ').replace(/, ([^,]*)$/, ' e $1')}` });
  }
  const cfopFoco = (itens.find((i) => i.divergente) || itens[0] || {}).cfop;
  return registrar({
    numero: entrada.numero,
    emitidaEm: agora.toISOString(),
    cliente: entrada.cliente,
    cnpj: entrada.cnpj,
    uf: entrada.uf,
    origem: entrada.origem,
    cfop: cfopFoco,
    status,
    disparos,
    itens,
    historico,
  });
}

/**
 * Marca "Conferido" (Atenção) ou "Ciente" (Urgente). Registra quem e quando.
 */
function responder(id, por) {
  const nota = notas.get(id);
  if (!nota) return { erro: 'Nota não encontrada', codigo: 404 };
  if (nota.status === 'verde') return { erro: 'Nota Verde não exige resposta', codigo: 400 };
  if (nota.resposta) return { nota };
  if (!PAPEIS.includes(por)) return { erro: `Quem responde deve ser um de: ${PAPEIS.join(', ')}`, codigo: 400 };
  const tipo = nota.status === 'urgente' ? 'Ciente' : 'Conferido';
  const em = new Date().toISOString();
  nota.resposta = { tipo, por, em };
  nota.historico = [...nota.historico, { em, tipo: 'resposta', texto: `<b>${tipo}</b> — ${por}` }];
  return { nota: salvar(nota) };
}

module.exports = { eventos, listar, obter, registrar, analisar, responder, PAPEIS };
