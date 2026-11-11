import * as THREE from 'three';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/utils/SkeletonUtils.js';

const $ = (id) => document.getElementById(id);
const arena = $('arena');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(arena.clientWidth, arena.clientHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.5;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
arena.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x08131e);
scene.fog = new THREE.FogExp2(0x08131e, 0.021);
const camera = new THREE.PerspectiveCamera(62, 1, .1, 100);
camera.position.set(0, 3.2, 8);
camera.lookAt(0, 1.65, -14);
scene.add(new THREE.HemisphereLight(0x8cc3da, 0x172330, 1.8));
const key = new THREE.DirectionalLight(0xb4eced, 2.4);
key.position.set(-7, 12, 4); key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -20; key.shadow.camera.right = 20;
key.shadow.camera.top = 20; key.shadow.camera.bottom = -35;
scene.add(key);
const cyanLight = new THREE.PointLight(0x36e4d5, 35, 35, 2);
cyanLight.position.set(-6, 5, -15); scene.add(cyanLight);
const orangeLight = new THREE.PointLight(0xff8e55, 18, 26, 2);
orangeLight.position.set(7, 5, -24); scene.add(orangeLight);

const mat = (color, metalness=.25, roughness=.55, emissive=0x000000, intensity=0) => new THREE.MeshStandardMaterial({color, metalness, roughness, emissive, emissiveIntensity:intensity});
const floorMat = mat(0x17313b,.55,.72), wallMat = mat(0x162b36,.45,.7), darkMat = mat(0x0b202b,.62,.45);
const cyanMat = mat(0x47ded3,.3,.3,0x2de7db,1.6), orangeMat = mat(0xffa566,.2,.4,0xff7d3e,1.2);
function box(w,h,d,x,y,z,material,cast=false){const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);mesh.position.set(x,y,z);mesh.castShadow=cast;mesh.receiveShadow=true;scene.add(mesh);return mesh}
box(24,.25,80,0,-.18,-25,floorMat);
box(1.1,8,82,-11.5,3.5,-25,wallMat);
box(1.1,8,82,11.5,3.5,-25,wallMat);
box(22,.16,82,0,7.5,-25,darkMat);
// Repeating ribs, lane guides and floor seams establish depth in the fixed camera.
for(let z=5;z>-65;z-=5){
  for(const side of [-1,1]){
    box(.22,7,.32,side*10.4,3.5,z,darkMat);
    box(.15,5.3,.12,side*10.22,3.5,z,cyanMat);
    box(.34,.035,3.3,side*3.7,.01,z-2,cyanMat);
    box(.25,.4,.6,side*7.9,.15,z,darkMat);
  }
  box(21,.025,.06,0,-.035,z,mat(0x2f5360,.4,.7));
  box(20,.12,.3,0,6.9,z,darkMat);
}
for(let i=0;i<11;i++){
  const z=2-i*6;
  box(.11,.025,3.3,-.9,.013,z,orangeMat);
  box(.11,.025,3.3,.9,.013,z,orangeMat);
}
box(21,.05,.32,0,.03,3.6,orangeMat);
for(const side of [-1,1]){
  box(.35,1.4,.6,side*10,.7,3.6,darkMat);
  box(.28,.12,.45,side*10,1.35,3.6,orangeMat);
}
// Back wall and a lit target frame.
box(20,7,.4,0,3.4,-60,wallMat);
box(13,.3,.5,0,5.7,-59.6,cyanMat);
box(.3,5,.5,-6.5,3.1,-59.6,cyanMat);box(.3,5,.5,6.5,3.1,-59.6,cyanMat);
const stripGeo = new THREE.BufferGeometry();
const vertices=[];
for(let i=0;i<120;i++) {const x=(Math.random()-.5)*18, y=Math.random()*6.5, z=-Math.random()*58;vertices.push(x,y,z)}
stripGeo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
scene.add(new THREE.Points(stripGeo,new THREE.PointsMaterial({color:0x88dcd8,size:.035,transparent:true,opacity:.45})));

