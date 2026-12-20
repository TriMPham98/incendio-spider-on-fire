// Fullscreen for the whole page, so the HUD and menus come along with the canvas.
//
// Esc normally leaves fullscreen and frees the mouse at once, which would drop the player to a
// window on every pause. Where the Keyboard Lock API exists (Chromium, over HTTPS or localhost)
// Esc is delivered to the game instead, and holding it is the browser's way out.
export function createFullscreen({ onChange } = {}) {
  const root = document.documentElement;
  const supported = Boolean(document.fullscreenEnabled && root.requestFullscreen);
  const canCaptureEsc = Boolean(navigator.keyboard?.lock);
  const isOn = () => document.fullscreenElement === root;
  let escCaptured = false;

  async function handleChange() {
    escCaptured = false;
    onChange?.(isOn());
    if (!canCaptureEsc) return;
    if (!isOn()) {
      navigator.keyboard.unlock();
      return;
    }
    try {
      await navigator.keyboard.lock(['Escape']);
      escCaptured = isOn();
    } catch {}
  }
  document.addEventListener('fullscreenchange', handleChange);

  return {
    supported,
    canCaptureEsc,
    get isOn() { return isOn(); },
    /** True while a short press of Esc reaches the page instead of leaving fullscreen. */
    get escCaptured() { return escCaptured; },
    /** Needs a user gesture. A refusal leaves everything as it was. */
    async toggle() {
      try {
        if (isOn()) await document.exitFullscreen();
        else await root.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        onChange?.(isOn());
      }
    },
    destroy() { document.removeEventListener('fullscreenchange', handleChange); },
  };
}
