// Playable characters. Plain data so the multiplayer server can import it too.
// Each character can be worn by one player at a time (first come, first served);
// a player left without one suits up as the procedural Incendio hero.
export const CHARACTERS = [
  { id: 'miles', label: 'Miles', accent: '#e8323c' },
  { id: 'gwen', label: 'Gwen', accent: '#ff5fa2' },
  { id: 'noir', label: 'Noir', accent: '#b8b8b8' },
  { id: 'peter', label: 'Peter', accent: '#2e8bff' },
  { id: 'prowler', label: 'Prowler', accent: '#bb78ff' },
];

export const CHARACTER_IDS = CHARACTERS.map((c) => c.id);

export const isCharacterId = (id) => CHARACTER_IDS.includes(id);
