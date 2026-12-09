// Six typographic spreads printed on the glass; they repeat forever in both directions.

const COPY = [
  {
    title: '(FIRST LIGHT)',
    pair: ['FROSTED', 'MORNING'],
    label: 'NO. 01 — EAST WING',
    red: 'OPEN NOW',
    black: 'NOTICE',
    body: 'The cleaner comes on Tuesdays. Until then the glass keeps everything: a cup ring, a sleeve, the shape of whoever leaned here last.',
    note: 'Please do not knock. Someone is always on the other side.',
  },
  {
    title: '(CORRIDOR)',
    pair: ['SLOW', 'HANDS'],
    label: 'INDEX, VOL. 2',
    red: 'LAST CALL',
    black: 'PRINT',
    body: 'We moved the shelves twice before the light felt right. Now the afternoon lands on the floor in long, careful strips.',
    note: 'Doors close at six. The lamps stay on a little longer.',
  },
  {
    title: '(HOLD)',
    pair: ['CLOSE', 'ENOUGH'],
    label: 'ROOM 11',
    red: 'IN PROGRESS',
    black: 'SKETCH',
    body: 'A pane between two rooms is a polite kind of wall. It lets the shapes through and keeps the faces to itself.',
    note: 'Leave the window ajar if the radiator ticks.',
  },
  {
    title: '(WEST SIDE)',
    pair: ['GREY', 'WATER'],
    label: 'THURSDAYS',
    red: 'ONE DAY ONLY',
    black: 'LEDGER',
    body: 'The fog came in off the harbour before lunch and stayed. Everyone spoke a little more quietly, as if it were listening.',
    note: 'Coats on the left hooks, umbrellas by the stairs. Mind the step at the landing, it is lower than it looks.',
  },
  {
    title: '(PASSAGE)',
    pair: ['NIGHT', 'FERRY'],
    label: 'GATE B',
    red: 'FEW LEFT',
    black: 'EDITION 3',
    body: 'Nobody slept on the crossing. We counted the lights along the far shore and lost count somewhere past forty.',
    note: 'Boarding from the lower deck only.',
  },
  {
    title: '(INTERVAL)',
    pair: ['WARM', 'STATIC'],
    label: 'ON THE SILL',
    red: 'NO CHARGE',
    black: 'STUDIO',
    body: 'Three pears, a folded map, a key that fits nothing in the house. At five the sun reaches the pears and stops.',
    note: 'Someone downstairs is tuning a cello, slowly.',
  },
];

// x, y: fractions of the pane; align right measures x from the right edge; w: body width
const WIDE = [
  [
    { kind: 'label', x: 0.02, y: 0.13 },
    { kind: 'big', say: 'title', x: 0.018, y: 0.18 },
    { kind: 'body', say: 'body', x: 0.02, y: 0.33, w: 0.27 },
    { kind: 'tag', ink: 'red', x: 0.21, y: 0.49 },
    { kind: 'big', say: 'pair', x: 0.026, y: 0.5, align: 'right' },
    { kind: 'tag', ink: 'black', x: 0.69, y: 0.69 },
    { kind: 'body', say: 'note', x: 0.69, y: 0.745, w: 0.28 },
  ],
  [
    { kind: 'label', x: 0.02, y: 0.15 },
    { kind: 'big', say: 'pair', x: 0.017, y: 0.2 },
    { kind: 'tag', ink: 'black', x: 0.37, y: 0.36 },
    { kind: 'body', say: 'body', x: 0.63, y: 0.32, w: 0.3 },
    { kind: 'tag', ink: 'red', x: 0.63, y: 0.49 },
    { kind: 'big', say: 'title', x: 0.026, y: 0.63, align: 'right' },
  ],
  [
    { kind: 'label', x: 0.026, y: 0.12, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.026, y: 0.165, align: 'right' },
    { kind: 'big', say: 'title', x: 0.016, y: 0.31, size: 2.1 },
    { kind: 'tag', ink: 'black', x: 0.02, y: 0.69 },
    { kind: 'body', say: 'body', x: 0.02, y: 0.745, w: 0.3 },
  ],
  [
    { kind: 'body', say: 'body', x: 0.02, y: 0.16, w: 0.26 },
    { kind: 'body', say: 'note', x: 0.35, y: 0.16, w: 0.26 },
    { kind: 'label', x: 0.026, y: 0.16, align: 'right' },
    { kind: 'tag', ink: 'black', x: 0.02, y: 0.62 },
    { kind: 'tag', ink: 'red', x: 0.02, y: 0.665 },
    { kind: 'big', say: 'line', x: 0.026, y: 0.66, align: 'right', size: 1.35 },
  ],
  [
    { kind: 'tag', ink: 'red', x: 0.02, y: 0.12 },
    { kind: 'big', say: 'pair', x: 0.026, y: 0.12, align: 'right' },
    { kind: 'label', x: 0.02, y: 0.56 },
    { kind: 'big', say: 'title', x: 0.016, y: 0.61 },
    { kind: 'body', say: 'body', x: 0.026, y: 0.8, w: 0.3, align: 'right' },
  ],
  [
    { kind: 'label', x: 0.5, y: 0.2 },
    { kind: 'body', say: 'body', x: 0.5, y: 0.25, w: 0.28 },
    { kind: 'tag', ink: 'black', x: 0.5, y: 0.43 },
    { kind: 'big', say: 'title', x: 0.016, y: 0.57 },
    { kind: 'big', say: 'pair', x: 0.026, y: 0.57, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.02, y: 0.79 },
  ],
];

