// The customer email, printed on the sheet that folds into the trailer.
// Returns where the highlighted words landed, so the highlighter strokes can sit on the paper.

export const PAGE_W = 1200;
export const PAGE_H = 1840;
export interface Mark { x: number; y: number; w: number; h: number; /** Where the printed line ends, for the tick next to it. */ end: number }

const INK = '#18205a';
const FONT = '"Archivo Variable", Archivo, Helvetica, Arial, sans-serif';

/** Text between *asterisks* gets highlighted. y is chosen so no line crosses a fold (480, 920, 1400). */
const LINES: [y: number, size: number, weight: number, text: string][] = [
  [118, 34, 500, 'From  orders@tallowbirch.example'],
  [168, 34, 500, 'To  dispatch@larkspur.example'],
  [292, 62, 750, 'Truck for Wednesday,'],
  [364, 62, 750, 'Utrecht to Cologne'],
  [560, 42, 450, 'We need one truck this week, please.'],
  [668, 42, 700, 'Collect'],
  [728, 42, 450, '*Wednesday 13 January, 08:00-11:00*'],
  [790, 42, 450, '*Kanaalweg 112, 3526 KM Utrecht, NL*'],
  [1016, 46, 700, 'Deliver'],
  [1082, 46, 450, '*Thursday 14 January*'],
  [1148, 46, 450, '*Aachener Strasse 512, 50933 Cologne, DE*'],
  [1254, 46, 700, 'Load'],
  [1320, 46, 450, '*14 pallets* of *boxed soap*, *7,900 kg* gross'],
  [1500, 42, 450, 'There is no dock in Cologne, so the'],
  [1560, 42, 450, 'driver needs a *tail lift*.'],
  [1620, 42, 450, 'Our reference is *TB-20714*.'],
  [1722, 42, 450, 'Thank you, Marit Hoekstra'],
];

export function drawLetter(): { canvas: HTMLCanvasElement; marks: Mark[] } {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W; canvas.height = PAGE_H;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, PAGE_W, PAGE_H);
  // Paper grain: faint fibres, so large flat panels do not look like plastic.
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = `rgba(24,32,90,${0.012 + Math.random() * 0.022})`;
    c.fillRect(Math.random() * PAGE_W, Math.random() * PAGE_H, 1 + Math.random() * 9, 1.2);
  }
  c.strokeStyle = INK; c.lineWidth = 3;
  c.beginPath(); c.moveTo(90, 210); c.lineTo(PAGE_W - 90, 210); c.stroke();
  const marks: Mark[] = [];
  c.fillStyle = INK; c.textBaseline = 'alphabetic';
  for (const [y, size, weight, text] of LINES) {
    c.font = `${weight} ${size}px ${FONT}`;
    let x = 90;
    const first = marks.length;
    text.split('*').forEach((part, i) => {
      const w = c.measureText(part).width;
      if (i % 2) marks.push({ x: x - 8, y: y - size * 0.86, w: w + 16, h: size * 1.18, end: 0 });
      c.fillText(part, x, y); x += w;
    });
    for (let i = first; i < marks.length; i++) marks[i].end = x;
  }
  return { canvas, marks };
}

/** A rubber stamp drawn on a transparent square or strip. */
export function drawStamp(kind: 'tick' | 'number'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = kind === 'tick' ? 256 : 900; canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.strokeStyle = c.fillStyle = kind === 'tick' ? '#12804a' : '#d4233f';
  c.lineWidth = 16; c.lineJoin = c.lineCap = 'round';
  if (kind === 'tick') {
    c.beginPath(); c.arc(128, 128, 108, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 26; c.beginPath(); c.moveTo(78, 134); c.lineTo(114, 170); c.lineTo(182, 92); c.stroke();
  } else {
    c.strokeRect(14, 34, 872, 188);
    c.font = `800 58px ${FONT}`; c.textAlign = 'center'; c.fillText('Booked once', 450, 108);
    c.font = `800 84px ${FONT}`; c.fillText('HB-2027-0036', 450, 194);
  }
  return canvas;
}
