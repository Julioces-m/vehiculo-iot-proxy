import {test} from 'node:test';import assert from 'node:assert/strict';import {TwinMotion,limits} from '../assets/js/twin-motion.js';
test('avance y parada',()=>{const m=new TwinMotion();m.start('AVANZAR',0);m.step(20,.02);assert(m.pose.x>0);m.stop();const x=m.pose.x;m.step(40,.02);assert.equal(m.pose.x,x);});
test('expiración',()=>{const m=new TwinMotion();m.start('AVANZAR',0,100);m.step(101,.05);assert.equal(m.pose.x,0);});
test('límite angular',()=>{const m=new TwinMotion();for(let i=0;i<100;i++){m.start('SUBIR_BRAZO',i*50);m.step(i*50+1,.05);}assert.equal(m.pose.boom,limits.boom[1]);});
test('giro diferencial',()=>{const m=new TwinMotion();m.start('GIRAR_IZQUIERDA',0);m.step(20,.02);assert(m.pose.yaw>0);assert.equal(m.pose.x,0);assert(m.pose.left<0&&m.pose.right>0);});
test('entrada inválida detiene',()=>{const m=new TwinMotion();m.start('AVANZAR',0);assert.equal(m.start('DESCONOCIDO',1),false);assert.equal(m.command,'DETENER');});
test('delta acotado',()=>{const m=new TwinMotion();m.start('AVANZAR',0);m.step(10,10);assert.equal(m.pose.x,.025*.05);});
