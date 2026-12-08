
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {buildTwin} from './twin-model.js';
import {TwinMotion,initialPose,commands} from './twin-motion.js';
const host=document.querySelector('#twin-canvas'),status=document.querySelector('#twin-status');
try {
 const scene=new T.Scene();scene.background=new T.Color(0x19212b);const camera=new T.PerspectiveCamera(42,1,.001,10);const renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;host.append(renderer.domElement);
 const orbit=new OrbitControls(camera,renderer.domElement);orbit.enableDamping=true;orbit.minDistance=.05;orbit.maxDistance=.8;function view(){camera.position.set(.125,.085,.145);orbit.target.set(.025,.045,0);orbit.update();}view();
 scene.add(new T.HemisphereLight(0xffffff,0x46516a,2));const sun=new T.DirectionalLight(0xffffff,3);sun.position.set(.2,.4,.1);sun.castShadow=true;sun.shadow.camera.left=-.3;sun.shadow.camera.right=.3;sun.shadow.camera.top=.3;sun.shadow.camera.bottom=-.3;sun.shadow.camera.near=.01;sun.shadow.camera.far=1;sun.shadow.mapSize.set(1024,1024);scene.add(sun);const floor=new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshStandardMaterial({color:0x343b43}));floor.rotation.x=-Math.PI/2;floor.position.y=-.001;floor.receiveShadow=true;scene.add(floor,new T.GridHelper(.8,32,0x555d67,0x414952));
 const twin=buildTwin(),motion=new TwinMotion();scene.add(twin.root);
document.addEventListener("twin:command", event => {
    const { command, duration } = event.detail;

    if (motion.start(command, performance.now(), duration)) {
        event.preventDefault();
        status.textContent = "DEMO - " + command;
    }
});

const controls=document.querySelector('#twin-buttons');for(const cmd of commands.filter(c=>['DEMO_PLATAFORMA','DEMO_SECUNDARIO'].includes(c))){const b=document.createElement('button');b.type='button';b.textContent=cmd.replaceAll('_',' ');b.className='btn twin-demo-button btn-sm';if(cmd==='DETENER')b.className='btn btn-danger';b.addEventListener('click',()=>{motion.start(cmd,performance.now());status.textContent='DEMO - '+cmd+(cmd==='SONIDO'?' (estado visual)':'');});controls.append(b);}
 document.querySelector('#twin-reset').onclick=()=>{motion.stop();motion.pose=initialPose();view();status.textContent='DEMO - Pose visual restablecida';};document.querySelector('#twin-full').onclick=()=>{host.requestFullscreen?.().catch(()=>{status.textContent='Pantalla completa no disponible';});};
 function stop(){motion.stop();status.textContent='DEMO - DETENER';}window.addEventListener('blur',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});window.addEventListener('hashchange',stop);
 new ResizeObserver(()=>{if(host.clientWidth&&host.clientHeight){renderer.setSize(host.clientWidth,host.clientHeight);camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix();}}).observe(host);
 let last=performance.now();function frame(now){requestAnimationFrame(frame);const dt=(now-last)/1000;last=now;if(!host.clientWidth||document.hidden){motion.stop();return;}motion.step(now,dt);twin.update(motion.pose);orbit.update();renderer.render(scene,camera);}requestAnimationFrame(frame);status.textContent='DEMO local Â· Listo Â· Sin telemetria';
}catch(error){status.textContent='Visor no disponible: '+error.message;}



