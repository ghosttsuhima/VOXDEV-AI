import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("voxdev", {
  getAppVersion: () => ipcRenderer.invoke("app:get-version"),
});
