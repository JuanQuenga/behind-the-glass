import { EVENT } from './event.js';

// Six typographic spreads printed on the glass; they repeat forever in both directions.

// The panes, in order; they loop forever in both directions. `layout` picks one of the six
// typographic spreads below; `links` are the only things on the glass you can click;
// `jp` is a small vertical label at the pane's right edge.
const E = EVENT;
const ITEMS = [
  {
    layout: 1,
    jp: 'ハッカソン',
    title: `(${E.season.toUpperCase()})`,
    pair: E.name.toUpperCase().split(' '),
    label: `${E.club.toUpperCase()} AT ${E.school.toUpperCase()}`,
    red: 'FREE',
    black: 'HACKATHON',
    body: `A free, one-day hackathon at ${E.school}. Come with an idea, a friend, or nothing at all. By five o’clock you’ll have built something a person can try.`,
    note: '',
    links: [{ text: 'Get on the interest list', href: E.interestUrl }],
  },
  {
    layout: 0,
    jp: '一日だけ',
    title: '(ONE DAY)',
    pair: ['9:30', 'TO 5:00'],
    label: '01 — WHEN & WHERE',
    red: 'DAYTIME ONLY',
    black: 'DEARBORN, MI',
    body: `${E.date} (${E.dateStatus}), ${E.hours} on campus. No all-nighter: you’re home for dinner.`,
    note: 'The room is still being confirmed. It goes up here the moment it’s in writing.',
    links: [],
  },
  {
    layout: 4,
    jp: 'だれでも',
    title: '(WHO)',
    pair: [`${E.seats}`, 'SEATS'],
    label: '02 — WHO CAN COME',
    red: 'BEGINNERS WELCOME',
    black: 'ANY MAJOR',
    body: `${E.eligibility}, any major. You don’t need to know how to code: come alone and we’ll help you find a team at kickoff, or bring your own team of up to four.`,
    note: '',
    links: [],
  },
  {
    layout: 1,
    jp: 'テーマ',
    title: '(THE THEME)',
    pair: ['MAKE A STUDENT’S', 'DAY EASIER'],
    label: '03 — THEME',
    red: 'ANY STACK',
    black: 'THEME',
    body: 'Build something that makes a student’s day a little easier: classes, studying, getting around, food, money, finding your people. A web app, a game, a bot: if you can show it working, it counts. Other ideas are welcome too.',
    note: '',
    links: [],
  },
  {
    layout: 3,
    jp: '当日の流れ',
    title: '(THE DAY)',
    pair: ['SEVEN HOURS'],
    label: '04 — SCHEDULE',
    red: 'DRAFT',
    black: 'RUN OF SHOW',
    body: '9:30  Check-in\n10:00  Opening\n10:15  Team forming\n10:30  Hacking starts\n12:30  Lunch\n3:30  Hacking ends\n3:45  Demos and judging\n4:30  Awards and closing',
    note: 'Mentors are around all day if you get stuck.',
    links: [],
  },
  {
    layout: 5,
    jp: 'ルール',
    title: '(THE RULES)',
    pair: ['FAIR', 'PLAY'],
    label: '05 — RULES',
    red: 'TEAMS OF 1 TO 4',
    black: 'RULES',
    body: 'Start your project when hacking opens; ideas and sketches beforehand are fine. Any language, framework, or tool is allowed. Be kind to everyone in the room.',
    note: '',
    links: [],
  },
  {
    layout: 0,
    jp: '審査',
    title: '(SHOW IT)',
    pair: ['DEMO', 'TABLES'],
    label: '06 — JUDGING',
    red: 'PRIZES TBA',
    black: 'CATEGORIES',
    body: 'Science-fair style: every team gets a table and a few minutes to show the judges what it built. Winners are announced at closing.',
    note: 'Best Overall\nBest Beginner Team\nMost Creative\nPeople’s Choice',
    links: [],
  },
  {
    layout: 5,
    jp: '参加する',
    title: '(GET IN)',
    pair: ['SAVE A', 'SEAT'],
    label: '07 — INTEREST LIST',
    red: `${E.seats} SEATS`,
    black: 'SIGN UP',
    body: 'Registration opens once the college confirms the room. Join the interest list and you’ll hear first, along with the starter kit and the final schedule.',
    note: '',
    links: [
      { text: 'Join the interest list', href: E.interestUrl },
      { text: 'programmingclub.dev', href: E.clubUrl },
      { text: `@${E.instagram} on Instagram`, href: `https://www.instagram.com/${E.instagram}/` },
    ],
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
    { kind: 'links', x: 0.02, y: 0.86 },
  ],
  [
    { kind: 'label', x: 0.02, y: 0.15 },
    { kind: 'big', say: 'pair', x: 0.017, y: 0.2 },
    { kind: 'tag', ink: 'black', x: 0.37, y: 0.36 },
    { kind: 'body', say: 'body', x: 0.63, y: 0.32, w: 0.3 },
    { kind: 'tag', ink: 'red', x: 0.63, y: 0.49 },
    { kind: 'big', say: 'title', x: 0.026, y: 0.63, align: 'right' },
    { kind: 'links', x: 0.02, y: 0.86 },
  ],
  [
    { kind: 'label', x: 0.026, y: 0.12, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.026, y: 0.165, align: 'right' },
    { kind: 'big', say: 'title', x: 0.016, y: 0.31, size: 2.1 },
    { kind: 'tag', ink: 'black', x: 0.02, y: 0.69 },
    { kind: 'body', say: 'body', x: 0.02, y: 0.745, w: 0.3 },
    { kind: 'links', x: 0.026, y: 0.82, align: 'right' },
  ],
  [
    { kind: 'body', say: 'body', x: 0.02, y: 0.16, w: 0.26 },
    { kind: 'body', say: 'note', x: 0.35, y: 0.16, w: 0.26 },
    { kind: 'label', x: 0.026, y: 0.16, align: 'right' },
    { kind: 'tag', ink: 'black', x: 0.02, y: 0.62 },
    { kind: 'tag', ink: 'red', x: 0.02, y: 0.665 },
    { kind: 'big', say: 'line', x: 0.026, y: 0.66, align: 'right', size: 1.35 },
    { kind: 'links', x: 0.02, y: 0.76 },
  ],
  [
    { kind: 'tag', ink: 'red', x: 0.02, y: 0.12 },
    { kind: 'big', say: 'pair', x: 0.026, y: 0.12, align: 'right' },
    { kind: 'label', x: 0.02, y: 0.56 },
    { kind: 'big', say: 'title', x: 0.016, y: 0.61 },
    { kind: 'body', say: 'body', x: 0.026, y: 0.8, w: 0.3, align: 'right' },
    { kind: 'links', x: 0.02, y: 0.84 },
  ],
  [
    { kind: 'label', x: 0.5, y: 0.2 },
    { kind: 'body', say: 'body', x: 0.5, y: 0.25, w: 0.28 },
    { kind: 'tag', ink: 'black', x: 0.5, y: 0.43 },
    { kind: 'big', say: 'title', x: 0.016, y: 0.57 },
    { kind: 'big', say: 'pair', x: 0.026, y: 0.57, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.02, y: 0.79 },
    { kind: 'links', x: 0.5, y: 0.465 },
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
    { kind: 'links', x: 0.04, y: 0.86 },
  ],
  [
    { kind: 'label', x: 0.04, y: 0.1 },
    { kind: 'big', say: 'pair', x: 0.04, y: 0.135 },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.29, align: 'right' },
    { kind: 'body', say: 'body', x: 0.04, y: 0.37, w: 0.6, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.52, align: 'right' },
    { kind: 'big', say: 'title', x: 0.04, y: 0.7, align: 'right' },
    { kind: 'links', x: 0.04, y: 0.86 },
  ],
  [
    { kind: 'label', x: 0.04, y: 0.1, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.14, align: 'right' },
    { kind: 'big', say: 'title', x: 0.04, y: 0.36, size: 1.3 },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.66 },
    { kind: 'body', say: 'body', x: 0.04, y: 0.7, w: 0.66 },
    { kind: 'links', x: 0.04, y: 0.88 },
  ],
  [
    { kind: 'body', say: 'body', x: 0.04, y: 0.1, w: 0.56 },
    { kind: 'label', x: 0.04, y: 0.1, align: 'right' },
    { kind: 'body', say: 'note', x: 0.04, y: 0.3, w: 0.56, align: 'right' },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.6 },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.645 },
    { kind: 'big', say: 'line', x: 0.04, y: 0.75, align: 'right', size: 1.2 },
    { kind: 'links', x: 0.04, y: 0.88 },
  ],
  [
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.1 },
    { kind: 'big', say: 'pair', x: 0.04, y: 0.14, align: 'right' },
    { kind: 'label', x: 0.04, y: 0.5 },
    { kind: 'big', say: 'title', x: 0.04, y: 0.54 },
    { kind: 'body', say: 'body', x: 0.04, y: 0.76, w: 0.6, align: 'right' },
    { kind: 'links', x: 0.04, y: 0.32 },
  ],
  [
    { kind: 'label', x: 0.04, y: 0.12 },
    { kind: 'body', say: 'body', x: 0.04, y: 0.16, w: 0.62 },
    { kind: 'tag', ink: 'black', x: 0.04, y: 0.32 },
    { kind: 'big', say: 'title', x: 0.04, y: 0.5 },
    { kind: 'big', say: 'pair', x: 0.04, y: 0.62, align: 'right' },
    { kind: 'tag', ink: 'red', x: 0.04, y: 0.82 },
    { kind: 'links', x: 0.04, y: 0.88 },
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

export const PANE_COUNT = ITEMS.length;
/** for the index menu: '01', 'When & where' (the first pane is the event itself) */
export const SECTIONS = ITEMS.map((it, i) => {
  const name = i === 0 ? E.name : it.label.split('—').pop().trim().toLowerCase();
  return { number: String(i).padStart(2, '0'), name: name[0].toUpperCase() + name.slice(1) };
});

/** Fill `el` with pane `n` (any integer). */
export function printSection(el, n, tall) {
  el.replaceChildren();
  const copy = ITEMS[mod(n, ITEMS.length)];
  el.dataset.section = String(n);
  el.dataset.layout = String(copy.layout);
  const layout = (tall ? TALL : WIDE)[copy.layout];
  for (const item of layout) {
    const text = item.kind === 'links' ? null : words(item, copy);
    if (item.kind === 'links' ? !copy.links.length : !text[0]) continue;
    const ink = document.createElement('div');
    ink.className = `ink ink--${item.kind}${item.kind === 'tag' ? ` ink--${item.ink}` : ''}`;
    ink.style.top = `${(item.y * 100).toFixed(2)}%`;
    if (item.align === 'right') {
      ink.style.right = `${(item.x * 100).toFixed(2)}%`;
      ink.style.textAlign = 'right';
    } else ink.style.left = `${(item.x * 100).toFixed(2)}%`;
    if (item.kind === 'links') {
      for (const l of copy.links) {
        const a = document.createElement('a');
        a.href = l.href;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = l.text;
        ink.append(a);
      }
    } else if (item.kind === 'big') {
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
  if (copy.jp) {
    const jp = document.createElement('div');
    jp.className = 'ink ink--jp';
    jp.lang = 'ja';
    jp.textContent = copy.jp;
    el.append(jp);
  }
}