const robots=[];const particles=[];const projectiles=[];const blasts=[];
const RAPID_FIRE_DURATION=12;
let active=false, last=performance.now(), elapsed=0, spawnClock=0, crateClock=0, crateSpawnCount=0, activeCrate=null, grenades=0, rapidFireTime=0, shownRapidSeconds=-1, score=0, hits=0, health=3, wave=1, best=Number(localStorage.getItem('neon-range-best')||0), soundOn=true, audioCtx;
let aim={x:.5,y:.5}, aimTarget={x:.5,y:.5}, cameraActive=false, handSeen=false, triggerHeld=false, pointerFiring=false, spaceFiring=false, openPalmHeld=false, openPalmFrames=0, lastShot=0, lastGrenade=0, lastDetect=0, landmarker=null, detecting=false, pointerInside=false;
const raycaster=new THREE.Raycaster();
// Enemy hit area extends this many world units beyond the visible model.
const ENEMY_HITBOX_PADDING=0.1;
const shootSounds=Array.from({length:14},()=>{
  const sound=new Audio('./assets/shoot.mp3');
  sound.preload='auto';sound.volume=0.6;
  return sound;
});
let nextShootSound=0;
function playShootSound(){
  if(!soundOn)return;
  const sound=shootSounds[nextShootSound];
  nextShootSound=(nextShootSound+1)%shootSounds.length;
  sound.currentTime=0;
  void sound.play().catch(()=>{});
}
const bombSounds=Array.from({length:4},()=>{
  const sound=new Audio('./assets/bomb.mp3');
  sound.preload='auto';sound.volume=0.7;
  return sound;
});
let nextBombSound=0;
function playBombSound(){
  if(!soundOn)return;
  const sound=bombSounds[nextBombSound];
  nextBombSound=(nextBombSound+1)%bombSounds.length;
  sound.currentTime=0;
  void sound.play().catch(()=>{});
}
const robotShell=mat(0x8a9da3,.75,.28), robotDark=mat(0x263d46,.7,.35), robotEye=mat(0xff6458,.3,.35,0xff3f3f,2.2);
const crateShell=mat(0x385d58,.65,.38), crateDark=mat(0x17383b,.65,.4), crateGlow=mat(0xffbd74,.35,.3,0xff9c4f,1.8);
const rapidShell=mat(0x24525d,.55,.36), rapidGlow=mat(0x6cf6eb,.25,.28,0x36e9df,1.8);
let zombieModel=null, zombieClips=null, zombieScale=1, zombieFloor=0;
const zombieLoader=new GLTFLoader();
const zombieReady=zombieLoader.loadAsync('./assets/zombie.glb?v=2').then(model=>{
  const bounds=new THREE.Box3().setFromObject(model.scene);
  zombieScale=3/bounds.getSize(new THREE.Vector3()).y;
  zombieFloor=-bounds.min.y*zombieScale;
  zombieModel=model.scene;
  zombieClips=Object.fromEntries(model.animations.map(clip=>[clip.name,clip]));
});

