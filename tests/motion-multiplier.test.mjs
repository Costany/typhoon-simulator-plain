import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation, destination } from '../dist/simulation.js';
import { WeatherSandbox } from '../dist/weather.js';
import { CloudRenderer } from '../dist/cloud-renderer.js';
import { encode, decode } from '../dist/save-store.js';

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

test('creation and checkpoint loading use the same bounded motion range', () => {
  const sim = new Simulation(42);
  for (const [input, expected] of [[-1, .25], [6, 3], [NaN, 1], ['2', 1], [1.75, 1.75]]) {
    const s = sim.add('disturbance', 135, 18, { motionMultiplier: input });
    assert.equal(s.motionMultiplier, expected);
  }
  const record = structuredClone(sim.checkpoint());
  const systems = record.state.systems;
  systems[0].motionMultiplier = -1;
  systems[1].motionMultiplier = 6;
  systems[2].motionMultiplier = NaN;
  systems[3].motionMultiplier = '2';
  delete systems[4].motionMultiplier;
  assert.deepEqual(Simulation.resume(record).systems.map(s => s.motionMultiplier), [.25, 3, 1, 1, 1]);
});

test('motion survives a save round trip and missing multipliers give the natural trajectory', async () => {
  const sim = new Simulation(45);
  sim.add('extratropical', 145, 35, { subtype: 'cold-vortex', motionMultiplier: 1.75 });
  sim.advance(.5);
  const record = await decode(await encode(sim.checkpoint()));
  const copy = Simulation.resume(record);
  assert.equal(copy.systems[0].motionMultiplier, 1.75);
  sim.advance(.5);
  copy.advance(.5);
  near(copy.systems[0].lon, sim.systems[0].lon);
  near(copy.systems[0].lat, sim.systems[0].lat);
  near(copy.systems[0].speed, sim.systems[0].speed);
  const natural = new Simulation(45);
  natural.add('disturbance', 145, 15, { wind: 20, motionMultiplier: 1 });
  const old = structuredClone(natural.checkpoint());
  delete old.state.systems[0].motionMultiplier;
  const legacy = Simulation.resume(old);
  natural.advance(1);
  legacy.advance(1);
  assert.deepEqual(legacy.systems, natural.systems);
});

for (const steer of [false, true]) {
  test(`translation scales once and preserves direction with steering ${steer ? 'on' : 'off'}`, () => {
    const dt = 1 / 24;
    function tick(motionMultiplier) {
      const sim = new Simulation(117);
      const s = sim.add('disturbance', 134, 17, { wind: 40, motionMultiplier });
      if (steer) {
        sim.select(s.id);
        sim.steer(3, 4);
      }
      sim.step(dt);
      assert.equal(sim.hours, dt);
      return s;
    }
    const base = tick();
    assert.ok(base.speed > 0);
    for (const factor of [.25, 1, 1.75, 3]) {
      const s = tick(factor);
      near(s.u, base.u * factor);
      near(s.v, base.v * factor);
      near(s.speed, base.speed * factor);
      assert.equal(s.wind, base.wind);
      const p = destination(134, 17, Math.atan2(base.u, base.v) * 180 / Math.PI, base.speed * factor * dt);
      near(s.lon, p.lon);
      near(s.lat, p.lat);
    }
  });
}

test('inspector changes only the target and resets without advancing time or steering', () => {
  const sim = new Simulation(42);
  const a = sim.add('disturbance', 134, 17, { wind: 32 });
  const b = sim.add('extratropical', 149, 35, { subtype: 'cold-vortex' });
  sim.advance(.5);
  const hours = sim.hours;
  const initial = structuredClone(a), other = structuredClone(b);
  const page = Object.assign(Object.create(WeatherSandbox.prototype), {
    sim, inspectedId: a.id, rate: 6, paused: true, updateUI() {}, invalidate() {},
  });
  for (const value of [2, .5, 1]) {
    page.setMotionMultiplier(value);
    near(a.speed, initial.speed * value);
    near(a.u, initial.u * value);
    near(a.v, initial.v * value);
    assert.equal(a.motionMultiplier, value);
    assert.deepEqual(b, other);
    assert.equal(sim.selectedId, null);
  }
  sim.select(b.id);
  sim.steer(1, 2);
  page.setMotionMultiplier(5);
  assert.equal(b.motionMultiplier, 3);
  assert.equal(a.motionMultiplier, 1);
  assert.equal(sim.heading, Math.atan2(2, 1));
  assert.equal(sim.hours, hours);
  assert.equal(page.rate, 6);
  assert.equal(page.paused, true);
});

test('displayed motion uses the current slider even between frames captured at different multipliers', () => {
  const s = { id: 1, kind: 'disturbance', lon: 140, lat: 15, pressure: 980, wind: 30, speed: 50, motionMultiplier: 2 };
  const from = { ...s, speed: 10, motionMultiplier: .5 };
  const to = { ...s, speed: 90, motionMultiplier: 3 };
  const renderer = Object.assign(Object.create(CloudRenderer.prototype), {
    presentation: { fromStorms: new Map([[1, from]]), storms: new Map([[1, to]]), alpha: .5 },
  });
  assert.equal(renderer.displayed(s).speed, 50);
  s.motionMultiplier = 1;
  assert.equal(renderer.displayed(s).speed, 25);
  assert.equal(from.speed, 10);
  assert.equal(to.speed, 90);
});
