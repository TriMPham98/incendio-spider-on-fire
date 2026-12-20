// Gives a remote player the hero's own sounds, heard from where they are. Events are read off
// the networked state, so nothing extra is sent.
import * as THREE from 'three';
import { createAudio, HEARING } from '../player/audio.js';
import { createFootfalls } from '../player/footfalls.js';
import { createSurfaceProbe } from '../audio/surfaces.js';
import { getAttack } from '../player/attackData.js';
import { getJumpTrick } from '../player/jumpData.js';

const STEPS_WITHIN = 30; // m

export function createRemoteVoice({ rig, grid, position }) {
  const surfaces = createSurfaceProbe(grid, position);
  const audio = createAudio({ role: 'other', surfaces });
  const footfalls = createFootfalls(rig, audio);
  const right = new THREE.Vector3();
  const offset = new THREE.Vector3();
  let last = null;

  return {
    update(camera, now) {
      const { profile, vel, grounded, climbing, isWallRun, runSpeed, swinging } = now;
      const dist = camera ? offset.subVectors(position, camera.position).length() : Infinity;
      const seen = last;
      last = {
        grounded, swinging, zipping: now.zipping, attachCount: now.attachCount, rolling: now.rolling,
        // the packet that reports touchdown already has vy = 0
        fall: grounded ? 0 : Math.max(0, -vel.y),
        attackSeq: now.attack ? now.attack.seq : -1,
        jumpSeq: now.jump ? now.jump.seq : -1,
      };
      if (dist > HEARING) return;
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      audio.setSpatial(dist, dist > 0.5 ? right.dot(offset) / dist : 0);
      if (!seen) return;

      if (swinging && now.attachCount !== seen.attachCount) {
        audio.fire(profile, 0.3, { zip: now.zipping, dist: position.distanceTo(now.anchor), latchTime: now.fireTime, anchor: now.anchor });
      } else if (!swinging && seen.swinging && !seen.zipping) {
        audio.release(profile, 0, vel.length());
      }

      if (now.rolling && !seen.rolling) audio.land(profile, 15, 'roll');
      else if (grounded && !seen.grounded && !now.rolling && seen.fall > 2.2) {
        audio.land(profile, seen.fall, seen.fall > 22 ? 'hard' : seen.fall > 7 ? 'normal' : 'soft');
      }

      if (now.jump && now.jump.seq !== seen.jumpSeq) {
        const kind = getJumpTrick(now.jump.id)?.kind;
        const env = now.jump.env;
        const opts = kind === 'charge'
          ? { charge: 0.85 }
          : kind === 'air' && env
            ? { envKind: env.kind, envAnchor: env.a }
            : undefined;
        audio.jump(profile, kind === 'air' || kind === 'wall' || kind === 'chain' || kind === 'charge' ? kind : 'ground', opts);
      }
      if (now.attack && now.attack.seq !== seen.attackSeq) {
        const spec = getAttack(now.attack.id);
        if (spec?.kind === 'special') audio.attackSpecial(profile);
        else if (spec?.kind === 'pull') audio.webPull(profile, 'cast');
        else audio.attackWhoosh(profile, spec?.comboIndex ?? 0, spec?.kind === 'air' ? 'air' : 'melee');
      }

      const gait = dist > STEPS_WITHIN ? null
        : isWallRun ? 'wallrun' : climbing ? 'climb' : grounded && !now.rolling && runSpeed > 0.8 ? 'run' : null;
      footfalls.update(gait, runSpeed, profile);
    },
    dispose: audio.dispose,
  };
}
