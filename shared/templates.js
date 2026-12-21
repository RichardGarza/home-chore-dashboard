// Starter chores for each kind of room. Edit this file to change the defaults.
// Each chore: name, how often (days), picture, rough minutes (hidden unless turned on).
export const FREQS = [
  [7, 'Every week'], [14, 'Every 2 weeks'], [21, 'Every 3 weeks'],
  [30, 'Every month'], [60, 'Every 2 months'], [91, 'Every 3 months'],
  [122, 'Every 4 months'], [182, 'Every 6 months'], [365, 'Every year']
];
export const TYPES = [['bedroom', 'Bedroom'], ['common', 'Common area'], ['bathroom', 'Bathroom'], ['kitchen', 'Kitchen']];
export const FLOORS = [['hard', 'No, hard floor'], ['rug', 'Rug'], ['carpet', 'Carpet']];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const PICS = ['vacuum', 'fold', 'wash', 'sink', 'plant', 'bin', 'tub', 'spray'];

const chore = (name, every, pic, min) => ({ name, every, pic, min });

function floorChores(room) {
  if (room.floor === 'carpet') return [chore('Vacuum the carpet', 7, 'vacuum', 10)];
  if (room.floor === 'rug') return [
    chore('Vacuum the rug', 7, 'vacuum', 5),
    chore('Sweep the floor', 14, 'vacuum', 10),
    chore('Mop the floor', 30, 'spray', 15)
  ];
  return [chore('Vacuum or sweep', 14, 'vacuum', 10), chore('Mop the floor', 30, 'spray', 15)];
}

const ROOMS = {
  kitchen: () => [
    chore('Clean the counters', 7, 'spray', 5),
    chore('Clean the stove', 7, 'spray', 10),
    chore('Clean the sink', 7, 'sink', 5),
    chore('Clean the floor', 7, 'vacuum', 15),
    chore('Wipe down the microwave', 14, 'spray', 5),
    chore('Clean out the fridge', 30, 'spray', 20),
    chore('Degrease the range hood', 60, 'spray', 15),
    chore('Clean the oven', 182, 'spray', 45)
  ],
  bathroom: () => [
    chore('Clean the toilet', 7, 'spray', 5),
    chore('Clean the sink', 7, 'sink', 5),
    chore('Clean the floor', 7, 'vacuum', 10),
    chore('Clean the mirror', 14, 'spray', 5),
    chore('Scrub the tub and shower', 14, 'tub', 20)
  ],
  bedroom: (room) => [
    ...(room.basket ? [chore('Do the laundry', 7, 'wash', 15)] : []),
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

export const choresFor = (room) => (ROOMS[room.type] ? ROOMS[room.type](room) : []);

export const HOUSEHOLD = [
  chore('Test the smoke alarms', 30, 'spray', 5),
  chore('Change the air filter', 91, 'spray', 5),
  chore('Clean the windows', 182, 'spray', 60),
  chore('Clean the gutters', 182, 'spray', 90),
  chore('Clean the dryer vent', 365, 'spray', 30)
];
export const TRASH = chore('Take out the trash', 7, 'bin', 5);

export const freqName = (n) => (FREQS.find((f) => f[0] === n) || [0, `Every ${n} days`])[1];
export const perWeek = (chores) => chores.reduce((sum, c) => sum + 7 / c.every, 0);
