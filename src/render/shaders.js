// GLSL for the frosted-glass view. Units are centimetres throughout.

/** hand skin, skinned on the GPU; flattened against the glass where pressed */
export const handVertex = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute float aBend;
attribute float aThin;
uniform vec3 uBendPivot;
uniform vec3 uBendAxis;
uniform float uBendAngle;
uniform float uSquish;
varying float vDist;
varying float vPress;
varying float vThin;
varying vec3 vBind;

vec3 rotateAbout(vec3 v, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

void main() {
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec3 w = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vec3 n = mat3(modelMatrix) * objectNormal;
  float nl = length(n);
  n = nl > 1e-6 ? n / nl : vec3(0.0, 0.0, 1.0);
  // skin just past the wrist turns toward the forearm
  if (aBend > 0.0) {
    w = uBendPivot + rotateAbout(w - uBendPivot, uBendAxis, uBendAngle * aBend);
    n = rotateAbout(n, uBendAxis, uBendAngle * aBend);
  }
  // skin that would pass the glass flattens on it and spreads sideways a little
  float pen = max(0.0, w.z);
  vec2 side = n.xy;
  float l = length(side);
  if (l > 1e-4) side /= l;
  w.xy += side * min(pen, 0.5) * uSquish;
  w.z = min(w.z, 0.0);
  vDist = -w.z;
  vPress = pen;
  vThin = aThin;
  vBind = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;

/** one depth layer of the skin: only the skin nearest the glass counts at each point (depth
 *  tested), and it splits between the two layers whose blur radius brackets its own
 *  (radius grows linearly with distance from the glass) */
export const layerFragment = /* glsl */ `
uniform float uLayer;
uniform float uLayers;
uniform float uR0;
uniform float uSpread;
uniform float uFade;
varying float vDist;
varying float vThin;
void main() {
  float dist = (vDist >= 0.0 && vDist < 1e4) ? vDist : 0.0; // false for NaN too
  float r = uR0 + uSpread * dist;
  float u = clamp(log2(r / uR0), 0.0, uLayers - 1.0);
  // no discard: the nearest skin must still hide what is behind it, even at weight 0
  float w = max(0.0, 1.0 - abs(u - uLayer));
  float fade = exp(-dist / uFade);       // far skin melts into the glow
  float touch = exp(-dist / 0.7);        // skin on the glass darkens it most
  gl_FragColor = vec4(w * fade, w * touch, w * fade * vThin, 1.0);
}
`;

export const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** separable gaussian, up to 12 taps each side */
export const blurFragment = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uDir;
uniform float uSigma;
varying vec2 vUv;
void main() {
  float k = -0.5 / (uSigma * uSigma);
  vec4 sum = texture2D(tSrc, vUv);
  float total = 1.0;
  for (int i = 1; i <= 12; i++) {
    float x = float(i);
    if (x > 3.0 * uSigma + 0.5) break;
    float w = exp(k * x * x);
    sum += (texture2D(tSrc, vUv + uDir * x) + texture2D(tSrc, vUv - uDir * x)) * w;
    total += 2.0 * w;
  }
  vec4 c = sum / total;
  // one NaN/Inf texel would smear into a box through the separable passes: drop it
  bool ok = abs(c.r) < 1e4 && abs(c.g) < 1e4 && abs(c.b) < 1e4 && abs(c.a) < 1e4;
  gl_FragColor = ok ? c : vec4(0.0);
}
`;

const noiseLib = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
// gradient noise remapped to ~0..1
float gnoise(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a0 = hash12(i) * 6.2832, a1 = hash12(i + vec2(1, 0)) * 6.2832;
  float a2 = hash12(i + vec2(0, 1)) * 6.2832, a3 = hash12(i + vec2(1, 1)) * 6.2832;
  float a = dot(vec2(cos(a0), sin(a0)), f), b = dot(vec2(cos(a1), sin(a1)), f - vec2(1, 0));
  float c = dot(vec2(cos(a2), sin(a2)), f - vec2(0, 1)), d = dot(vec2(cos(a3), sin(a3)), f - vec2(1, 1));
  return 0.5 + 0.75 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 x, int octaves) {
  float s = 0.0, a = 0.5, n = 0.0;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    if (i >= octaves) break;
    s += a * gnoise(x); n += a;
    x = r * x * 2.03 + 17.1; a *= 0.5;
  }
  return s / n;
}
`;

/** old dirt on the far side of the glass (stain mode): film, dried drops, dust */
const grimeLib = /* glsl */ `
float grime(vec2 g) {
  float film = smoothstep(0.32, 0.8, fbm(g * 0.045, 5)) * 0.6 + smoothstep(0.42, 0.8, fbm(g * 0.24 + 7.3, 5)) * 0.4;
  film *= 0.7 + 0.6 * gnoise(g * 1.9 + 1.7);
  vec2 q = g / 1.6;
  vec2 cell = floor(q);
  vec2 c = cell + 0.25 + 0.5 * vec2(hash12(cell + 3.1), hash12(cell + 7.7));
  vec2 v = q - c;
  float r = (0.05 + 0.12 * hash12(cell + 1.9)) * (0.8 + 0.4 * gnoise(normalize(v + 1e-4) * 2.0 + cell));
  float d = length(v);
  float dr = (d - r) / 0.02; // (pow() of a negative base is undefined in GLSL: NaN on Apple GPUs)
  float drop = step(0.86, hash12(cell)) * (exp(-dr * dr) * 0.35 + smoothstep(r, r * 0.5, d) * 0.12);
  vec2 q2 = g * 6.0;
  vec2 c2 = floor(q2);
  vec2 at = c2 + vec2(hash12(c2 + 3.1), hash12(c2 + 7.7));
  float speck = step(0.93, hash12(c2)) * smoothstep(0.2, 0.04, length(q2 - at)) * (0.3 + 0.7 * hash12(c2 + 1.3));
  return film + drop + speck;
}
`;

export const DIRT_RANGE = 1.8;

/** bakes a tile's dirt into its alpha */
export const dirtFragment = /* glsl */ `
uniform vec4 uRect;
varying vec2 vUv;
${noiseLib}
${grimeLib}
void main() {
  vec2 g = uRect.xy + vUv * uRect.zw;
  gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(grime(g) / ${DIRT_RANGE.toFixed(2)}, 0.0, 1.0));
}
`;

/** what the skin leaves on the glass: oil with ridges (whorls on the fingertips, bands on the palm)
 *  and dirt wiped off. Ridges live in skin space, so a sliding hand smears them. */
export const stampFragment = /* glsl */ `
uniform float uScale;
uniform vec3 uTips[5];
varying float vDist;
varying float vPress;
varying vec3 vBind;

float h3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

void main() {
  float contact = smoothstep(0.2, 0.0, vDist);
  if (contact <= 0.0) discard;
  float pressure = clamp(vPress / 0.35, 0.0, 1.0);
  vec3 p = vBind * 100.0;
  float near = 1e9;
  vec3 tip = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float d = length(p - uTips[i]);
    if (d < near) { near = d; tip = uTips[i]; }
  }
  float warp = n3(p * 1.3) * 0.5 + n3(p * 0.45 + 3.1) * 1.2;
  float whorl = length((p - tip) * vec3(1.0, 1.0, 1.25)) + warp * 0.08;
  float bands = dot(p, normalize(vec3(0.2, 0.9, 0.4))) + warp * 0.35;
  float phase = mix(bands, whorl, smoothstep(1.7, 1.0, near)) / (0.13 * uScale);
  float fine = clamp(1.4 - fwidth(phase) * 1.5, 0.0, 1.0); // fade ridges the tile can't hold
  float ridge = mix(0.5, 0.5 + 0.5 * sin(phase * 6.2832), fine);
  float blot = smoothstep(0.2, 0.8, n3(p * 0.8 + 11.0));
  float oil = contact * (0.3 + 0.7 * pressure) * (0.65 + 0.35 * ridge) * (0.5 + 0.5 * blot);
  float wipe = contact * (0.4 + 0.45 * pressure) * (0.6 + 0.4 * blot);
  // alpha 0: with MAX blending the tile keeps its baked dirt in alpha
  gl_FragColor = vec4(oil, wipe, pressure, 0.0);
}
`;

export function compositeFragment(layers = 9) {
  const samplers = Array.from({ length: layers }, (_, i) => `uniform sampler2D tL${i};`).join('\n');
  const gather = Array.from(
    { length: layers },
    (_, i) => `  { vec3 s = texture2D(tL${i}, (cm - uRect[${i}].xy) * uRect[${i}].zw).rgb; D += s.r; C += s.g; R += s.b; }`,
  ).join('\n');
  return /* glsl */ `
${samplers}
uniform vec4 uRect[${layers}];
uniform vec2 uView;
uniform float uScroll;
uniform float uPane;
uniform float uPeriod;
uniform float uBright;
uniform float uEdge;
uniform float uGrain;
uniform float uDensity;
uniform float uContact;
uniform float uTint;
uniform float uStain;
uniform float uDirt;
uniform float uPrint;
uniform float uDark;
uniform vec3 uLitPalm;
uniform vec3 uLitTip;
uniform sampler2D tStainA;
uniform sampler2D tStainB;
uniform sampler2D tStainC;
uniform vec4 uStainA;
uniform vec4 uStainB;
uniform vec4 uStainC;
uniform float uTime;
varying vec2 vUv;
${noiseLib}

vec4 tileAt(sampler2D t, vec2 a) {
  vec4 s = texture2D(t, a);
  return vec4(s.r, s.g, s.a * ${DIRT_RANGE.toFixed(2)}, textureLod(t, a, 3.0).g);
}
vec4 stainAt(vec2 g) {
  vec2 a = (g - uStainA.xy) * uStainA.zw;
  if (all(greaterThanEqual(a, vec2(0.0))) && all(lessThan(a, vec2(1.0)))) return tileAt(tStainA, a);
  vec2 b = (g - uStainB.xy) * uStainB.zw;
  if (all(greaterThanEqual(b, vec2(0.0))) && all(lessThan(b, vec2(1.0)))) return tileAt(tStainB, b);
  vec2 c = (g - uStainC.xy) * uStainC.zw;
  if (all(greaterThanEqual(c, vec2(0.0))) && all(lessThan(c, vec2(1.0)))) return tileAt(tStainC, c);
  return vec4(0.0);
}

vec3 toSRGB(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 cm = (vUv - 0.5) * uView;           // screen, cm from centre, y up
  vec2 g = vec2(cm.x, cm.y - uScroll);     // the glass (moves with the page)

  // the glow behind: brightest mid-room, greyer toward the edges
  float m = max(uView.x, uView.y);
  vec2 e = (vUv - 0.5) * uView / m * 2.0;
  float vig = 1.0 - uEdge * smoothstep(0.2, 1.35, length(e * vec2(0.85, 1.0)));
  vec3 glass = vec3(uBright) * vig * vec3(1.0, 0.995, 0.99);
  // dark: smoked glass, a faint cool glow mid-room falling to near black at the edges
  float glow = 1.0 - 0.55 * smoothstep(0.05, 1.3, length(e * vec2(0.85, 1.0)));
  glass = mix(glass, vec3(0.0105, 0.0108, 0.0122) * glow * (0.6 + 0.4 * uBright), uDark);

  // frosting travels with the glass; wrapped every uPeriod cm (on a seam) to keep floats precise
  vec2 gp = g;
  gp.y = mod(g.y - 0.5 * uPane, uPeriod) + 0.5 * uPane;
  glass *= 1.0 + uGrain * ((vnoise(gp * 38.0) - 0.5) * 0.05 + (vnoise(gp * 4.0) - 0.5) * 0.02 + (fbm(gp * 0.09 + 5.0, 3) - 0.5) * 0.035);

  // seams between panes: narrow dark gap, polished bright edges, a soft shade either side
  float k = (gp.y - 0.5 * uPane) / uPane;
  float sd = abs(k - floor(k + 0.5)) * uPane;
  float s1 = sd / 0.06, s2 = sd / 0.6, s3 = (sd - 0.15) / 0.045;
  glass *= 1.0 - 0.26 * exp(-s1 * s1) - 0.04 * exp(-s2 * s2);
  glass *= 1.0 + 0.05 * exp(-s3 * s3);
  glass += uDark * vec3(0.0042, 0.0043, 0.0046) * exp(-s3 * s3); // on dark glass the polished edge catches the light

  // the hand
  float D = 0.0, C = 0.0, R = 0.0;
${gather}
  if (!(abs(D) < 1e4 && abs(C) < 1e4 && abs(R) < 1e4)) { D = 0.0; C = 0.0; R = 0.0; }
  float dens = uDensity * (D + uContact * C);
  vec3 sigma = mix(vec3(1.0), vec3(0.9, 1.0, 1.04), uTint);
  vec3 T = exp(-sigma * dens);
  float thin = clamp(R / max(D, 1e-3), 0.0, 1.0);
  // thin skin (fingertips) lets red through: red-black there, warm black in the palm
  vec3 skin = mix(vec3(0.009), mix(vec3(0.0105, 0.0078, 0.0062), vec3(0.016, 0.0022, 0.0026), thin), uTint) * uBright;
  // dark: the hand is lit on its side of the glass and glows through it, red all over,
  // brightest through thin skin (fingertips)
  vec3 lit = mix(vec3(dot(uLitPalm, vec3(0.3333))), mix(uLitPalm, uLitTip, thin), uTint) * uBright;
  skin = mix(skin, lit, uDark);

  vec3 col;
  if (uStain > 0.5) {
    vec4 st = stainAt(g);
    float wipe = st.g;
    float dirt = st.b * uDirt;
    float left = dirt * (1.0 - wipe);
    // dirt shoved to the rims of a wipe
    float pushed = clamp((st.a - wipe) * 2.6, 0.0, 1.0) * (0.3 + dirt) * min(uDirt, 1.5);
    vec3 through = glass * (1.0 - clamp(left, 0.0, 1.6) * 0.34 * vec3(0.86, 1.0, 1.2));
    through *= 1.0 - 0.32 * clamp(pushed, 0.0, 1.0);
    // oil fills the frosting: clearer, so a touch darker
    through *= 1.0 - 0.2 * clamp(st.r * uPrint, 0.0, 1.5);
    col = through * T + skin * (1.0 - T);
  } else {
    col = glass * T + skin * (1.0 - T);
  }
  vec3 outc = toSRGB(col);
  outc += (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0; // dither the soft gradients
  gl_FragColor = vec4(outc, 1.0);
}
`;
}
