import { CHARACTERS } from '../player/characterList.js';

// Title-screen character picker. One card per character; a card held by another
// player is disabled (first come, first served). render() takes the multiplayer status.
// With `describe(id)` the cards also show their number key and that line of text.
export function createCharacterSelect({ container, note, onPick, describe }) {
  if (!container) return { render() {} };

  const cards = new Map();
  for (const [i, c] of CHARACTERS.entries()) {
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
    if (describe) {
      const key = document.createElement('span');
      key.className = 'char-key';
      key.textContent = i + 1;
      const moves = document.createElement('span');
      moves.className = 'char-moves';
      moves.textContent = describe(c.id);
      name.before(key);
      name.after(moves);
    }
    btn.tabIndex = -1;
    btn.addEventListener('click', () => {
      if (!btn.disabled) onPick?.(c.id);
    });
    container.appendChild(btn);
    cards.set(c.id, { btn, status });
  }

  // Roving tabindex: arrows move between enabled cards; only one card is in the tab order.
  container.addEventListener('keydown', (e) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const home = e.key === 'Home', end = e.key === 'End';
    if (!(e.key in keys) && !home && !end) return;
    const enabled = [...cards.values()].map((x) => x.btn).filter((b) => !b.disabled);
    if (!enabled.length) return;
    const i = enabled.indexOf(document.activeElement);
    let next;
    if (home) next = enabled[0];
    else if (end) next = enabled[enabled.length - 1];
    else next = enabled[(i + keys[e.key] + enabled.length) % enabled.length];
    e.preventDefault();
    next.focus();
    next.click();
  });

  function syncTabStops() {
    const all = [...cards.values()].map((x) => x.btn);
    const enabled = all.filter((b) => !b.disabled);
    const stop = enabled.find((b) => b.classList.contains('selected'))
      ?? enabled.find((b) => b === document.activeElement) ?? enabled[0];
    for (const b of all) b.tabIndex = b === stop ? 0 : -1;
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
      card.status.textContent = c.takenBy ? `Taken · ${c.takenBy}` : c.mine ? 'You' : '';
    }
    syncTabStops();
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
