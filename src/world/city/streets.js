import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blocks, WORLD } from '../config.js';

// One atlas for the entire neighborhood. Each row is a different shop or street blade.
const shops = [
  ['BROADWAY', '#780b2c', '#ffdb82', 0x9b1135],
  ['WEST END BOOKS', '#122c30', '#f8d6aa', 0x146259],
  ['EMPIRE DINER', '#0c2040', '#60eaff', 0x174c76],
  ['PIZZA   ★   NY', '#830c18', '#ffe394', 0xad1d2a],
  ['MIDTOWN HOTEL', '#101625', '#ffcc78', 0x263143],
  ['FIFTH & BEAN', '#3c211a', '#ffd290', 0x77432b],
  ['METRO RECORDS', '#271741', '#ff6592', 0x673362],
  ['PARK FLORIST', '#143a35', '#f9f0d2', 0x207668],
];
const names = ['E 51 St', 'E 49 St', '5 Av', 'Madison Av'];

function lettering(scene) {
  const canvas=document.createElement('canvas');
  canvas.width=1024;
  canvas.height=2048;
  const ctx=canvas.getContext('2d');
  const rows=[...shops,...names.map(name=>[name,'#075539','#effff6'])];
  const stride=160;
  rows.forEach(([name,back,ink],i)=>{
    const street=i>=shops.length;
    ctx.save();
    ctx.translate(0,stride*i);
    ctx.fillStyle=back;
    ctx.fillRect(0,0,1024,stride);
    ctx.strokeStyle=ink;
    ctx.lineWidth=street?6:3;
    ctx.strokeRect(11,10,1002,140);
    ctx.fillStyle=ink;
    ctx.font=street?'bold 116px sans-serif':i%3===1?'bold 98px Georgia':'900 106px sans-serif';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.shadowColor=ink;
    ctx.shadowBlur=street?0:12;
    ctx.fillText(name,512,86,910);
    ctx.restore();
  });
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  const pieces=[];
  function place(index,x,y,z,w,h,angle){
    const g=new THREE.PlaneGeometry(w,h).rotateY(angle).translate(x,y,z);
    const uv=g.attributes.uv;
    for(let i=0;i<4;i++)uv.setY(i,1-(index*stride+3+(1-uv.getY(i))*(stride-6))/canvas.height);
    pieces.push(g);
  }
  function finish(){
    scene.add(new THREE.Mesh(mergeGeometries(pieces),new THREE.MeshBasicMaterial({map})));
  }
  return {place,finish};
}

export function dressStreets(scene,{box,geo,pool}){
  const labels=lettering(scene);
  const iron=0x212637;
  for(const [i,street] of WORLD.streets.entries()) for(const [j,cross] of WORLD.streets.entries()) {
    for(const dx of [-1,1]) for(const dz of [-1,1]){
      const x=street+dx*11.5,z=cross+dz*11.5;
      box(x,5.6,z,.13,1.27,.13,iron);
      box(x,5.85,z,2.7,.6,.14,0x075539);
      box(x,6.49,z,.14,.6,2.7,0x075539);
      for(const s of [-1,1]){
        labels.place(shops.length+j,x,6.15,z+s*.08,2.7,.59,s===1?0:Math.PI);
        labels.place(shops.length+2+i,x+s*.08,6.79,z,2.7,.59,s*Math.PI/2);
      }
    }
  }

  // Normal points into the street, tangent runs left to right as seen from the plaza.
  function storefront(x,z,nx,nz,index) {
    const [, , ink,awning]=shops[index];
    const angle=Math.atan2(nx,nz);
    function panel(u,y,v,w,h,d,col,lit=false){
      box(x+nz*u+nx*v,y,z-nx*u+nz*v,nx?d:w,h,nx?w:d,col,lit);
    }
    panel(0,3.96,.17,12,1.24,.38,iron);
    labels.place(index,x+nx*.38,4.57,z+nz*.38,11.65,1.13,angle);
    panel(0,3.64,.84,12,.23,1.7,awning);
    panel(0,3.37,1.64,12,.45,.13,awning);
    for(let k=-5.75;k<6;k+=1) {
      if(index%2===1){
        panel(k,3.87,.84,.39,.025,1.7,0xf5dbb6);
        panel(k,3.36,1.72,.39,.47,.04,0xf5dbb6);
      }else{
        panel(k,3.53,1.74,.12,.12,.08,0xffbf76,true);
      }
    }
    for(const u of [-5.9,-2,2,5.9])panel(u,.16,.1,.22,3.5,.23,iron);
    panel(0,3.58,.82,11.5,.06,.1,0xffd599,true);
    pool(x+nx*1.5,.176,z+nz*1.5,nx?3:13,nx?13:3,Number(ink.replace('#','0x')),.22);
  }
  blocks.forEach(({x,z,east,south,height},i)=>{
    for(const [nx,nz] of [[-east,0],[0,-south]]){
      if(!nx&&!nz)continue;
      for(const k of [-1,0,1]) {
        const index=(i*3+k+1+(nx?3:0))%shops.length;
        storefront(x+18*nx+12*k*nz,z+18*nz-12*k*nx,nx,nz,index);
      }
    }
    // Flashing and drainage seams on the launch decks leave the takeoff edge clear.
    for(const s of [-1,1]){
      box(x+17.8*s,height,z,.43,.045,36,0x84909e);
      box(x,height,z+17.8*s,35,.045,.43,0x84909e);
      for(let k=-15;k<=15;k+=5) {
        box(x+17.8*s,height+.046,z+k,.12,.014,1.3,0xff3649,true);
        box(x+k,height+.046,z+17.8*s,1.3,.014,.12,0xff3649,true);
      }
    }
    for(let k=-16;k<=16;k+=4){
      box(x+k,height,z,.046,.012,35.5,0x222736);
      box(x,height,z+k,35.5,.009,.046,0x222736);
    }
    // Cast-iron roof drains.
    for(const dir of [-1,1]){
      const px=x+dir*13,pz=z+south*12;
      geo(new THREE.CylinderGeometry(.45,.45,.03,12).translate(px,height+.015,pz),iron);
      for(let k=-2;k<=2;k++)box(px+.13*k,height+.03,pz,.055,.01,.63,0x525d6d);
    }
  });
  labels.finish();
}