function robotPart(parent,geometry,material,x,y,z,hit=true){const m=new THREE.Mesh(geometry,material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;m.userData.hit=hit;parent.add(m);return m}
function enemySpeed(){return 3.2+Math.random()*.8+Math.min(1.5,Math.max(0,wave-4)*.15)}
function makeRobot(){
  const root=new THREE.Group();root.position.set((Math.random()-.5)*10,0,-54);scene.add(root);
  if(zombieModel){
    const visual=cloneSkeleton(zombieModel);
    visual.scale.setScalar(zombieScale);visual.position.y=zombieFloor;
    root.add(visual);
    visual.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});
    const mixer=new THREE.AnimationMixer(visual);
    const walk=zombieClips?.walk&&mixer.clipAction(zombieClips.walk);
    if(walk)walk.play();
    const robot={root,mixer,walk,attack:zombieClips?.attack&&mixer.clipAction(zombieClips.attack),speed:enemySpeed(),age:0,alive:true,attacking:false};
    root.traverse(o=>{if(o.isMesh)o.userData.robot=robot});robots.push(robot);return;
  }
  const body=new THREE.Group();root.add(body);
  robotPart(body,new THREE.BoxGeometry(1.35,1.55,.72),robotShell,0,1.65,0);
  robotPart(body,new THREE.BoxGeometry(1.08,.45,.82),robotDark,0,1.95,.04);
  robotPart(body,new THREE.BoxGeometry(.94,.18,.08),robotEye,0,2.02,.44);
  robotPart(body,new THREE.BoxGeometry(.95,.82,.62),robotDark,0,2.82,0);
  robotPart(body,new THREE.BoxGeometry(.7,.16,.09),robotEye,0,2.87,.37);
  const arms=[];
  for(const side of [-1,1]){
    const arm=robotPart(body,new THREE.BoxGeometry(.38,1.28,.45),robotShell,side*.9,1.63,0);arms.push(arm);
    robotPart(body,new THREE.BoxGeometry(.45,.16,.5),robotDark,side*.9,1.13,.04);
    robotPart(body,new THREE.BoxGeometry(.42,.95,.53),robotDark,side*.38,.49,0);
    robotPart(body,new THREE.BoxGeometry(.57,.2,.8),robotShell,side*.38,.1,.15);
  }
  const glow=new THREE.PointLight(0xff5848,1.8,3);glow.position.set(0,2.5,.45);root.add(glow);
  const robot={root,body,arms,speed:enemySpeed(),age:0,alive:true};
  root.traverse(o=>{if(o.isMesh)o.userData.robot=robot});robots.push(robot);
}
function spawnCrate(){
  if(activeCrate)return;
  const kinds=[];
  if(grenades<3)kinds.push('grenade');
  if(rapidFireTime<=0)kinds.push('rapid');
  if(!kinds.length)return;
  const kind=kinds[crateSpawnCount++%kinds.length];
  const shell=kind==='rapid'?rapidShell:crateShell;
  const glow=kind==='rapid'?rapidGlow:crateGlow;
  const root=new THREE.Group();root.position.set((Math.random()-.5)*8,.78,-36);scene.add(root);
  robotPart(root,new THREE.BoxGeometry(1.45,1.45,1.45),shell,0,0,0);
  robotPart(root,new THREE.BoxGeometry(1.65,.17,1.65),crateDark,0,.57,0);
  robotPart(root,new THREE.BoxGeometry(.95,.95,.08),crateDark,0,0,.75);
  if(kind==='rapid'){
    for(const side of [-1,1])robotPart(root,new THREE.BoxGeometry(.15,.8,.1),glow,side*.2,0,.81);
  }else{
    robotPart(root,new THREE.BoxGeometry(.18,.72,.1),glow,0,0,.81);
    robotPart(root,new THREE.BoxGeometry(.72,.18,.1),glow,0,0,.82);
  }
  for(const side of [-1,1])robotPart(root,new THREE.BoxGeometry(.1,1.3,.12),glow,side*.63,0,.75);
  const light=new THREE.PointLight(kind==='rapid'?0x6cf6eb:0xffa766,5,5);light.position.set(0,.4,.9);root.add(light);
  activeCrate={root,kind,speed:2.4,age:0};
  root.traverse(o=>{if(o.isMesh)o.userData.crate=activeCrate});
}
function removeCrate(){if(!activeCrate)return;scene.remove(activeCrate.root);activeCrate=null}
function sparkBurst(position){for(let i=0;i<12;i++){const m=new THREE.Mesh(new THREE.SphereGeometry(.04+Math.random()*.06,5,4),Math.random()>.4?cyanMat:orangeMat);m.position.copy(position);scene.add(m);const v=new THREE.Vector3((Math.random()-.5)*5,Math.random()*3,(Math.random()-.5)*5);particles.push({m,v,life:.55})}}
function removeRobot(robot){if(!robot.alive)return;robot.alive=false;scene.remove(robot.root);const i=robots.indexOf(robot);if(i>=0)robots.splice(i,1)}
let noticeUntil=0;
function showNotice(message){const el=$('pickupNotice');el.textContent=message;el.classList.add('show');noticeUntil=performance.now()+1700}
function beep(freq=400,duration=.08,type='square',volume=.08){if(!soundOn)return;try{audioCtx??=new AudioContext();const o=audioCtx.createOscillator(),g=audioCtx.createGain();o.type=type;o.frequency.setValueAtTime(freq,audioCtx.currentTime);o.frequency.exponentialRampToValueAtTime(Math.max(60,freq*.48),audioCtx.currentTime+duration);g.gain.setValueAtTime(volume,audioCtx.currentTime);g.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+duration);o.connect(g);g.connect(audioCtx.destination);o.start();o.stop(audioCtx.currentTime+duration)}catch{}}
function flash(id){const el=$(id);el.classList.remove('show');void el.offsetWidth;el.classList.add('show')}
function targetMeshes(root){const meshes=[];root?.traverse(o=>{if(o.isMesh)meshes.push(o)});return meshes}
function shoot(){
  const now=performance.now();
  if(!active||now-lastShot<(rapidFireTime>0?85:220))return;
  lastShot=now;playShootSound();flash('muzzleFlash');const cross=$('crosshair');cross.classList.remove('firing');void cross.offsetWidth;cross.classList.add('firing');
  raycaster.setFromCamera(new THREE.Vector2(aim.x*2-1,1-aim.y*2),camera);
  scene.updateMatrixWorld(true);
  let hit=raycaster.intersectObjects(targetMeshes(activeCrate?.root),false)[0];
  for(const robot of robots){
    const bounds=new THREE.Box3().setFromObject(robot.root).expandByScalar(ENEMY_HITBOX_PADDING);
    const point=raycaster.ray.intersectBox(bounds,new THREE.Vector3());
    if(!point)continue;
    const distance=point.distanceTo(raycaster.ray.origin);
    if(!hit||distance<hit.distance)hit={point,distance,object:{userData:{robot}}};
  }
  if(hit){
    const crate=hit.object.userData.crate;
    if(crate&&crate===activeCrate){
      sparkBurst(hit.point);removeCrate();crateClock=0;
      if(crate.kind==='rapid'){
        rapidFireTime=RAPID_FIRE_DURATION;shownRapidSeconds=-1;updateRapidFireHUD();
        showNotice(`連射啟動 ${RAPID_FIRE_DURATION} 秒`);beep(880,.22,'triangle',.1);
      }else{
        grenades++;showNotice('取得手榴彈 +1');beep(780,.18,'triangle',.1);updateHUD();
      }
      return;
    }
    const robot=hit.object.userData.robot;
    if(robot?.alive){const p=hit.point.clone();sparkBurst(p);removeRobot(robot);score+=100;hits++;flash('hitMarker');beep(940,.11,'triangle',.11);updateHUD()}
  }
}
function throwGrenade(){
  if(!active||grenades<=0||performance.now()-lastGrenade<700)return;
  lastGrenade=performance.now();grenades--;updateHUD();showNotice('手榴彈投擲！');beep(440,.16,'triangle',.09);
  const from=new THREE.Vector3(0,1.5,5);
  raycaster.setFromCamera(new THREE.Vector2(aim.x*2-1,1-aim.y*2),camera);
  scene.updateMatrixWorld(true);
  const aimedRobot=raycaster.intersectObjects(robots.flatMap(r=>targetMeshes(r.root)),false)[0]?.object.userData.robot;
  const to=aimedRobot?new THREE.Vector3(aimedRobot.root.position.x,.25,aimedRobot.root.position.z):new THREE.Vector3(THREE.MathUtils.lerp(-8,8,aim.x),.25,THREE.MathUtils.lerp(-32,-8,aim.y));
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(.23,12,9),crateGlow);
  mesh.position.copy(from);scene.add(mesh);projectiles.push({mesh,from,to,t:0});
}
function explodeAt(position){
  const sphere=new THREE.Mesh(new THREE.SphereGeometry(1,20,12),new THREE.MeshBasicMaterial({color:0xffac66,transparent:true,opacity:.5,depthWrite:false}));
  sphere.position.copy(position);scene.add(sphere);
  const ring=new THREE.Mesh(new THREE.RingGeometry(.92,1,40),new THREE.MeshBasicMaterial({color:0xffe1a8,transparent:true,opacity:.8,side:THREE.DoubleSide,depthWrite:false}));
  ring.rotation.x=-Math.PI/2;ring.position.copy(position);ring.position.y=.08;scene.add(ring);
  blasts.push({sphere,ring,life:.48});sparkBurst(new THREE.Vector3(position.x,1.1,position.z));playBombSound();
  let destroyed=0;
  for(const robot of active?robots.slice():[]){
    if(Math.hypot(robot.root.position.x-position.x,robot.root.position.z-position.z)<=6){sparkBurst(new THREE.Vector3(robot.root.position.x,1.5,robot.root.position.z));removeRobot(robot);destroyed++}
  }
  if(destroyed){score+=destroyed*100;hits+=destroyed;flash('hitMarker');showNotice(`爆破命中 ${destroyed} 個目標`);updateHUD()}
}
function updateHUD(){
  $('score').textContent=String(score).padStart(5,'0');$('hits').textContent=String(hits).padStart(2,'0');$('health').textContent=Array.from({length:3},(_,i)=>i<health?'♥':'♡').join(' ');$('waveLabel').textContent=String(wave).padStart(2,'0');
  $('grenadeCount').textContent=`${grenades} / 3`;$('grenadeButton').disabled=!active||grenades===0;
  if(score>best){best=score;localStorage.setItem('neon-range-best',String(best))}$('best').textContent=String(best).padStart(5,'0');
}
function updateRapidFireHUD(){
  const status=$('rapidFireStatus');
  status.textContent=rapidFireTime>0?`連射啟動 · ${Math.ceil(rapidFireTime)} 秒`:'連射待命';
  status.classList.toggle('active',rapidFireTime>0);
  shownRapidSeconds=Math.ceil(rapidFireTime);
}
function endGame(){active=false;rapidFireTime=0;pointerFiring=false;spaceFiring=false;updateHUD();updateRapidFireHUD();$('arenaStatus').textContent='任務結束';$('overlay').classList.remove('hidden');$('overlay').querySelector('.eyebrow').textContent='SYSTEM // GAME OVER';$('overlay h1').innerHTML='防線失守。<br><em>再試一次？</em>';$('overlay p').innerHTML=`本次得分 ${score}，擊倒 ${hits} 隻殭屍。<br>調整瞄準節奏，再次守住防線。`;$('startButton').firstChild.textContent='重新開始訓練 ';beep(180,.4,'sawtooth',.12)}
async function startGame(){
  const button=$('startButton');
  button.disabled=true;button.firstChild.textContent='載入殭屍模型… ';
  try{await zombieReady}catch(error){
    console.error('Zombie model could not load:',error);
    button.firstChild.textContent='重試載入模型 ';button.disabled=false;
    alert('殭屍模型載入失敗，請重新整理頁面後再試。');return;
  }
  button.disabled=false;button.firstChild.textContent='重新開始訓練 ';
  robots.slice().forEach(removeRobot);removeCrate();
  for(const p of particles)scene.remove(p.m);particles.length=0;
  for(const p of projectiles)scene.remove(p.mesh);projectiles.length=0;
  for(const b of blasts){scene.remove(b.sphere,b.ring);b.sphere.material.dispose();b.ring.material.dispose()}blasts.length=0;
  score=0;hits=0;health=3;wave=1;grenades=0;rapidFireTime=0;crateSpawnCount=0;elapsed=0;spawnClock=0;crateClock=0;lastShot=0;triggerHeld=false;pointerFiring=false;spaceFiring=false;openPalmHeld=false;openPalmFrames=0;active=true;updateHUD();updateRapidFireHUD();
  $('overlay').classList.add('hidden');$('arenaStatus').textContent='敵人逼近中';makeRobot();makeRobot();spawnCrate();beep(500,.18,'triangle',.08)
}
$('startButton').addEventListener('click',startGame);
$('muteButton').addEventListener('click',()=>{soundOn=!soundOn;if(!soundOn)[...shootSounds,...bombSounds].forEach(sound=>sound.pause());$('muteButton span').textContent=soundOn?'音效開':'音效關'});
renderer.domElement.addEventListener('pointermove',e=>{pointerInside=true;if(cameraActive&&handSeen)return;const r=arena.getBoundingClientRect();aimTarget.x=THREE.MathUtils.clamp((e.clientX-r.left)/r.width,.03,.97);aimTarget.y=THREE.MathUtils.clamp((e.clientY-r.top)/r.height,.03,.97)});
renderer.domElement.addEventListener('pointerleave',()=>{pointerInside=false});
renderer.domElement.addEventListener('pointerdown',()=>{pointerFiring=true;shoot()});
window.addEventListener('pointerup',()=>{pointerFiring=false});
window.addEventListener('pointercancel',()=>{pointerFiring=false});
$('grenadeButton').addEventListener('click',throwGrenade);
window.addEventListener('keydown',e=>{if(e.code==='Space'&&active){e.preventDefault();spaceFiring=true;shoot()}if(e.code==='KeyG'&&active&&!e.repeat){e.preventDefault();throwGrenade()}});
window.addEventListener('keyup',e=>{if(e.code==='Space')spaceFiring=false});
window.addEventListener('blur',()=>{pointerFiring=false;spaceFiring=false;triggerHeld=false});