const TALL = [
  [
    { kind: 'big', say: 'title', x: 0.04, y: 0.12 },
    { kind: 'label', x: 0.04, y: 0.2, align: 'right' },
    { kind: 'body', say: 'body', x: 0.04, y: 0.25, w: 0.62 },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.38 },
    { kind: 'big', say: 'pair', x: 0.04, y: 0.5, align: 'right' },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.64 },
    { kind: 'body', say: 'note', x: 0.04, y: 0.74, w: 0.6, align: 'right' },
  ],
  [
    { kind: 'label', x: 0.04, y: 0.1 },
    { kind: 'big', say: 'pair', x: 0.04, y: 0.135 },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.29, align: 'right' },
    { kind: 'body', say: 'body', x: 0.04, y: 0.37, w: 0.6, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.52, align: 'right' },
    { kind: 'big', say: 'title', x: 0.04, y: 0.7, align: 'right' },
  ],
  [
    { kind: 'label', x: 0.04, y: 0.1, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.14, align: 'right' },
    { kind: 'big', say: 'title', x: 0.04, y: 0.36, size: 1.3 },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.66 },
    { kind: 'body', say: 'body', x: 0.04, y: 0.7, w: 0.66 },
  ],
  [
    { kind: 'body', say: 'body', x: 0.04, y: 0.1, w: 0.56 },
    { kind: 'label', x: 0.04, y: 0.1, align: 'right' },
    { kind: 'body', say: 'note', x: 0.04, y: 0.3, w: 0.56, align: 'right' },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.6 },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.645 },
    { kind: 'big', say: 'line', x: 0.04, y: 0.75, align: 'right', size: 1.2 },
  ],
  [
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.1 },
    { kind: 'big', say: 'pair', x: 0.04, y: 0.14, align: 'right' },
    { kind: 'label', x: 0.04, y: 0.5 },
    { kind: 'big', say: 'title', x: 0.04, y: 0.54 },
    { kind: 'body', say: 'body', x: 0.04, y: 0.76, w: 0.6, align: 'right' },
  ],
  [
    { kind: 'label', x: 0.04, y: 0.12 },
    { kind: 'body', say: 'body', x: 0.04, y: 0.16, w: 0.62 },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.32 },
    { kind: 'big', say: 'title', x: 0.04, y: 0.5 },
    { kind: 'big', say: 'pair', x: 0.04, y: 0.62, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.82 },
  ],
];

export const LAYOUT_COUNT = WIDE.length;
const mod = (a, n) => ((a % n) + n) % n;

function words(item, copy) {
  switch (item.kind) {
    case 'big':
      return item.say === 'title' ? [copy.title] : item.say === 'pair' ? [...copy.pair] : [copy.pair.join(' ')];
    case 'label':
      return [copy.label];
    case 'body':
      return [item.say === 'body' ? copy.body : copy.note];
    case 'tag':
      return [item.ink === 'red' ? copy.red : copy.black];
  }
  return [];
}

/** Fill `el` with section `n` (any integer). */
export function printSection(el, n, tall) {
  el.replaceChildren();
  el.dataset.section = String(n);
  el.dataset.layout = String(mod(n, LAYOUT_COUNT));
  const copy = COPY[mod(n, COPY.length)];
  const layout = (tall ? TALL : WIDE)[mod(n, LAYOUT_COUNT)];
  for (const item of layout) {
    const ink = document.createElement('div');
    ink.className = `ink ink--${item.kind}${item.kind === 'tag' ? ` ink--${item.ink}` : ''}`;
    ink.style.top = `${(item.y * 100).toFixed(2)}%`;
    if (item.align === 'right') {
      ink.style.right = `${(item.x * 100).toFixed(2)}%`;
      ink.style.textAlign = 'right';
    } else ink.style.left = `${(item.x * 100).toFixed(2)}%`;
    const text = words(item, copy);
    if (item.kind === 'big') {
      if (item.size) ink.style.setProperty('--big', String(item.size));
      for (const line of text) {
        const span = document.createElement('span');
        span.textContent = line;
        ink.append(span);
      }
    } else {
      if (item.kind === 'body') ink.style.width = `${(item.w * 100).toFixed(2)}%`;
      ink.textContent = text[0];
    }
    el.append(ink);
  }
}
