# Invoice AP Coder

Windows desktop app concept for coding invoice PDFs for accounts payable.

## What the app does

- Opens a folder of PDF invoices.
- Can open a single PDF directly from Windows/Open With, code it, then prompt where to save the coded copy.
- Can accept a dragged PDF dropped onto the app window, code it, then prompt where to save the coded copy.
- Shows the PDF list and previews the selected invoice.
- Lets you enter AP coding details:
  - GL code
  - GL description
- Reads the supplier/company name and invoice number from the selected PDF when text is available.
- Stamps the first page of the PDF with the AP approval block:
  - GL code
  - Signature: CJ Clayton in an italic signature style
- Places the stamp in a centre-area white space where possible, using invoice text positions to avoid covering key content.
- Saves the coded PDF in the selected invoice folder with `Coded-` prepended to the original file name.
- Deletes the original PDF after the coded copy is created.
- Treats any PDF beginning with `Coded-` as already coded in the invoice list.
- Remembers GL codes and descriptions by company so repeat suppliers can be coded faster.
- Shows previous GL codes only when the detected company has coding history.
- Logs coded invoices to the app's internal searchable history across every folder.

The history search can look up previous coding by company name, invoice number, invoice file, GL code, or GL description.

## Local data

The app stores reusable coding memory and searchable history in Electron's user data folder:

- `coding-memory.json`
- `invoice-log.json`

## Run

This project needs Node package tooling installed first.

```powershell
npm install
npm start
```

At the moment this machine has `node.exe`, but `npm` is not available on `PATH`, so dependencies could not be installed from this shell yet.

## Notes

The signature is a visual approval stamp only. It is not a certificate-based digital signature or e-signature.
