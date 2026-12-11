import { ipcMain, app } from "electron";

ipcMain.handle("app:get-version", () => {
  return app.getVersion();
});
