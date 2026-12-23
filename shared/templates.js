// Starter chores for each kind of room. Edit this file to change the defaults.
// Each chore: name, how often (days), picture, rough minutes (hidden unless turned on).
export const FREQS = [
  [7, 'Every week'], [14, 'Every 2 weeks'], [21, 'Every 3 weeks'],
  [30, 'Every month'], [60, 'Every 2 months'], [91, 'Every 3 months'],
  [122, 'Every 4 months'], [182, 'Every 6 months'], [365, 'Every year']
];
export const TYPES = [['bedroom', 'Bedroom'], ['common', 'Common area'], ['bathroom', 'Bathroom'], ['kitchen', 'Kitchen']];
export const FLOORS = [['hard', 'Hard floor'], ['rug', 'Rug'], ['carpet', 'Carpet'],
  ['hardwood', 'Hardwood'], ['hardwood-rug', 'Hardwood + rug'], ['none', 'No floor chores']];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const PICS = ['vacuum', 'fold', 'wash', 'sink', 'plant', 'bin', 'tub', 'spray'];

const chore = (name, every, pic, min) => ({ name, every, pic, min });

function floorChores(room) {
  if (room.floor === 'none') return [];
  if (room.floor === 'carpet') return [chore('Vacuum the carpet', 7, 'vacuum', 10)];
  const rug = room.floor === 'rug' || room.floor === 'hardwood-rug';
  // Keep the original weekly floor chore for kitchens and bathrooms.
  if (room.type === 'kitchen' || room.type === 'bathroom') return [
    chore('Clean the floor', 7, 'vacuum', room.type === 'kitchen' ? 15 : 10),
    ...(rug ? [chore('Vacuum the rug', 7, 'vacuum', 5)] : [])
  ];
  if (rug) return [
    chore('Vacuum the rug', 7, 'vacuum', 5),
    chore('Sweep the floor', 14, 'vacuum', 10),
    chore('Mop the floor', 30, 'spray', 15)
  ];
  return [chore('Vacuum or sweep', 14, 'vacuum', 10), chore('Mop the floor', 30, 'spray', 15)];
}

const ROOMS = {
  kitchen: (room) => [
    chore('Clean the counters', 7, 'spray', 5),
    chore('Clean the stove', 7, 'spray', 10),
    chore('Clean the sink', 7, 'sink', 5),
    ...floorChores(room),
    chore('Wipe down the microwave', 14, 'spray', 5),
    chore('Clean out the fridge', 30, 'spray', 20),
    chore('Clean the oven', 182, 'spray', 45)
  ],
  bathroom: (room) => [
    chore('Clean the toilet', 7, 'spray', 5),
    chore('Clean the sink', 7, 'sink', 5),
    ...floorChores(room),
    chore('Clean the mirror', 14, 'spray', 5),
    chore('Scrub the tub and shower', 14, 'tub', 20)
  ],
  bedroom: (room) => [
    chore('Wash the sheets', 14, 'fold', 15),
    ...floorChores(room),
    chore('Dust', 30, 'spray', 10)
  ],
  common: (room) => [
    chore('Dust', 14, 'spray', 10),
    ...floorChores(room),
    chore('Vacuum the couch and chairs', 60, 'vacuum', 10)
  ]
};

export const choresFor = (room) => (ROOMS[room.type] ? [
  ...(room.basket ? [chore('Do the laundry', 7, 'wash', 15)] : []),
  ...ROOMS[room.type](room)
] : []);

// Room words, so "Living room" reads "in the living room" while "Room B" or "Emma's room" stay as typed.
const ROOM_NOUNS = new Set(['room', 'kitchen', 'bathroom', 'bath', 'bedroom', 'office', 'den', 'nursery', 'hall', 'hallway',
  'garage', 'closet', 'basement', 'attic', 'study', 'loft', 'porch', 'patio', 'pantry', 'entry', 'entryway', 'foyer',
  'mudroom', 'suite', 'area', 'playroom', 'library', 'gym', 'studio', 'lounge', 'space']);
const ROOM_WORDS = new Set([...ROOM_NOUNS, 'master', 'primary', 'guest', 'main', 'kids', 'kid', 'family', 'living', 'dining',
  'great', 'laundry', 'utility', 'front', 'back', 'upstairs', 'downstairs', 'half', 'full', 'powder', 'sun', 'mud', 'play',
  'rec', 'game', 'common', 'spare', 'second', 'first', 'big', 'little', 'small', 'baby', 'media', 'sitting', 'and']);

export function inRoom(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (!n) return '';
  if (/['’]s\b/i.test(n) || /^(the|my|our)\s/i.test(n)) return `in ${n}`;
  const words = n.split(' ');
  const generic = ROOM_NOUNS.has(words.at(-1).toLowerCase())
    && words.every((w, i) => i === 0 || ROOM_WORDS.has(w.toLowerCase()) || w === w.toLowerCase());
  if (!generic) return `in ${n}`;
  return 'in the ' + words.map((w, i) => ((i === 0 || ROOM_WORDS.has(w.toLowerCase())) && /^[A-Z][a-z]*$/.test(w) ? w.toLowerCase() : w)).join(' ');
}

// Cards say where: "Clean the floor in the kitchen". Whole-home chores, and names that already
// mention the room, stay as they are. Only the display changes; saved names stay stable for room edits.
export function choreTitle(state, task) {
  if (!task.room) return task.name;
  const room = state.rooms.find(item => item.id === task.room);
  if (!room || !room.name.trim()) return task.name;
  if (task.name.toLowerCase().includes(room.name.trim().toLowerCase())) return task.name;
  return `${task.name} ${inRoom(room.name)}`;
}

export const HOUSEHOLD = [
  chore('Change the air filter', 91, 'spray', 5),
  chore('Clean the windows', 182, 'spray', 60),
];
export const TRASH = chore('Take out the trash', 7, 'bin', 5);

export const freqName = (n) => (FREQS.find((f) => f[0] === n) || [0, `Every ${n} days`])[1];
export const perWeek = (chores) => chores.reduce((sum, c) => sum + 7 / c.every, 0);
