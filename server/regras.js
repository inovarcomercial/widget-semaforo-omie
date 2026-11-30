'use strict';

// Motor de regras do semáforo (quadro "Regras do semáforo — validar").
// Só classifica: nunca trava nenhuma ação no Omie.

const CFOP_PERMITIDOS = ['5.403', '6.403', '5.910', '6.910', '5.908', '6.908'];

// Tipo de operação do item → final do CFOP esperado.
const FINAL_POR_TIPO = {
  quimico: '403',     // venda de químicos
  aparelho: '908',    // diluidores etc. (comodato)
  bonificacao: '910', // bonificação
};

const LIMITE_VARIACAO = 0.2;      // > 20% da média (R5, R6)
const JANELA_HISTORICO_MESES = 12; // R4: 6 ou 12 meses (a validar)

const GRAVIDADE = { verde: 0, atencao: 1, urgente: 2 };

const REGRAS = [
  { codigo: 'R1', cor: 'urgente', nome: 'CFOP × tipo de produto', origem: 'resumo', criterio: 'Cada tipo de operação tem um CFOP esperado: químicos → 5.403; aparelhos (diluidores) → 5.908 (comodato); bonificação → 5.910. Cliente de fora do estado: 6.403 / 6.908 / 6.910.', limite: 'tabela produto → CFOP' },
  { codigo: 'R2', cor: 'urgente', nome: 'CFOP fora da lista permitida', origem: 'equipe', criterio: 'Qualquer CFOP diferente de 5.403, 6.403, 5.910, 6.910, 5.908 ou 6.908 (distribuidora, sem operação de indústria).', limite: '6 CFOPs permitidos' },
  { codigo: 'R3', cor: 'atencao', nome: 'CFOP diferente do histórico', origem: 'nova', criterio: 'CFOP diferente do último usado para este cliente e este produto.', limite: '—' },
  { codigo: 'R4', cor: 'atencao', nome: 'Produto inédito para o CNPJ', origem: 'resumo', criterio: 'SKU que o cliente não comprou dentro da janela de histórico.', limite: `janela: ${JANELA_HISTORICO_MESES} meses` },
  { codigo: 'R5', cor: 'atencao', nome: 'Quantidade fora da média', origem: 'resumo', criterio: 'Quantidade do item difere da média do cliente para esse SKU.', limite: '> 20%' },
  { codigo: 'R6', cor: 'atencao', nome: 'Preço fora da média', origem: 'resumo', criterio: 'Preço unitário difere da média do cliente para esse SKU.', limite: '> 20%' },
  { codigo: 'R7', cor: 'atencao', nome: 'Cliente sem histórico', origem: 'nova', criterio: 'Primeira compra do CNPJ: não há com o que comparar.', limite: '—' },
  { codigo: 'R8', cor: 'verde', nome: 'Tudo confere', origem: 'resumo', criterio: 'Nenhuma das regras acima disparou.', limite: '—' },
];

const regraPorCodigo = Object.fromEntries(REGRAS.map((r) => [r.codigo, r]));

function cfopEsperado(tipo, ufCliente, ufEmpresa) {
  const final = FINAL_POR_TIPO[tipo];
  if (!final) return null;
  return `${ufCliente === ufEmpresa ? '5' : '6'}.${final}`;
}

function media(valores) {
  return valores.reduce((s, v) => s + v, 0) / valores.length;
}

function fmtPct(v) {
  return `${Math.round(v * 100)}%`;
}

/**
 * Avalia uma nota/pedido.
 * @param {object} nota  { uf, itens: [{ sku, produto, tipo, qtd, preco, cfop }] }
 * @param {object} ctx   { ufEmpresa, historico: [{ sku, qtd, preco, cfop, data }], agora }
 * @returns {{ status: 'verde'|'atencao'|'urgente', disparos: Array }}
 */
function avaliar(nota, ctx = {}) {
  const ufEmpresa = ctx.ufEmpresa || 'SP';
  const agora = ctx.agora ? new Date(ctx.agora) : new Date();
  const inicioJanela = new Date(agora);
  inicioJanela.setMonth(inicioJanela.getMonth() - JANELA_HISTORICO_MESES);
  const historico = (ctx.historico || []).filter((h) => !h.data || new Date(h.data) >= inicioJanela);

  const disparos = [];
  const disparar = (codigo, item, detalhe) => {
    disparos.push({ ...pick(regraPorCodigo[codigo]), sku: item && item.sku, detalhe });
  };

  if (historico.length === 0) {
    disparar('R7', null, 'Primeira compra deste CNPJ: não há histórico para comparar.');
  }

  for (const item of nota.itens || []) {
    const esperado = cfopEsperado(item.tipo, nota.uf, ufEmpresa);
    if (!CFOP_PERMITIDOS.includes(item.cfop)) {
      disparar('R2', item, `${item.produto} saiu com ${item.cfop}, fora da lista permitida.`);
    } else if (esperado && item.cfop !== esperado) {
      disparar('R1', item, `${item.produto} saiu com ${item.cfop}. Esperado: ${esperado}.`);
    }

    if (historico.length === 0) continue;
    const doSku = historico.filter((h) => h.sku === item.sku);
    if (doSku.length === 0) {
      disparar('R4', item, `${item.produto}: produto nunca comprado por este CNPJ.`);
      continue;
    }
    const ultimo = [...doSku].sort((a, b) => String(b.data).localeCompare(String(a.data)))[0];
    if (ultimo.cfop && ultimo.cfop !== item.cfop) {
      disparar('R3', item, `${item.produto}: CFOP ${item.cfop}, último usado ${ultimo.cfop}.`);
    }
    const mQtd = media(doSku.map((h) => h.qtd));
    if (mQtd > 0 && Math.abs(item.qtd - mQtd) / mQtd > LIMITE_VARIACAO) {
      disparar('R5', item, `${item.produto}: ${item.qtd} un, média ${mQtd.toFixed(1)} (${fmtPct((item.qtd - mQtd) / mQtd)}).`);
    }
    const mPreco = media(doSku.map((h) => h.preco));
    if (mPreco > 0 && Math.abs(item.preco - mPreco) / mPreco > LIMITE_VARIACAO) {
      disparar('R6', item, `${item.produto}: preço ${item.preco.toFixed(2)}, média ${mPreco.toFixed(2)} (${fmtPct((item.preco - mPreco) / mPreco)}).`);
    }
  }

  // P1: vale o alerta mais grave (Urgente > Atenção > Verde).
  disparos.sort((a, b) => GRAVIDADE[b.cor] - GRAVIDADE[a.cor]);
  const status = disparos.length ? disparos[0].cor : 'verde';
  return { status, disparos };
}

function pick(regra) {
  return { codigo: regra.codigo, cor: regra.cor, nome: regra.nome };
}

module.exports = {
  CFOP_PERMITIDOS,
  REGRAS,
  GRAVIDADE,
  LIMITE_VARIACAO,
  JANELA_HISTORICO_MESES,
  cfopEsperado,
  avaliar,
};