const video=$('video'),handCanvas=$('handCanvas'),ctx=handCanvas.getContext('2d');
const connections=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
function drawHand(points){handCanvas.width=video.videoWidth;handCanvas.height=video.videoHeight;ctx.clearRect(0,0,handCanvas.width,handCanvas.height);ctx.strokeStyle='#68efe2';ctx.lineWidth=3;ctx.shadowColor='#68efe2';ctx.shadowBlur=8;ctx.beginPath();for(const [a,b] of connections){ctx.moveTo(points[a].x*handCanvas.width,points[a].y*handCanvas.height);ctx.lineTo(points[b].x*handCanvas.width,points[b].y*handCanvas.height)}ctx.stroke();ctx.shadowBlur=0;for(const i of [4,8]){ctx.beginPath();ctx.arc(points[i].x*handCanvas.width,points[i].y*handCanvas.height,6,0,Math.PI*2);ctx.fillStyle=i===4?'#ffad69':'#68efe2';ctx.fill()}}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function processHand(points){
  handSeen=true;drawHand(points);$('handStatus').textContent='已追蹤手掌';$('inputBadge').textContent='手勢模式';
  const indexExtended=distance(points[8],points[5])>distance(points[6],points[5])*1.45;
  // The camera preview is mirrored, so horizontal aiming is mirrored too.
  const x=1-points[8].x,y=points[8].y;
  aimTarget.x=THREE.MathUtils.clamp((x-.15)/.7,.03,.97);aimTarget.y=THREE.MathUtils.clamp((y-.12)/.76,.04,.96);
  const palm=distance(points[5],points[17]);
  const triggerDistance=distance(points[4],points[5])/Math.max(palm,.001);
  const fingersOpen=[8,12,16,20].every(tip=>distance(points[tip],points[tip-3])>distance(points[tip-2],points[tip-3])*1.4);
  const openPalm=fingersOpen&&triggerDistance>.8;
  openPalmFrames=openPalm?Math.min(openPalmFrames+1,4):0;
  if(openPalmFrames>=3&&!openPalmHeld){openPalmHeld=true;throwGrenade()}
  if(!openPalm)openPalmHeld=false;
  const pressed=!openPalm&&indexExtended&&triggerDistance<.50;
  if(pressed&&!triggerHeld){shoot();triggerHeld=true}
  else if(triggerDistance>.70||!indexExtended||openPalm)triggerHeld=false;
  $('triggerStatus').textContent=openPalm?(grenades?'張掌投擲':'張掌 · 無手榴彈'):pressed?(rapidFireTime>0?'連射中':'扣下扳機'):indexExtended?'瞄準中':'請伸出食指';
}
async function startCamera(){
  const button=$('cameraButton');button.disabled=true;button.firstChild.textContent='啟動中… ';
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('請透過 localhost 或 HTTPS 開啟，才能使用鏡頭。');
    const stream=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480,facingMode:'user'},audio:false});video.srcObject=stream;await video.play();
    const mp=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.2/vision_bundle.mjs');
    const vision=await mp.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.2/wasm');
    const options={baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',delegate:'GPU'},runningMode:'VIDEO',numHands:1};
    try{landmarker=await mp.HandLandmarker.createFromOptions(vision,options)}catch{options.baseOptions.delegate='CPU';landmarker=await mp.HandLandmarker.createFromOptions(vision,options)}
    cameraActive=true;$('cameraStatus').textContent='已連線';$('handStatus').textContent='搜尋手掌中';$('videoPlaceholder').classList.add('hidden');button.firstChild.textContent='手勢控制已啟動 ';button.disabled=true;
  }catch(error){$('cameraStatus').textContent='連線失敗';$('handStatus').textContent='可用滑鼠試玩';button.firstChild.textContent='重試啟動鏡頭 ';button.disabled=false;alert(`無法啟動手勢控制：${error.message}`);if(video.srcObject){video.srcObject.getTracks().forEach(t=>t.stop());video.srcObject=null}}
}
$('cameraButton').addEventListener('click',startCamera);

