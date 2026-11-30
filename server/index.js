'use strict';

// Servidor do Semáforo: painel web, API, eventos em tempo real (SSE) e entrada do webhook.
// Sem dependências: só módulos do Node.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const { REGRAS, CFOP_PERMITIDOS, LIMITE_VARIACAO, JANELA_HISTORICO_MESES } = require('./regras');
const demo = require('./demo');

const RAIZ = path.join(__dirname, '..');
const ESTATICOS = {
  '/': path.join(RAIZ, 'public'),
  '/widget/': path.join(RAIZ, 'widget'),
};
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
const LIMITE_CORPO = 1024 * 1024;

const config = {
  omieUrl: process.env.OMIE_URL || 'https://app.omie.com.br/',
  webhookToken: process.env.WEBHOOK_TOKEN || '',
  simulacao: false, // true quando os dados de exemplo estão ligados
};

function json(res, codigo, corpo) {
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(corpo));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let tam = 0;
    const partes = [];
    req.on('data', (c) => {
      tam += c.length;
      if (tam > LIMITE_CORPO) {
        reject(Object.assign(new Error('Corpo grande demais'), { codigo: 413 }));
        req.destroy();
        return;
      }
      partes.push(c);
    });
    req.on('end', () => {
      try {
        resolve(partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {});
      } catch {
        reject(Object.assign(new Error('JSON inválido'), { codigo: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function servirEstatico(req, res, pathname) {
  const prefixo = pathname.startsWith('/widget/') ? '/widget/' : '/';
  const base = ESTATICOS[prefixo];
  let rel = decodeURIComponent(pathname.slice(prefixo.length)) || 'index.html';
  const alvo = path.normalize(path.join(base, rel));
  if (!alvo.startsWith(base + path.sep) && alvo !== base) return json(res, 403, { erro: 'Proibido' });
  fs.readFile(alvo, (err, dados) => {
    if (err) return json(res, 404, { erro: 'Não encontrado' });
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(alvo)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(dados);
  });
}

function sse(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
  });
  res.write('retry: 3000\n\n');
  res.write(`event: pronto\ndata: {}\n\n`);
  const enviar = (nota) => res.write(`event: nota\ndata: ${JSON.stringify(nota)}\n\n`);
  const pulso = setInterval(() => res.write(': ping\n\n'), 25000);
  store.eventos.on('nota', enviar);
  req.on('close', () => {
    clearInterval(pulso);
    store.eventos.off('nota', enviar);
  });
}

async function rotear(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;
  const metodo = req.method;

  if (metodo === 'GET' && pathname === '/api/config') {
    return json(res, 200, { omieUrl: config.omieUrl, papeis: store.PAPEIS, simulacao: config.simulacao });
  }
  if (metodo === 'GET' && pathname === '/api/notas') {
    return json(res, 200, { notas: store.listar(), agora: new Date().toISOString() });
  }
  if (metodo === 'GET' && pathname === '/api/regras') {
    return json(res, 200, { regras: REGRAS, cfopPermitidos: CFOP_PERMITIDOS, limiteVariacao: LIMITE_VARIACAO, janelaMeses: JANELA_HISTORICO_MESES });
  }
  if (metodo === 'GET' && pathname === '/api/eventos') {
    return sse(req, res);
  }
  const resp = pathname.match(/^\/api\/notas\/([\w-]+)\/resposta$/);
  if (metodo === 'POST' && resp) {
    const corpo = await lerCorpo(req);
    const r = store.responder(resp[1], corpo.por);
    return r.erro ? json(res, r.codigo, { erro: r.erro }) : json(res, 200, { nota: r.nota });
  }
  if (metodo === 'POST' && pathname === '/webhook/omie') {
    if (config.webhookToken && url.searchParams.get('token') !== config.webhookToken) {
      return json(res, 401, { erro: 'Token inválido' });
    }
    const corpo = await lerCorpo(req);
    if (!corpo.numero || !Array.isArray(corpo.itens)) {
      return json(res, 400, { erro: 'Esperado { numero, cliente, uf, origem, itens: [...] }' });
    }
    return json(res, 201, { nota: store.analisar(corpo) });
  }
  if (metodo === 'POST' && pathname === '/api/demo/nota') {
    return json(res, 201, { nota: demo.gerarNota() });
  }
  if (metodo === 'GET' && !pathname.startsWith('/api/')) {
    return servirEstatico(req, res, pathname);
  }
  return json(res, 404, { erro: 'Não encontrado' });
}

function iniciar({ porta = Number(process.env.PORT) || 3333, comDemo = true, intervaloDemo = Number(process.env.DEMO_INTERVAL) || 60 } = {}) {
  config.simulacao = comDemo;
  if (comDemo) {
    demo.semear();
    if (intervaloDemo > 0) demo.iniciarGerador(intervaloDemo);
  }
  const servidor = http.createServer((req, res) => {
    rotear(req, res).catch((err) => json(res, err.codigo || 500, { erro: err.message }));
  });
  return new Promise((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(porta, process.env.HOST || '127.0.0.1', () => resolve({ servidor, porta, url: `http://localhost:${porta}` }));
  });
}

module.exports = { iniciar };

if (require.main === module) {
  // Enquanto o webhook real do Omie não está ligado, os dados de exemplo vêm ligados. DEMO=0 desliga.
  const comDemo = process.env.DEMO !== '0';
  iniciar({ comDemo }).then(({ url }) => {
    console.log(`Semáforo no ar: ${url}${comDemo ? ' (com dados de exemplo)' : ''}`);
  });
}
