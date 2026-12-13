// Sends a real order with a drawn fancy shape to the local server and reads it
// back, to confirm the drawing survives a round trip.
const base = 'http://localhost:3000';

const login = await fetch(`${base}/api/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'owner', password: 'admin-1234' }),
});
const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
const headers = { 'Content-Type': 'application/json', Cookie: cookie };

const strokes = [
  [[40, 20], [120, 30], [180, 80], [200, 160], [150, 230], [60, 220], [30, 140], [40, 20]],
  [[100, 60], [140, 90]],
];

const created = await fetch(`${base}/api/orders`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    color: 'Blue',
    customer: 'Fancy shape test',
    lines: [
      { shape: 'Fancy pear', size: '12x9 mm', pcs: 3, fancy: { size: '12x9 mm', strokes } },
    ],
  }),
});

const body = await created.json();
if (created.status !== 201) {
  console.error('FAILED', created.status, body);
  process.exit(1);
}

const [line] = body.order.lines;
const points = line.fancy.strokes.reduce((n, s) => n + s.length, 0);
console.log('status', created.status);
console.log('shape:', line.shape, '| size:', line.size, '| pcs:', line.pcs);
console.log('drawing kept:', line.fancy.strokes.length, 'strokes,', points, 'points');
console.log('fancy size:', line.fancy.size);
console.log('round trip ok:', JSON.stringify(line.fancy.strokes) === JSON.stringify(strokes));
