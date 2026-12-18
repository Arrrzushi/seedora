const COMMON = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uView;      // canvas size in device pixels
uniform vec2 uOrigin;    // device pixel of world 0,0
uniform float uScale;    // device pixels per world unit
uniform float uTime;
`

/** Strata, from the surface to bedrock. Linear steps between them are broken up by noise. */
export const STRATA = [
  [0x2c, 0x21, 0x1c], // humus
  [0x41, 0x2c, 0x20], // topsoil
  [0x56, 0x37, 0x25], // rust
  [0x5c, 0x46, 0x2d], // ochre
  [0x4c, 0x48, 0x38], // olive clay
  [0x3c, 0x45, 0x43], // grey clay
  [0x32, 0x3b, 0x3d], // deep clay
] as const
export const BEDROCK = [0x27, 0x2d, 0x31] as const

export const SOIL_VERTEX = /* glsl */ `${COMMON}
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

export const SOIL_FRAGMENT = /* glsl */ `${COMMON}
uniform sampler2D uNoise;
uniform float uEdges[9];
uniform vec3 uTones[9];
uniform int uBands;
uniform float uDpr;
out vec4 color;

vec4 grain(vec2 p) { return texture(uNoise, p); }
float surface(float x) {
  return sin(x * 0.0071 + 1.3) * 5.0 + sin(x * 0.0193 + 0.4) * 2.4 + sin(x * 0.053) * 1.1;
}

vec3 sky(vec2 w, float top) {
  float h = clamp(-w.y / 620.0, 0.0, 1.0);
  vec3 c = mix(vec3(0.868, 0.906, 0.886), vec3(0.742, 0.838, 0.880), pow(h, 0.62));
  // Two far lines of hills, only a breath darker than the air.
  float far = 62.0 + 26.0 * sin(w.x * 0.0031 + 0.8) + 12.0 * sin(w.x * 0.0087) + 5.0 * grain(vec2(w.x * 0.0021, 0.2)).r;
  float mid = 26.0 + 16.0 * sin(w.x * 0.0044 + 2.6) + 7.0 * sin(w.x * 0.013 + 1.0) + 7.0 * grain(vec2(w.x * 0.006, 0.7)).r;
  float soft = 1.6 / uScale;
  c = mix(c, vec3(0.730, 0.812, 0.822), smoothstep(-soft, soft, w.y + far));
  c = mix(c, vec3(0.640, 0.730, 0.712), smoothstep(-soft, soft, w.y + mid));
  return c;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y);
  vec2 w = (px - uOrigin) / uScale;
  float ground = surface(w.x);
  float edgeSoft = 0.7 / uScale;
  if (w.y < ground - edgeSoft) { color = vec4(sky(w, ground), 1.0); return; }

  // Noise is read in world space, so the soil holds still while the camera moves.
  // Each reading is turned a different way, which hides that it is one small tile.
  const mat2 TURN = mat2(0.80, 0.60, -0.60, 0.80);
  vec2 q = TURN * w;
  vec2 k = TURN * q;
  vec4 broad = grain(w * 0.00063 + 0.11);
  vec4 mid = grain(q * 0.0026 + 0.31);
  vec4 fine = grain(k * 0.0094);
  vec4 crumb = grain(q * 0.021);
  vec4 bed = grain(vec2(w.x * 0.0009 + mid.r * 0.04, w.y * 0.0075) + 0.17);

  float bend = (broad.r - 0.5) * 120.0 + (mid.g - 0.5) * 34.0 + (fine.r - 0.5) * 16.0;
  vec3 c = uTones[0];
  float seam = 0.0;
  for (int i = 1; i < uBands; i++) {
    float d = w.y - uEdges[i] + bend;
    c = mix(c, uTones[i], smoothstep(-9.0, 12.0, d));
    seam = max(seam, exp(-d * d / 120.0));
  }

  // Beds, clods, crumbs and grit.
  float rock = smoothstep(-10.0, 90.0, w.y - uEdges[uBands - 1] + bend);
  float close = clamp(uScale / uDpr * 1.4 - 0.35, 0.0, 1.0) * (1.0 - 0.4 * rock);
  // From far away the small tile would show, so its detail fades and one wide reading takes over.
  float far = 1.0 - smoothstep(0.25, 0.75, uScale / uDpr);
  c *= 1.0 + (bed.r - 0.5) * mix(0.36, 0.16, far);
  c *= 1.0 + (mid.r - 0.5) * mix(0.50, 0.14, far);
  c *= 1.0 + (fine.g - 0.5) * mix(0.50, 0.30, far) * (1.0 - 0.5 * rock);
  c *= 1.0 + (grain(TURN * px / uDpr * 0.0016).r - 0.5) * 0.42 * far;
  c *= 1.0 + (grain(TURN * px / uDpr * 0.0110).g - 0.5) * 0.30 * far;
  c *= 1.0 + (crumb.r - 0.5) * 0.42 * close;
  c *= 1.0 + (crumb.b - 0.5) * 0.20 * close;
  float speck = grain(w * 0.0083 + 0.4).a + (crumb.g - 0.5) * 0.25;
  c = mix(c, c * 1.55 + 0.035, smoothstep(0.80, 0.88, speck) * 0.75 * close);
  c = mix(c, c * 0.50, smoothstep(0.22, 0.13, speck) * 0.7 * close);
  c *= 1.0 - seam * 0.14;

  // Daylight only reaches a hand's width down.
  float down = w.y - ground;
  c *= 1.0 + 0.38 * exp(-down / 26.0);
  c = mix(c, c * 0.62, exp(-down / 4.0) * 0.8);
  vec3 above = sky(w, ground);
  color = vec4(mix(above, c, smoothstep(-edgeSoft, edgeSoft, down)), 1.0);
}`

