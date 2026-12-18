import { CHARACTERS } from '../player/characterList.js';

// Title-screen character picker. One card per character; a card held by another
// player is disabled (first come, first served). render() takes the multiplayer status.
export function createCharacterSelect({ container, note, onPick }) {
  if (!container) return { render() {} };

  const cards = new Map();
  for (const c of CHARACTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'char-card';
    btn.setAttribute('role', 'radio');
    btn.style.setProperty('--char-accent', c.accent);
    const name = document.createElement('span');
    name.className = 'char-name';
    name.textContent = c.label;
    const status = document.createElement('span');
    status.className = 'char-status';
    btn.append(name, status);
    btn.addEventListener('click', () => {
      if (!btn.disabled) onPick?.(c.id);
    });
    container.appendChild(btn);
    cards.set(c.id, { btn, status });
  }

  function render(info) {
    const list = info.characters ?? [];
    for (const c of list) {
      const card = cards.get(c.id);
      if (!card) continue;
      card.btn.classList.toggle('selected', c.mine);
      card.btn.classList.toggle('taken', Boolean(c.takenBy));
      card.btn.disabled = Boolean(c.takenBy);
      card.btn.setAttribute('aria-checked', String(c.mine));
      card.status.textContent = c.takenBy ? `Taken · ${c.takenBy}` : c.mine ? 'You' : 'Available';
    }
    if (note) {
      let text = info.pickNote || '';
      if (!list.some((c) => c.mine)) {
        text = text ? `${text} · ` : '';
        text += 'All suits taken: you play as Incendio';
      }
      note.textContent = text;
      note.hidden = !text;
    }
  }

  return { render };
}
