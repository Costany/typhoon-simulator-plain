import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Simulation, windRadii, radiusOfMaximumWind} from '../dist/simulation.js';
import {balanceShape} from '../dist/pressure-field.js';
import {radialProfile} from '../dist/wind-profile.js';
import {WeatherSandbox} from '../dist/weather.js';
import {Ocean} from '../dist/ocean.js';

test('isolated threshold radii agree with the atmospheric wind profile',()=>{
  for (const radius of [90,300,610,1400]) {
    const s={kind:'disturbance',lat:14,wind:58,radius};
    const rmw=radiusOfMaximumWind(s);
    for (const [i,quadrant] of windRadii(s).entries()) {
      const r=quadrant[0];
      const speed=s.wind*radialProfile(r,rmw,1,0,Math.exp(-.5*(r/radius)**2),1);
      assert.ok(Math.abs(speed-[13.9,24.5,32.7][i])<.15);
    }
  }
});

test('balanced pressure shape is anchored, monotone, and sensitive to core size',()=>{
  const storm={kind:'disturbance',lat:21,wind:54,radius:410,coreRadius:29};
  const profile=balanceShape(storm,980);
  assert.equal(profile(0),1);
  for (let r=1;r<=980;r++) assert.ok(profile(r)<=profile(r-1));
  assert.equal(profile(980),0);
  assert.ok(profile(70)<balanceShape({...storm,coreRadius:81},980)(70));
});

test('dry sheared inflow reduces ventilated potential; integration is stable across display rates',()=>{
  function run(humidity,shear,step) {
    const sim=new Simulation(117);
    Object.assign(sim.env,{humidity,shear,seaTemperature:30,mixedLayer:94});
    const s=sim.add('disturbance',133,16,{radius:485,wind:45,convection:.8,organization:.86});
    for (let h=0;h<12;h+=step) sim.advance(step);
    return s;
  }
  const moist=run(85,5,.5), dry=run(55,20,.5);
  assert.ok(dry.ventilation>moist.ventilation);
  assert.ok(dry.ventilatedCapacity<moist.ventilatedCapacity);
  assert.ok(moist.wind>dry.wind);
  assert.ok(Math.abs(moist.wind-run(85,5,.25).wind)<.01);
});

test('shallow ocean cools more and its skin recovers before the deeper reservoir',()=>{
  function stir(depth26) {
    const ocean=new Ocean(()=>false);
    ocean.stir({kind:'disturbance',lon:179.9,lat:18,wind:65,radius:340,u:14,v:0},
      {sst:30,depth26,ohc:50},6,6);
    const cooling=t=>ocean.sample(-179.9,18,t);
    assert.ok(cooling(6)-cooling(30)>cooling(78)-cooling(102));
    return cooling(6);
  }
  assert.ok(stir(25)>stir(110));
});

test('Escape releases steering with an open inspector, settings, menu or ranking',()=>{
  for(const overlay of ['ranking','layerMenu','menu','panel','editor']) {
    const sim=new Simulation(1);
    sim.select(sim.add('disturbance',135,16,{wind:38}).id);
    sim.steer(1,2);
    const closed=[];
    const page=Object.assign(Object.create(WeatherSandbox.prototype),{
      sim,updateUI(){},invalidate(){},panel:{hidden:overlay!=='panel'},
      showPanel:()=>closed.push('panel'),editor:{isOpen:overlay==='editor',show:()=>closed.push('editor')},
      ranking:{open:overlay==='ranking',close:()=>closed.push('ranking')},
      ...Object.fromEntries(['layerMenu','menu'].map(k=>[k,{isOpen:overlay===k,close:()=>closed.push(k)}])),
    });
    page.handleKeyDown({key:'Escape'});
    assert.equal(sim.selectedId,null);
    assert.equal(sim.heading,null);
    assert.deepEqual(closed,[overlay]);
  }
});

test('V spawns the selected type at the pointer without releasing existing steering',()=>{
  const sim=new Simulation(7);
  const storm=sim.add('disturbance',135,16,{wind:38});
  sim.select(storm.id);
  sim.steer(1,2);
  const heading=sim.heading, pointer={x:83,y:47}, locations=[], spawned=[];
  const page=Object.assign(Object.create(WeatherSandbox.prototype),{
    sim,
    studio:{blocked:()=>false},
    panel:{hidden:true},
    menu:{isOpen:false},
    layerMenu:{isOpen:false},
    editor:{isOpen:false,events:{picking:false}},
    ranking:{open:false},
    canvas:{getBoundingClientRect:()=>({width:320,height:180})},
    spawnKind:'cloud',
    locate(position){locations.push(position);return {longitude:121,latitude:18};},
    spawn(kind){spawned.push(this.sim.add(kind,this.menuLocation.longitude,this.menuLocation.latitude));},
  });
  page.trackPointer(pointer);
  let prevented=false;
  page.handleKeyDown({key:'v',repeat:false,ctrlKey:false,metaKey:false,altKey:false,target:null,preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.deepEqual(locations,[pointer]);
  assert.equal(spawned[0].kind,'cloud');
  assert.equal(spawned[0].lon,121);
  assert.equal(spawned[0].lat,18);
  assert.equal(sim.selectedId,storm.id);
  assert.equal(sim.heading,heading);

  page.editor.events.picking=true;
  page.handleKeyDown({key:'v',repeat:false,ctrlKey:false,metaKey:false,altKey:false,target:null,preventDefault(){}});
  assert.equal(spawned.length,1);
});