export const STRIP_VERTEX = /* glsl */ `${COMMON}
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aNormal;   // points out, to this vertex's side
layout(location = 2) in vec4 aShape;    // half width, grown, along, side
layout(location = 3) in vec2 aWho;      // strand, kind
uniform highp sampler2D uState;
uniform float uGrow;
uniform float uShadow;
uniform float uDpr;
uniform float uVital;
uniform float uSway;
out float vSide;
out float vHalf;
out float vAlong;
out float vGrown;
out vec2 vOut;
out vec2 vWorld;
flat out vec4 vState;   // fragile, funded, carry amount, highlight amount
flat out vec4 vRoute;   // carry until, highlight until, seed, how far back
flat out int vKind;

void main() {
  int strand = int(aWho.x + 0.5);
  int kind = int(aWho.y + 0.5);
  vKind = kind;
  vec4 state = vec4(0.0);
  vec4 route = vec4(0.0);
  if (kind <= 1) {
    ivec2 at = ivec2((strand % 512) * 2, strand / 512);
    state = texelFetch(uState, at, 0);
    route = texelFetch(uState, at + ivec2(1, 0), 0);
  }
  vState = state;
  vRoute = route;

  float r = aShape.x;
  vec2 pos = aPos;
  if (kind <= 1) {
    // The growing tip tapers to a point as it moves.
    float room = uGrow - aShape.y;
    r *= smoothstep(0.0, 34.0 + r * 5.0, room);
    // Fragile roots pinch in at uneven places.
    float a = aShape.z;
    float neck = pow(0.5 + 0.5 * sin(a * 0.16 + route.z * 40.0 + sin(a * 0.043 + route.z * 9.0) * 2.4), 5.0);
    r *= 1.0 - state.x * 0.62 * neck;
    r *= 1.0 + state.w * 0.22;
  } else if (kind == 2 || kind == 3 || kind == 6) {
    if (kind == 6) r *= uVital;
    float up = max(0.0, -aPos.y) * 0.01;
    pos.x += sin(uTime * 1.1 + aPos.y * 0.006) * up * up * 1.5 * uSway;
  } else if (kind == 4) {
    pos.x += sin(uTime * 1.5 + aPos.x * 0.03) * max(0.0, -aPos.y) * 0.05 * uSway;
  }

  float halfPx = r * uScale;
  vec2 screen = uOrigin + pos * uScale;
  float pad = 1.0;
  if (uShadow > 0.5) {
    float blur = (3.0 + min(r, 14.0) * 0.55) * uScale;
    halfPx = r > 0.02 ? halfPx + blur : 0.0;
    if (kind <= 1) halfPx *= 1.0 - route.w * (1.0 - state.w);
    vec2 shift = vec2(1.5, 3.2 + r * 0.25) * uScale;
    // A root's shadow only falls to its side. Past its end it would darken the branches that carry on from there.
    screen += kind <= 1 ? aNormal * dot(shift, aNormal) : shift;
    pad = 0.0;
  }
  float drawn = halfPx > 0.01 ? max(halfPx, 0.45 * uDpr) + pad : 0.0;
  vHalf = halfPx;
  vSide = aShape.w * drawn;
  vAlong = aShape.z;
  vGrown = aShape.y;
  vOut = aNormal;
  vWorld = aPos;
  screen += aNormal * drawn;
  gl_Position = vec4(screen.x / uView.x * 2.0 - 1.0, 1.0 - screen.y / uView.y * 2.0, 0.0, 1.0);
}`

