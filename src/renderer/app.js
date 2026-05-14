const state = {
  folderPath: null,
  directFileMode: false,
  invoices: [],
  selectedInvoice: null,
  selectedMetadata: null,
  codedInvoicePaths: new Set(),
  preferences: { signatureText: "", signatureStyle: "timesItalic" },
  memory: { companies: {} },
  log: { invoices: [] }
};

const elements = {
  chooseFolderButton: document.querySelector("#chooseFolderButton"),
  signatureButton: document.querySelector("#signatureButton"),
  folderLabel: document.querySelector("#folderLabel"),
  invoiceCount: document.querySelector("#invoiceCount"),
  invoiceList: document.querySelector("#invoiceList"),
  selectedInvoiceName: document.querySelector("#selectedInvoiceName"),
  pdfPreview: document.querySelector("#pdfPreview"),
  codingForm: document.querySelector("#codingForm"),
  saveButton: document.querySelector("#saveButton"),
  saveStatus: document.querySelector("#saveStatus"),
  suggestion: document.querySelector("#suggestion"),
  historySearch: document.querySelector("#historySearch"),
  historyList: document.querySelector("#historyList"),
  tabs: document.querySelectorAll(".tab"),
  tabPanels: document.querySelectorAll(".tab-panel"),
  signatureModal: document.querySelector("#signatureModal"),
  signatureForm: document.querySelector("#signatureForm"),
  signaturePreview: document.querySelector("#signaturePreview"),
  signatureStatus: document.querySelector("#signatureStatus")
};

function setDragActive(isActive) {
  document.body.classList.toggle("drag-active", isActive);
}

function focusGlCode() {
  const glCodeInput = elements.codingForm.elements.glCode;
  glCodeInput.disabled = false;
  glCodeInput.readOnly = false;
  glCodeInput.focus();
}

function formValue(name) {
  return elements.codingForm.elements[name].value.trim();
}

function setFormValues(values) {
  Object.entries(values).forEach(([name, value]) => {
    const input = elements.codingForm.elements[name];
    if (input && value !== undefined && value !== null) input.value = value;
  });
}

function fileNameFromPath(filePath) {
  return String(filePath || "").split(/[\\/]/).pop() || "invoice.pdf";
}

function setSignatureFormValues(preferences) {
  elements.signatureForm.elements.signatureText.value = preferences.signatureText || "";
  elements.signatureForm.elements.signatureStyle.value = preferences.signatureStyle || "timesItalic";
  renderSignaturePreview();
}

function renderSignaturePreview() {
  const signatureText = elements.signatureForm.elements.signatureText.value.trim() || "Signature preview";
  const signatureStyle = elements.signatureForm.elements.signatureStyle.value || "timesItalic";
  elements.signaturePreview.textContent = signatureText;
  elements.signaturePreview.className = `signature-preview ${signatureStyle}`;
}

function showSignatureModal() {
  setSignatureFormValues(state.preferences);
  elements.signatureStatus.textContent = "";
  elements.signatureModal.hidden = false;
  elements.signatureForm.elements.signatureText.focus();
}

function hideSignatureModal() {
  elements.signatureModal.hidden = true;
}

function isCodedInvoice(invoice) {
  return invoice.name.toLowerCase().startsWith("coded-") || state.codedInvoicePaths.has(invoice.path);
}

function renderInvoices() {
  elements.invoiceCount.textContent = String(state.invoices.length);
  if (!state.invoices.length) {
    elements.invoiceList.className = "list-empty";
    elements.invoiceList.textContent = "No PDF invoices found in this folder.";
    return;
  }

  elements.invoiceList.className = "";
  elements.invoiceList.innerHTML = "";
  state.invoices.forEach((invoice) => {
    const isCoded = isCodedInvoice(invoice);
    const button = document.createElement("button");
    button.type = "button";
    button.className = [
      "invoice-item",
      state.selectedInvoice?.path === invoice.path ? "active" : "",
      isCoded ? "coded" : ""
    ]
      .filter(Boolean)
      .join(" ");
    button.innerHTML = `
      <span>${invoice.name}</span>
      ${isCoded ? '<small>Coded</small>' : ""}
    `;
    button.addEventListener("click", () => selectInvoice(invoice));
    elements.invoiceList.appendChild(button);
  });
}

