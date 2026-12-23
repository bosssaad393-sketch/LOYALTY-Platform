/** A short two-note chime made in the browser, so there is no sound file to load. `high` = a brighter third note. */
export function chime(ctx: AudioContext, notes: number[] = [880, 1320]) {
  const t = ctx.currentTime;
  for (const [i, f] of notes.entries()) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.35, t + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.5);
    o.connect(g).connect(ctx.destination);
    o.start(t + i * 0.18);
    o.stop(t + i * 0.18 + 0.55);
  }
}
