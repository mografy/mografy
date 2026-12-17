// Everything that is about this product. An invented one: an app that keeps house plants alive.
import { noteScreen, phoneScreen } from './screens.js';
import type { FilmContent } from './shots.js';
import type { APP } from './blueprints.js';

const leaf = noteScreen({ name: 'Monstera', role: 'By the window', picture: 'monstera', lines: ['Yellow at the edges'] });
const home = phoneScreen({ title: 'Good morning', sub: 'Two plants are thirsty', picture: 'shelf', rows: [['Monstera', 'A cup of water', 'Now'], ['Fig', 'Half a cup', 'Now'], ['Fern', 'Happy', 'Fri'], ['Aloe', 'Leave it be', '12 d']], button: 'Add a plant' });
const add = phoneScreen({ title: 'New plant', sub: 'Show it to the camera', rows: [['Monstera', 'Found it', ''], ['Light', 'Two metres from glass', ''], ['Water', 'Every nine days', '']], button: 'Add a plant' });
const care = phoneScreen({ title: 'Monstera', sub: 'Thirsty, not sick', picture: 'monstera', rows: [['Water', 'One cup, slowly', 'Now'], ['Light', 'Half a metre closer', ''], ['Leaves', 'Wipe them', 'Sun']], button: 'Share with Noor' });
const light = phoneScreen({ title: 'Light', sub: 'Measured at noon', big: ['640 lx', 'Enough for a fern'], rows: [['Sill', 'Very bright', ''], ['Shelf', 'Just right', ''], ['Hall', 'Only for the aloe', '']], button: 'Find a spot' });

export const content: FilmContent<typeof APP> = {
  brand: { name: 'Sprigly', url: 'sprigly.example' },
  look: { night: '#0c1712', day: '#f8faf3', snow: '#f5fbef', ink: '#17251c', accent: '#2f8f4e', tint: '#b9e8b4', warm: '#ffb37a', paper: '#ffffff', text: '#17251c', soft: '#728075', line: '#e5ece3', fill: '#f1f6ee', head: 'Manrope', body: 'Manrope', weight: 700, radius: 26 },
  shots: {
    S01: { line: 'Keep one alive' },
    S02: { line: 'Just one green thing' },
    S03: { screen: add, spot: 'drop', item: leaf, line: 'Show it a leaf', lights: 'row0' },
    S04: { screens: [home, care, light], line: 'It knows what it needs' },
    S05: { from: 0, to: 365, line: 'days and still green' },
    S06: { line: 'Look who made it' },
    S07: { screen: home, focus: 'row0', line: 'Two are thirsty' },
    S08: { screen: home, spot: 'row0', line: 'One cup. That is all.' },
    S09: { cards: [noteScreen({ name: 'Fig', role: 'Kitchen', lines: ['New leaf on Tuesday'] }), noteScreen({ name: 'Fern', role: 'Bathroom', lines: ['Loves the steam'] }), noteScreen({ name: 'Aloe', role: 'Hall', lines: ['Please stop watering'] }), noteScreen({ name: 'Monstera', role: 'Window', lines: ['Taller than Noor'] })], line: 'A name for each' },
    S10: { screen: care, spot: 'button' },
    S11: { line: 'Away? Noor has them.' },
    S12: { line: 'Start with one' },
    S13: {},
  },
};
