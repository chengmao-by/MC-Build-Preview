const assert = require('node:assert/strict');
const read = name => require('fs').readFileSync(__dirname + '/src/web/' + name + '.js', 'utf8');
const { Walker, Blocks, Viewer } = eval(['blocks','walk','viewer'].map(read).join('\n') + '\n;({Walker,Blocks,Viewer})');
function scene() {
  const model = {W:3,D:9,H:9,grid:new Uint16Array(243),types:[]};
  const view = Object.assign(Object.create(Viewer.prototype), { model, eye:[1.5,1.62,.5], flyYaw:0, _keys:new Set() });
  const w = new Walker(view,true);
  const put = (y,z,name='stone',props={}) => model.grid[1+3*(z+9*y)] = model.types.push(Blocks.makeType({name,props}));
  const run = (frames,f=0,j=false,d=false) => {
    for(let i=0;i<frames;i++) w.advance(1/60,f,0,j,d);
    return w.pos;
  };
  run(2);
  return {put,run,w};
}
for (const [name, expected] of [['stone',0],['stone_slab',.5],['stone_stairs',1]]) {
  const {put,run} = scene();
  put(0,2,name,{facing:'south'});
  const [,y,z] = run(30,1);
  assert(Math.abs(y-expected)<.001,name);
  assert(expected ? z>2.5 : z<1.71);
}
for(const height of [1,2]){
  const {put,run} = scene();
  put(height,2);
  assert.equal(run(40,1)[2]>3,height===2);
}
{
  const {put,run} = scene();
  put(0,2); run(20,1); run(1,1,true); run(14,1);
  assert(Math.abs(run(40)[1]-1)<.001);
  run(20,1); assert(run(40)[1]<.001);
}
for(const name of ['ladder','vine','scaffolding']){
  const {put,run} = scene();
  for(let i=0;i<4;i++) put(i,0,name);
  assert(run(60,0,true)[1]>2.9);
  assert(run(60,0,false,true)[1]<.51);
}
{
  const {put,run} = scene();
  put(0,2,'oak_fence');
  run(24,1);
  assert(run(60,1,true)[2]<2.5);
}

{
  const {put,run} = scene();
  for(let y=0;y<3;y++){ put(y,0,'ladder'); put(y,1); }
  const [,y,z] = run(75,1);
  assert(Math.abs(y-3)<.001 && z>1, 'ladder exit');
}
{
  const {put,run,w} = scene();
  put(2,0);
  run(1,0,true);
  assert(w.pos[1] <= .2);
  run(30);
  assert(w.pos[1]<.001);
}

for (const degrees of [45,75,110]) {
  const {w} = scene();
  const v = Object.assign(w.view, {fly:true, flyPitch:0, radius:10, canvas:{width:1600,height:900}, flyFov:degrees*Math.PI/180});
  assert(Math.abs(360/Math.PI*Math.atan(1/v._matrices()[5])-degrees)<.001);
}
console.log('Walk and FOV tests passed');
