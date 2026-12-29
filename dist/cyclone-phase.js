// Reduced-order phase evolution, not a 3-D cyclone phase-space diagnosis.
// NHC: a non-frontal hybrid cyclone has shallow warm-core convection and a
// broad, asymmetric wind maximum; wind speed alone does not make it tropical.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function subtropicalSupport(s, e) {
  const upperCold = Math.max(e.upperCold || 0, s.subtype === 'cold-vortex' ? 9 * clamp(s.coldCore ?? 1, 0, 1) : 0);
  return smooth(16, 24, e.sst) * smooth(2, 9, upperCold)
    * smooth(45, 80, e.humidity) * (1 - smooth(14, 30, e.shear))
    * (1 - smooth(.3, .8, e.front || 0)) * (1 - (s.landFraction || 0))
    * smooth(5, 18, Math.abs(s.lat));
}

export function evolveSubtropicalTransition(s, e, dt) {
  if (!['disturbance', 'subtropical', 'extratropical'].includes(s.kind)) return false;
  const hybrid = subtropicalSupport(s, e);
  const coldVortex = s.subtype === 'cold-vortex';
  const convection = smooth(.08, .6, s.convection || 0);
  const tropicalSupport = smooth(26, 29, e.sst) * smooth(55, 80, e.humidity)
    * (1 - smooth(10, 20, e.shear)) * (1 - smooth(.15, .5, e.front || 0))
    * smooth(.04, .4, s.warmCore || 0) * smooth(.2, .65, s.organization || 0)
    * smooth(.08, .6, s.convection || 0) * (1 - clamp(s.landFraction || 0, 0, 1))
    * smooth(0, 20, Math.abs(s.lat));
  const frontal = e.shear > 16 && (s.baroclinicity || 0) > .18
    && (e.front || 0) > .45 && e.sst < 26;
  const warmEnvironment = smooth(23.5, 28, e.sst) * smooth(48, 75, e.humidity)
    * (1 - smooth(11, 23, e.shear)) * (1 - smooth(.18, .55, e.front || 0))
    * smooth(.05, .35, convection) * smooth(.25, .65, s.organization || 0)
    * (1 - clamp(s.landFraction || 0, 0, 1)) * smooth(0, 20, Math.abs(s.lat));
  let target = null;
  if (s.kind === 'subtropical') {
    target = tropicalSupport > .22 ? 'disturbance' : frontal ? 'extratropical' : null;
  } else if (s.kind === 'extratropical' && Math.abs(s.lat) < 60) {
    const directWarmup = warmEnvironment > (coldVortex ? .2 : .65)
      && (coldVortex || (convection > .5 && s.organization > .45));
    if (directWarmup) target = 'disturbance';
    else if (!coldVortex && (warmEnvironment > (s.phaseTarget === 'subtropical' ? .12 : .2) || (hybrid > .2 && convection > .2)))
      target = 'subtropical';
  } else if (s.kind === 'disturbance' && !coldVortex && hybrid > .2 && convection > .2
      && tropicalSupport <= .22 && (s.transition || 0) > .2) {
    target = 'subtropical';
  }
  if (s.phaseTarget !== target) { s.phaseTarget = target; s.phaseHours = 0; }
  s.phaseHours = target ? (s.phaseHours || 0) + dt : 0;
  const changed = !!target && s.phaseHours >= (target === 'disturbance'
    ? (s.kind === 'extratropical' ? (coldVortex ? 6 : 12) : 6) : 12);
  if (s.kind === 'subtropical') {
    const transitionTarget = target === 'extratropical' ? 1 : 0;
    const old = s.transition ?? 0;
    s.transition = old + (transitionTarget - old) * (1 - Math.exp(-dt / 18));
  }
  if (changed) {
    s.kind = target; s.phaseHours = 0; s.phaseTarget = null;
    if (target === 'extratropical') s.transition = Math.max(.85, s.transition || 0);
    s.transitionHours = 0;
  }
  if (coldVortex) {
    const coldTarget = s.kind === 'extratropical' ? 1 - warmEnvironment
      : s.kind === 'subtropical' ? .25 * Number(tropicalSupport <= .22) : 0;
    const old = s.coldCore ?? 1;
    const warmingDirectly = s.kind === 'extratropical' && s.phaseTarget === 'disturbance';
    s.coldCore = old + (coldTarget - old) * (1 - Math.exp(-dt / (warmingDirectly ? 8 : 24)));
  }
  const old = s.subtropicality ?? (s.kind === 'subtropical' ? 1 : 0);
  s.subtropicality = old + (Number(s.kind === 'subtropical') - old) * (1 - Math.exp(-dt / 12));
  return changed;
}

export function circulationCoreRadius(s, tropicalRadius) {
  const hybrid = s.subtropicality ?? (s.kind === 'subtropical' ? 1 : 0);
  // Broad cold-low subtype. Small hybrid lows remain possible; this is not
  // a universal 100 km lower bound or a category derived from peak wind.
  const broad = clamp((s.radius || 350) * .38, 45, 200);
  return tropicalRadius + (broad - tropicalRadius) * hybrid;
}
