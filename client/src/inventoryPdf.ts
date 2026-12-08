import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";

export function inventoryPdf(title: string, fields: string[], records: string[][], filters: string[]) {
  const compact = fields.length <= 6;
  const pdf = new jsPDF({ unit: "mm", orientation: compact && fields.length > 4 ? "landscape" : "portrait" });
  pdf.setProperties({ title });
  const width = pdf.internal.pageSize.getWidth();
  pdf.setFillColor(24, 37, 45);
  pdf.rect(0, 0, width, 15, "F");
  pdf.setFont("helvetica", "bold").setFontSize(10).setTextColor(255);
  pdf.text("ALENCAR MOTORS", 14, 10);
  pdf.setFont("helvetica", "normal");
  pdf.text(new Date().toLocaleDateString("pt-BR"), width - 14, 10, { align: "right" });
  pdf.setFont("helvetica", "bold").setFontSize(20).setTextColor(24, 37, 45);
  const heading = pdf.splitTextToSize(title, width - 28);
  pdf.text(heading, 14, 28);
  const y = 30 + heading.length * 8;
  pdf.setFont("helvetica", "normal").setFontSize(10);
  const summary = pdf.splitTextToSize([
    records.length + (records.length === 1 ? " veículo" : " veículos"), ...filters,
  ].join("  |  "), width - 28);
  pdf.text(summary, 14, y);
  const startY = y + summary.length * 5 + 3;
  const options = {
    margin: { left: 14, right: 14, top: 14, bottom: 18 },
    styles: { fontSize: 9, cellPadding: 2.4, textColor: "#24343c" },
    headStyles: { fillColor: "#206957", textColor: "#ffffff" },
    alternateRowStyles: { fillColor: "#eff5f3" },
    rowPageBreak: "avoid" as const,
  };
  if (compact) {
    autoTable(pdf, { ...options, startY, head: [fields], body: records });
  } else {
    // Keep long field selections readable by laying out each vehicle in three columns.
    records.forEach((record, index) => {
      const body: string[][] = [];
      for (let i = 0; i < fields.length; i += 3) {
        body.push(fields.slice(i, i + 3).map((field, j) => field + "\n" + (record[i + j] || "—")));
      }
      autoTable(pdf, {
        ...options, startY: index === 0 ? startY : undefined, pageBreak: "avoid",
        head: [[{ content: "Veículo " + (index + 1), colSpan: 3 }]], body,
        styles: { ...options.styles, cellWidth: (width - 28) / 3 },
      });
    });
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFontSize(9).setTextColor(85, 101, 107);
    pdf.text("Página " + page + " de " + pages, width - 14, pdf.internal.pageSize.getHeight() - 8, { align: "right" });
  }
  return pdf;
}
