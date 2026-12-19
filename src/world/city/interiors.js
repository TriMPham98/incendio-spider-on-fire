// Trace from the window plane to the first wall of a shallow room. The
// existing atlas supplies occupancy, blinds and mullions fixed to the glass.
export function addInteriors(material, bays) {
  const [x, y, w, h] = bays[0];
  const left = bays.length === 1 ? x.toFixed(1) : `(bay.x < 64.0 ? ${x}.0 : ${bays[1][0]}.0)`;
  material.customProgramCacheKey = () => JSON.stringify(bays);
  material.onBeforeCompile = shader => {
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
        totalEmissiveRadiance *= mix(1., shade, roomFade);
      }
    `);
  };
}
