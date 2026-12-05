// Small, valid PDFs written in code, so the test fixtures are readable in a
// diff instead of binary files. Each page shows its lines of text in
// Helvetica; a page with no lines is blank, like a scan with no text layer.
function escapeText(text) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

export function makePdf(pages = [['Ada Lovelace', 'Frontend developer']]) {
  const objects = []
  const add = (body) => objects.push(body) // object number = its index + 1

  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('PAGES') // filled in below, once the page numbers are known
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')

  const pageNumbers = []
  for (const lines of pages) {
    const text = lines.map((line, i) => `${i === 0 ? '72 720 Td' : '0 -16 Td'} (${escapeText(line)}) Tj`).join(' ')
    const stream = lines.length > 0 ? `BT /F1 12 Tf ${text} ET` : ''
    add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
    const contentNumber = objects.length
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNumber} 0 R >>`,
    )
    pageNumbers.push(objects.length)
  }
  objects[1] = `<< /Type /Pages /Kids [${pageNumbers.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageNumbers.length} >>`

  let pdf = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xrefAt = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}
