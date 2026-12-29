import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation, isSteerableSystem, systemName } from '../dist/simulation.js';
import { subtropicalSupport, evolveSubtropicalTransition } from '../dist/cyclone-phase.js';
import { spawnOptions } from '../dist/weather-options.js';
import { MoistAtmosphere } from '../dist/cloud-field.js';
import { warmAnalysis } from '../dist/warm-core.js';

test('cold-vortex and extratropical spawn options preserve custom radius and steerability', () => {
  const options = spawnOptions('cold-vortex', 1310);
  assert.equal(options.radius, 1310);
  assert.equal(options.birthRadius, 1310);
  assert.equal(options.customRadius, true);
  assert.equal(options.subtype, 'cold-vortex');

  const sim = new Simulation(42);
  const cold = sim.add('extratropical', 145, 35, options);
  assert.equal(cold.kind, 'extratropical');
  assert.equal(cold.subtype, 'cold-vortex');
  assert.equal(cold.coldCore, 1);
  assert.equal(cold.radius, 1310);
  assert.equal(systemName(cold), '高空冷涡');
  assert.equal(isSteerableSystem(cold), true);
  sim.select(cold.id);
  sim.steer(3, 4);
  assert.equal(sim.selectedId, cold.id);
  assert.equal(sim.heading, Math.atan2(4, 3));

  const etOptions = spawnOptions('extratropical', 1240);
  assert.equal(etOptions.radius, 1240);
  assert.equal(etOptions.customRadius, true);
  const et = sim.add('extratropical', 160, 42, etOptions);
  sim.advance(6);
  assert.ok(et.radius > 1150, `custom extratropical radius collapsed to ${et.radius}`);
  assert.ok(cold.radius > 1200, `custom cold-vortex radius collapsed to ${cold.radius}`);

  const high = sim.add('anticyclone', 145, 40);
  sim.select(high.id);
  assert.equal(sim.selectedId, null);
});

test('cold-vortex upper-level cold air contributes to subtropical support', () => {
  const environment = { sst: 22, humidity: 70, shear: 8, front: 0, upperCold: 0 };
  const ordinary = { kind: 'extratropical', lat: 35, landFraction: 0 };
  const cold = { ...ordinary, subtype: 'cold-vortex', coldCore: 1 };
  assert.equal(subtropicalSupport(ordinary, environment), 0);
  assert.ok(subtropicalSupport(cold, environment) > 0);
});

test('a cold vortex warms directly into a disturbance in a warm environment', () => {
  const cold = {
    kind: 'extratropical', subtype: 'cold-vortex', lat: 30, coldCore: 1,
    convection: .8, warmCore: .5, organization: .8, landFraction: 0,
    baroclinicity: .4, transition: 1,
  };
  const environment = { sst: 29, humidity: 80, shear: 5, front: 0 };
  assert.equal(evolveSubtropicalTransition(cold, environment, 6), true);
  assert.equal(cold.kind, 'disturbance');
  assert.equal(cold.subtype, 'cold-vortex');
  assert.ok(cold.coldCore < 1);
});

test('a hostile environment keeps a cold vortex from converting', () => {
  const cold = {
    kind: 'extratropical', subtype: 'cold-vortex', lat: 55, coldCore: 1,
    convection: .1, warmCore: 0, organization: .3, landFraction: 0,
    baroclinicity: .1, transition: 1,
  };
  const environment = { sst: 18, humidity: 35, shear: 35, front: .8 };
  assert.equal(evolveSubtropicalTransition(cold, environment, 12), false);
  assert.equal(cold.kind, 'extratropical');
  assert.equal(cold.phaseTarget, null);
  assert.equal(cold.coldCore, 1);
});

test('cold-vortex cloud flow adds a measurable moist ascent component', () => {
  const maxLift = subtype => {
    const sim = new Simulation(42);
    const system = sim.add('extratropical', 145, 20, {
      subtype, coldCore: 1, radius: 600, wind: 18, organization: .65, convection: .22,
    });
    system.baroclinicity = .8;
    const field = new MoistAtmosphere(42, 96, 96, null, { west: 135, east: 155, north: 30, south: 10 });
    field.advance(0, sim.env, []);
    field.flow([system]);
    return Math.max(...field.lift);
  };

  const ordinaryLift = maxLift(undefined);
  const coldLift = maxLift('cold-vortex');
  assert.ok(coldLift > ordinaryLift + 1e-3);
});

test('sounder cross-section diagnoses an upper cold core before filling into a warm core', () => {
  const sky = new Uint8Array(72 * 72 * 8);
  for (let i = 0; i < sky.length; i += 8) sky.set([20, 14, 186, 196, 128, 128, 126, 0], i);
  const makeFrame = overrides => ({
    hour: 12, seed: 42, radius: 480, span: .9, sky,
    storm: {
      id: 3, lat: 21, lon: 138, kind: 'extratropical', subtype: 'cold-vortex',
      wind: 18, pressure: 1003, ambientPressure: 1011, ambientShear: 5, shearAngle: 0,
      radius: 480, organization: .65, convection: .24, warmCore: 0, coldCore: 1, transition: 1,
      ...overrides,
    },
  });

  const initial = warmAnalysis(makeFrame({}));
  assert.equal(initial.coldDominant, true);
  assert.ok(initial.signal < -2, `expected distinct negative cold core, got ${initial.signal}`);
  assert.ok([200, 350].includes(initial.peak));
  assert.ok(initial.section(0, 200) < initial.section(0, 700));

  const filling = warmAnalysis(makeFrame({ coldCore: .35, warmCore: .25, convection: .65, transition: .35, pressure: 994 }));
  assert.ok(filling.section(0, 200) > initial.section(0, 200));

  const tropicalized = warmAnalysis(makeFrame({ kind: 'disturbance', coldCore: 0, warmCore: .78, convection: .85, transition: 0, wind: 46, pressure: 962 }));
  assert.equal(tropicalized.coldDominant, false);
  assert.ok(tropicalized.signal > 2.5, `expected positive warm core after transition, got ${tropicalized.signal}`);
});

test('legacy cold-vortex checkpoints normalize to extratropical subtype state', () => {
  const sim = new Simulation(42);
  const cold = sim.add('extratropical', 145, 35, { subtype: 'cold-vortex', radius: 900 });
  const record = sim.checkpoint();
  const saved = record.state.systems.find(system => system.id === cold.id);
  saved.kind = 'cold-vortex';
  delete saved.coldCore;
  delete saved.phaseHours;

  const restored = Simulation.resume(record);
  const resumed = restored.systems.find(system => system.id === cold.id);
  assert.equal(resumed.kind, 'extratropical');
  assert.equal(resumed.subtype, 'cold-vortex');
  assert.equal(resumed.coldCore, 1);
  assert.equal(resumed.phaseHours, 0);
});
