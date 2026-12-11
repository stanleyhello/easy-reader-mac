function stream(dictionary, body) {
  return Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${body.length} >>\nstream\n`),
    body,
    Buffer.from("\nendstream"),
  ]);
}

function pdf(pageResources, content, extras = []) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 300] /Resources << ${pageResources} >> /Contents 4 0 R >>`,
    stream("", Buffer.from(content)),
    ...extras,
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0];
  let length = parts[0].length;
  objects.forEach((object, index) => {
    const head = Buffer.from(`${index + 1} 0 obj\n`);
    const body = Buffer.from(object);
    const end = Buffer.from("\nendobj\n");
    offsets.push(length);
    length += head.length + body.length + end.length;
    parts.push(head, body, end);
  });
  const entries = offsets.slice(1).map((offset) => String(offset).padStart(10, "0") + " 00000 n \n").join("");
  parts.push(Buffer.from(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${entries}trailer\n`
    + `<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(parts);
}

export function selectablePDF() {
  return pdf("/Font << /F1 5 0 R >>", "BT /F1 25 Tf 35 218 Td (Selectable words are ready. A second sentence follows.) Tj ET", [
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]);
}

export function scannedPDF(jpeg) {
  return pdf("/XObject << /Photo 5 0 R >>", "q 600 0 0 300 0 0 cm /Photo Do Q", [
    stream("/Type /XObject /Subtype /Image /Width 1200 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", jpeg),
  ]);
}
