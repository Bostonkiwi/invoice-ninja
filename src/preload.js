const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("invoiceApp", {
  onOpenDirectPdf: (callback) => ipcRenderer.on("open-direct-pdf", (_event, pdfPath) => callback(pdfPath)),
  getDroppedFilePath: (file) => webUtils.getPathForFile(file),
  chooseFolder: () => ipcRenderer.invoke("choose-folder"),
  readPdf: (pdfPath) => ipcRenderer.invoke("read-pdf", pdfPath),
  readInvoiceMetadata: (pdfPath) => ipcRenderer.invoke("read-invoice-metadata", pdfPath),
  getAppData: () => ipcRenderer.invoke("get-app-data"),
  getPreferences: () => ipcRenderer.invoke("get-preferences"),
  savePreferences: (preferences) => ipcRenderer.invoke("save-preferences", preferences),
  saveCodedInvoice: (payload) => ipcRenderer.invoke("save-coded-invoice", payload),
  deleteCompanyGlCode: (payload) => ipcRenderer.invoke("delete-company-gl-code", payload),
  openPath: (filePath) => ipcRenderer.invoke("open-path", filePath)
});