function renderHistory() {
  const query = elements.historySearch.value.trim().toLowerCase();
  const rows = state.log.invoices.filter((row) => {
    const haystack = [
      row.Company,
      row["Invoice Number"],
      row["Invoice File"],
      row["GL Code"],
      row["GL Description"],
      row["GL Codes Used For Company"],
      row["Saved PDF"]
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });

  elements.historyList.innerHTML = "";
  if (!rows.length) {
    elements.historyList.innerHTML = '<div class="list-empty">No matching invoices logged yet.</div>';
    return;
  }

  rows.slice(0, 100).forEach((row) => {
    const card = document.createElement("div");
    card.className = "history-card";
    card.innerHTML = `
      <strong>${row.Company || "Unknown company"}</strong>
      <span>Invoice no: ${row["Invoice Number"] || "Not detected"}</span>
      <span>File: ${row["Invoice File"] || ""}</span>
      <span>GL: ${row["GL Code"] || ""}${row["GL Description"] ? ` | ${row["GL Description"]}` : ""}</span>
      <span>Company GLs: ${row["GL Codes Used For Company"] || ""}</span>
      <span>Coded: ${row["Date Coded"] || ""}</span>
    `;
    elements.historyList.appendChild(card);
  });
}

async function selectInvoice(invoice) {
  state.selectedInvoice = invoice;
  state.selectedMetadata = null;
  elements.selectedInvoiceName.textContent = invoice.name;
  elements.saveButton.disabled = false;
  renderInvoices();
  setFormValues({ company: "", invoiceNumber: "", glCode: "", glDescription: "" });
  focusGlCode();
  elements.saveStatus.textContent = "Reading company name and invoice number from invoice...";
  const metadata = await window.invoiceApp.readInvoiceMetadata(invoice.path);

  if (state.selectedInvoice?.path !== invoice.path) return;

  state.selectedMetadata = metadata;
  setFormValues({
    company: metadata.company || "Unknown company",
    invoiceNumber: metadata.invoiceNumber || ""
  });
  showSuggestion(metadata.companyHistory || null);
  const detectedParts = [
    metadata.company ? `Company: ${metadata.company}` : "Company: not detected",
    metadata.invoiceNumber ? `Invoice no: ${metadata.invoiceNumber}` : "Invoice no: not detected"
  ];
  elements.saveStatus.textContent = `${detectedParts.join(" | ")}${
    metadata.company || metadata.invoiceNumber ? "" : ". The invoice may be scanned or image-only."
  }`;
  elements.pdfPreview.src = await window.invoiceApp.readPdf(invoice.path);
  focusGlCode();
}

async function loadDirectPdf(pdfPath) {
  const invoice = {
    name: fileNameFromPath(pdfPath),
    path: pdfPath
  };

  state.folderPath = null;
  state.directFileMode = true;
  state.invoices = [invoice];
  state.selectedInvoice = null;
  state.selectedMetadata = null;
  state.codedInvoicePaths = new Set();
  elements.folderLabel.textContent = `Opened file: ${invoice.name}`;
  elements.saveButton.textContent = "Stamp & Save As";
  await selectInvoice(invoice);
}

async function refreshAppData() {
  const data = await window.invoiceApp.getAppData();
  state.memory = data.memory;
  state.log = data.log;
  renderHistory();
}

async function refreshPreferences() {
  state.preferences = await window.invoiceApp.getPreferences();
  if (!state.preferences.signatureText) {
    showSignatureModal();
  }
}

function showSuggestion(suggestion) {
  const glCodes = suggestion?.glCodes?.length ? suggestion.glCodes : suggestion?.glCode ? [suggestion.glCode] : [];
  if (!suggestion || !glCodes.length) {
    elements.suggestion.hidden = true;
    elements.suggestion.innerHTML = "";
    return;
  }

  elements.suggestion.hidden = false;
  const descriptions = suggestion.glCodeDescriptions || {};
  const options = glCodes.map((glCode) => ({
    glCode,
    description: descriptions[glCode] || ""
  }));

  elements.suggestion.innerHTML = `
    <strong>Previous GL ${options.length > 1 ? "codes" : "code"} for this company</strong>
    <div class="gl-options">
      ${options
        .map(
          (option, index) => `
            <div class="gl-option-row">
              <button type="button" class="gl-option" data-index="${index}">
                <span>${option.glCode}</span>
                <small>${option.description || "No description saved yet"}</small>
              </button>
              <button type="button" class="gl-delete" data-index="${index}" title="Delete GL code">Delete</button>
            </div>
          `
        )
        .join("")}
    </div>
  `;

  elements.suggestion.querySelectorAll(".gl-option").forEach((button) => {
    button.addEventListener("click", () => {
      const option = options[Number(button.dataset.index)];
      setFormValues({
        glCode: option.glCode,
        glDescription: option.description
      });
    });
  });

  elements.suggestion.querySelectorAll(".gl-delete").forEach((button) => {
    button.addEventListener("click", async () => {
      const option = options[Number(button.dataset.index)];
      const confirmed = window.confirm(`Delete GL code ${option.glCode} from this company?`);
      if (!confirmed) return;

      const result = await window.invoiceApp.deleteCompanyGlCode({
        company: formValue("company"),
        glCode: option.glCode
      });

      state.memory = result.memory;
      if (state.selectedMetadata) {
        state.selectedMetadata.companyHistory = result.companyHistory;
      }
      showSuggestion(result.companyHistory);
    });
  });
}

elements.chooseFolderButton.addEventListener("click", async () => {
  const result = await window.invoiceApp.chooseFolder();
  if (!result) return;

  state.folderPath = result.folderPath;
  state.directFileMode = false;
  state.invoices = result.pdfs;
  state.selectedInvoice = null;
  state.selectedMetadata = null;
  state.codedInvoicePaths = new Set(
    result.pdfs.filter((invoice) => invoice.name.toLowerCase().startsWith("coded-")).map((invoice) => invoice.path)
  );
  elements.folderLabel.textContent = result.folderPath;
  elements.selectedInvoiceName.textContent = "No invoice selected";
  elements.pdfPreview.removeAttribute("src");
  elements.saveButton.disabled = true;
  elements.saveButton.textContent = "Stamp & Save PDF";
  renderInvoices();
});

elements.codingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.selectedInvoice || (!state.folderPath && !state.directFileMode)) return;
  if (!state.preferences.signatureText) {
    showSignatureModal();
    return;
  }

  elements.saveButton.disabled = true;
  elements.saveStatus.textContent = "Stamping PDF and updating the invoice log...";

  try {
    const result = await window.invoiceApp.saveCodedInvoice({
      folderPath: state.folderPath,
      sourcePath: state.selectedInvoice.path,
      saveAs: state.directFileMode,
      coding: {
        company: formValue("company"),
        invoiceNumber: formValue("invoiceNumber"),
        invoiceFile: state.selectedInvoice.name,
        glCode: formValue("glCode"),
        glDescription: formValue("glDescription"),
        approvedBy: "Chris Clayton",
        signature: state.preferences.signatureText,
        signatureStyle: state.preferences.signatureStyle
      }
    });

    if (result.canceled) {
      elements.saveStatus.textContent = "Save canceled.";
      return;
    }

    state.memory = result.memory;
    state.log = result.log;
    const codedInvoice = {
      name: result.outputName,
      path: result.outputPath
    };
    state.invoices = state.invoices
      .filter((invoice) => invoice.path !== state.selectedInvoice.path)
      .concat(codedInvoice)
      .sort((a, b) => a.name.localeCompare(b.name));
    state.selectedInvoice = codedInvoice;
    state.codedInvoicePaths.add(codedInvoice.path);
    renderInvoices();
    renderHistory();
    elements.saveStatus.innerHTML = `
      Saved coded PDF:<br />${result.outputPath}<br />
      Updated app history.
    `;
  } catch (error) {
    elements.saveStatus.textContent = `Could not save invoice: ${error.message}`;
  } finally {
    elements.saveButton.disabled = false;
  }
});

