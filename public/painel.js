'use strict';

(() => {
  const POR_PAGINA = 10;
  const ROTULO = { verde: 'Verde', atencao: 'Atenção', urgente: 'Urgente' };
  const INICIAIS = { Faturamento: 'FT', Supervisor: 'SV', 'Expedição': 'EX' };

  const estado = {
    notas: [],
    selecionada: null,
    pagina: 0,
    novas: new Set(),
    config: { omieUrl: 'https://app.omie.com.br/', papeis: ['Faturamento', 'Supervisor', 'Expedição'] },
    perfil: lerPerfil(),
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    resumo: $('resumo'), linhas: $('linhas'), contagem: $('contagem'), detalhe: $('detalhe'),
    anterior: $('anterior'), proxima: $('proxima'), exportar: $('exportar'),
    busca: $('f-busca'), periodo: $('f-periodo'), status: $('f-status'),
    resposta: $('f-resposta'), cfop: $('f-cfop'), origem: $('f-origem'),
    conexaoPonto: $('conexao-ponto'), conexaoTexto: $('conexao-texto'), avatar: $('avatar'),
    regras: $('regras'),
  };

  // ---------- utilidades ----------
  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function hora(iso) {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  function minutosDesde(iso) {
    return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  }
  function lerPerfil() {
    const daUrl = new URLSearchParams(location.search).get('perfil');
    if (daUrl) localStorage.setItem('semaforo.perfil', daUrl);
    return localStorage.getItem('semaforo.perfil') || 'Supervisor';
  }
  const aguardando = (n) => n.status !== 'verde' && !n.resposta;
  const mesmoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  // ---------- filtros ----------
  function noPeriodo(nota, periodo) {
    const d = new Date(nota.emitidaEm);
    const hoje = new Date();
    if (periodo === 'hoje') return mesmoDia(d, hoje);
    if (periodo === 'ontem') { const o = new Date(hoje); o.setDate(o.getDate() - 1); return mesmoDia(d, o); }
    if (periodo === '7d') { const i = new Date(hoje); i.setHours(0, 0, 0, 0); i.setDate(i.getDate() - 6); return d >= i; }
    if (periodo === 'mes') return d.getFullYear() === hoje.getFullYear() && d.getMonth() === hoje.getMonth();
    return true;
  }

  function filtradas() {
    const termo = el.busca.value.trim().toLowerCase();
    const termoDigitos = termo.replace(/\D/g, '');
    return estado.notas.filter((n) => {
      if (!noPeriodo(n, el.periodo.value)) return false;
      if (el.status.value && n.status !== el.status.value) return false;
      if (el.cfop.value && n.cfop !== el.cfop.value) return false;
      if (el.origem.value && n.origem !== el.origem.value) return false;
      const r = el.resposta.value;
      if (r === 'aguardando' && !aguardando(n)) return false;
      if (r === 'nao-exige' && n.status !== 'verde') return false;
      if ((r === 'Conferido' || r === 'Ciente') && (!n.resposta || n.resposta.tipo !== r)) return false;
      if (termo) {
        const alvo = `${n.numero} ${n.cliente}`.toLowerCase();
        const cnpj = String(n.cnpj || '').replace(/\D/g, '');
        if (!alvo.includes(termo) && !(termoDigitos && cnpj.includes(termoDigitos))) return false;
      }
      return true;
    });
  }

  // ---------- render: resumo ----------
  function renderResumo() {
    const hoje = estado.notas.filter((n) => noPeriodo(n, 'hoje'));
    const total = hoje.length;
    const por = (s) => hoje.filter((n) => n.status === s);
    const verdes = por('verde').length;
    const atencao = por('atencao');
    const urgente = por('urgente');
    const pendentes = hoje.filter(aguardando);
    const maisAntigo = pendentes.reduce((m, n) => Math.max(m, minutosDesde(n.emitidaEm)), 0);
    const primeira = hoje[hoje.length - 1];
    const cartao = (rotulo, valor, nota, bolinha, alerta) => `
      <div class="indicador">
        <span class="indicador__rotulo">${bolinha ? `<span class="bolinha bolinha--${bolinha}"></span>` : ''}${rotulo}</span>
        <span class="indicador__valor${alerta ? ' indicador__valor--alerta' : ''}">${valor}</span>
        <span class="indicador__nota">${nota}</span>
      </div>`;
    el.resumo.innerHTML = [
      cartao('NF-e analisadas hoje', total, primeira ? `desde ${hora(primeira.emitidaEm)}` : 'nenhuma ainda'),
      cartao('Verde', verdes, total ? `${Math.round((verdes / total) * 100)}% do total` : '—', 'verde'),
      cartao('Atenção', atencao.length, `${atencao.filter((n) => n.resposta).length} conferidas`, 'atencao'),
      cartao('Urgente', urgente.length, `${urgente.filter((n) => n.resposta).length} com Ciente`, 'urgente'),
      cartao('Sem resposta', pendentes.length, pendentes.length ? `mais antigo: ${maisAntigo} min` : 'tudo respondido', null, pendentes.length > 0),
    ].join('');
  }

  // ---------- render: tabela ----------
  function celResposta(n) {
    if (n.status === 'verde') return '<span class="resposta--nao-exige">— não exige</span>';
    if (!n.resposta) return `<span class="resposta--aguardando"><span class="ponto"></span>Aguardando · ${minutosDesde(n.emitidaEm)} min</span>`;
    return `<span class="resposta--feita"><b>${esc(n.resposta.tipo)}</b> <span>· ${esc(n.resposta.por)}, ${hora(n.resposta.em)}</span></span>`;
  }

  function renderTabela() {
    const lista = filtradas();
    const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    estado.pagina = Math.min(estado.pagina, paginas - 1);
    const inicio = estado.pagina * POR_PAGINA;
    const pagina = lista.slice(inicio, inicio + POR_PAGINA);

    el.linhas.innerHTML = pagina.length ? pagina.map((n) => `
      <tr data-id="${esc(n.id)}" aria-selected="${n.id === estado.selecionada}"${estado.novas.has(n.id) ? ' class="nova"' : ''}>
        <td class="cel--suave cel--num">${hora(n.emitidaEm)}</td>
        <td class="cel--nf"><a href="#detalhe" data-id="${esc(n.id)}">${esc(n.numero)}</a></td>
        <td>${esc(n.cliente)}</td>
        <td>${esc(n.uf)}</td>
        <td class="cel--num">${esc(n.cfop)}</td>
        <td class="cel--suave">${esc(n.origem === 'CRM Velis' ? 'Velis' : n.origem)}</td>
        <td><span class="etiqueta etiqueta--${n.status}">${ROTULO[n.status]}</span></td>
        <td>${celResposta(n)}</td>
      </tr>`).join('')
      : '<tr><td colspan="8" class="cel--vazio">Nenhuma nota com esses filtros.</td></tr>';
    estado.novas.clear();

    const rotuloPeriodo = { hoje: 'de hoje', ontem: 'de ontem', '7d': 'dos últimos 7 dias', mes: 'deste mês', tudo: 'no total' }[el.periodo.value];
    el.contagem.textContent = lista.length
      ? `Mostrando ${inicio + 1}–${inicio + pagina.length} de ${lista.length} notas ${rotuloPeriodo}`
      : `0 notas ${rotuloPeriodo}`;
    el.anterior.disabled = estado.pagina === 0;
    el.proxima.disabled = estado.pagina >= paginas - 1;
  }

  // ---------- render: detalhe ----------
  function renderDetalhe() {
    const n = estado.notas.find((x) => x.id === estado.selecionada);
    if (!n) {
      el.detalhe.innerHTML = '<p class="detalhe__vazio">Selecione uma nota na lista para ver o detalhe.</p>';
      return;
    }
    const principal = n.disparos[0];
    const blocoRegra = n.status === 'verde'
      ? `<div class="disparo disparo--verde"><span class="disparo__rotulo">NENHUMA REGRA DISPAROU</span><span class="disparo__texto">Tudo confere: pode faturar.</span></div>`
      : `<div class="disparo disparo--${n.status}">
          <span class="disparo__rotulo">REGRA QUE DISPAROU</span>
          <span class="disparo__nome">${esc(principal.codigo)} · ${esc(principal.nome)}</span>
          <span class="disparo__texto">${esc(principal.detalhe)}</span>
          ${n.disparos.length > 1 ? `<span class="disparo__texto">+${n.disparos.length - 1} outra(s): ${n.disparos.slice(1).map((d) => esc(d.codigo)).join(', ')}</span>` : ''}
        </div>`;
    const itens = n.itens.map((i) => `
      <tr><td>${esc(i.produto)}</td><td class="dir">${esc(i.qtd)} ${esc(i.un || 'un')}</td><td class="cfop${i.divergente ? ' cfop--erro' : ''}">${esc(i.cfop)}</td></tr>`).join('');
    // Os textos do histórico são gerados pelo servidor (sem dados livres), por isso entram como HTML.
    const historico = n.historico.map((h) => `
      <li><span class="marco marco--${esc(h.tipo)}"></span><span class="linha-tempo__texto"><span class="linha-tempo__hora">${hora(h.em)}</span><span class="linha-tempo__desc">${h.texto}</span></span></li>`).join('');
    const tipoResposta = n.status === 'urgente' ? 'Ciente' : 'Conferido';
    const botaoResposta = aguardando(n)
      ? `<button type="button" class="botao botao--${n.status === 'urgente' ? 'urgente' : 'alerta'}" id="responder">Marcar ${tipoResposta} como ${esc(estado.perfil)}</button>`
      : '';

    el.detalhe.innerHTML = `
      <div class="detalhe__topo">
        <div class="detalhe__ident">
          <span class="detalhe__meta">NF-e ${esc(n.numero)} · ${hora(n.emitidaEm)}</span>
          <h2>${esc(n.cliente)}</h2>
          <span class="detalhe__sub">${esc(n.uf)} · origem ${esc(n.origem)}</span>
        </div>
        <span class="etiqueta etiqueta--${n.status}">${ROTULO[n.status]}</span>
      </div>
      ${blocoRegra}
      <div class="bloco">
        <h3>Itens</h3>
        <table class="itens">
          <thead><tr><th>Produto</th><th class="dir">Qtd</th><th class="cfop">CFOP</th></tr></thead>
          <tbody>${itens}</tbody>
        </table>
      </div>
      <div class="bloco bloco--hist">
        <h3>Histórico</h3>
        <ol class="linha-tempo">${historico}</ol>
      </div>
      <div class="acoes">
        ${botaoResposta}
        <a class="botao botao--primario" href="${esc(estado.config.omieUrl)}" target="_blank" rel="noopener">Abrir no Omie</a>
      </div>`;

    const btn = $('responder');
    if (btn) btn.addEventListener('click', () => responder(n.id, btn));
  }

  function renderTudo() {
    renderResumo();
    renderTabela();
    renderDetalhe();
  }

  // ---------- ações ----------
  async function responder(id, btn) {
    btn.disabled = true;
    try {
      const r = await fetch(`/api/notas/${encodeURIComponent(id)}/resposta`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ por: estado.perfil }),
      });
      const corpo = await r.json();
      if (!r.ok) throw new Error(corpo.erro || 'Falha ao responder');
      atualizarNota(corpo.nota);
    } catch (e) {
      btn.disabled = false;
      alert(e.message);
    }
  }

  function selecionar(id) {
    estado.selecionada = id;
    renderTabela();
    renderDetalhe();
  }

  function exportarCsv() {
    const cab = ['Data', 'Hora', 'NF-e', 'Cliente', 'CNPJ', 'UF', 'CFOP', 'Origem', 'Status', 'Regra', 'Resposta', 'Respondido por', 'Respondido em'];
    const linhas = filtradas().map((n) => [
      new Date(n.emitidaEm).toLocaleDateString('pt-BR'), hora(n.emitidaEm), n.numero, n.cliente, n.cnpj, n.uf, n.cfop, n.origem,
      ROTULO[n.status], n.disparos[0] ? `${n.disparos[0].codigo} ${n.disparos[0].nome}` : '',
      n.status === 'verde' ? 'Não exige' : (n.resposta ? n.resposta.tipo : 'Aguardando'),
      n.resposta ? n.resposta.por : '', n.resposta ? hora(n.resposta.em) : '',
    ]);
    const csv = [cab, ...linhas]
      .map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';'))
      .join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `semaforo-nfe-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ---------- dados ----------
  function atualizarNota(nota) {
    const i = estado.notas.findIndex((n) => n.id === nota.id);
    if (i >= 0) estado.notas[i] = nota;
    else {
      estado.notas.unshift(nota);
      estado.novas.add(nota.id);
    }
    estado.notas.sort((a, b) => b.emitidaEm.localeCompare(a.emitidaEm));
    renderTudo();
  }

  function escolherInicial() {
    const pendente = estado.notas.find(aguardando);
    const alerta = estado.notas.find((n) => n.status !== 'verde');
    const n = pendente || alerta || estado.notas[0];
    estado.selecionada = n ? n.id : null;
  }

  async function carregar() {
    const [cfg, dados] = await Promise.all([
      fetch('/api/config').then((r) => r.json()).catch(() => null),
      fetch('/api/notas').then((r) => r.json()),
    ]);
    if (cfg) estado.config = cfg;
    $('selo-simulacao').hidden = !estado.config.simulacao;
    document.title = `${estado.config.simulacao ? '[Simulação] ' : ''}Semáforo de Expedição — Registros de NF-e`;
    estado.notas = dados.notas;
    if (!estado.selecionada || !estado.notas.some((n) => n.id === estado.selecionada)) escolherInicial();
    renderTudo();
  }

  function conectar() {
    const fonte = new EventSource('/api/eventos');
    const status = (ok, texto) => {
      el.conexaoPonto.className = `ponto ${ok ? 'ponto--ok' : 'ponto--erro'}`;
      el.conexaoTexto.textContent = texto;
    };
    fonte.addEventListener('pronto', () => {
      status(true, estado.config.simulacao ? 'Dados simulados · sem Omie' : 'Webhook Omie conectado');
      carregar(); // ressincroniza após reconexão
    });
    fonte.addEventListener('nota', (e) => atualizarNota(JSON.parse(e.data)));
    fonte.onerror = () => status(false, 'Sem conexão com o servidor');
  }

  async function carregarRegras() {
    const { regras } = await fetch('/api/regras').then((r) => r.json());
    const origem = { resumo: 'do resumo executivo', equipe: 'definida pela equipe', nova: 'sugestão nova' };
    el.regras.innerHTML = regras.map((r, i) => `
      <tr>
        <td class="cel--suave">${i + 1}</td>
        <td><span class="etiqueta etiqueta--grande etiqueta--${r.cor}">${r.cor === 'urgente' ? 'Vermelho' : r.cor === 'atencao' ? 'Amarelo' : 'Verde'}</span></td>
        <td><span class="regra__nome"><b>${esc(r.nome)}</b><span class="regra__origem${r.origem === 'nova' ? ' regra__origem--nova' : ''}">${origem[r.origem]}</span></span></td>
        <td>${esc(r.criterio)}</td>
        <td><b>${esc(r.limite)}</b></td>
      </tr>`).join('');
  }

  // ---------- rotas ----------
  function rota() {
    const atual = ['registros', 'regras', 'usuarios'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'registros';
    for (const nome of ['registros', 'regras', 'usuarios']) {
      $(`view-${nome}`).hidden = nome !== atual;
    }
    document.querySelectorAll('.nav a').forEach((a) => {
      if (a.dataset.rota === atual) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (atual === 'regras' && !el.regras.children.length) carregarRegras();
  }

  // ---------- eventos ----------
  el.linhas.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    e.preventDefault();
    selecionar(tr.dataset.id);
    if (e.target.closest('a')) el.detalhe.focus();
  });
  for (const campo of [el.busca, el.periodo, el.status, el.resposta, el.cfop, el.origem]) {
    campo.addEventListener(campo.tagName === 'INPUT' ? 'input' : 'change', () => {
      estado.pagina = 0;
      renderTabela();
    });
  }
  el.anterior.addEventListener('click', () => { estado.pagina -= 1; renderTabela(); });
  el.proxima.addEventListener('click', () => { estado.pagina += 1; renderTabela(); });
  el.exportar.addEventListener('click', exportarCsv);
  window.addEventListener('hashchange', (e) => {
    if (location.hash === '#detalhe') { history.replaceState(null, '', e.oldURL); return; }
    rota();
  });

  // Abrir direto numa nota: /?nota=<id> (usado pelo botão "Ver pedido" do widget).
  const notaDaUrl = new URLSearchParams(location.search).get('nota');
  if (notaDaUrl) estado.selecionada = notaDaUrl;

  el.avatar.textContent = INICIAIS[estado.perfil] || estado.perfil.slice(0, 2).toUpperCase();
  el.avatar.title = estado.perfil;
  setInterval(() => { renderResumo(); renderTabela(); }, 30000); // "Aguardando · N min"
  rota();
  carregar().then(conectar);
})();
