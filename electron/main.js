'use strict';

// Widget do Semáforo: janela pequena, sem moldura, sempre por cima de tudo e arrastável.
// Sobe o servidor local junto (painel + API), a menos que SEMAFORO_URL aponte para um servidor já no ar.

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, Menu, shell, screen } = require('electron');

// Avisos sonoros sem precisar de clique antes.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const PAPEIS = ['Faturamento', 'Supervisor', 'Expedição'];
const arquivoConfig = () => path.join(app.getPath('userData'), 'config.json');

function lerConfig() {
  try {
    return JSON.parse(fs.readFileSync(arquivoConfig(), 'utf8'));
  } catch {
    return {};
  }
}
function gravarConfig(parcial) {
  const cfg = { ...lerConfig(), ...parcial };
  fs.mkdirSync(path.dirname(arquivoConfig()), { recursive: true });
  fs.writeFileSync(arquivoConfig(), JSON.stringify(cfg, null, 2));
  return cfg;
}

let janela;
let urlServidor;

async function prepararServidor() {
  if (process.env.SEMAFORO_URL) return process.env.SEMAFORO_URL.replace(/\/$/, '');
  const { iniciar } = require('../server');
  const { url } = await iniciar({ comDemo: process.env.DEMO !== '0' });
  return url;
}

function urlWidget() {
  const perfil = lerConfig().perfil || PAPEIS[0];
  return `${urlServidor}/widget/widget.html?perfil=${encodeURIComponent(perfil)}`;
}

function criarJanela() {
  const area = screen.getPrimaryDisplay().workArea;
  let salvo = lerConfig().posicao;
  // Posição salva num monitor que não existe mais: volta ao canto padrão.
  if (salvo && !screen.getAllDisplays().some(({ workArea: a }) => salvo.x >= a.x && salvo.x < a.x + a.width && salvo.y >= a.y && salvo.y < a.y + a.height)) {
    salvo = null;
  }
  janela = new BrowserWindow({
    width: 300,
    height: 68,
    x: salvo ? salvo.x : area.x + area.width - 300 - 16,
    y: salvo ? salvo.y : area.y + 16,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    title: 'Semáforo de Expedição',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  janela.setAlwaysOnTop(true, 'screen-saver');
  janela.setVisibleOnAllWorkspaces(true);
  janela.loadURL(urlWidget());
  janela.once('ready-to-show', () => janela.showInactive()); // não rouba o foco de quem está digitando

  // Links abrem no navegador padrão, nunca dentro do widget.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  let salvar;
  janela.on('moved', () => {
    clearTimeout(salvar);
    salvar = setTimeout(() => {
      const [x, y] = janela.getPosition();
      gravarConfig({ posicao: { x, y } });
    }, 400);
  });
}

// Cresce/encolhe mantendo o canto mais próximo da borda da tela no lugar.
ipcMain.on('widget:tamanho', (evento, { largura, altura }) => {
  if (!janela || evento.sender !== janela.webContents) return;
  const w = Math.max(60, Math.min(600, Math.round(largura)));
  const h = Math.max(40, Math.min(900, Math.round(altura)));
  const atual = janela.getBounds();
  if (atual.width === w && atual.height === h) return;
  const area = screen.getDisplayMatching(atual).workArea;
  const direita = atual.x + atual.width / 2 > area.x + area.width / 2;
  const baixo = atual.y + atual.height / 2 > area.y + area.height / 2;
  let x = direita ? atual.x + atual.width - w : atual.x;
  let y = baixo ? atual.y + atual.height - h : atual.y;
  x = Math.min(Math.max(x, area.x), area.x + area.width - w);
  y = Math.min(Math.max(y, area.y), area.y + area.height - h);
  janela.setBounds({ x, y, width: w, height: h });
});

ipcMain.on('widget:abrir', (evento, url) => {
  if (!janela || evento.sender !== janela.webContents) return;
  if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
});

ipcMain.on('widget:menu', (evento) => {
  if (!janela || evento.sender !== janela.webContents) return;
  const perfil = lerConfig().perfil || PAPEIS[0];
  const simulacao = !process.env.SEMAFORO_URL && process.env.DEMO !== '0';
  const menu = Menu.buildFromTemplate([
    ...(simulacao ? [{ label: 'Modo simulação: dados de exemplo', enabled: false }, { type: 'separator' }] : []),
    { label: 'Abrir painel', click: () => shell.openExternal(urlServidor) },
    {
      label: 'Perfil',
      submenu: PAPEIS.map((p) => ({
        label: p,
        type: 'radio',
        checked: p === perfil,
        click: () => {
          gravarConfig({ perfil: p });
          janela.loadURL(urlWidget());
        },
      })),
    },
    {
      label: 'Simular nota (demonstração)',
      click: () => fetch(`${urlServidor}/api/demo/nota`, { method: 'POST' }).catch(() => {}),
    },
    {
      label: 'Voltar ao canto superior direito',
      click: () => {
        const area = screen.getPrimaryDisplay().workArea;
        const [w] = janela.getSize();
        janela.setPosition(area.x + area.width - w - 16, area.y + 16);
      },
    },
    { type: 'separator' },
    { label: 'Sair', click: () => app.quit() },
  ]);
  menu.popup({ window: janela });
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => janela && janela.showInactive());
  app.whenReady().then(async () => {
    try {
      urlServidor = await prepararServidor();
    } catch (err) {
      const { dialog } = require('electron');
      dialog.showErrorBox('Semáforo', `Não foi possível iniciar o servidor local: ${err.message}\nSe já houver um servidor rodando, use SEMAFORO_URL.`);
      app.quit();
      return;
    }
    criarJanela();
  });
  app.on('window-all-closed', () => app.quit());
}