elements.tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    elements.tabs.forEach((item) => item.classList.toggle("active", item === tab));
    elements.tabPanels.forEach((panel) => panel.classList.toggle("active", panel.id === `${tab.dataset.tab}Tab`));
  });
});

elements.historySearch.addEventListener("input", renderHistory);
elements.signatureButton.addEventListener("click", showSignatureModal);
elements.signatureForm.addEventListener("input", renderSignaturePreview);
elements.signatureForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  elements.signatureStatus.textContent = "Saving signature...";
  try {
    const nextPreferences = await window.invoiceApp.savePreferences({
      signatureText: elements.signatureForm.elements.signatureText.value,
      signatureStyle: elements.signatureForm.elements.signatureStyle.value
    });
    state.preferences = nextPreferences;
    elements.signatureStatus.textContent = "";
    hideSignatureModal();
  } catch (error) {
    elements.signatureStatus.textContent = `Could not save signature: ${error.message}`;
  }
});

window.invoiceApp.onOpenDirectPdf((pdfPath) => {
  loadDirectPdf(pdfPath);
});

window.addEventListener("dragover", (event) => {
  event.preventDefault();
  setDragActive(true);
});

window.addEventListener("dragleave", (event) => {
  if (event.clientX <= 0 || event.clientY <= 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight) {
    setDragActive(false);
  }
});

window.addEventListener("drop", async (event) => {
  event.preventDefault();
  setDragActive(false);

  const file = Array.from(event.dataTransfer.files).find((item) => item.name.toLowerCase().endsWith(".pdf"));
  if (!file) {
    elements.saveStatus.textContent = "Drop a PDF file to code it.";
    return;
  }

  const pdfPath = window.invoiceApp.getDroppedFilePath(file);
  if (!pdfPath) {
    elements.saveStatus.textContent = "Could not read the dropped PDF path.";
    return;
  }

  await loadDirectPdf(pdfPath);
});

refreshAppData();
refreshPreferences();
