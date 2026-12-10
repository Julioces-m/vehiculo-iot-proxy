import { CALIBRATION } from "./twin-calibration.js";
// TWIN_CALIBRATION_V1

export const initialPose=()=>({x:0,z:0,yaw:0,turret:0,boom:.85,stick:-1.15,bucket:-.4,left:0,right:0,light:false});
export const limits={boom:[.4,1.2],stick:[-1.55,-.55],bucket:[-1.05,.35],turret:[-Math.PI,Math.PI]};
export const commands=['AVANZAR','RETROCEDER','GIRAR_IZQUIERDA','GIRAR_DERECHA','SUBIR_BRAZO','BAJAR_BRAZO','ABRIR_PALA','CERRAR_PALA','LUZ','SONIDO','DETENER','DEMO_PLATAFORMA','DEMO_SECUNDARIO'];
export class TwinMotion {
 constructor(){this.pose=initialPose();this.stop();}
 stop(){this.command='DETENER';this.until=0;}
 start(command,now,duration=500){if(!commands.includes(command)||!Number.isFinite(now)||!Number.isFinite(duration)||duration<=0){this.stop();return false;}this.stop();if(command==='LUZ'){this.pose.light=!this.pose.light;return true;}if(command==='SONIDO'||command==='DETENER')return true;this.command=command;this.until=now+Math.min(duration,1000);return true;}
 step(now,dt){if(now>=this.until||!Number.isFinite(dt)||dt<0){this.stop();return;}const d=Math.min(dt,.05),p=this.pose;let l=0,r=0;switch(this.command){case 'AVANZAR':l=r=CALIBRATION.forwardSpeed;break;case 'RETROCEDER':l=r=-CALIBRATION.reverseSpeed;break;case 'GIRAR_IZQUIERDA':l=-CALIBRATION.turnTrackSpeed;r=CALIBRATION.turnTrackSpeed;break;case 'GIRAR_DERECHA':l=CALIBRATION.turnTrackSpeed;r=-CALIBRATION.turnTrackSpeed;break;default:{const map={SUBIR_BRAZO:['boom',1],BAJAR_BRAZO:['boom',-1],ABRIR_PALA:['bucket',1],CERRAR_PALA:['bucket',-1],DEMO_PLATAFORMA:['turret',1],DEMO_SECUNDARIO:['stick',1]};const a=map[this.command];if(a){const [k,s]=a;const [lo,hi]=limits[k];p[k]=Math.max(lo,Math.min(hi,p[k]+s*d*CALIBRATION[k+"Speed"]));if(p[k]===lo||p[k]===hi)this.stop();}return;}}
 const v=(l+r)/2,w=(r-l)/CALIBRATION.trackSeparation;p.yaw+=w*d;p.x+=Math.cos(p.yaw)*v*d;p.z-=Math.sin(p.yaw)*v*d;p.left+=l*d;p.right+=r*d;}
}
