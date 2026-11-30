'use strict';

(() => {
  const GRAVIDADE = { verde: 0, atencao: 1, urgente: 2 };
  const INTERVALO_SOM_URGENTE = 4000;
  const ITENS_NA_FILA = 8;

  // Ponte com o Electron (preload). No navegador comum, cai para window.open.
  const ponte = window.semaforo || {
    redimensionar() {},
    abrirExterno(url) { window.open(url, '_blank', 'noopener'); },
    menu() {},
  };

  const params = new URLSearchParams(location.search);
  const estado = {
    notas: [],
    config: { omieUrl: 'https://app.omie.com.br/' },
    perfil: params.get('perfil') || 'Faturamento',
    modo: 'auto', // auto | fila | recolhido
    recolhidosAte: new Set(), // alertas Atenção que o usuário recolheu
    conectado: false,
    vistos: new Set(),
    enviando: false,
  };

  const raiz = document.getElementById('raiz');

  // ---------- utilidades ----------
  const hoje = (iso) => new Date(iso).toDateString() === new Date().toDateString();
  const aguardando = (n) => n.status !== 'verde' && !n.resposta;
  const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  function quando(iso) {
    const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return 'agora';
    if (m < 60) return `há ${m} min`;
    return `há ${Math.floor(m / 60)} h`;
  }
  function clonar(id) {
    return document.getElementById(id).content.firstElementChild.cloneNode(true);
  }
  function campo(no, nome) {
    return no.querySelector(`[data-campo="${nome}"]`);
  }

  function pendentes() {
    return estado.notas
      .filter(aguardando)
      .sort((a, b) => (GRAVIDADE[b.status] - GRAVIDADE[a.status]) || a.emitidaEm.localeCompare(b.emitidaEm));
  }

  // ---------- som (Web Audio, sem arquivos) ----------
  let audio;
  function bipe(freqs, dur = 0.14) {
    try {
      audio = audio || new AudioContext();
      if (audio.state === 'suspended') audio.resume();
      let t = audio.currentTime;
      for (const f of freqs) {
        const osc = audio.createOscillator();
        const gan = audio.createGain();
        osc.type = 'sine';
        osc.frequency.value = f;
        gan.gain.setValueAtTime(0.0001, t);
        gan.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
        gan.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(gan).connect(audio.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
        t += dur + 0.05;
      }
    } catch { /* sem áudio disponível */ }
  }
  const somAtencao = () => bipe([880, 1175]);
  const somUrgente = () => bipe([988, 740, 988, 740], 0.16);

  // Som repete até alguém marcar Ciente.
  setInterval(() => {
    if (estado.notas.some((n) => n.status === 'urgente' && aguardando(n))) somUrgente();
  }, INTERVALO_SOM_URGENTE);

  // ---------- render ----------
  function render() {
    const fila = pendentes();
    const urgentes = fila.filter((n) => n.status === 'urgente');
    const visiveis = fila.filter((n) => n.status === 'urgente' || !estado.recolhidosAte.has(n.id));

    let no;
    if (urgentes.length) {
      // Urgente fica em destaque até alguém marcar Ciente: não recolhe.
      no = renderAlerta(urgentes[0], fila.length - 1);
    } else if (estado.modo === 'fila') {
      no = renderFila();
    } else if (visiveis.length && estado.modo !== 'recolhido') {
      no = renderAlerta(visiveis[0], fila.length - 1);
    } else {
      no = renderPilula(fila);
    }
    raiz.replaceChildren(no);
    medir();
  }

  function renderPilula(fila) {
    const no = clonar('t-pilula');
    const ponto = campo(no, 'ponto');
    const total = estado.notas.filter((n) => hoje(n.emitidaEm)).length;
    if (!estado.conectado) {
      ponto.classList.add('pilula__ponto--offline');
      campo(no, 'titulo').textContent = 'Sem conexão';
      campo(no, 'sub').textContent = '· tentando de novo';
    } else if (fila.length) {
      ponto.classList.add(`pilula__ponto--${fila[0].status}`);
      campo(no, 'titulo').textContent = fila.length === 1 ? '1 alerta' : `${fila.length} alertas`;
      campo(no, 'sub').textContent = '· conferir';
    } else {
      campo(no, 'titulo').textContent = 'Tudo ok';
      campo(no, 'sub').textContent = `· ${total} ${total === 1 ? 'nota' : 'notas'} hoje`;
    }
    return no;
  }

  const ICONE = {
    atencao: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5"/><path d="M12 18h.01"/></svg>',
    urgente: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z"/><path d="M15 9l-6 6"/><path d="M9 9l6 6"/></svg>',
  };

  function renderAlerta(n, restantes) {
    const urgente = n.status === 'urgente';
    const regra = n.disparos[0] || {};
    const no = clonar('t-alerta');
    no.classList.add(`alerta--${n.status}`);
    no.dataset.id = n.id;
    campo(no, 'icone').innerHTML = ICONE[n.status];
    campo(no, 'rotulo').textContent = urgente ? 'URGENTE · verificar agora' : 'ATENÇÃO · conferir pedido';
    campo(no, 'quando').textContent = quando(n.emitidaEm);
    campo(no, 'nota').textContent = `NF-e ${n.numero} · ${n.cliente}`;
    campo(no, 'motivo').textContent = regra.detalhe || regra.nome || '';
    const item = n.itens.find((i) => i.divergente);
    campo(no, 'extra').textContent = urgente
      ? 'Verifique a nota antes de a carga sair'
      : `${regra.codigo ? `${regra.codigo} · ${regra.nome}` : ''}${item ? ` · Item: ${item.sku || item.produto}` : ''}`;
    campo(no, 'abrir').textContent = urgente ? 'Abrir no ERP' : 'Ver pedido';
    const btn = campo(no, 'responder');
    btn.textContent = urgente ? 'Ciente' : 'Conferido';
    btn.disabled = estado.enviando;
    const fila = restantes > 0 ? `+${restantes} ${restantes === 1 ? 'alerta' : 'alertas'} na fila` : '';
    campo(no, 'rodape').textContent = urgente
      ? ['Som repete até alguém marcar Ciente', fila].filter(Boolean).join(' · ')
      : (fila || `Você responde como ${estado.perfil}`);
    if (urgente) no.querySelector('[data-acao="recolher"]').remove();
    return no;
  }

  function renderFila() {
    const no = clonar('t-fila');
    const fila = pendentes();
    const ponto = campo(no, 'ponto');
    if (fila.length) ponto.classList.add(`pilula__ponto--${fila[0].status}`);
    campo(no, 'titulo').textContent = fila.length ? `${fila.length} aguardando` : 'Tudo ok';
    const lista = campo(no, 'lista');
    const recentes = [...fila, ...estado.notas.filter((n) => !aguardando(n) && hoje(n.emitidaEm))].slice(0, ITENS_NA_FILA);
    if (!recentes.length) {
      lista.innerHTML = '<li class="fila__vazio">Nenhuma nota analisada hoje.</li>';
    }
    for (const n of recentes) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fila__item';
      b.dataset.acao = 'ver';
      b.dataset.id = n.id;
      const situacao = n.status === 'verde' ? 'Verde'
        : n.resposta ? `${n.resposta.tipo} · ${n.resposta.por}`
          : (n.status === 'urgente' ? 'Urgente · aguardando' : 'Atenção · aguardando');
      b.innerHTML = `<span class="pilula__ponto pilula__ponto--${n.status}"></span><span class="fila__texto"><b></b><span></span></span><span class="fila__hora"></span>`;
      b.querySelector('b').textContent = `${n.numero} · ${n.cliente}`;
      b.querySelector('.fila__texto span').textContent = situacao;
      b.querySelector('.fila__hora').textContent = hora(n.emitidaEm);
      li.append(b);
      lista.append(li);
    }
    campo(no, 'perfil').textContent = estado.config.simulacao ? `Simulação · ${estado.perfil}` : estado.perfil;
    return no;
  }

  // Ajusta a janela do Electron ao tamanho do conteúdo.
  function medir() {
    requestAnimationFrame(() => {
      const r = raiz.getBoundingClientRect();
      ponte.redimensionar(Math.ceil(r.width), Math.ceil(r.height));
    });
  }

  // ---------- ações ----------
  async function responder(id) {
    estado.enviando = true;
    render();
    try {
      const r = await fetch(`/api/notas/${encodeURIComponent(id)}/resposta`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ por: estado.perfil }),
      });
      const corpo = await r.json();
      if (r.ok) atualizar(corpo.nota, false);
    } finally {
      estado.enviando = false;
      render();
    }
  }

  function abrirPainel(id) {
    const u = new URL('/', location.origin);
    if (id) u.searchParams.set('nota', id);
    ponte.abrirExterno(u.toString());
  }

  raiz.addEventListener('click', (e) => {
    const alvo = e.target.closest('[data-acao]');
    if (!alvo) return;
    const alerta = alvo.closest('.alerta');
    const id = alvo.dataset.id || (alerta && alerta.dataset.id);
    const nota = estado.notas.find((n) => n.id === id);
    switch (alvo.dataset.acao) {
      case 'abrir-fila': estado.modo = 'fila'; break;
      case 'recolher':
        if (alerta && id) estado.recolhidosAte.add(id);
        estado.modo = 'recolhido';
        break;
      case 'responder': if (id) responder(id); return;
      case 'abrir':
        if (nota && nota.status === 'urgente') ponte.abrirExterno(estado.config.omieUrl);
        else abrirPainel(id);
        return;
      case 'ver': abrirPainel(id); return;
      case 'painel': abrirPainel(); return;
      default: return;
    }
    render();
  });

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    ponte.menu();
  });

  // ---------- dados ----------
  function atualizar(nota, avisar = true) {
    const i = estado.notas.findIndex((n) => n.id === nota.id);
    if (i >= 0) estado.notas[i] = nota;
    else estado.notas.unshift(nota);
    estado.notas.sort((a, b) => b.emitidaEm.localeCompare(a.emitidaEm));
    if (avisar && aguardando(nota) && !estado.vistos.has(nota.id)) {
      // Alerta novo: expande sozinho e toca o aviso.
      estado.vistos.add(nota.id);
      estado.modo = 'auto';
      if (nota.status === 'atencao') somAtencao();
      else somUrgente();
    }
    render();
  }

  async function carregar() {
    const [cfg, dados] = await Promise.all([
      fetch('/api/config').then((r) => r.json()).catch(() => null),
      fetch('/api/notas').then((r) => r.json()),
    ]);
    if (cfg) estado.config = cfg;
    estado.notas = dados.notas;
    for (const n of estado.notas) estado.vistos.add(n.id);
    render();
  }

  function conectar() {
    const fonte = new EventSource('/api/eventos');
    fonte.addEventListener('pronto', () => {
      estado.conectado = true;
      carregar().catch(() => {});
    });
    fonte.addEventListener('nota', (e) => atualizar(JSON.parse(e.data)));
    fonte.onerror = () => {
      estado.conectado = false;
      render();
    };
  }

  setInterval(render, 30000); // "há N min"
  render();
  conectar();
})();
