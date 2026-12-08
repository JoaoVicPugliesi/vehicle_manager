export function csvField(value: string) {
  const safe = /^\s*[=+@\-]|^[\t\r\n]/.test(value.normalize("NFKC"))
    ? "'" + value
    : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function download(name: string, csv: string) {
  const url = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
