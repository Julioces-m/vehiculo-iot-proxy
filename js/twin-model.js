import * as T from 'three';
// Geometría en centímetros dentro de un grupo escalado a metros.
export const dimensions = Object.freeze({trackLength:6.5,cabHeight:5,boom:6.5,stick:4.5,bucketHeight:2,width:4,trackWidth:.7,bucketWidth:2,bodyLength:5.5});
export function buildTwin(){
 const root=new T.Group(); root.name='excavator'; const chassis=new T.Group(); chassis.name='chassis'; chassis.scale.setScalar(.01); root.add(chassis);
 const mat=(color,metalness=.1,roughness=.45)=>new T.MeshStandardMaterial({color,metalness,roughness});
 const yellow=mat(0xf5a20a),gray=mat(0x66696c,.35),black=mat(0x202124,0,.85),silver=mat(0xb4b7ba,.7),white=mat(0xf0f0e8),glass=mat(0x647783,.3),red=mat(0xc52220);
 function mesh(p,g,m,x=0,y=0,z=0){const o=new T.Mesh(g,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;p.add(o);return o;}
 const box=(p,x,y,z,a,b,c,m)=>mesh(p,new T.BoxGeometry(a,b,c),m,x,y,z);
 function cyl(p,x,y,z,r,h,m,axis='z'){const o=mesh(p,new T.CylinderGeometry(r,r,h,24),m,x,y,z);if(axis==='z')o.rotation.x=Math.PI/2;return o;}
 function group(p,name,x=0,y=0,z=0){const g=new T.Group();g.name=name;g.position.set(x,y,z);p.add(g);return g;}
 function profile(p,points,depth,m,z=0){const s=new T.Shape();points.forEach(([x,y],i)=>i?s.lineTo(x,y):s.moveTo(x,y));s.closePath();const g=new T.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelSize:.055,bevelThickness:.035,bevelSegments:3,steps:1});g.translate(0,0,-depth/2);return mesh(p,g,m,0,0,z);}
 function label(p,txt,x,y,z,w,h,back=false){const c=document.createElement('canvas');c.width=512;c.height=128;const ctx=c.getContext('2d');ctx.fillStyle='#1c1c1c';ctx.font='bold 78px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(txt,256,64);const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;const o=mesh(p,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}),x,y,z);if(back)o.rotation.y=Math.PI;return o;}
 const tracks=[];
 for(const [name,z] of [['track_left',-1.65],['track_right',1.65]]){const t=group(chassis,name,0,0,z);const wheels=[];for(const x of [-2.48,2.48]) wheels.push(cyl(t,x,.75,0,.65,.52,gray));for(let x=-1.7;x<=1.71;x+=.85)wheels.push(cyl(t,x,.53,0,.39,.48,gray));box(t,0,.81,0,4.75,.86,.59,gray);for(let x=-1.8;x<2;x+=.8)box(t,x,.82,z>0?.305:-.305,.18,.49,.035,silver);
 const pads=[];const r=.66,L=4.96,total=2*L+2*Math.PI*r;for(let i=0;i<40;i++)pads.push(box(t,0,0,0,.31,.14,.7,black));tracks.push({pads,wheels,offset:0,L,r,total});}
 box(chassis,0,1.18,0,4.8,1.1,2.55,gray);cyl(chassis,0,1.84,0,1.25,.35,gray,'y');
 const turret=group(chassis,'turret_pivot',0,2,0);box(turret,0,.12,0,5.5,.24,3.85,gray);
 profile(turret,[[-2.70,.32],[-2.50,.25],[.55,.25],[.55,2.18],[-2.28,2.18],[-2.58,2.03],[-2.70,1.75]],3.64,yellow);
 box(turret,-1.45,2.26,0,1.8,.18,2,gray);for(let i=0;i<8;i++)box(turret,-2.12+i*.18,2.37,0,.075,.035,1.5,black);
 for(const z of [-1.83,1.83]){box(turret,-1.05,.65,z,2.9,.12,.035,gray);label(turret,'970 TOP',-.9,1.29,z+(z>0?.02:-.02),2.15,.48,z<0);for(let i=0;i<7;i++)box(turret,-2.35+i*.11,1.55,z,.045,.58,.055,gray);}
 // Molduras, ventilación y barandillas de la unidad fotografiada.
 for(const z of [-1.87,1.87]){profile(turret,[[-2.64,.62],[-2.42,.45],[.45,.45],[.45,.56],[-2.38,.56],[-2.53,.72],[-2.08,1.82],[.45,1.82],[.45,1.94],[-2.17,1.94]],.025,gray,z);for(let i=0;i<5;i++)box(turret,-1.25,.82+i*.14,z,.55,.045,.045,silver);for(let i=0;i<5;i++)for(let j=0;j<5;j++)box(turret,-2.26+i*.10,.85+j*.12,z,.05,.07,.05,black);}
 for(const z of [-1.48,1.48])for(const x of [-2.05,-.8]){box(turret,x,2.38,z,.65,.09,.10,gray);for(const a of [-.29,.29])box(turret,x+a,2.28,z,.09,.25,.1,gray);}
 const rear=label(turret,'970 TOP',0,1.45,0,2.2,.48);rear.position.set(-2.76,1.45,0);rear.rotation.y=-Math.PI/2;
 const rear2=label(turret,'EXCAVATOR',0,.95,0,2.35,.38);rear2.position.set(-2.76,.95,0);rear2.rotation.y=-Math.PI/2;
 const cab=group(turret,'cab',1.55,.24,-.98);box(cab,0,1.33,0,1.8,2.66,1.65,white);box(cab,.913,1.55,0,.025,1.75,1.32,glass);for(const z of [-.835,.835]){box(cab,.29,1.55,z,.8,1.7,.035,glass);box(cab,-.52,1.55,z,.55,1.7,.035,glass);}box(cab,0,2.71,0,1.86,.1,1.73,gray);for(let i=0;i<5;i++)for(let j=0;j<3;j++)box(cab,-.65+i*.32,2.78,-.48+j*.48,.18,.035,.28,silver);for(let z=-.6;z<=.61;z+=.24)box(cab,.97,1.47,z,.09,1.86,.1,gray);const lamp=mesh(cab,new T.SphereGeometry(.15,16,12),mat(0xf9e625),0,2.86,0);
 for(const z of [-1.25,1.25])box(turret,-2.75,.75,z,.04,.35,.35,red);
 const boom=group(turret,'boom_pivot',1.62,.62,.55);profile(boom,[[-.3,-.42],[.65,-.62],[1.4,-.57],[2.3,-.39],[3.1,-.35],[6.5,-.38],[6.82,0],[6.5,.4],[2.6,.63],[1.45,.95],[.85,.93],[.35,.65],[-.3,.4]],.73,yellow);cyl(boom,0,0,0,.25,.92,silver);cyl(boom,6.5,0,0,.25,.92,silver);label(boom,'TRUCK',4.2,.05,.405,2,.45);label(boom,'TRUCK',4.2,.05,-.405,2,.45,true);
 const stick=group(boom,'stick_pivot',6.5,0,0);profile(stick,[[-.55,-.45],[4.5,-.38],[4.76,0],[4.5,.38],[.4,.68],[-.55,.4]],.62,yellow);cyl(stick,4.5,0,0,.23,.82,silver);
 const bucket=group(stick,'bucket_pivot',4.5,0,0);const outline=[[0,.23],[.48,.37],[1.12,.08],[1.43,-.5],[1.18,-1.34],[.15,-1.52],[-.18,-.85]];for(const z of [-.94,.94])profile(bucket,outline,.11,silver,z);for(let i=0;i<outline.length-1;i++){const [x,y]=outline[i],[u,v]=outline[i+1];const o=box(bucket,(x+u)/2,(y+v)/2,0,Math.hypot(u-x,v-y),.1,1.88,silver);o.rotation.z=Math.atan2(v-y,u-x);}for(let i=0;i<5;i++)profile(bucket,[[.05,-1.49],[.37,-1.49],[.29,-1.87],[.16,-1.85]],.17,silver,-.8+i*.4);for(let i=0;i<7;i++)box(bucket,1.23,-.25-i*.13,0,.1,.045,1.72,gray);
 // Pistones visuales unidos a anclajes locales; no representan sensores.
 const pistons=[];function piston(a,pa,b,pb){const body=cyl(chassis,0,0,0,.17,1,gray,'y'),rod=cyl(chassis,0,0,0,.095,1,silver,'y');pistons.push({a,pa:new T.Vector3(...pa),b,pb:new T.Vector3(...pb),body,rod});}piston(turret,[1.2,.42,.13],boom,[2.1,-.35,-.46]);piston(turret,[1.2,.42,.97],boom,[2.1,-.35,.46]);piston(boom,[2.3,.65,0],stick,[.15,.55,0]);piston(stick,[1,.55,0],bucket,[.15,.22,0]);
 function update(p){root.position.set(p.x,0,p.z);root.rotation.y=p.yaw;turret.rotation.y=p.turret;boom.rotation.z=p.boom;stick.rotation.z=p.stick;bucket.rotation.z=p.bucket;lamp.material.emissive.setHex(p.light?0xffdf00:0);lamp.material.emissiveIntensity=p.light?1.8:0;root.updateMatrixWorld(true);
 for(const {a,pa,b,pb,body,rod} of pistons){const start=chassis.worldToLocal(a.localToWorld(pa.clone())),end=chassis.worldToLocal(b.localToWorld(pb.clone()));const mid=start.clone().lerp(end,.62);for(const [o,u,v] of [[body,start,mid],[rod,mid,end]]){const d=v.clone().sub(u);o.position.copy(u).lerp(v,.5);o.scale.y=d.length();o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());}}
 tracks.forEach((t,k)=>{const offset=(k===0?p.left:p.right)*100;t.pads.forEach((o,i)=>{let s=((i*t.total/t.pads.length+offset)%t.total+t.total)%t.total;let x,y,ang;if(s<t.L){x=-t.L/2+s;y=.75+t.r;ang=0;}else if((s-=t.L)<Math.PI*t.r){const a=Math.PI/2-s/t.r;x=t.L/2+t.r*Math.cos(a);y=.75+t.r*Math.sin(a);ang=a-Math.PI/2;}else if((s-=Math.PI*t.r)<t.L){x=t.L/2-s;y=.75-t.r;ang=Math.PI;}else{ s-=t.L;const a=-Math.PI/2-s/t.r;x=-t.L/2+t.r*Math.cos(a);y=.75+t.r*Math.sin(a);ang=a-Math.PI/2;}o.position.set(x,y,0);o.rotation.z=ang;});t.wheels.forEach(o=>o.rotation.y=offset/.65);});}
 return {root,update};
}
