import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Party } from '../game.js';
let party;
beforeEach(() => { mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 }); party = new Party(); });
afterEach(() => { party.dispose(); mock.timers.reset(); });
const crowd = n => Array.from({ length:n }, (_,i) => { const p=party.join(`Elf ${i+1}`).player; party.setConnected(p.id,true); return p; });
const view = (id='host') => party.view(id).scene;
const act = (id,c,value=c.value) => party.rescueAct(id,{t:'rescueSet',sceneId:party.sceneId,control:c.id,value,revision:c.revision});
function solveOne() {
 const s=party.scene, [caller,task]=s.tasks.entries().next().value;
 mock.timers.tick(200);
 const c=s.controls.get(task.target).find(c=>c.id===task.controlId);
 act(task.target,c,task.value);
 return caller;
}
function solveMission() { let n=0; while(party.scene.phase==='mission' && n++<100) solveOne(); assert.equal(view().phase,'missionEnd'); }

test('rescue creates three missions, private teammate tasks, and separate controls',()=>{
 const ps=crowd(5);party.startRescue();
 assert.equal(view().endsAt-Date.now(),60000);assert.equal(view().health,100);assert.equal(view().goal,15);
 assert.equal(view().pods.length,2);assert(view().pods.every(p=>p.ids.length>=2 && p.ids.length<=4));
 assert.equal(view().mine,null);
 for(const p of ps){const m=view(p.id).mine;assert(m.task.target!==p.id);assert.equal(m.controls.length,3);assert.equal(m.task.expiresAt-Date.now(),18000);assert(!m.controls.some(c=>c.id===m.task.controlId));}
});
test('rescue a correct teammate change scores once and replaces task with a different control',()=>{
 crowd(3);party.startRescue();const [caller,task]=party.scene.tasks.entries().next().value;
 const c=party.scene.controls.get(task.target).find(c=>c.id===task.controlId), message={t:'rescueSet',sceneId:party.sceneId,control:c.id,value:task.value,revision:c.revision};
 party.rescueAct(task.target,message);assert.equal(view().completed,1);assert.equal(view(task.target).mine.repairs,1);
 assert.notEqual(view(caller).mine.task.controlId,c.id);
 mock.timers.tick(200);party.rescueAct(task.target,message);assert.equal(view().completed,1);
});
test('rescue rejects stale, invalid, disconnected and rapid input',()=>{
 const ps=crowd(3);party.startRescue();const c=party.scene.controls.get(ps[0].id)[0];
 for(const value of ['1',-1,4,null,NaN])act(ps[0].id,c,value);
 assert.equal(c.value,0);
 party.rescueAct(ps[0].id,{t:'rescueSet',sceneId:party.sceneId-1,control:c.id,value:1,revision:c.revision});assert.equal(c.value,0);
 act(ps[0].id,c,1);assert.equal(c.value,1);act(ps[0].id,c,2);assert.equal(c.value,1);
 mock.timers.tick(200);act(ps[0].id,c,2);assert.equal(c.value,2);
 party.setConnected(ps[0].id,false);mock.timers.tick(200);act(ps[0].id,c,3);assert.equal(c.value,2);
});
test('rescue missed tasks reduce shared health and replace expired instructions',()=>{
 crowd(4);party.startRescue();const old=view(party.scene.roster[0]).mine.task.id;
 mock.timers.tick(18000);assert.equal(view().health,76);assert.equal(view().events.length,4);assert.notEqual(view(party.scene.roster[0]).mine.task.id,old);
});
test('rescue success awards the whole family equally across three missions',()=>{
 const ps=crowd(4);party.startRescue();
 for(let round=1;round<=3;round++){assert.equal(view().round,round);solveMission();assert(ps.every(p=>p.score===round*100));party.rescueControl({do:'next'});}
 assert.equal(view().phase,'results');assert.equal(view().win,true);assert(ps.every(p=>p.score===500));assert(view().ranking.every(r=>r.points===500));assert.equal(view().missions.length,3);
 party.rescueResults(true);assert(ps.every(p=>p.score===500));
});
test('rescue mission timeout loses together and preserves earlier mission points',()=>{
 const ps=crowd(2);party.startRescue();solveMission();party.rescueControl({do:'next'});
 // Pause task timeouts independently to reach the shared mission deadline.
 for(const t of party.scene.tasks.values())t.expiresAt+=120000;
 mock.timers.tick(60000);assert.equal(view().phase,'results');assert.equal(view().win,false);assert(ps.every(p=>p.score===100));
});
test('rescue zero health ends cleanly before a new mission',()=>{
 crowd(4);party.startRescue();party.scene.health=10;mock.timers.tick(18_000);assert.equal(view().phase,'results');assert.equal(view().win,false);assert.equal(view().health,0);
});
test('rescue pause freezes both clock and private deadlines and rejects input',()=>{
 crowd(3);party.startRescue();mock.timers.tick(2000);const id=party.scene.roster[0], task=view(id).mine.task;
 party.rescueControl({do:'pause'});assert.equal(view().remainingMs,58000);mock.timers.tick(60000);assert.equal(view().health,100);
 const c=party.scene.controls.get(id)[0];act(id,c,1);assert.equal(c.value,0);
 party.rescueControl({do:'resume'});assert.equal(view().endsAt-Date.now(),58000);assert.equal(task.expiresAt-Date.now(),16000);
 mock.timers.tick(15750);assert.equal(view().health,100);mock.timers.tick(250);assert(view().health<100);
});
test('rescue reassigns callers when a teammate leaves and pauses with only one',()=>{
 const ps=crowd(3);party.startRescue();party.setConnected(ps[2].id,false);party.rescueWaiting();assert.equal(view().pods[0].ids.length,2);
 for(const id of view().pods[0].ids)assert.notEqual(view(id).mine.task.target,ps[2].id);
 party.setConnected(ps[1].id,false);party.rescueWaiting();assert.equal(view().autoPaused,true);const health=view().health;mock.timers.tick(60000);assert.equal(view().health,health);
 party.setConnected(ps[1].id,true);party.rescueWaiting();assert.equal(view().paused,false);assert.equal(view().pods[0].ids.length,2);solveMission();
});
test('rescue late arrivals wait until next mission and replay resets game totals',()=>{
 const ps=crowd(2);party.startRescue();const late=party.join('New elf').player;party.setConnected(late.id,true);party.rescueWaiting();assert.equal(view(late.id).mine,null);solveMission();assert.equal(late.score,0);party.rescueControl({do:'next'});assert(view(late.id).mine);party.startRescue();assert.equal(view().round,1);assert.equal(view().health,100);assert.equal(party.scene.records.get(ps[0].id).points,0);
});
test('rescue twenty-four guests complete six squads without one squad carrying another',()=>{
 const ps=crowd(24);party.startRescue();assert.equal(view().pods.length,6);solveMission();assert.equal(view().completed,72);assert(ps.every(p=>p.score===100));assert(view().pods.every(p=>p.completed===p.goal));
});

