/**
 * GLSL shaders for Porto Sol coastal ocean waves and rotating lighthouse beam.
 * `vShoreDist` is computed once per vertex and interpolated across fragments (DRY vs duplicated coastXShader).
 */

export const OCEAN_VERTEX_SHADER = /* glsl */ `
uniform float uOceanTime;
uniform float uChop;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveCrest;
varying float vShoreDist;

float coastXShader(float z) {
  float wave = sin(z * 0.018) * 3.8 + cos(z * 0.0075 - 0.6) * 1.8;
  float ed = z - 296.0;
  float pull = exp(-(ed * ed) / (2.0 * 24.0 * 24.0)) * -3.5;
  return 577.5 + wave + pull;
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float rawShoreDist = wp.x - coastXShader(wp.z);
  float shoreDist = max(0.0, rawShoreDist);
  float swellEnv = smoothstep(0.6, 12.0, shoreDist);
  float amp = (0.08 + uChop * 0.34) * swellEnv;
  float t = uOceanTime;

  // 4 layered non-harmonic directional wave octaves with irrational wavelength ratios
  vec2 d1 = normalize(vec2(-0.96, 0.28));
  vec2 d2 = normalize(vec2(-0.55, -0.83));
  vec2 d3 = normalize(vec2(-0.22, 0.97));
  vec2 d4 = normalize(vec2(-0.84, -0.54));

  float p1 = dot(wp.xz, d1) * 0.19 - t * 1.18;
  float p2 = dot(wp.xz, d2) * 0.37 - t * 1.63;
  float p3 = dot(wp.xz, d3) * 0.69 - t * 2.27;
  float p4 = dot(wp.xz, d4) * 1.29 - t * 2.94;

  float w1 = sin(p1) * 0.46;
  float w2 = sin(p2) * 0.29;
  float w3 = sin(p3) * 0.16;
  float w4 = sin(p4) * 0.09;

  float h = (w1 + w2 + w3 + w4) * amp;
  wp.y += h;

  float dhdx = (cos(p1) * 0.46 * 0.19 * d1.x +
                cos(p2) * 0.29 * 0.37 * d2.x +
                cos(p3) * 0.16 * 0.69 * d3.x +
                cos(p4) * 0.09 * 1.29 * d4.x) * amp * 0.85;
  float dhdz = (cos(p1) * 0.46 * 0.19 * d1.y +
                cos(p2) * 0.29 * 0.37 * d2.y +
                cos(p3) * 0.16 * 0.69 * d3.y +
                cos(p4) * 0.09 * 1.29 * d4.y) * amp * 0.85;

  vWaveNormal = normalize(vec3(-dhdx, 1.0, -dhdz));
  vWorldPos = wp.xyz;
  vWaveCrest = clamp((w1 + w2 + w3 + 0.55) * uChop, 0.0, 1.0);
  vShoreDist = rawShoreDist;

  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const OCEAN_FRAGMENT_SHADER = /* glsl */ `
uniform float uOceanTime;
uniform float uChop;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uMoonDir;
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uNightFactor;
uniform float uLightningFlash;
uniform float uLanternGlow;
uniform sampler2D uOceanNoise;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveCrest;
varying float vShoreDist;