export const STRIP_FRAGMENT = /* glsl */ `${COMMON}
uniform sampler2D uNoise;
uniform float uShadow;
uniform float uDpr;
uniform float uDim;      // how far everything off the chosen route steps back
uniform float uFront;    // funding has climbed up to this distance from the plant
uniform float uVital;
in float vSide;
in float vHalf;
in float vAlong;
in float vGrown;
in vec2 vOut;
in vec2 vWorld;
flat in vec4 vState;
flat in vec4 vRoute;
flat in int vKind;
out vec4 color;

const vec3 LIGHT = normalize(vec3(-0.46, -0.62, 0.64));
const vec3 SPROUT = vec3(0.576, 0.878, 0.247);

void main() {
  float edge = max(vHalf, 0.45 * uDpr);
  float v = clamp(vSide / edge, -1.0, 1.0);
  float cover = clamp(edge + 0.5 - abs(vSide), 0.0, 1.0) * min(1.0, vHalf / (0.45 * uDpr));
  if (uShadow > 0.5) {
    float soft = 1.0 - abs(v);
    color = vec4(0.045, 0.03, 0.025, 1.0) * (soft * soft * (3.0 - 2.0 * soft) * 0.5 * min(1.0, vHalf / (4.0 * uDpr)));
    return;
  }

  // The two edges carry opposite normals, so in between this is already the normal scaled by v.
  vec3 n = vec3(vOut, sqrt(max(0.0, 1.0 - min(1.0, dot(vOut, vOut)))));
  float lit = dot(n, LIGHT);
  float detail = smoothstep(1.2, 5.0, vHalf / uDpr);
  float alpha = cover;
  vec3 c;

  if (vKind <= 1) {
    float seed = vRoute.z;
    float fibre = texture(uNoise, vec2(vAlong * 0.0042 + seed, v * 0.11 + seed * 3.0)).r;
    float ring = texture(uNoise, vec2(vAlong * 0.023 + seed * 5.0, v * 0.035 + seed)).g;
    float wrap = sqrt(max(0.0, 1.0 - v * v));
    float tone = 0.5 + (fibre - 0.5) * 0.75 * detail + (ring - 0.5) * 0.65 * detail;

    vec3 live = mix(vec3(0.800, 0.700, 0.600), vec3(0.965, 0.915, 0.840), tone);
    live = mix(live, live * vec3(0.96, 0.93, 1.02), seed * 0.5);
    vec3 dry = mix(vec3(0.600, 0.300, 0.160), vec3(0.880, 0.560, 0.330), tone);
    float fragile = smoothstep(0.0, 1.0, vState.x);
    vec3 base = mix(live, dry, fragile);
    float green = vState.y * smoothstep(uFront - 10.0, uFront + 60.0, vGrown);
    vec3 fed = mix(SPROUT * vec3(0.80, 0.84, 0.9), SPROUT * vec3(1.12, 1.04, 1.3), tone);
    base = mix(base, fed, green);

    float shade = mix(0.92, 0.42 + 0.74 * max(0.0, lit) + 0.12 * wrap, smoothstep(0.6, 2.4, vHalf / uDpr));
    c = base * shade;
    // Cracks run across a dry root, darkest in the middle of the crack.
    float crack = texture(uNoise, vec2(vAlong * 0.034 + seed * 7.0, v * 0.05 + seed * 2.0)).a;
    c = mix(c, vec3(0.16, 0.085, 0.06), smoothstep(0.30, 0.16, crack) * fragile * detail * 0.85 * (1.0 - green * 0.6));
    // A little wet light along the shoulder.
    c += vec3(0.16, 0.15, 0.14) * pow(max(0.0, lit), 14.0) * detail * (1.0 - fragile * 0.7);

    // Money climbing to the plant runs up the core of every root on the way.
    float onWay = vState.z * step(vGrown, vRoute.x + 1.0) * smoothstep(uFront - 10.0, uFront + 60.0, vGrown);
    float core = 1.0 - smoothstep(0.26, 0.50, abs(v) * mix(0.55, 1.0, detail));
    c = mix(c, SPROUT * (0.80 + 0.18 * wrap), onWay * core);

    float chosen = vState.w * step(vGrown, vRoute.y + 1.0);
    c = mix(c, c * 1.1 + vec3(0.10, 0.095, 0.085), chosen);
    // Roots further back in a crowded tree take on the colour of the soil in front of them.
    float behind = vRoute.w * (1.0 - chosen) * (1.0 - max(green, onWay * 0.8));
    c = mix(c, c * 0.36 + vec3(0.085, 0.066, 0.052), behind * 0.74);
    alpha *= 1.0 - behind * 0.22;
    float aside = uDim * (1.0 - chosen);
    c = mix(c, vec3(0.20, 0.17, 0.15), aside * 0.62);
    alpha *= 1.0 - aside * 0.42;
    if (vKind == 1) alpha *= 0.62;
  } else if (vKind == 2) {
    vec3 stem = mix(vec3(0.43, 0.46, 0.30), vec3(0.36, 0.52, 0.20), uVital);
    c = stem * (0.62 + 0.55 * max(0.0, lit));
    c = mix(c, vec3(0.80, 0.70, 0.58) * (0.5 + 0.6 * max(0.0, lit)), smoothstep(-10.0, 5.0, vWorld.y));
  } else if (vKind == 3 || vKind == 6) {
    float rib = 1.0 - smoothstep(0.0, 1.6 * uDpr, abs(vSide));
    float vein = abs(fract(vAlong * 0.085 - abs(v) * 0.9) - 0.5) * 2.0;
    vein = smoothstep(0.86, 0.98, vein) * (1.0 - abs(v) * 0.6);
    float lightHalf = vOut.y < 0.0 ? 1.0 : 0.0;
    vec3 dull = mix(vec3(0.30, 0.37, 0.24), vec3(0.41, 0.48, 0.31), lightHalf);
    vec3 fresh = mix(vec3(0.27, 0.50, 0.15), vec3(0.42, 0.66, 0.22), lightHalf);
    vec3 young = mix(vec3(0.46, 0.70, 0.20), SPROUT, lightHalf);
    c = vKind == 6 ? young : mix(dull, fresh, uVital);
    c *= 0.94 + 0.12 * texture(uNoise, vWorld * 0.011).r;
    c = mix(c, c * 1.28 + 0.03, max(rib, vein * 0.55));
  } else if (vKind == 4) {
    c = mix(vec3(0.33, 0.39, 0.26), vec3(0.50, 0.55, 0.38), clamp(-vWorld.y / 16.0, 0.0, 1.0));
  } else {
    float rough = texture(uNoise, vWorld * 0.019).g;
    float speck = texture(uNoise, vWorld * 0.041).b;
    c = mix(vec3(0.36, 0.34, 0.31), vec3(0.47, 0.46, 0.44), rough) * (0.9 + 0.2 * speck);
    c *= 0.34 + 0.72 * max(0.0, lit);
    alpha *= 0.9;
  }
  color = vec4(c * alpha, alpha);
}`
