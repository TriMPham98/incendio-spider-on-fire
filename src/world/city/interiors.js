// Trace from the window plane to the first wall of a shallow room. The
// existing atlas supplies occupancy, blinds and mullions fixed to the glass.
export function addInteriors(material, bays, roomTime, roomMotion) {
  const [x, y, w, h] = bays[0];
  const left = bays.length === 1 ? x.toFixed(1) : `(bay.x < 64.0 ? ${x}.0 : ${bays[1][0]}.0)`;
  material.customProgramCacheKey = () => JSON.stringify(bays);
  material.onBeforeCompile = shader => {
    shader.uniforms.roomTime = roomTime;
    shader.uniforms.roomMotion = roomMotion;
    // Each merged box face has a constant signed distance from the origin.
    // Salt the repeating atlas with it so opposite buildings keep different hours.
    shader.vertexShader = 'flat varying float elevationSeed;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       elevationSeed = dot(position, normal) + dot(normal.xz, vec2(17.1, 43.7));`,
    );
    shader.fragmentShader = /* glsl */ `
      flat varying float elevationSeed;
      uniform float roomTime;
      uniform float roomMotion;
    ` + shader.fragmentShader;
    const chunk = '#include <emissivemap_fragment>';
    shader.fragmentShader = shader.fragmentShader.replace(chunk, /* glsl */ `
      ${chunk}
      float roomFade = 1.0 - smoothstep(35., 85., length(vViewPosition));
      if (roomFade > 0. && dot(emissiveColor.rgb, vec3(1.)) > .008) {
        vec2 bay = fract(vMapUv * 2.) * 128.;
        vec2 pane = (bay - vec2(${left}, ${128-y-h}.0)) / vec2(${w}.0, ${h}.0);
        // The normal map's tangent basis follows each elevation's UVs.
        vec3 ray = transpose(tbn) * -normalize(vViewPosition);
        vec2 slope = ray.xy * vec2(${(90/w).toFixed(3)}, .86) / max(.025, -ray.z);
        vec2 hit = abs(step(vec2(0.), slope) - pane) / max(abs(slope), vec2(.00001));
        float depth = clamp(min(hit.x, hit.y), 0., 1.);
        vec2 back = pane + slope * depth;
        float shade = depth < 1. ? (hit.x < hit.y ? .52 : (slope.y > 0. ? .88 : .32)) : 1.;
        // Recessed ceiling fixtures, desk edge and a monitor in front of the back wall.
        if (depth < 1. && back.y > .999 && abs(back.x - .5) < .29 && abs(depth - .56) < .09)
          shade = 2.4;
        vec2 desk = pane + slope * .52;
        if (depth > .52 && abs(desk.x - .48) < .36) {
          if (abs(desk.y - .24) < .025) shade = .12;
          if (abs(desk.x - .39) < .14 && abs(desk.y - .39) < .105) shade = .16;
          if (abs(desk.x - .39) < .018 && desk.y > .24 && desk.y < .32) shade = .12;
        }
        vec2 address = floor(vMapUv * 2.);
        ${bays.length > 1 ? 'address.x += step(64., bay.x) * .5;' : ''}
        vec3 seed = fract(vec3(address, elevationSeed) * vec3(.1031, .1030, .0973));
        seed += dot(seed, seed.yzx + 33.33);
        vec2 schedule = fract((seed.xx + seed.yz) * seed.zy);

        // Some rooms go dark for a few seconds. Ease both ends of the cycle.
        if (schedule.x < .45) {
          float phase = fract(roomTime / (38. + 48. * schedule.x) + schedule.y);
          shade *= mix(.035, 1., smoothstep(.085, .099, abs(phase - .5)));
        }

        // A passerby crosses between the glass and desk, clipped by the side walls.
        if (roomMotion > .5 && roomFade > .55 && depth > .32 && schedule.x > .54) {
          float pass = fract(roomTime / (13. + 15. * schedule.y) + schedule.x * 7.);
          if (pass < .16) {
            float progress = pass / .16;
            vec2 person = pane + slope * .32;
            person.x -= mix(-.24, 1.24, schedule.y < .5 ? progress : 1. - progress);
            person.x *= ${(w / 90).toFixed(3)};
            float stride = sin(progress * 13. + schedule.y * 6.);
            person.y -= .018 * stride * stride;
            vec2 head = (person - vec2(.0, .61)) * vec2(1.24, 1.);
            float silhouette = length(head) - .067;
            vec2 torso = vec2(person.x, max(0., person.y - .46));
            silhouette = min(silhouette, length(torso) - .105 + max(0., .38 - person.y) * .12);
            if (person.y < .23)
              silhouette = abs(abs(person.x) - abs(stride) * (.23 - person.y) * .55) - .047;
            shade *= mix(1., .09 + .91 * smoothstep(-.009, .009, silhouette),
                         smoothstep(.55, .95, roomFade));
          }
        }
        totalEmissiveRadiance *= mix(1., shade, roomFade);
      }
    `);
  };
}