void main() {
  float shoreDist = vShoreDist;
  float estuaryMouth = exp(-pow((vWorldPos.z - 296.0) / 10.5, 2.0));
  float effShore = shoreDist + estuaryMouth * 5.0;

  if (shoreDist < -2.6 && estuaryMouth < 0.15) {
    discard;
  }

  // Organic non-striped capillary ripples from rotated dual-UV seamless noise/normal texture
  // (+17 deg and -31 deg at non-harmonic scroll speeds; freezes cleanly on pause via uOceanTime)
  float t = uOceanTime;
  mat2 rotA = mat2(0.9563, -0.2924, 0.2924, 0.9563);
  mat2 rotB = mat2(0.8572, 0.5150, -0.5150, 0.8572);
  vec2 uvA = rotA * (vWorldPos.xz * 0.036) + vec2(-0.041 * t, 0.019 * t);
  vec2 uvB = rotB * (vWorldPos.xz * 0.067) + vec2(-0.023 * t, -0.034 * t);
  vec4 tapA = texture2D(uOceanNoise, uvA);
  vec4 tapB = texture2D(uOceanNoise, uvB);
  vec2 normXY = ((tapA.rg * 2.0 - 1.0) * 0.62 + (tapB.rg * 2.0 - 1.0) * 0.52);
  float ripAmp = 0.28 + uChop * 0.30;
  vec3 N = normalize(vWaveNormal + vec3(normXY.x * ripAmp, 0.0, normXY.y * ripAmp));

  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndv, 3.6);

  // Beer-Lambert depth tint: deep turquoise shallows -> rich cerulean mid-bay -> deep sapphire
  float depthShallow = smoothstep(0.0, 18.0, effShore);
  float depthDeep = smoothstep(14.0, 130.0, effShore);
  vec3 shallowCol = vec3(0.06, 0.50, 0.58);
  vec3 midCol = vec3(0.02, 0.25, 0.48);
  vec3 deepCol = vec3(0.01, 0.11, 0.29);
  vec3 waterBody = mix(shallowCol, midCol, depthShallow);
  waterBody = mix(waterBody, deepCol, depthDeep);

  // Modulate base luminance gently with sky mood & storm dim
  float dayLift = mix(1.0, 0.28, uNightFactor) + uLightningFlash * 0.45;
  waterBody *= dayLift;

  // Sky reflection (Fresnel — softened at midday so turquoise->sapphire water body stays rich!)
  vec3 R = reflect(-V, N);
  float rUp = clamp(R.y, 0.0, 1.0);
  vec3 skyRefl = mix(uHorizonColor, uZenithColor, pow(rUp, 0.62));
  float reflWeight = mix(0.10 + fresnel * 0.40, 0.16 + fresnel * 0.58, uNightFactor);
  vec3 col = mix(waterBody, skyRefl, clamp(reflWeight, 0.0, 0.64));

  // Sun & moon specular glitter track
  vec3 L = normalize(mix(uSunDir, uMoonDir, smoothstep(0.45, 0.85, uNightFactor)));
  vec3 H = normalize(L + V);
  float specBroad = pow(max(dot(N, H), 0.0), 42.0) * (0.28 + 0.35 * (1.0 - uNightFactor));
  float specSharp = pow(max(dot(N, H), 0.0), 200.0) * (0.95 + uChop * 0.35);
  vec3 glintColor = mix(uSunColor, vec3(0.76, 0.86, 1.0), smoothstep(0.45, 0.85, uNightFactor));
  col += glintColor * (specBroad + specSharp) * (0.7 + uLightningFlash * 0.8);

  // Sunlit subsurface crest scatter
  col += vec3(0.08, 0.48, 0.52) * pow(clamp(dot(V, normalize(-L + N * 0.4)), 0.0, 1.0), 3.0) * vWaveCrest * 0.22 * (1.0 - uNightFactor);

  // Subtle warm amber reflections on water around Porto Sol pier lanterns at night/dusk
  if (uLanternGlow > 0.01 && abs(vWorldPos.z - 73.0) < 20.0 && vWorldPos.x > 572.0 && vWorldPos.x < 636.0) {
    float zFade = exp(-pow((abs(vWorldPos.z - 73.0) - 3.6) / 4.2, 2.0));
    float xWave = 0.55 + 0.45 * sin((vWorldPos.x - 576.0) * 0.68);
    float ripple = 0.65 + 0.35 * sin(vWorldPos.x * 0.9 + vWorldPos.z * 1.4 - t * 2.2);
    col += vec3(1.0, 0.66, 0.28) * zFade * xWave * ripple * uLanternGlow * 0.42;
  }

  // Broken lacy shore-foam arcs modulated by rotated seamless noise texture
  float nFoam = mix(tapA.a, tapB.a, 0.45);
  float laceWarp = (tapA.b - 0.5) * 1.55 + (tapB.b - 0.5) * 0.9;
  float swashOsc1 = 1.6 + sin(t * (1.12 + uChop * 0.52) + vWorldPos.z * 0.08 + laceWarp) * 1.05;
  float swashOsc2 = 4.7 + sin(t * (0.91 + uChop * 0.43) + vWorldPos.z * 0.055 + 1.9 - laceWarp * 0.8) * 1.5;
  float band1 = exp(-pow((effShore - swashOsc1) / (0.62 + uChop * 0.30), 2.0)) * smoothstep(0.26, 0.78, nFoam);
  float band2 = exp(-pow((effShore - swashOsc2) / (0.82 + uChop * 0.36), 2.0)) * 0.68 * smoothstep(0.32, 0.84, tapB.a);
  float shoreContact = smoothstep(2.4, -0.2, effShore) * (1.0 - estuaryMouth * 0.75);
  float whitecaps = smoothstep(0.60, 0.90, vWaveCrest * (0.58 + nFoam * 0.72)) * smoothstep(0.42, 0.95, uChop) * 0.5;
  float foamMask = clamp((band1 + band2) * 1.15 + shoreContact * (0.56 + 0.44 * nFoam) + whitecaps, 0.0, 1.0);
  foamMask *= (1.0 - estuaryMouth * smoothstep(0.0, 14.0, shoreDist) * 0.45);
  vec3 foamCol = mix(vec3(0.92, 0.96, 0.98), vec3(0.56, 0.65, 0.76), uNightFactor * 0.72);
  foamCol += vec3(0.32, 0.38, 0.48) * uLightningFlash;
  col = mix(col, foamCol, foamMask * 0.88);

  col = min(col, vec3(1.32));

  // Match Three.js scene FogExp2 seamlessly at the horizon
  float viewDist = length(cameraPosition - vWorldPos);
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
  col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

  float edgeAlpha = smoothstep(-2.4, 0.8, effShore);
  float alpha = mix(0.80, 0.995, smoothstep(0.0, 9.0, effShore));
  alpha = max(alpha, foamMask * 0.92);
  alpha *= edgeAlpha;

  gl_FragColor = vec4(col, alpha);
}
`;

export const BEAM_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mv.xyz;
  vNormalV = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

export const BEAM_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  // Cone open tip is near y=+h/2 (vUv.y≈1), wide outer end near y=-h/2 (vUv.y≈0)
  float along = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
  float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.35);
  float alpha = along * edge * uOpacity;
  gl_FragColor = vec4(uColor, alpha);
}
`;
