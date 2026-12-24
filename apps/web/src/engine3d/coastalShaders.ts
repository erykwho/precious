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

  // 4 layered directional Gerstner-inspired wave octaves with analytical slopes
  vec2 d1 = normalize(vec2(-0.92, 0.39));
  vec2 d2 = normalize(vec2(-0.76, -0.65));
  vec2 d3 = normalize(vec2(-0.98, -0.18));
  vec2 d4 = normalize(vec2(-0.42, 0.91));

  float p1 = dot(wp.xz, d1) * 0.23 - t * 1.25;
  float p2 = dot(wp.xz, d2) * 0.41 - t * 1.72;
  float p3 = dot(wp.xz, d3) * 0.78 - t * 2.38;
  float p4 = dot(wp.xz, d4) * 1.32 - t * 3.10;

  float w1 = sin(p1) * 0.48;
  float w2 = sin(p2) * 0.28;
  float w3 = sin(p3) * 0.16;
  float w4 = sin(p4) * 0.08;

  float h = (w1 + w2 + w3 + w4) * amp;
  wp.y += h;

  float dhdx = (cos(p1) * 0.48 * 0.23 * d1.x +
                cos(p2) * 0.28 * 0.41 * d2.x +
                cos(p3) * 0.16 * 0.78 * d3.x +
                cos(p4) * 0.08 * 1.32 * d4.x) * amp * 0.82;
  float dhdz = (cos(p1) * 0.48 * 0.23 * d1.y +
                cos(p2) * 0.28 * 0.41 * d2.y +
                cos(p3) * 0.16 * 0.78 * d3.y +
                cos(p4) * 0.08 * 1.32 * d4.y) * amp * 0.82;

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

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveCrest;
varying float vShoreDist;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float shoreDist = vShoreDist;
  float estuaryMouth = exp(-pow((vWorldPos.z - 296.0) / 10.5, 2.0));
  float effShore = shoreDist + estuaryMouth * 5.0;

  if (shoreDist < -2.6 && estuaryMouth < 0.15) {
    discard;
  }

  // Fast trigonometric capillary ripples (cheaper than 2x valueNoise per pixel on SwiftShader!)
  float t = uOceanTime;
  float r1 = sin(vWorldPos.x * 0.62 - t * 1.35 + vWorldPos.z * 0.28) * 0.5 +
             cos(vWorldPos.z * 0.74 + t * 1.05 - vWorldPos.x * 0.21) * 0.5;
  float r2 = sin(vWorldPos.x * 1.15 + vWorldPos.z * 0.88 - t * 1.85) * 0.5;
  float ripAmp = 0.055 + uChop * 0.095;
  vec3 N = normalize(vWaveNormal + vec3((r1 + r2) * ripAmp, 0.0, (r1 - r2) * ripAmp));

  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndv, 3.6);

  // Beer-Lambert depth tint: translucent turquoise shallows -> cerulean mid-bay -> deep sapphire
  float depthShallow = smoothstep(0.0, 18.0, effShore);
  float depthDeep = smoothstep(14.0, 130.0, effShore);
  vec3 shallowCol = vec3(0.11, 0.60, 0.64);
  vec3 midCol = vec3(0.05, 0.34, 0.55);
  vec3 deepCol = vec3(0.02, 0.16, 0.35);
  vec3 waterBody = mix(shallowCol, midCol, depthShallow);
  waterBody = mix(waterBody, deepCol, depthDeep);

  // Modulate base luminance gently with sky mood & storm dim
  float dayLift = mix(1.0, 0.28, uNightFactor) + uLightningFlash * 0.45;
  waterBody *= dayLift;

  // Sky reflection (Fresnel — restrained so turquoise->sapphire water body dominates calm midday view!)
  vec3 R = reflect(-V, N);
  float rUp = clamp(R.y, 0.0, 1.0);
  vec3 skyRefl = mix(uHorizonColor, uZenithColor, pow(rUp, 0.62));
  vec3 col = mix(waterBody, skyRefl, clamp(0.12 + fresnel * 0.56, 0.0, 0.72));

  // Sun & moon specular glitter track
  vec3 L = normalize(mix(uSunDir, uMoonDir, smoothstep(0.45, 0.85, uNightFactor)));
  vec3 H = normalize(L + V);
  float specBroad = pow(max(dot(N, H), 0.0), 42.0) * (0.28 + 0.35 * (1.0 - uNightFactor));
  float specSharp = pow(max(dot(N, H), 0.0), 200.0) * (0.95 + uChop * 0.35);
  vec3 glintColor = mix(uSunColor, vec3(0.76, 0.86, 1.0), smoothstep(0.45, 0.85, uNightFactor));
  col += glintColor * (specBroad + specSharp) * (0.7 + uLightningFlash * 0.8);

  // Subtle warm amber reflections on water around Porto Sol pier lanterns at night/dusk
  if (uLanternGlow > 0.01 && abs(vWorldPos.z - 73.0) < 20.0 && vWorldPos.x > 572.0 && vWorldPos.x < 636.0) {
    float zFade = exp(-pow((abs(vWorldPos.z - 73.0) - 3.6) / 4.2, 2.0));
    float xWave = 0.55 + 0.45 * sin((vWorldPos.x - 576.0) * 0.68);
    float ripple = 0.65 + 0.35 * sin(vWorldPos.x * 0.9 + vWorldPos.z * 1.4 - t * 2.2);
    col += vec3(1.0, 0.66, 0.28) * zFade * xWave * ripple * uLanternGlow * 0.42;
  }

  // Animated lapping white shore-foam bands along curved wet-sand contour
  float nFoam = valueNoise(vec2(vWorldPos.z * 0.22, t * 0.55));
  float swashOsc1 = 1.5 + sin(t * (1.15 + uChop * 0.55) + vWorldPos.z * 0.09) * 1.15;
  float swashOsc2 = 4.5 + sin(t * (0.95 + uChop * 0.45) + vWorldPos.z * 0.06 + 1.9) * 1.65;
  float band1 = exp(-pow((effShore - swashOsc1) / (0.65 + uChop * 0.32), 2.0));
  float band2 = exp(-pow((effShore - swashOsc2) / (0.85 + uChop * 0.38), 2.0)) * 0.62;
  float shoreContact = smoothstep(2.4, -0.2, effShore) * (1.0 - estuaryMouth * 0.75);
  float whitecaps = smoothstep(0.64, 0.93, vWaveCrest * (0.65 + nFoam * 0.6)) * smoothstep(0.42, 0.95, uChop) * 0.48;
  float foamMask = clamp((band1 + band2) * (0.48 + 0.72 * nFoam) + shoreContact * (0.68 + 0.32 * nFoam) + whitecaps, 0.0, 1.0);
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
  float alpha = mix(0.68, 0.99, smoothstep(0.0, 14.0, effShore));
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
