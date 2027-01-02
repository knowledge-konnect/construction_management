import { strToU8, zipSync } from 'fflate';
import type { Report, ReportCell, ReportColumn } from './shared/report.js';
import { periodWords } from './shared/reportPdf.js';

// The Excel file of a report: one sheet, with real numbers and dates so a CA can add and filter them.

// The styles below, by their place in cellXfs
const STYLE = { text: 0, title: 1, head: 2, headRight: 3, money: 4, date: 5, number: 6, percent: 7, boldText: 8, boldMoney: 9, boldNumber: 10, muted: 11 } as const;

const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="[&gt;=10000000]##\\,##\\,##\\,##0.00;[&gt;=100000]##\\,##\\,##0.00;##,##0.00"/><numFmt numFmtId="165" formatCode="dd\\-mmm\\-yyyy"/><numFmt numFmtId="166" formatCode="0&quot;%&quot;"/></numFmts>
<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF5E6870"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E2A32"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3EFE7"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="12">
<xf/><xf fontId="1" applyFont="1"/>
<xf fontId="2" fillId="2" applyFont="1" applyFill="1"/><xf fontId="2" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf><xf numFmtId="0"/><xf numFmtId="166" applyNumberFormat="1"/>
<xf fontId="3" fillId="3" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="3" fillId="3" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf fontId="3" fillId="3" applyFont="1" applyFill="1"/>
<xf fontId="4" applyFont="1"/>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// Characters that XML does not allow are dropped
const safe = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26));
/** Excel counts days from 30 December 1899. */
const serial = (day: string) => Math.round(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / 86_400_000) + 25_569;

/** Text is always written as text, so a name that starts with "=" is never run as a formula. */
const textCell = (ref: string, value: string, style: number) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${safe(value)}</t></is></c>`;
const numberCell = (ref: string, value: number, style: number) => `<c r="${ref}" s="${style}"><v>${value}</v></c>`;

function cellOf(ref: string, kind: ReportColumn['kind'], value: ReportCell, bold: boolean) {
    if (value === null || value === '') return bold ? `<c r="${ref}" s="${STYLE.boldText}"/>` : '';
    if (kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return numberCell(ref, serial(value), STYLE.date);
    if (typeof value !== 'number') return textCell(ref, value, bold ? STYLE.boldText : STYLE.text);
    if (bold) return numberCell(ref, value, kind === 'money' ? STYLE.boldMoney : STYLE.boldNumber);
    return numberCell(ref, value, kind === 'money' ? STYLE.money : kind === 'percent' ? STYLE.percent : STYLE.number);
}

export function buildReportExcel(report: Report, companyName: string): Uint8Array {
    const rows: string[] = [];
    const widths: number[] = [];
    const add = (cells: string[]) => rows.push(`<row r="${rows.length + 1}">${cells.join('')}</row>`);
    const at = (column: number) => `${letter(column)}${rows.length + 1}`;
    add([textCell(at(0), `${report.title}: ${report.scope}`, STYLE.title)]);
    add([textCell(at(0), `${companyName}, ${periodWords(report)}`, STYLE.muted)]);
    add([]);
    for (const one of report.figures) add([textCell(at(0), one.name, STYLE.text), numberCell(at(1), one.value, one.kind === 'percent' ? STYLE.percent : STYLE.money)]);
    for (const table of report.tables) {
        add([]);
        add([textCell(at(0), table.title, STYLE.boldText)]);
        if (!table.rows.length) {
            add([textCell(at(0), table.empty, STYLE.muted)]);
            continue;
        }
        add(table.columns.map((one, i) => textCell(at(i), one.name, ['text', 'date'].includes(one.kind) ? STYLE.head : STYLE.headRight)));
        table.columns.forEach((one, i) => {
            const longest = one.kind === 'text' ? Math.max(one.name.length, ...table.rows.map((row) => String(row.cells[i] ?? '').length)) + 2 : 15;
            widths[i] = Math.min(45, Math.max(widths[i] ?? 12, longest));
        });
        for (const row of table.rows) add(row.cells.map((cell, i) => cellOf(at(i), table.columns[i].kind, cell, false)));
        if (table.total) add(table.total.map((cell, i) => cellOf(at(i), table.columns[i].kind, cell, true)));
    }
    if (report.notes.length) add([]);
    for (const note of report.notes) add([textCell(at(0), note, STYLE.muted)]);
    widths[0] = Math.max(widths[0] ?? 0, 24);

    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${Array.from(widths, (width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width ?? 12}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData><pageSetup orientation="landscape"/></worksheet>`;
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    return zipSync({
        '[Content_Types].xml': strToU8(`${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
        '_rels/.rels': strToU8(`${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
        'xl/workbook.xml': strToU8(`${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${safe(report.title.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
        'xl/_rels/workbook.xml.rels': strToU8(`${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
        'xl/worksheets/sheet1.xml': strToU8(sheet),
        'xl/styles.xml': strToU8(styles),
    });
}
