Quotation UI update: paste map
==============================
Copy each file to the path shown, replacing the existing one (QuotationSummary.tsx is new).

tailwind.config.js                               project root
src/index.css
src/components/ui/DesignSystem.tsx
src/components/QuotationTable.tsx
src/pages/QuotationsPage.tsx                     put it wherever your Quotations list page lives
src/components/quotation/*.tsx                   12 files, QuotationSummary.tsx is new

After copying: stop the dev server, start it again (Tailwind config changed), hard refresh the browser.

Tune the look in one place (src/index.css):
  --radius-control / --radius-card   corner roundness app-wide
  --q-control-h, --q-card-pad, --q-gap-x, --q-gap-y   quotation form density
