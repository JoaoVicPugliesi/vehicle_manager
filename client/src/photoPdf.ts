import { jsPDF } from "jspdf";

export async function photoPdf(title: string, photos: string[], progress: (page: number) => void) {
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  pdf.setProperties({ title });
  for (const [index, url] of photos.entries()) {
    progress(index + 1);
    const response = await fetch(url);
    if (!response.ok) throw new Error("Foto indisponível");
    const src = URL.createObjectURL(await response.blob());
    try {
      const image = new Image();
      image.src = src;
      await image.decode();
      const scale = Math.min(1, 1900 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Imagem indisponível");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (index) pdf.addPage();
      pdf.setFont("helvetica", "bold").setFontSize(15).setTextColor("#20343c");
      const lines: string[] = pdf.splitTextToSize(title, 265);
      pdf.text(lines, 12, 14);
      const top = 17 + lines.length * 6;
      const fit = Math.min(273 / canvas.width, (194 - top) / canvas.height);
      const w = canvas.width * fit, h = canvas.height * fit;
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.83), "JPEG", (297 - w) / 2, top + (194 - top - h) / 2, w, h);
      pdf.setFontSize(9).text("ALENCAR MOTORS", 12, 202);
      pdf.text(`Foto ${index + 1} de ${photos.length}`, 285, 202, { align: "right" });
    } finally {
      URL.revokeObjectURL(src);
    }
  }
  return new File([pdf.output("blob")], title.replace(/[<>:"/\\|?*]/g, "-").slice(0, 120) + ".pdf", { type: "application/pdf" });
}
