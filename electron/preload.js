'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('semaforo', {
  redimensionar: (largura, altura) => ipcRenderer.send('widget:tamanho', { largura, altura }),
  abrirExterno: (url) => ipcRenderer.send('widget:abrir', url),
  menu: () => ipcRenderer.send('widget:menu'),
});
