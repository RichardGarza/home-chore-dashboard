import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, emptyState } from '../shared/planner.js';

// Exercise the wizard through its event handlers with no browser or persistent storage.
async function wizard() {
  const { bindSetup, setupHtml } = await import('../public/setup.js?case=' + crypto.randomUUID());
  const events = {}, requests = [];
  const app = {
    dataset: {}, contains: () => true, querySelector: () => null,
    addEventListener(type, handler) { events[type] = handler; }
  };
  bindSetup(app, {
    render() {}, onReady() {},
    async api(path, options) { requests.push(JSON.parse(options.body)); }
  });
  return {
    requests, html: () => setupHtml(String),
    click(setup, value) { events.click({ target: { closest: () => ({ dataset: { setup, value } }) } }); },
    name(value) { events.input({ target: { id: 'setup-room-name', value } }); },
    next() { return events.submit({ target: { id: 'setup-form' }, preventDefault() {} }); }
  };
}

test('room questions create distinct common areas and preserve edits when counts change', async () => {
  const { click, next, name, html, requests } = await wizard();
  assert.match(html(), /How many bedrooms\?/);
  click('bedrooms', 'up');
  click('bathrooms', 'up');
  await next();
  assert.match(html(), /common room separate from the living room/);
  click('dining', '1');
  click('common', '1');
  click('other', 'up');
  click('other', 'up');
  await next();
  name('Test bedroom');
  click('floor', 'rug');
  click('basket', 'yes');
  await next();
  await next();
  name('Test kitchen');
  for (let i = 0; i < 4; i++) click('back');
  click('bedrooms', 'down');
  await next();
  await next();
  for (let i = 0; i < 9; i++) await next();
  click('trash', '5');
  await next();
  assert.equal(requests.length, 0);
  await next();
  const [body] = requests;
  assert.equal(body.trash, 5);
  assert.deepEqual(body.rooms[0], { name: 'Test bedroom', type: 'bedroom', floor: 'rug', basket: true });
  assert.deepEqual(body.rooms[1], { name: 'Test kitchen', type: 'kitchen' });
  assert.deepEqual(body.rooms.slice(2).map(r => r.name), ['Bathroom 1', 'Bathroom 2', 'Living room',
    'Dining room', 'Common room', 'Other common area 1', 'Other common area 2']);
  assert.ok(body.rooms.slice(4).every(r => r.type === 'common'));
  const state = emptyState();
  apply(state, body, 20000);
  assert.ok(state.tasks.some(t => t.name === 'Do the laundry'));
  assert.throws(() => apply(state, body, 20000), /already set up/);
});

test('a single extra common area works without any default rooms', async () => {
  const { click, next, html, requests } = await wizard();
  click('bedrooms', 'down');
  click('kitchen', '0');
  click('bathrooms', 'down');
  await next();
  click('living', '0');
  await next();
  assert.match(html(), /at least one room/);
  click('other', 'up');
  for (let i = 0; i < 4; i++) await next();
  assert.deepEqual(requests[0].rooms, [{ name: 'Other common area 1', type: 'common', floor: 'hard' }]);
});

test('over-limit selections are rejected without truncating the draft', async () => {
  const { click, next, html, requests } = await wizard();
  await next();
  for (let i = 0; i < 17; i++) click('other', 'up');
  await next();
  assert.match(html(), /Remove 1 to continue/);
  click('other', 'down');
  await next();
  assert.match(html(), /Room 1 of 20/);
  assert.equal(requests.length, 0);
});

test('mixed floors are selectable on bedrooms and living rooms, and preview copy omits weekly totals', async () => {
  const { click, next, html, requests } = await wizard();
  click('kitchen', '0');
  click('bathrooms', 'down');
  await next();
  await next();
  for (const label of ['Bedroom 1', 'Living room']) {
    assert.ok(html().includes(label));
    for (const choice of ['Hard floor', 'Carpet', 'Rug', 'Hardwood', 'Hardwood + rug']) assert.ok(html().includes('>' + choice + '</button>'));
    click('floor', 'hardwood-rug');
    assert.match(html(), /Vacuum the rug/);
    assert.match(html(), /Sweep the floor/);
    assert.match(html(), /Mop the floor/);
    await next();
  }
  assert.doesNotMatch(html(), /chores a week/);
  await next();
  assert.doesNotMatch(html(), /enough for this home|chores a week/);
  await next();
  assert.deepEqual(requests[0].rooms.map(room => room.floor), ['hardwood-rug', 'hardwood-rug']);
});
