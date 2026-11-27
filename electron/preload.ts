import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('sim', {
  liveAvailable: () => ipcRenderer.invoke('sim:liveAvailable'),
  commit: (req: unknown) => ipcRenderer.invoke('sim:commit', req),
  onMessage: (cb: (m: unknown) => void) => {
    const h = (_: unknown, m: unknown) => cb(m);
    ipcRenderer.on('sim:message', h);
    return () => ipcRenderer.removeListener('sim:message', h);
  },
  captureMode: () => ipcRenderer.sendSync('sim:captureMode'),
  captureOptions: () => ipcRenderer.sendSync('sim:captureOptions'),
  captureFrame: (name: string) => ipcRenderer.invoke('sim:captureFrame', name),
  captureDone: () => ipcRenderer.send('sim:captureDone'),
});
