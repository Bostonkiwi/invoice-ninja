const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require("electron");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const pdfParse = require("pdf-parse");
const packageInfo = require("../package.json");

const PDF_EXTENSION = ".pdf";

let mainWindow;
let pendingOpenFilePath = null;

function createApplicationMenu() {
  const template = [
    {
      label: "File",
      submenu: [{ role: "quit" }]
    },
    {
      label: "Help",
      submenu: [
        {
          label: `Version ${packageInfo.version}`,
          enabled: false
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const startupPdfPath = getPdfPathFromArgv(process.argv.slice(1));
if (startupPdfPath) {
  pendingOpenFilePath = startupPdfPath;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

app.on("second-instance", (_event, argv) => {
  const pdfPath = getPdfPathFromArgv(argv);
  if (!pdfPath) return;

  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.send("open-direct-pdf", pdfPath);
  } else {
    pendingOpenFilePath = pdfPath;
  }
});

function getPdfPathFromArgv(argv) {
  return argv.find((argument) => {
    if (!argument || argument.startsWith("-")) return false;
    return path.extname(argument).toLowerCase() === PDF_EXTENSION;
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 680,
    title: "Chris's Invoice Ninja",
    icon: path.join(__dirname, "..", "assets", "CIN.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.webContents.once("did-finish-load", () => {
    if (pendingOpenFilePath) {
      mainWindow.webContents.send("open-direct-pdf", pendingOpenFilePath);
      pendingOpenFilePath = null;
    }
  });
}


function userDataPath(fileName) {
  return path.join(app.getPath("userData"), fileName);
}

async function readPreferences() {
  return ensureJsonFile(userDataPath("preferences.json"), {
    signatureText: "",
    signatureStyle: "timesItalic"
  });
}

async function writePreferences(preferences) {
  const nextPreferences = {
    signatureText: String(preferences.signatureText || "").trim(),
    signatureStyle: preferences.signatureStyle || "timesItalic"
  };

  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(userDataPath("preferences.json"), JSON.stringify(nextPreferences, null, 2));
  return nextPreferences;
}

async function ensureJsonFile(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn(`Could not read ${filePath}:`, error);
    }
    return fallback;
  }
}

function sanitizeFilePart(value) {
  const clean = String(value || "")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "")
    .replace(/\s+/g, " ");
  return clean || "invoice";
}

function normalizeCompany(company) {
  return String(company || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function inferCompanyName(text) {
  const ignoredPatterns = [
    /^tax invoice$/i,
    /^invoice$/i,
    /^statement$/i,
    /^date\b/i,
    /^invoice\s*(no|number|#)/i,
    /^amount\b/i,
    /^gst\b/i,
    /^page\s+\d+/i,
    /^bill\s+to/i,
    /^ship\s+to/i,
    /^remit\s+to/i,
    /^account\b/i
  ];

  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 3 && line.length <= 80)
    .filter((line) => !ignoredPatterns.some((pattern) => pattern.test(line)))
    .filter((line) => !/^\d+$/.test(line))
    .filter((line) => !/^\$?[\d,]+(\.\d{2})?$/.test(line));

  return lines[0] || "";
}

function inferInvoiceNumber(text) {
  const source = String(text || "");
  const patterns = [
    /\binvoice\s*(?:no\.?|number|#)\s*[:#-]?\s*([A-Z0-9][A-Z0-9\-/.]{2,30})/i,
    /\binv\s*(?:no\.?|number|#)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9\-/.]{2,30})/i,
    /\btax\s+invoice\s*(?:no\.?|number|#)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9\-/.]{2,30})/i,
    /\breference\s*(?:no\.?|number|#)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9\-/.]{2,30})/i
  ];

  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match?.[1]) return match[1].replace(/[.,;:]+$/, "");
  }

  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (let index = 0; index < lines.length; index += 1) {
    if (/^(invoice|tax invoice|inv)\s*(no\.?|number|#)?$/i.test(lines[index]) && lines[index + 1]) {
      const nextLineMatch = lines[index + 1].match(/[A-Z0-9][A-Z0-9\-/.]{2,30}/i);
      if (nextLineMatch) return nextLineMatch[0].replace(/[.,;:]+$/, "");
    }
  }

  return "";
}

async function extractFirstPageTextBoxes(pdfPath) {
  const textBoxes = [];
  try {
    const buffer = await fs.readFile(pdfPath);
    await pdfParse(buffer, {
      max: 1,
      pagerender: async (pageData) => {
        const textContent = await pageData.getTextContent({
          normalizeWhitespace: true,
          disableCombineTextItems: false
        });

        for (const item of textContent.items) {
          if (!item.str || !item.str.trim()) continue;
          textBoxes.push({
            text: item.str.trim(),
            x: item.transform[4],
            y: item.transform[5],
            width: Math.max(item.width || 0, item.str.length * 4),
            height: Math.max(Math.abs(item.height || item.transform[3] || 8), 8)
          });
        }

        return textContent.items.map((item) => item.str).join("\n");
      }
    });

    return textBoxes;
  } catch (error) {
    console.warn(`Could not extract text positions from ${pdfPath}:`, error);
    return [];
  }
}

function rectangleOverlapArea(a, b) {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return xOverlap * yOverlap;
}

function expandedTextBox(textBox, padding) {
  return {
    x: textBox.x - padding,
    y: textBox.y - padding,
    width: textBox.width + padding * 2,
    height: textBox.height + padding * 2
  };
}

function getProtectedAreaPenalty(candidate, pageWidth, pageHeight) {
  const topHeader = { x: 0, y: pageHeight * 0.72, width: pageWidth, height: pageHeight * 0.28 };
  const bottomTotals = { x: pageWidth * 0.45, y: 0, width: pageWidth * 0.55, height: pageHeight * 0.28 };
  const leftAddress = { x: 0, y: pageHeight * 0.52, width: pageWidth * 0.55, height: pageHeight * 0.28 };

  return (
    rectangleOverlapArea(candidate, topHeader) * 4 +
    rectangleOverlapArea(candidate, bottomTotals) * 4 +
    rectangleOverlapArea(candidate, leftAddress) * 2
  );
}

function chooseStampPosition(pageWidth, pageHeight, boxWidth, boxHeight, textBoxes) {
  const margin = 28;
  const centerX = (pageWidth - boxWidth) / 2;
  const centerY = (pageHeight - boxHeight) / 2;
  const candidateCenters = [
    [0, 0],
    [-0.22, 0],
    [0.22, 0],
    [0, -0.18],
    [0, 0.18],
    [-0.22, -0.18],
    [0.22, -0.18],
    [-0.22, 0.18],
    [0.22, 0.18]
  ];

  const candidates = candidateCenters.map(([xOffset, yOffset]) => ({
    x: Math.min(Math.max(centerX + pageWidth * xOffset, margin), pageWidth - boxWidth - margin),
    y: Math.min(Math.max(centerY + pageHeight * yOffset, margin), pageHeight - boxHeight - margin),
    width: boxWidth,
    height: boxHeight
  }));

  let best = candidates[0];
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const textPenalty = textBoxes.reduce(
      (total, textBox) => total + rectangleOverlapArea(candidate, expandedTextBox(textBox, 8)) * 10,
      0
    );
    const protectedAreaPenalty = getProtectedAreaPenalty(candidate, pageWidth, pageHeight);
    const distanceFromCenter = Math.hypot(candidate.x - centerX, candidate.y - centerY);
    const score = textPenalty + protectedAreaPenalty + distanceFromCenter;

    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  return { x: best.x, y: best.y };
}

async function extractInvoiceMetadata(pdfPath) {
  try {
    const buffer = await fs.readFile(pdfPath);
    const data = await pdfParse(buffer, { max: 1 });
    const company = inferCompanyName(data.text);
    const invoiceNumber = inferInvoiceNumber(data.text);
    return {
      company,
      invoiceNumber,
      textPreview: String(data.text || "").slice(0, 1200)
    };
  } catch (error) {
    console.warn(`Could not extract text from ${pdfPath}:`, error);
    return {
      company: "",
      invoiceNumber: "",
      textPreview: ""
    };
  }
}

async function getPdfFiles(folderPath) {
  const entries = await fs.readdir(folderPath, { withFileTypes: true });
  const pdfs = entries
    .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === PDF_EXTENSION)
    .map((entry) => ({
      name: entry.name,
      path: path.join(folderPath, entry.name)
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return pdfs;
}

async function readMemory() {
  return ensureJsonFile(userDataPath("coding-memory.json"), { companies: {} });
}

async function writeMemory(memory) {
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(userDataPath("coding-memory.json"), JSON.stringify(memory, null, 2));
}

async function readLog() {
  return ensureJsonFile(userDataPath("invoice-log.json"), { invoices: [] });
}

async function writeLog(log) {
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(userDataPath("invoice-log.json"), JSON.stringify(log, null, 2));
}

function formatMoney(value) {
  if (!value) return "";
  const numberValue = Number(String(value).replace(/[$,]/g, ""));
  if (Number.isNaN(numberValue)) return String(value);
  return numberValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function getStampAuditText() {
  let username = "unknown";
  try {
    username = os.userInfo().username || username;
  } catch {
    username = process.env.USERNAME || process.env.USER || username;
  }

  const computerName = os.hostname() || process.env.COMPUTERNAME || "unknown";
  const stampedAt = new Date().toLocaleString();
  return `${computerName} | ${username} | ${stampedAt}`;
}

async function stampPdf({ sourcePath, outputFolder, outputPath, coding }) {
  const pdfBytes = await fs.readFile(sourcePath);
  const pdfDoc = await PDFDocument.load(pdfBytes);
  const pages = pdfDoc.getPages();
  const firstPage = pages[0];
  const { width, height } = firstPage.getSize();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const signatureFonts = {
    timesItalic: StandardFonts.TimesRomanItalic,
    helveticaOblique: StandardFonts.HelveticaOblique,
    courierOblique: StandardFonts.CourierOblique,
    timesBoldItalic: StandardFonts.TimesRomanBoldItalic
  };
  const signatureFontName = signatureFonts[coding.signatureStyle] || signatureFonts.timesItalic;
  const signatureFont = await pdfDoc.embedFont(signatureFontName);
  const stampTextColor = rgb(0.82, 0.04, 0.04);

  const boxWidth = 174;
  const boxHeight = 52;
  const textBoxes = await extractFirstPageTextBoxes(sourcePath);
  const { x, y } = chooseStampPosition(width, height, boxWidth, boxHeight, textBoxes);

  firstPage.drawRectangle({
    x,
    y,
    width: boxWidth,
    height: boxHeight,
    color: rgb(0.96, 0.98, 1),
    borderColor: rgb(0.09, 0.2, 0.32),
    borderWidth: 1.25,
    opacity: 0.96
  });

  const lines = [`GL: ${coding.glCode || ""}`];

  lines.forEach((line, index) => {
    firstPage.drawText(line, {
      x: x + 9,
      y: y + boxHeight - 16 - index * 12,
      size: 8,
      font,
      color: stampTextColor
    });
  });

  firstPage.drawText(`Signature: ${coding.signature || ""}`, {
    x: x + 9,
    y: y + 17,
    size: 10,
    font: signatureFont,
    color: stampTextColor
  });

  firstPage.drawText(getStampAuditText(), {
    x: x + 9,
    y: y + 6,
    size: 4.8,
    font,
    color: rgb(0.28, 0.32, 0.36)
  });

  const originalName = path.basename(sourcePath);
  const outputName = originalName.toLowerCase().startsWith("coded-")
    ? sanitizeFilePart(originalName)
    : `Coded-${sanitizeFilePart(originalName)}`;

  const finalOutputPath = outputPath || path.join(outputFolder, outputName);
  await fs.mkdir(path.dirname(finalOutputPath), { recursive: true });
  await fs.writeFile(finalOutputPath, await pdfDoc.save());
  return finalOutputPath;
}

ipcMain.handle("choose-folder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose invoice folder",
    properties: ["openDirectory"]
  });

  if (result.canceled || !result.filePaths[0]) return null;

  const folderPath = result.filePaths[0];
  return {
    folderPath,
    pdfs: await getPdfFiles(folderPath)
  };
});

ipcMain.handle("read-pdf", async (_event, pdfPath) => {
  const buffer = await fs.readFile(pdfPath);
  return `data:application/pdf;base64,${buffer.toString("base64")}`;
});

ipcMain.handle("read-invoice-metadata", async (_event, pdfPath) => {
  const metadata = await extractInvoiceMetadata(pdfPath);
  const memory = await readMemory();
  const companyKey = normalizeCompany(metadata.company);
  return {
    ...metadata,
    companyHistory: companyKey ? memory.companies?.[companyKey] || null : null
  };
});

ipcMain.handle("get-app-data", async () => {
  const [memory, log] = await Promise.all([readMemory(), readLog()]);
  return { memory, log };
});

ipcMain.handle("get-preferences", async () => {
  return readPreferences();
});

ipcMain.handle("save-preferences", async (_event, preferences) => {
  return writePreferences(preferences);
});

ipcMain.handle("save-coded-invoice", async (_event, payload) => {
  const outputFolder = payload.folderPath || path.dirname(payload.sourcePath);
  let explicitOutputPath = null;

  if (payload.saveAs) {
    const sourceName = path.basename(payload.sourcePath);
    const defaultName = sourceName.toLowerCase().startsWith("coded-") ? sourceName : `Coded-${sourceName}`;
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Save coded invoice",
      defaultPath: path.join(path.dirname(payload.sourcePath), defaultName),
      filters: [{ name: "PDF files", extensions: ["pdf"] }]
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    explicitOutputPath = result.filePath;
  }

  const outputPath = await stampPdf({
    sourcePath: payload.sourcePath,
    outputFolder,
    outputPath: explicitOutputPath,
    coding: payload.coding
  });
  const shouldDeleteSource =
    !payload.saveAs && path.resolve(outputPath).toLowerCase() !== path.resolve(payload.sourcePath).toLowerCase();

  if (shouldDeleteSource) {
    await fs.unlink(payload.sourcePath);
  }

  const now = new Date().toISOString();
  const memory = await readMemory();
  memory.companies = memory.companies || {};

  const companyName = payload.coding.company || "Unknown company";
  const companyKey = normalizeCompany(companyName);
  const existingCompany = memory.companies[companyKey] || {
    company: companyName,
    glCodes: [],
    glCodeDescriptions: {},
    codingEvents: []
  };
  const glCodes = Array.from(new Set([payload.coding.glCode, ...(existingCompany.glCodes || [])].filter(Boolean)));
  const glCodeDescriptions = {
    ...(existingCompany.glCodeDescriptions || {})
  };
  if (payload.coding.glCode && payload.coding.glDescription) {
    glCodeDescriptions[payload.coding.glCode] = payload.coding.glDescription;
  }
  const glCodesUsedForCompany = glCodes
    .map((glCode) => (glCodeDescriptions[glCode] ? `${glCode} - ${glCodeDescriptions[glCode]}` : glCode))
    .join(", ");
  const updatedCompany = {
    ...existingCompany,
    company: companyName,
    glCode: payload.coding.glCode,
    glCodes,
    glCodeDescriptions,
    approvedBy: payload.coding.approvedBy,
    signature: payload.coding.signature,
    lastInvoiceNumber: payload.coding.invoiceNumber,
    lastInvoiceFile: payload.coding.invoiceFile || path.basename(payload.sourcePath),
    lastUsedAt: now,
    codingEvents: [
      {
        codedAt: now,
        invoiceNumber: payload.coding.invoiceNumber,
        invoiceFile: payload.coding.invoiceFile || path.basename(payload.sourcePath),
        glCode: payload.coding.glCode,
        glDescription: payload.coding.glDescription,
        sourcePdf: payload.sourcePath,
        savedPdf: outputPath
      },
      ...(existingCompany.codingEvents || [])
    ].slice(0, 100)
  };
  memory.companies[companyKey] = updatedCompany;
  await writeMemory(memory);

  const row = {
    "Date Coded": now,
    "Company": companyName,
    "Invoice Number": payload.coding.invoiceNumber || "",
    "Invoice File": payload.coding.invoiceFile || path.basename(payload.sourcePath),
    "GL Code": payload.coding.glCode,
    "GL Description": payload.coding.glDescription || "",
    "GL Codes Used For Company": glCodesUsedForCompany,
    "Approved By": payload.coding.approvedBy,
    "Source PDF": payload.sourcePath,
    "Saved PDF": outputPath
  };

  const log = await readLog();
  log.invoices.unshift({ ...row, savedPdf: outputPath, sourcePdf: payload.sourcePath });
  await writeLog(log);

  return {
    outputPath,
    outputName: path.basename(outputPath),
    deletedSourcePath: shouldDeleteSource ? payload.sourcePath : null,
    memory,
    log
  };
});

ipcMain.handle("delete-company-gl-code", async (_event, payload) => {
  const memory = await readMemory();
  const companyKey = normalizeCompany(payload.company);
  const company = companyKey ? memory.companies?.[companyKey] : null;

  if (!company) {
    return { memory, companyHistory: null };
  }

  const glCode = String(payload.glCode || "").trim();
  company.glCodes = (company.glCodes || []).filter((code) => code !== glCode);

  if (company.glCodeDescriptions) {
    delete company.glCodeDescriptions[glCode];
  }

  if (company.glCode === glCode) {
    company.glCode = company.glCodes[0] || "";
  }

  memory.companies[companyKey] = company;
  await writeMemory(memory);

  return {
    memory,
    companyHistory: company
  };
});

ipcMain.handle("open-path", async (_event, filePath) => {
  await shell.openPath(filePath);
});

app.whenReady().then(() => {
  createApplicationMenu();
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
