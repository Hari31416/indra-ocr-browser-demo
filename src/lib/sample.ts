/** Draws a small page with a heading, prose, two displayed equations and a table, so the demo works without a file. */
export async function makeSamplePage(): Promise<Uint8Array> {
  const W = 1240
  const H = 1500
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!

  g.fillStyle = '#fbfaf6'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#16161a'
  g.strokeStyle = '#16161a'
  g.textBaseline = 'alphabetic'
  const serif = (px: number, style = '') => (g.font = `${style} ${px}px "Times New Roman", Times, serif`.trim())

  serif(60, 'bold')
  g.fillText('Two Classic Identities', 110, 170)
  serif(32)
  ;[
    'Two classic identities are shown below: the Pythagorean relation for a',
    'right triangle, and Euler\'s identity, which links the constants e, i,',
    'and pi in a single short equation. A table of results follows.',
  ].forEach((t, i) => g.fillText(t, 110, 255 + i * 52))

  // text with a superscript, drawn at (x, y); returns the x after it
  const sup = (base: string, exp: string, x: number, y: number, size: number, style = 'italic') => {
    serif(size, style)
    g.fillText(base, x, y)
    const bw = g.measureText(base).width
    serif(size * 0.62, style)
    g.fillText(exp, x + bw + 1, y - size * 0.42)
    return x + bw + g.measureText(exp).width + 2
  }
  const text = (t: string, x: number, y: number, size: number, style = '') => {
    serif(size, style)
    g.fillText(t, x, y)
    return x + g.measureText(t).width
  }

  let x: number
  // equation 1:  a² + b² = c²
  const e1y = 575
  x = sup('a', '2', 470, e1y, 56)
  text('+', x + 14, e1y, 52)
  x = sup('b', '2', x + 70, e1y, 56)
  text('=', x + 14, e1y, 52)
  x = sup('c', '2', x + 76, e1y, 56)
  text('(1)', W - 190, e1y, 34)

  // equation 2:  e^{iπ} + 1 = 0
  const e2y = 700
  x = sup('e', 'iπ', 440, e2y, 56)
  x = text('+', x + 18, e2y, 52)
  x = text('1', x + 18, e2y, 56)
  x = text('=', x + 18, e2y, 52)
  text('0', x + 18, e2y, 56)
  text('(2)', W - 190, e2y, 34)

  serif(32)
  g.fillText('Measured values for three test samples are listed here.', 110, 860)

  // table
  const rows = [
    ['Sample', 'Mass (g)', 'Result'],
    ['A-101', '12.40', 'Pass'],
    ['B-202', '9.85', 'Pass'],
    ['C-303', '15.02', 'Fail'],
  ]
  const x0 = 200
  const y0 = 910
  const colW = [300, 280, 280]
  const rowH = 70
  const tw = colW.reduce((a, b) => a + b, 0)
  g.lineWidth = 2
  g.strokeRect(x0, y0, tw, rowH * rows.length)
  rows.forEach((r, ri) => {
    let cx = x0
    r.forEach((cell, ci) => {
      text(cell, cx + 20, y0 + ri * rowH + 47, 34, ri === 0 ? 'bold' : '')
      if (ci > 0) {
        g.beginPath()
        g.moveTo(cx, y0)
        g.lineTo(cx, y0 + rowH * rows.length)
        g.stroke()
      }
      cx += colW[ci]
    })
    if (ri > 0) {
      g.beginPath()
      g.moveTo(x0, y0 + ri * rowH)
      g.lineTo(x0 + tw, y0 + ri * rowH)
      g.stroke()
    }
  })

  serif(32)
  g.fillText('Bonjour tout le monde. Это короткая строка на русском языке.', 110, 1330)

  // scanner-like grain
  const img = g.getImageData(0, 0, W, H)
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 14
    img.data[i] += n
    img.data[i + 1] += n
    img.data[i + 2] += n
  }
  g.putImageData(img, 0, 0)

  const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'))
  return new Uint8Array(await blob.arrayBuffer())
}