const clock=new THREE.Clock();let fpsFrames=0,fpsTime=0;
function animate(){
  requestAnimationFrame(animate);const dt=Math.min(clock.getDelta(),.05);const now=performance.now();
  if(cameraActive&&landmarker&&video.readyState>=2&&!detecting&&now-lastDetect>33){
    detecting=true;lastDetect=now;
    try{const result=landmarker.detectForVideo(video,now);if(result.landmarks.length)processHand(result.landmarks[0]);else{handSeen=false;triggerHeld=false;openPalmHeld=false;openPalmFrames=0;ctx.clearRect(0,0,handCanvas.width,handCanvas.height);$('handStatus').textContent='搜尋手掌中';$('triggerStatus').textContent='待命';$('inputBadge').textContent='滑鼠模式'}}catch(error){console.warn('Hand tracking:',error)}finally{detecting=false}
  }
  const easing=Math.min(1,dt*11);aim.x=THREE.MathUtils.lerp(aim.x,aimTarget.x,easing);aim.y=THREE.MathUtils.lerp(aim.y,aimTarget.y,easing);
  $('crosshair').style.left=`${aim.x*100}%`;$('crosshair').style.top=`${aim.y*100}%`;$('hitMarker').style.left=`${aim.x*100}%`;$('hitMarker').style.top=`${aim.y*100}%`;
  if(active){
    elapsed+=dt;spawnClock+=dt;crateClock+=dt;
    rapidFireTime=Math.max(0,rapidFireTime-dt);
    if(Math.ceil(rapidFireTime)!==shownRapidSeconds)updateRapidFireHUD();
    if(rapidFireTime>0&&(triggerHeld||pointerFiring||spaceFiring))shoot();
    const nextWave=1+Math.floor(score/1000);
    if(nextWave!==wave){wave=nextWave;updateHUD()}
    const interval=Math.max(1.3,2.1-(wave-1)*.12);
    if(spawnClock>=interval){
      spawnClock=0;
      const groupSize=wave>=3?2:1;
      const maxEnemies=Math.min(10,4+wave*2);
      for(let i=0;i<groupSize&&robots.length<maxEnemies;i++)makeRobot();
    }
    if(crateClock>=18&&!activeCrate){crateClock=0;spawnCrate()}
    if(activeCrate){activeCrate.age+=dt;activeCrate.root.position.z+=activeCrate.speed*dt;activeCrate.root.rotation.y=Math.sin(activeCrate.age*2)*.12;if(activeCrate.root.position.z>5.2){removeCrate();crateClock=0}}
    for(const robot of robots.slice()){
      robot.age+=dt;robot.mixer?.update(dt);
      if(robot.attacking){
        robot.attackAge+=dt;
        if(robot.attackAge>=1){removeRobot(robot);health--;updateHUD();beep(220,.2,'sawtooth',.1);if(health<=0){endGame();break}}
        continue;
      }
      robot.root.position.z+=robot.speed*dt;
      if(robot.body){robot.body.position.y=Math.sin(robot.age*8)*.06;robot.arms[0].rotation.x=Math.sin(robot.age*8)*.22;robot.arms[1].rotation.x=-Math.sin(robot.age*8)*.22}
      if(robot.attack&&robot.root.position.z>3.2){robot.attacking=true;robot.attackAge=0;robot.walk?.fadeOut(.15);robot.attack.reset().fadeIn(.15).play()}
      else if(robot.root.position.z>5.2){removeRobot(robot);health--;updateHUD();beep(220,.2,'sawtooth',.1);if(health<=0){endGame();break}}
    }
  }
  for(const p of projectiles.slice()){
    p.t=Math.min(1,p.t+dt/.6);p.mesh.position.lerpVectors(p.from,p.to,p.t);p.mesh.position.y+=Math.sin(p.t*Math.PI)*4;
    p.mesh.rotation.set(p.t*9,p.t*11,p.t*7);
    if(p.t>=1){scene.remove(p.mesh);projectiles.splice(projectiles.indexOf(p),1);explodeAt(p.to)}
  }
  for(const b of blasts.slice()){
    b.life-=dt;const progress=1-b.life/.48;b.sphere.scale.setScalar(.5+progress*6);b.ring.scale.setScalar(.5+progress*6);
    b.sphere.material.opacity=.5*(1-progress);b.ring.material.opacity=.8*(1-progress);
    if(b.life<=0){scene.remove(b.sphere,b.ring);b.sphere.material.dispose();b.ring.material.dispose();blasts.splice(blasts.indexOf(b),1)}
  }
  for(const p of particles.slice()){p.life-=dt;p.m.position.addScaledVector(p.v,dt);p.v.y-=8*dt;p.m.scale.setScalar(Math.max(0,p.life/.55));if(p.life<=0){scene.remove(p.m);particles.splice(particles.indexOf(p),1)}}
  if(noticeUntil&&now>noticeUntil){$('pickupNotice').classList.remove('show');noticeUntil=0}
  camera.aspect=arena.clientWidth/arena.clientHeight;camera.updateProjectionMatrix();renderer.render(scene,camera);
  fpsFrames++;fpsTime+=dt;if(fpsTime>=1){$('fpsLabel').textContent=`${Math.round(fpsFrames/fpsTime)} FPS`;fpsFrames=0;fpsTime=0}
  last=now;
}
new ResizeObserver(()=>{renderer.setSize(arena.clientWidth,arena.clientHeight)}).observe(arena);
updateHUD();updateRapidFireHUD();animate();