test('rescue a departure after enough repairs completes the smaller squad fairly',()=>{
 const ps=crowd(4);party.startRescue();for(let i=0;i<7;i++)solveOne();
 party.setConnected(ps[2].id,false);party.setConnected(ps[3].id,false);party.rescueWaiting();
 assert.equal(view().phase,'missionEnd');assert.equal(view().completed,view().goal);
});
test('rescue ignores unrelated new arrivals when rebuilding a mission',()=>{
 crowd(3);party.startRescue();const tasks=[...party.scene.tasks.values()].map(t=>t.id);
 const late=party.join('Visitor').player;party.setConnected(late.id,true);party.rescueWaiting();
 assert.deepEqual([...party.scene.tasks.values()].map(t=>t.id),tasks);
});
test('rescue public views never disclose private tasks or desired values',()=>{
 const ps=crowd(4);party.startRescue();
 const host=JSON.stringify(view());assert(!host.includes('controlId'));assert(!host.includes('expiresAt'));assert.equal(view().mine,null);
 const mine=view(ps[0].id).mine;assert(mine);assert(!Object.hasOwn(view(ps[0].id),'tasks'));assert(!mine.controls.some(c=>Object.hasOwn(c,'desired')));
});

test('rescue each player in a squad has a distinct repair station and a matching teammate', () => {
  const ids = crowd(24);
  party.startRescue();
  for (const pod of view().pods) {
    const labels = pod.ids.flatMap((id) => view(id).mine.controls.map((c) => c.label));
    assert.equal(new Set(labels).size, pod.ids.length * 3);
    for (const id of pod.ids) {
      const { task } = view(id).mine;
      assert.ok(pod.ids.includes(task.target));
      assert.ok(view(task.target).mine.controls.some((c) => c.label === task.control));
    }
  }
  assert.equal(ids.length, 24);
});

test('rescue does not broadcast static views for timer ticks', () => {
  crowd(3);
  party.startRescue();
  let broadcasts = 0;
  party.onChange = () => broadcasts++;
  mock.timers.tick(17000);
  assert.equal(broadcasts, 0);
  mock.timers.tick(1000);
  assert.equal(broadcasts, 1);
});
