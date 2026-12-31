const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('margin', {
  onEvent: (fn) => ipcRenderer.on('event', (_e, data) => fn(data)),
  // card
  settings: () => ipcRenderer.invoke('settings'),
  save: (changes) => ipcRenderer.invoke('save', changes),
  pickProject: () => ipcRenderer.invoke('pick-project'),
  copy: (text) => ipcRenderer.invoke('copy', text),
  explainClipboard: () => ipcRenderer.send('explain-clipboard'),
  tour: () => ipcRenderer.send('tour'),
  ask: (question, aboutProject) => ipcRenderer.send('ask', { question, aboutProject }),
  open: (file, line) => ipcRenderer.send('open', { file, line }),
  listen: () => ipcRenderer.send('listen'),
  resize: (size) => ipcRenderer.send('resize', size),
  hide: () => ipcRenderer.send('hide'),
  // pill
  heard: (wav) => ipcRenderer.send('heard', wav),
  pillDone: () => ipcRenderer.send('pill-done'),
  notHeard: (reason) => ipcRenderer.send('not-heard', reason),
});
