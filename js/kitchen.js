// Kitchen helpers for cooking mode: timers, the alarm sound, and keeping the screen awake.

// ---------- Timers ----------
// Timers store the moment they finish, so they stay right even if the browser slows down.

export const timers = new Map(); // key -> { key, label, endsAt, rang }
let audio = null;
let ticking = null;
let onTick = () => {};

export const watchTimers = (callback) => { onTick = callback; };

export function startTimer(key, label, minutes) {
  // Phones only allow sound that was set up by a tap, so prepare it now.
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch { /* No sound available. The timer still shows on screen. */ }
  timers.set(key, { key, label, endsAt: Date.now() + minutes * 60000, rang: false });
  ticking ??= setInterval(tick, 250);
  onTick();
}

export function stopTimer(key) {
  timers.delete(key);
  if (!timers.size) {
    clearInterval(ticking);
    ticking = null;
  }
  onTick();
}

function tick() {
  for (const t of timers.values()) {
    if (!t.rang && Date.now() >= t.endsAt) {
      t.rang = true;
      ring();
    }
  }
  onTick();
}

function ring() {
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  if (!audio) return;
  audio.resume();
  for (let i = 0; i < 6; i++) {
    const at = audio.currentTime + i * 0.45;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = i % 2 ? 660 : 880;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.42);
  }
}

export function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// ---------- Screen ----------

let lock = null;
let wanted = false;

/** Ask the phone to keep the screen on. Resolves to true only when it agreed. */
export async function keepAwake() {
  wanted = true;
  if (lock && !lock.released) return true;
  try {
    const next = await navigator.wakeLock.request('screen');
    if (!wanted) { // Cooking mode closed while we were waiting.
      next.release();
      return false;
    }
    lock = next;
    return true;
  } catch {
    return false;
  }
}

export function allowSleep() {
  wanted = false;
  lock?.release().catch(() => {});
  lock = null;
}

// Phones drop the lock when you switch apps, so ask again on return.
document.addEventListener('visibilitychange', () => {
  if (wanted && document.visibilityState === 'visible') keepAwake();
});
