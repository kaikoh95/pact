// The WebGL2 drawing: avatars, streams of light, glass shapes and pictures.
// Everything is a function of the time passed in, so any moment can be drawn on its own.
import type { Curve, Point } from "./path.ts"
import type { Rect, View } from "./story.ts"

export type Avatar = "fire" | "water" | "grass"
export type Tint = Avatar | "gold" | "clear"
// x, y, radius, alpha, kind, age, angle
export type Mote = [number, number, number, number, number, number?, number?]
export interface ShapeOptions {
  a0?: number
  a1?: number
  a2?: number
  tint?: number[]
  touch?: number[]
  cut?: number[]
}
export interface PictureOptions {
  alpha?: number
  lean?: number
  dim?: number
  corner?: number
  wash?: number[]
  cut?: number[]
}
export interface LabelOptions extends PictureOptions {
  tick?: boolean
  bare?: number[]
  s?: number
}
export interface AvatarOptions {
  alpha?: number
  pose?: string
  sx?: number
  sy?: number
  lean?: number
  along?: number
  pull?: number
  blink?: number
  wow?: number
  sway?: number
  heat?: number
  seed?: number
  ball?: number
  clip?: number[]
  cut?: number[]
}
export interface RibbonOptions {
  alpha?: number
  even?: number
  tip?: number
  drop?: boolean
  cut?: number[]
}
export type Light = Awaited<ReturnType<typeof light>>

interface Program {
  p: WebGLProgram
  at: Record<string, WebGLUniformLocation | null>
  spots: Record<string, number>
}
type ProgramName = "avatar" | "shape" | "picture" | "ribbon" | "mote"
type Uniforms = Record<string, number | number[] | null | undefined>
interface Strip {
  key: string
  data: Float32Array<ArrayBuffer>
  edge: Rect
  count: number
}
interface Label {
  texture: WebGLTexture
  wide: number
}

const HEAD = `#version 300 es
precision highp float;
uniform vec4 cam;    // the world point in the middle, pixels per unit, screen pixels per pixel
uniform vec2 size;   // the canvas in pixels
uniform vec3 cut;    // keeps only what is right (1) or left (-1) of an x. 0 keeps everything. The last number fades in, or out if negative, over that far
                     // Each pixel belongs to one side or the other, so two halves of one stream meet without a seam
uniform float night; // 1 on the dark theme
float kept(vec2 at) {
  if (cut.y == 0.) return 1.;
  float d = (at.x - cut.x) * cut.y, crisp = step(0., d);
  return cut.z > 0. ? smoothstep(0., cut.z, d) : cut.z < 0. ? crisp * smoothstep(-cut.z, 0., d) : crisp;
}
`
const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
}
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
vec4 over(vec4 top, vec4 under) { return top + under * (1. - top.a); }
vec4 paint(vec3 c, float a) { a = clamp(a, 0., 1.); return vec4(clamp(c, 0., 1.) * a, a); }
vec3 rainbow(float x) { return .5 + .5 * cos(6.2832 * (x + vec3(0., .33, .67))); }
const vec3 RED = vec3(1., .26, .19), CORAL = vec3(1., .38, .22), AMBER = vec3(1., .60, .20), PALE = vec3(1., .95, .82);
`
const PLACE = `vec4 place(vec2 at) { vec2 p = (at - cam.xy) * cam.z / size * 2.; return vec4(p.x, -p.y, 0., 1.); }`

const QUAD_V = `${HEAD}${PLACE}
uniform vec4 box; in vec2 corner; out vec2 at;
void main() { at = box.xy + corner * box.zw; gl_Position = place(at); }`

const AVATAR_F = `${HEAD}${NOISE}
uniform sampler2D art; uniform mat3 into; uniform float t, kind, blink, wow, sway, heat, alpha, seed, ball; uniform vec2 held;
uniform vec4 eyes; uniform vec4 clip; uniform vec3 hue;
in vec2 at; out vec4 ink;
float bell(vec2 d, float r) { return exp(-dot(d, d) / (r * r)); }
mat2 turn(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }

vec2 fireBend(vec2 p) {
  vec2 foot = vec2(508., 938.), q = turn(.022 * sin(t * 1.9 + seed) + .010 * sin(t * 4.1 + seed * 2.)) * (p - foot);
  float breath = .018 * sin(t * 3.4 + seed);
  p = q / vec2(1. - .6 * breath, 1. + breath) + foot;
  float high = smoothstep(520., 110., p.y), tip = high * high;
  p.x -= sway * tip * (40. * sin(t * 3.1 + seed) + 17. * sin(t * 6.7 + 1.3 + seed));
  p.x -= sway * high * (12. * sin(p.y * .022 + t * 8.) + 5. * sin(p.y * .051 + t * 13.));
  p.y -= sway * tip * (17. * sin(t * 5.3 + 2.) + 6. * sin(t * 9.7));
  p -= sway * bell(p - vec2(338., 320.), 95.) * vec2(14. * sin(t * 4.7 + .6), 12. * sin(t * 6.9 + .2));
  p -= sway * bell(p - vec2(708., 315.), 100.) * vec2(15. * sin(t * 4.2 + 2.1), 13. * sin(t * 6.1 + .7));
  return p;
}
vec2 waterBend(vec2 p) {
  vec2 foot = vec2(503., 884.), q = p - foot;
  float breath = .026 * sin(t * 2.7 + seed);
  p = q / vec2(1. - .7 * breath, 1. + breath) + foot;
  float high = smoothstep(820., 320., p.y);
  p.x -= sway * high * (22. * sin(t * 2.3 + seed) + 9. * sin(t * 4.9 + p.y * .012));
  p.y -= sway * smoothstep(884., 520., p.y) * (12. * sin(p.x * .011 - t * 4.2 + seed) + 6. * sin(p.x * .023 - t * 6.5));
  p -= sway * bell(p - vec2(905., 345.), 120.) * vec2(16. * sin(t * 3.6 + seed), 16. * sin(t * 4.4 + 1.));
  return p;
}
vec2 grassBend(vec2 p) {
  vec2 foot = vec2(503., 942.), q = p - foot;
  float breath = .016 * sin(t * 2.9 + seed);
  p = q / vec2(1. - .7 * breath, 1. + breath) + foot;
  float high = smoothstep(942., 90., p.y);
  p.x -= sway * high * high * (36. * sin(t * 1.9 + seed) + 10. * sin(t * 4.3 + seed));
  p -= sway * bell(p - vec2(425., 140.), 110.) * vec2(9. * sin(t * 5.1), 15. * sin(t * 4.3 + seed));
  p -= sway * bell(p - vec2(610., 180.), 90.) * vec2(8. * sin(t * 5.7 + 1.), 14. * sin(t * 4.8 + 2. + seed));
  return p;
}
vec2 eye(vec2 p, vec2 c, float open) {
  vec2 d = p - c; float big = 1. + .5 * wow, near = 1. - smoothstep(31. * big, 45. * big, length(d)), curve = (1. - open) * d.x * d.x * .009;
  return c + mix(d, vec2(d.x, clamp((d.y + curve) / open, -33. * big, 33. * big)) / big, near);
}
// Skin where an eye or the smile was: the colours just above and below it, blended.
vec4 healed(vec4 skin, vec2 q, vec2 c, vec2 r, float k) {
  vec4 bare = mix(texture(art, vec2(q.x, c.y - r.y) / 1024.), texture(art, vec2(q.x, c.y + r.y) / 1024.), smoothstep(-r.y, r.y, q.y - c.y));
  return mix(skin, bare, k * (1. - smoothstep(.72, 1., length((q - c) / r))));
}
void main() {
  vec2 raw = (into * vec3(at, 1.)).xy, p = kind < .5 ? fireBend(raw) : kind < 1.5 ? waterBend(raw) : grassBend(raw), b = p;
  float open = mix(1., .09, blink);
  p = eye(eye(p, eyes.xy, open), eyes.zw, open);
  vec2 lid = abs(b.x - eyes.x) < abs(b.x - eyes.z) ? b - eyes.xy : b - eyes.zw, inside = step(vec2(2.), p) * step(p, vec2(1022.));
  vec4 skin = texture(art, clamp(p, 0., 1024.) / 1024.) * inside.x * inside.y;
  if (blink > .5) { float shut = smoothstep(.5, .85, blink); skin = healed(healed(skin, b, eyes.xy, vec2(46.), shut), b, eyes.zw, vec2(46.), shut); }
  if (wow > .01) {
    vec2 m = (eyes.xy + eyes.zw) * .5 + vec2(0., 42.), d = b - m - vec2(0., 12.); skin = healed(skin, b, m, vec2(58., 34.), smoothstep(0., .4, wow));
    float o = length(d / (vec2(24., 33.) * (.35 + .65 * wow))) - 1.;
    skin = over(paint(mix(vec3(.40, .07, .05), vec3(.96, .40, .36), smoothstep(-2., 34., d.y)), (1. - smoothstep(-.07, .07, o)) * smoothstep(0., .25, wow) * skin.a), skin);
  }
  // A slow light moves inside the body.
  float inner = sin(b.x * .013 + 1.7 * sin(b.y * .010 + t * 2.1)) * sin(b.y * .015 + t * 3.6 + 1.4 * sin(b.x * .011 - t)), lit = .16 * smoothstep(.2, 1., inner);
  vec3 warm = kind < .5 ? vec3(.85, .60, .16) : kind < 1.5 ? vec3(.75, .45, .1) : vec3(.6, .35, .7);
  skin.rgb = skin.a - (skin.a - skin.rgb) * (1. - lit * warm);
  if (blink > .3) {
    vec2 q = lid - vec2(0., -13.); float arc = max(abs(length(q) - 24.) - 4.6, -(q.y - 6.)); if (q.y < 6.) arc = min(length(q - vec2(23.2, 6.)), length(q + vec2(23.2, -6.))) - 4.6;
    skin = over(paint(vec3(.30, .07, .05) * (kind < .5 ? 1. : .9), smoothstep(.3, .9, blink) * (1. - smoothstep(-2., 2., arc)) * skin.a), skin);
  }
  skin.rgb = mix(skin.rgb, hue * skin.a, heat);
  vec4 c = skin;
  if (ball > .01) {
    vec2 d = b - held - vec2(0., 5. * sin(t * 3.)); float r = 46. + 3. * sin(t * 5.), l = length(d) / r, swirl = .5 + .5 * sin(2. * atan(d.y, d.x) + 5. * (1. - l) - t * 5.);
    vec3 glow = kind < .5 ? mix(AMBER, PALE, .55) : kind < 1.5 ? vec3(.72, .94, 1.) : vec3(.91, 1., .66), core = kind < .5 ? vec3(1., .80, .48) : kind < 1.5 ? vec3(.52, .84, 1.) : vec3(.80, .97, .46);
    c = over(paint(glow, ball * .55 * exp(-max(length(d) - r, 0.) / 34.) * smoothstep(220., 60., length(d))), c);
    c = over(paint(mix(mix(core, mix(vec3(1.), glow, .25), swirl), vec3(1., .99, .95), smoothstep(.9, .1, l)), ball * (1. - smoothstep(r - 1.6, r + 1.6, length(d)))), c);
  }
  if (clip.w > .5) c *= 1. - smoothstep(clip.z - 1., clip.z + .4, distance(at, clip.xy));
  ink = c * alpha * kept(at);
}`

// A stream of light, drawn as a strip along its path. u runs along it and v across it, in world units.
const RIBBON_V = `${HEAD}${PLACE}
in vec2 spot; in vec3 run; out vec2 at; out vec3 along;
void main() { at = spot; along = run; gl_Position = place(spot); }`
const RIBBON_F = `${HEAD}${NOISE}
uniform float t, kind, alpha, reach, wide; uniform vec2 ends; uniform vec3 tint; in vec2 at; in vec3 along; out vec4 ink;
float capsule(vec2 q, float w) { float o = max(q.x - ends.y, ends.x - q.x); return o > 0. ? length(vec2(o, q.y)) - w : abs(q.y) - w; }
void main() {
  float u = along.x, v = along.y, w = max(along.z, .01), px = 1.2 / (cam.z * cam.w), off = max(capsule(vec2(u, v), w), 0.);
  float glow = exp(-2.6 * off / (w + 14.)) * smoothstep(reach, reach * .4, off) * smoothstep(ends.x - w, ends.x + 50., u), f0 = clamp(10. / wide, .34, 1.4), U = u * f0, V = v * f0;
  float fade = smoothstep(ends.x - w, ends.x + 60., u); vec4 c;
  if (kind < .5) {                                   // fire: a silk core with licks of flame around it
    float n = fbm(vec2(U * .016 - t * 5.5, V * .035 + 3.)), f = noise(vec2(U * .045 - t * 9., V * .09 + 9.));
    float sway = w * (.55 * sin(U * .026 - t * 9.) + .30 * sin(U * .047 - t * 14. + 1.));
    float d = capsule(vec2(u, v + sway * .55 * smoothstep(ends.y + w, ends.y - 4. * w, u)), w), calm = 1. - .80 * smoothstep(ends.y - 3.2 * w, ends.y - .3 * w, u), e = d + w * (.80 * (n - .46) + .34 * (f - .5)) * calm, q = clamp(-e / w, 0., 1.), blur = w * .16 + px;
    c = paint(vec3(1., .50, .34), .36 * glow);
    for (float i = -1.; i <= 1.; i += 2.) {            // two loose strands
      float mid = i * w * (1.15 + .45 * sin(U * .021 + i * 1.7 - t * 6.)) + sway * -.6, s = abs(v - mid), th = w * (.17 + .10 * noise(vec2(U * .03 - t * 7., i * 5.)));
      float on = smoothstep(ends.x, ends.x + 50., u) * smoothstep(ends.y + 2., ends.y - 46., u) * smoothstep(.30, .62, noise(vec2(U * .018 - t * 4., i * 9.)));
      c = over(paint(mix(CORAL, AMBER, .5 + .5 * sin(U * .05 - t * 8. + i)), on * .80 * (1. - smoothstep(th * .3, th + px * 1.5, s))), c);
    }
    vec3 col = mix(RED, CORAL, smoothstep(.0, .30, q)); col = mix(col, AMBER, smoothstep(.22, .66, q + .34 * (n - .5)));
    col = mix(col, PALE, smoothstep(.50, 1., q + .30 * (f - .5)) * .96);
    float silk = smoothstep(.52, .80, noise(vec2(U * .011 - t * 4.2, (v + sway) / w * 2.2 + 4.)));
    col = mix(col, vec3(1., .88, .70), silk * .50 * smoothstep(.05, .45, q));
    c = over(paint(col, (1. - smoothstep(-blur, blur, e)) * mix(.80, 1., fade)), c);
  } else if (kind < 1.5) {                           // water
    float roll = .42 * sin(U * .040 - t * 15.) + .26 * sin(U * .019 - t * 9. + 1.4), d = capsule(vec2(u, v + w * roll), w * (1. + .18 * sin(U * .031 - t * 12.))), q = clamp(-d / w, 0., 1.), k = (v + w * roll) / w;
    vec3 col = mix(vec3(.45, .86, 1.), vec3(.05, .42, .98), smoothstep(-.9, .8, k + .3 * (fbm(vec2(U * .02 - t * 5., V * .05)) - .5)));
    float glint = pow(1. - abs(sin(U * .035 - t * 9. + 3. * noise(vec2(U * .02 - t * 3., V * .06)))), 7.);
    col = mix(col, vec3(.90, .98, 1.), glint * .55 * smoothstep(.0, .35, q));
    col = mix(col, vec3(.96, 1., 1.), smoothstep(-.55, -.95, k + .30 * (noise(vec2(U * .07 - t * 13., 2.)) - .5)) * .85);
    c = over(paint(col, 1. - smoothstep(-px - .5, px + .5, d)), paint(vec3(.18, .62, 1.), .30 * glow));
  } else if (kind < 2.5) {                           // grass: vines, with leaves that open once the head has passed
    c = paint(vec3(.52, .82, .20), .26 * glow);
    float grown = smoothstep(ends.y + w, ends.y - 26., u) * smoothstep(ends.x - w, ends.x + 40., u), pitch = 46. / f0;
    for (float k = -1.; k <= 1.; k++) {
      float cell = floor(u / pitch) + k, side = mod(cell, 2.) < 1. ? 1. : -1., root = (cell + .5) * pitch;
      float open = smoothstep(ends.y + 4., ends.y - 70. / f0, root) * smoothstep(ends.x - 4., ends.x + 50., root); if (open < .02) continue;
      float a = side * (.75 + .16 * sin(t * 5. + cell * 1.7)); vec2 r = vec2(u - root, v - side * w * .55); r = mat2(cos(a), -sin(a), sin(a), cos(a)) * r;
      float len = (17. + 7. * hash(vec2(cell, 3.))) / f0 * open, x = clamp(r.x / len, 0., 1.), leaf = max(abs(r.y) - len * .36 * sin(3.1416 * pow(x, .8)), max(-r.x, r.x - len));
      vec3 lc = mix(vec3(.36, .72, .16), vec3(.74, .93, .36), x * .8 + .2 * smoothstep(-6., 6., r.y)); lc = mix(lc, vec3(.90, 1., .68), .5 * (1. - smoothstep(.2, 1.1, abs(r.y))));
      c = over(paint(lc, (1. - smoothstep(-px, px, leaf)) * step(.5, len)), c);
    }
    for (int pass = 0; pass < 2; pass++) for (int i = 0; i < 3; i++) {
      float ph = U * .034 + float(i) * 2.0944 - t * 1.6, z = cos(ph); if ((z > 0.) != (pass == 1)) continue;
      float mid = w * .72 * sin(ph) * min(grown * 1.2, 1.), half_ = max(w * (.30 + .07 * z), 1.4) * smoothstep(0., .3, grown), s = abs(v - mid) - half_, round_ = clamp((v - mid) / half_, -1., 1.);
      vec3 col = mix(vec3(.24, .60, .13), vec3(.58, .87, .25), .5 + .5 * z); col = mix(col, vec3(.88, 1., .60), .75 * smoothstep(.75, .1, abs(round_ + .35)));
      c = over(paint(col, (1. - smoothstep(-px, px, s)) * step(.02, grown)), c);
    }
  } else if (kind < 3.5) {                           // gold: only ever the person
    float d = capsule(vec2(u, v), w), q = clamp(-d / w, 0., 1.), f = noise(vec2(U * .03 - t * 7., V * .08));
    vec3 col = mix(vec3(.96, .64, .07), vec3(1., .82, .30), smoothstep(.05, .5, q)); col = mix(col, vec3(1., .97, .80), smoothstep(.45, .95, q + .3 * (f - .5)));
    c = over(paint(col, 1. - smoothstep(-px - .4, px + .4, d)), paint(vec3(1., .78, .25), .46 * glow));
  } else if (kind > 4.5) {                           // a thin, quiet line in an avatar's own colour, with a slow light moving along it
    float thin = max(w, 1.1 / cam.z), d = max(abs(v) - thin, max(ends.x - u, u - ends.y)), run = .5 + .5 * sin(u * .03 - t * 4.);
    c = over(paint(mix(tint, vec3(1.), (.30 + .45 * run) * (1. - .7 * abs(v) / thin)), .95 * (1. - smoothstep(-px, px, d))), paint(tint, .40 * exp(-max(d, 0.) / 5.)));
  } else {                                           // clear: checked by someone else
    float d = capsule(vec2(u, v + w * .22 * sin(U * .02 - t * 6.)), w), q = clamp(-d / w, 0., 1.), k = v / w; vec3 tint = rainbow(k * .32 + U * .0022 - t * .35);
    vec3 col = mix(mix(vec3(.74, .78, .93), vec3(.80, .84, .95), night), vec3(1.), smoothstep(.0, .42, q)); col = mix(col, mix(vec3(1.), tint, .38), smoothstep(.75, .15, q) * .9);
    col = mix(col, vec3(1.), smoothstep(.55, .95, noise(vec2(U * .016 - t * 5., k * 2.4))));
    c = over(paint(col, (1. - smoothstep(-px - .4, px + .4, d)) * .96), paint(vec3(.60, .66, .92), .34 * glow));
  }
  ink = c * alpha * kept(at);
}`

const SHAPE_F = `${HEAD}${NOISE}
uniform float t, mode, a0, a1, a2; uniform vec4 geo; uniform vec3 tint; uniform vec2 touch; in vec2 at; out vec4 ink;
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float oval(vec2 p, vec2 r) { float a = length(p / r), b = length(p / (r * r)); return a * (a - 1.) / max(b, 1e-5); }
void main() {
  vec2 d = at - geo.xy; float px = 1.2 / (cam.z * cam.w), l = length(d); vec4 c = vec4(0.);
  if (mode < .5) {                                   // back of a round window. a0 = lit when empty, a1 = strength
    float r = geo.z, e = l - r, down = smoothstep(-1., 1., d.y / r);
    c = paint(mix(vec3(.60, .32, .26), tint * .5, .35), .20 * exp(-pow(max(length(d - vec2(0., r * .16)) - r * .94, 0.) / (r * .26), 1.4)));
    c = over(paint(mix(tint, vec3(1.), .45), (.24 + .26 * a0) * exp(-max(e, 0.) / (r * .20 + 2.))), c);
    vec3 glass = mix(vec3(1., .965, .95), mix(vec3(1.), tint, .13), down);
    glass = mix(glass, mix(vec3(1., .98, .95), tint, .26), a0 * smoothstep(.25, 1., down) * (.8 + .2 * sin(t * 2.4))) + .035 * (fbm(d / r * 1.6 + vec2(t * .22, -t * .3)) - .5);
    c = over(paint(glass, 1. - smoothstep(-px, px, e)), c) * a1;
  } else if (mode < 1.5) {                           // front of a round window: rim and reflections
    float r = geo.z, e = l - r, ang = atan(d.y, d.x), rim = max(r * .040, 1.);
    c = paint(mix(tint, vec3(1.), .46), .62 * (1. - smoothstep(0., rim * 1.6 + px, abs(e - rim * .3))));
    c = over(paint(vec3(1.), .30 * (1. - smoothstep(0., r * .30, -e)) * step(e, 0.)), c);
    c = over(paint(vec3(1.), (1. - smoothstep(rim * .5 - px, rim * .5 + px, abs(e + rim * .4))) * (.82 + .18 * sin(ang * 3. - t * 1.7))), c);
    c = over(paint(vec3(1.), .75 * exp(-pow((l - r * .80) / (r * .055), 2.)) * smoothstep(.62, .0, abs(ang + 2.25))), c) * a1;
  } else if (mode < 2.5) {                           // soft ring round a target. a0 = drawn so far, a1 = strength, a2 = corner
    float e = box(d, geo.zw, a2), line = exp(-pow(e / 2.1, 2.)), ang = fract(atan(d.y / geo.w, d.x / geo.z) / 6.2832), part = min(ang, 1. - ang) * 2., on = a0 > .995 ? 1. : smoothstep(a0 + .06, a0 - .02, part);
    c = over(paint(mix(tint, vec3(1.), .33 * line * (.86 + .14 * sin(ang * 25.13 - t * 6.))), line), paint(tint, exp(-abs(e) / 7.) * .42)) * on * a1;
  } else if (mode < 3.5) {                           // one ripple. a0 = strength, a1 = thickness
    c = paint(tint, a0 * exp(-pow((l - geo.z) / a1, 2.)));
  } else if (mode < 4.5) {                           // a soft pool of light or shade. a0 = strength
    c = paint(tint, a0 * exp(-dot(d / geo.zw, d / geo.zw) * 2.4));
  } else if (mode < 5.5) {                           // a glass orb. a0 = lit, a1 = strength
    float r = geo.z, q = l / r; vec2 k = d / r; float sw = noise(k * 1.15 + vec2(t * .45, -t * .36) + geo.x) * .75 + .25 * noise(k * 2.6 - vec2(t * .3, t * .5));
    c = paint(mix(vec3(.60, .44, .42), vec3(0.), night), .20 * exp(-pow(max(length(d - vec2(0., r * .22)) - r * .86, 0.) / (r * .34), 1.3)));
    c = over(paint(tint, a0 * .55 * exp(-max(l - r, 0.) / (r * .42))), c);
    vec3 cold = mix(vec3(1., .985, .98), vec3(.40, .35, .44), night), warm = mix(vec3(1., .99, .97), mix(tint, vec3(1.), .12), smoothstep(.58, 1.02, q + .22 * (sw - .5)));
    c = over(paint(mix(cold, warm, a0), mix(mix(.42, .30, night), .92, a0) * (1. - smoothstep(-px, px, l - r))), c) * a1;
  } else if (mode < 6.5) {                           // a clear bubble. a1 = strength
    float r = geo.z * (1. + .012 * sin(atan(d.y, d.x) * 3. + t * 2.6)), q = l / r; vec2 k = d / r; vec3 hue = rainbow(q * .55 + .22 * fbm(k * 1.4 + vec2(t * .2, -t * .26)) + atan(d.y, d.x) / 6.2832 + t * .05);
    float edge = 1. - smoothstep(-px, px, l - r), shell = .07 + .20 * smoothstep(.45, .92, q) + .50 * smoothstep(.86, 1., q);
    c = over(paint(mix(mix(vec3(1.), hue, .55), mix(vec3(.66, .62, .82), hue, .4), (1. - night) * smoothstep(.9, 1., q) * .7), shell * edge), paint(vec3(.74, .70, .92), .18 * exp(-max(l - r, 0.) / (r * .16)) * (1. - edge)));
    c = over(paint(vec3(1.), .85 * edge * exp(-pow((l - r * .80) / (r * .050), 2.)) * smoothstep(.55, .0, abs(atan(d.y, d.x) + 2.3))), c);
    c = over(paint(vec3(1.), .50 * edge * exp(-pow((l - r * .84) / (r * .035), 2.)) * smoothstep(.36, .0, abs(atan(d.y, d.x) - .85))), c) * a1;
  } else if (mode < 7.5) {                           // the tall ring and its skin. a0 = open, a1 = strength, a2 = how hard it is pressed at "touch"
    float e = oval(d, geo.zw), ang = atan(d.y / geo.w, d.x / geo.z), q = length(d / geo.zw), hit = length((d - touch) * vec2(1.9, 1.)), tube = max(16., 5.5 / cam.z);
    float wave = a2 * sin(hit * .13 - t * 6.) * exp(-hit / 120.), film = fbm(d / geo.zw * vec2(.9, 1.7) + vec2(t * .10, -t * .15) + wave * .22);
    vec3 hue = rainbow(film * 1.25 + q * .30 + wave * .16 + t * .03);
    float hole = a0 * 1.5, gone = smoothstep(hole - .16, hole + .02, hit / geo.w), skin = (mix(.22, .14, night) + .24 * smoothstep(.5, 1., q) + .40 * max(wave, 0.)) * max(mix(gone, 1., step(a0, .001)), .95 * smoothstep(.62, 1., q));
    float left = smoothstep(.60, 1., q) * step(.001, a0) * (1. - gone);   // what stays round the edge once it is open
    c = paint(mix(mix(vec3(1.), vec3(.80, .78, .93), (1. - night) * .5), hue, .36 + .30 * left), (skin + .30 * left) * (1. - smoothstep(-px, px, e)));
    c = over(paint(tint, .75 * step(.001, a0) * (1. - a0) * exp(-pow((hit / geo.w - hole) / .035, 2.)) * step(e, 0.)), c);
    float across = clamp(e / tube, -1., 1.), solid = 1. - smoothstep(tube - px, tube + px, abs(e)), flow = .5 + .5 * sin(ang * 3. - t * 1.3);
    c = over(paint(mix(vec3(.80, .76, .95), tint, .3), .30 * exp(-max(abs(e) - tube, 0.) / 15.) * (1. - solid)), c);
    // Thick clear glass: see-through in the middle, darker where it curves away, with one bright light along it.
    float edge = smoothstep(.45, 1., abs(across)); vec3 glass = mix(mix(vec3(.93, .91, .98), vec3(.50, .47, .62), night), rainbow(ang / 3.1416 + across * .22 - t * .06), .20 + .16 * edge);
    glass = mix(glass, mix(vec3(.60, .55, .76), vec3(.86, .84, .98), night), .55 * exp(-pow((abs(across) - .80) / .13, 2.)));
    float shine = min(.95 * exp(-pow((across + .36) / .17, 2.)) * (.45 + .55 * flow) + .60 * exp(-pow((across - .46) / .10, 2.)) * (1. - flow) + .90 * smoothstep(.90, .97, abs(across)), 1.);
    c = over(paint(mix(glass, vec3(1.), shine), solid * mix(.62 + .30 * edge, .97, shine)), c) * a1;
  } else {                                           // a small glossy bead. a1 = strength
    float r = geo.z, q = l / r; vec2 k = d / r;
    c = paint(tint, .45 * exp(-max(l - r, 0.) / (r * .7)));
    vec3 col = mix(mix(tint, vec3(1.), .35), tint * .92, smoothstep(.0, 1., length(k - vec2(-.2, -.3)))); col = mix(col, vec3(1.), .9 * exp(-dot(k - vec2(-.32, -.38), k - vec2(-.32, -.38)) * 14.));
    c = over(paint(col, 1. - smoothstep(-px, px, l - r)), c) * a1;
  }
  if (c.a > 0. && c.a < .6) c += (hash(gl_FragCoord.xy * .37) - .5) / 200.;   // a trace of grain, so soft light never shows as rings
  ink = c * kept(at);
}`

// Pictures: the person, the Mac, the house and small labels.
const PICTURE_F = `${HEAD}
uniform sampler2D art; uniform vec4 spot; uniform float lean, alpha, dim, corner; uniform vec4 wash; in vec2 at; out vec4 ink;
void main() {
  vec2 d = at - spot.xy; float c = cos(lean), s = sin(lean); d = vec2(c * d.x + s * d.y, -s * d.x + c * d.y); vec2 uv = d / spot.zw * .5 + .5, inside = step(vec2(0.), uv) * step(uv, vec2(1.));
  vec4 p = texture(art, clamp(uv, 0., 1.)) * inside.x * inside.y;
  if (corner > 0.) { vec2 q = abs(d) - spot.zw + corner; p *= 1. - smoothstep(-.6, .6, (length(max(q, 0.)) + min(max(q.x, q.y), 0.) - corner) * cam.z * cam.w); }
  p.rgb = mix(p.rgb * dim, wash.rgb * p.a, wash.a);
  ink = p * alpha * kept(at);
}`

// Embers, droplets, leaves and motes.
const MOTE_V = `${HEAD}${PLACE}
in vec4 spot; in vec4 look; out vec4 kindly;
void main() { gl_Position = place(spot.xy); gl_PointSize = max(spot.z * 2. * cam.z * cam.w, 1.); kindly = vec4(look.xyz, spot.w); }`
const MOTE_F = `${HEAD}${NOISE}
in vec4 kindly; out vec4 ink;
void main() {
  vec2 p = gl_PointCoord * 2. - 1.; float kind = kindly.x, a = kindly.w, age = kindly.y, ang = kindly.z, l = length(p); vec4 c;
  if (kind < .5) { vec2 q = p * vec2(1.5, p.y < 0. ? .85 : 1.3); float s = length(q); c = over(paint(mix(mix(vec3(1., .93, .70), AMBER, smoothstep(.0, .35, age)), RED, smoothstep(.25, .9, age)), 1. - smoothstep(.20, .46, s)), paint(vec3(1., .45, .26), .42 * exp(-dot(p, p) * 4.5))); }
  else if (kind < 1.5) { c = paint(mix(vec3(.12, .55, 1.), vec3(.62, .90, 1.), smoothstep(.5, -.5, p.y)), 1. - smoothstep(.52, .66, l)); c = over(paint(vec3(1.), .9 * (1. - smoothstep(.08, .18, length(p - vec2(-.18, -.22))))), c); }
  else if (kind < 2.5) { vec2 q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p; float x = clamp(q.x * .5 + .5, 0., 1.), leaf = abs(q.y) - .40 * sin(3.1416 * x); c = paint(mix(vec3(.36, .72, .16), vec3(.76, .94, .38), x), (1. - smoothstep(-.05, .06, leaf)) * step(abs(q.x), .98)); }
  else if (kind < 3.5) { c = over(paint(vec3(1., .96, .74), 1. - smoothstep(.22, .42, l)), paint(vec3(1., .74, .18), .75 * exp(-l * l * 5.))); }
  else { c = over(paint(vec3(1.), 1. - smoothstep(.18, .36, l)), paint(vec3(.66, .70, .96), .7 * exp(-l * l * 5.))); }
  ink = c * a;
}`

export const KIND: Record<Tint | "line", number> = {
  fire: 0,
  water: 1,
  grass: 2,
  gold: 3,
  clear: 4,
  line: 5,
}
export const HUE: Record<Tint, number[]> = {
  fire: [1, 0.36, 0.22],
  water: [0.16, 0.58, 1],
  grass: [0.45, 0.78, 0.2],
  gold: [0.97, 0.7, 0.16],
  clear: [0.7, 0.75, 0.95],
}
// Where each picture has its eyes and feet. Covered eyes have no place, so nothing tries to blink there.
const AWAY = [-900, -900, -900, -900]
const EYES: Record<string, number[]> = {
  fire: [386, 530.5, 637.5, 532],
  "fire-working": [395, 561, 627.5, 561.5],
  "fire-reach": [342, 504, 541.5, 548],
  water: [389.5, 572, 634, 571.5],
  grass: [418, 405, 606, 405],
  "fire-hide": AWAY,
  "water-hide": AWAY,
  "grass-hide": AWAY,
}
const FOOT: Record<string, Point> = {
  fire: [505, 935],
  "fire-working": [505, 937],
  "fire-reach": [520, 932],
  water: [503, 883],
  grass: [505, 941],
  "fire-hide": [504.5, 938],
  "water-hide": [503.5, 886],
  "grass-hide": [504, 943],
}
// Where each one holds the light it is working on: the fire one in its hands, the others in the belly.
const HELD: Record<Avatar, Point> = { fire: [506.5, 722], water: [503, 742], grass: [505, 733] }
const PICTURES = ["person", "mac", "shop", "checkout", "search", "lamp", "parcel", "home", "recipe"]

// Gives the graphics chip its memory back. The canvas can't be drawn on again.
export const free = (canvas: HTMLCanvasElement) =>
  canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext()

// Every picture, which is what the landing page needs. Another page can ask for fewer.
export const ART = [...Object.keys(EYES), ...PICTURES]
// Where the landing page keeps a picture. A page whose pictures live elsewhere says where each one is.
const beside = (name: string) => `assets/${name}.webp`

export async function light(
  canvas: HTMLCanvasElement,
  {
    art: wanted = ART,
    address = beside,
  }: { art?: string[]; address?: (name: string) => string } = {},
) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    powerPreference: "high-performance",
  })
  if (!gl) throw new Error("WebGL2 is not available")
  // They are all started before any is waited for, and the page goes on answering while the graphics chip gets them ready.
  const begin = (v: string, f: string) => {
    const p = gl.createProgram()
    for (const [type, text] of [
      [gl.VERTEX_SHADER, v],
      [gl.FRAGMENT_SHADER, f],
    ] as [number, string][]) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, text.trim())
      gl.compileShader(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    return p
  }
  const asks = gl.getExtension("KHR_parallel_shader_compile")
  const finish = async (p: WebGLProgram): Promise<Program> => {
    // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- asks only says whether to wait; the other half of the condition is what changes
    while (asks && !gl.getProgramParameter(p, asks.COMPLETION_STATUS_KHR))
      await new Promise(look => setTimeout(look, 8))
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(
        gl
          .getAttachedShaders(p)!
          .map(s => gl.getShaderInfoLog(s))
          .join("") || gl.getProgramInfoLog(p)!,
      )
    const at: Program["at"] = {},
      n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS),
      spots: Program["spots"] = {}
    for (let i = 0; i < n; i++) {
      const { name } = gl.getActiveUniform(p, i)!
      at[name] = gl.getUniformLocation(p, name)
    }
    for (const name of ["corner", "spot", "run", "look"])
      spots[name] = gl.getAttribLocation(p, name)
    return { p, at, spots }
  }
  // Each entry starts as a program still being made, and is replaced by the finished one before anything is drawn.
  const programs: Record<ProgramName, WebGLProgram | Program> = {
    avatar: begin(QUAD_V, AVATAR_F),
    shape: begin(QUAD_V, SHAPE_F),
    picture: begin(QUAD_V, PICTURE_F),
    ribbon: begin(RIBBON_V, RIBBON_F),
    mote: begin(MOTE_V, MOTE_F),
  }
  const sharp = gl.getExtension("EXT_texture_filter_anisotropic")
  const texture = (source: TexImageSource) => {
    const made = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, made)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE)
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    return made
  }
  const art: Record<string, WebGLTexture> = {}
  await Promise.all([
    ...(Object.keys(programs) as ProgramName[]).map(async name => {
      programs[name] = await finish(programs[name] as WebGLProgram)
    }),
    ...wanted.map(async name => {
      const img = new Image()
      img.src = address(name)
      await img.decode()
      art[name] = texture(img)
    }),
  ])
  if (gl.isContextLost()) throw new Error("The graphics chip dropped out")
  const quad = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, quad)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const loose = gl.createBuffer(),
    strips = new WeakMap<Curve, Strip>(),
    labels = new Map<string, Label>()
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

  let cam: View = { x: 0, y: 0, zoom: 1 },
    size = { w: 1, h: 1 },
    scale = 1,
    now = 0,
    dark = false
  const use = ({ p, at }: Program, values: Uniforms) => {
    gl.useProgram(p)
    gl.uniform4f(at.cam!, cam.x, cam.y, cam.zoom, scale)
    gl.uniform2f(at.size!, size.w, size.h)
    if (at.night) gl.uniform1f(at.night, dark ? 1 : 0)
    if (at.cut) gl.uniform3f(at.cut, 0, 0, 0)
    for (const [k, v] of Object.entries(values)) {
      if (!at[k] || v == null) continue
      if (k === "cut")
        gl.uniform3f(at.cut!, (v as number[])[0]!, (v as number[])[1]!, (v as number[])[2] ?? 0)
      else if (typeof v === "number") gl.uniform1f(at[k], v)
      else if (v.length === 2) gl.uniform2fv(at[k], v)
      else if (v.length === 3) gl.uniform3fv(at[k], v)
      else if (v.length === 4) gl.uniform4fv(at[k], v)
      else gl.uniformMatrix3fv(at[k], false, v)
    }
  }
  const feed = (prog: Program, name: string, n: number, stride: number, offset: number) => {
    const a = prog.spots[name]!
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, n, gl.FLOAT, false, stride, offset)
  }
  const drawQuad = (prog: Program) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    feed(prog, "corner", 2, 0, 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  const seen = (x: number, y: number, w: number, h: number) =>
    Math.abs(x - cam.x) < w + size.w / 2 / cam.zoom &&
    Math.abs(y - cam.y) < h + size.h / 2 / cam.zoom
  const shape = (mode: number, geo: Rect, reach: Point, o: ShapeOptions = {}) => {
    if (!seen(geo[0], geo[1], ...reach)) return
    use(programs.shape as Program, {
      mode,
      geo,
      box: [geo[0], geo[1], ...reach],
      t: now,
      a0: o.a0 ?? 0,
      a1: o.a1 ?? 1,
      a2: o.a2 ?? 0,
      tint: o.tint ?? HUE.clear,
      touch: o.touch ?? [0, 0],
      cut: o.cut,
    })
    drawQuad(programs.shape as Program)
  }

  // A small frosted label, or bare letters in a colour of their own. Its picture is made once for each theme.
  const label = (words: string, tick: boolean, bare?: number[]): Label => {
    const key = `${dark}${tick}${String(bare)}${words}`
    if (labels.has(key)) return labels.get(key)!
    const c = document.createElement("canvas"),
      g = c.getContext("2d")!,
      h = 96,
      font = "600 45px Figtree, system-ui, sans-serif",
      pad = 40,
      mark = tick ? 54 : 0
    g.font = font
    c.width = Math.ceil(g.measureText(words).width) + pad * 2 + mark
    c.height = h
    g.font = font
    if (!bare) {
      g.beginPath()
      g.roundRect(3, 3, c.width - 6, h - 6, h / 2 - 3)
      const fill = g.createLinearGradient(0, 0, 0, h)
      fill.addColorStop(0, dark ? "#3a2f3d" : "#fffdfc")
      fill.addColorStop(1, dark ? "#2a2230" : "#fff5f0")
      g.fillStyle = fill
      g.fill()
      g.lineWidth = 3
      g.strokeStyle = dark ? "rgba(255,255,255,.2)" : "rgba(214,160,136,.42)"
      g.stroke()
    }
    g.fillStyle = bare ? `rgb(${bare.map(v => v * 255).join()})` : dark ? "#f6eeec" : "#2b2524"
    g.textBaseline = "middle"
    g.fillText(words, pad + mark, h / 2 + 3)
    if (tick) {
      g.lineWidth = 7
      g.lineCap = g.lineJoin = "round"
      g.strokeStyle = dark ? "#8fe28a" : "#1c7f33"
      g.beginPath()
      g.moveTo(pad - 2, 50)
      g.lineTo(pad + 11, 63)
      g.lineTo(pad + 36, 34)
      g.stroke()
    }
    const made = { texture: texture(c), wide: c.width / h }
    labels.set(key, made)
    return made
  }
  const picture = (
    tex: WebGLTexture,
    x: number,
    y: number,
    w: number,
    h: number,
    o: PictureOptions,
  ) => {
    if ((o.alpha ?? 1) < 0.004 || !seen(x, y, w / 2 + 4, h / 2 + 4)) return
    const r = o.lean ? Math.hypot(w, h) / 2 : 0
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    use(programs.picture as Program, {
      spot: [x, y, w / 2, h / 2],
      box: [x, y, r || w / 2, r || h / 2],
      lean: o.lean ?? 0,
      alpha: o.alpha ?? 1,
      dim: o.dim ?? 1,
      corner: o.corner ?? 0,
      wash: o.wash ?? [0, 0, 0, 0],
      cut: o.cut,
    })
    gl.uniform1i((programs.picture as Program).at.art!, 0)
    drawQuad(programs.picture as Program)
  }

  return {
    // Says whether the canvas changed, because a change empties it.
    resize(w: number, h: number, ratio: number) {
      size = { w, h }
      scale = ratio
      const W = Math.round(w * ratio),
        H = Math.round(h * ratio),
        same = canvas.width === W && canvas.height === H
      if (!same) {
        canvas.width = W
        canvas.height = H
      }
      return !same
    },
    begin(t: number, camera: View, night: boolean) {
      now = t
      cam = camera
      dark = night
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    },
    clear() {
      gl.clear(gl.COLOR_BUFFER_BIT)
    },

    // size is the side of the square picture. x, y is the middle of the feet.
    avatar(kind: Avatar, x: number, y: number, size: number, o: AvatarOptions = {}) {
      if ((o.alpha ?? 1) < 0.004 || size < 0.5) return
      const posed = `${kind}-${o.pose}`,
        name = FOOT[posed] ? posed : kind,
        k = size / 1024,
        [fx, fy] = FOOT[name]!
      const sx = k * (o.sx ?? 1),
        sy = k * (o.sy ?? 1),
        a = o.lean ?? 0,
        c = Math.cos(a),
        s = Math.sin(a),
        along = o.along ?? 0,
        ca = Math.cos(along),
        sa = Math.sin(along),
        pull = o.pull ?? 1,
        thin = 1 / Math.sqrt(pull)
      // world to picture: undo the stretch along the path, then the lean, then the scale. The stretch is about the body's middle.
      const midY = -0.42 * size * (o.sy ?? 1),
        ox = x - s * midY,
        oy = y + c * midY,
        r = size * 0.95 * Math.max(pull, 1)
      if (!seen(ox, oy, r, r)) return
      const st: Rect = [
          pull * ca * ca + thin * sa * sa,
          (pull - thin) * ca * sa,
          (pull - thin) * ca * sa,
          pull * sa * sa + thin * ca * ca,
        ],
        det = st[0] * st[3] - st[1] * st[2],
        un: Rect = [st[3] / det, -st[1] / det, -st[2] / det, st[0] / det]
      const m: Rect = [
        (c * un[0] + s * un[2]) / sx,
        (c * un[1] + s * un[3]) / sx,
        (-s * un[0] + c * un[2]) / sy,
        (-s * un[1] + c * un[3]) / sy,
      ]
      const into = [
        m[0],
        m[2],
        0,
        m[1],
        m[3],
        0,
        fx - (m[0] * ox + m[1] * oy),
        fy - 0.42 * 1024 - (m[2] * ox + m[3] * oy),
        1,
      ]
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, art[name]!)
      use(programs.avatar as Program, {
        into,
        box: [ox, oy, r, r],
        t: now + (o.seed ?? 0) * 3.7,
        kind: KIND[kind],
        blink: o.blink ?? 0,
        wow: o.wow ?? 0,
        sway: o.sway ?? 1,
        heat: o.heat ?? 0,
        alpha: o.alpha ?? 1,
        seed: o.seed ?? 0,
        ball: o.ball ?? 0,
        held: HELD[kind],
        eyes: EYES[name],
        clip: o.clip ? [...o.clip, 1] : [0, 0, 0, 0],
        hue: HUE[kind],
        cut: o.cut,
      })
      gl.uniform1i((programs.avatar as Program).at.art!, 0)
      drawQuad(programs.avatar as Program)
    },

    // Draws a path from distance a to distance b, thin at the tail and round at the head. "even" (0 to 1) evens it out, and "tip" (0 to 1) brings the end to a point.
    ribbon(path: Curve, a: number, b: number, kind: string, wide: number, o: RibbonOptions = {}) {
      if (b - a < 1 || (o.alpha ?? 1) < 0.004) return
      const reach = wide * 2 + 34,
        even = o.even ?? 0,
        tip = o.tip ?? 0,
        key = [a, b, wide, even, tip, o.drop].join()
      let strip = strips.get(path)
      if (strip?.key !== key) {
        const len = b - a,
          head = 1.62,
          tail = 0.16,
          edge: Rect = [1e9, 1e9, -1e9, -1e9]
        // It starts as a round drop, then grows a tail.
        const fresh = o.drop ? Math.max(0, 1 - len / (wide * 5)) : 0,
          drop = fresh * fresh * (3 - 2 * fresh),
          lap = wide * head + reach
        const n = Math.min(420, Math.max(32, Math.ceil((len + 2 * lap) / 7))),
          step = (len + 2 * lap) / n,
          data = new Float32Array((n + 1) * 20),
          spots = Array.from({ length: n + 1 }, (_, i) => path.at(a - lap + step * i))
        const near = <T>(list: T[], i: number) =>
            [list[Math.max(i - 1, 0)], list[i], list[Math.min(i + 1, n)]] as [T, T, T],
          bends = spots.map((_, i) => {
            const [p, , q] = near(spots, i)
            return (p[2] * q[3] - p[3] * q[2]) / (2 * step)
          })
        for (let i = 0; i <= n; i++) {
          const u = a - lap + step * i,
            s = Math.min(1, Math.max(0, (u - a) / len)),
            [x, y, dx, dy] = spots[i]!
          const body = tail + (1 - tail) * Math.sin((Math.min(1, s * 1.5) * Math.PI) / 2),
            bulb = (head - 1) * Math.exp(-(((b - u) / (wide * 2.6)) ** 2)),
            shape = (body + bulb) * (1 - drop) + head * drop,
            // oxlint-disable-next-line eslint/no-underscore-dangle -- the underscore keeps it apart from the function near(); names are left as they are
            near_ = tip && Math.min(1, Math.max(0, (b - u) / (wide * 14))),
            w = wide * (shape + (1 - shape) * even) * (1 - tip * 0.8 * (1 - near_) ** 1.5),
            out = w * 1.7 + reach
          // On the inside of a bend the strip stops before the middle of the turn, so it never folds over itself.
          const turns = near(bends, i),
            l = Math.min(out, 0.9 / Math.max(...turns, 1e-5)),
            r = Math.min(out, 0.9 / Math.max(...turns.map(b => -b), 1e-5))
          // Two strips that share the path as their middle, so nothing slips from one slice to the next on a bend.
          data.set([x - dy * l, y + dx * l, u, l, w, x, y, u, 0, w], i * 10)
          data.set([x, y, u, 0, w, x + dy * r, y - dx * r, u, -r, w], (n + 1 + i) * 10)
          edge[0] = Math.min(edge[0], x - out)
          edge[1] = Math.min(edge[1], y - out)
          edge[2] = Math.max(edge[2], x + out)
          edge[3] = Math.max(edge[3], y + out)
        }
        strip = { key, data, edge, count: (n + 1) * 2 }
        strips.set(path, strip)
      }
      const [x0, y0, x1, y1] = strip.edge
      if (!seen((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2)) return
      const [tint, line] = kind.split("-") as [Tint, "line"?],
        p = programs.ribbon as Program
      use(p, {
        t: now,
        kind: KIND[line ?? tint],
        tint: HUE[tint],
        wide,
        alpha: o.alpha ?? 1,
        reach,
        ends: [a, b],
        cut: o.cut,
      })
      gl.bindBuffer(gl.ARRAY_BUFFER, loose)
      gl.bufferData(gl.ARRAY_BUFFER, strip.data, gl.DYNAMIC_DRAW)
      feed(p, "spot", 2, 20, 0)
      feed(p, "run", 3, 20, 8)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, strip.count)
      gl.drawArrays(gl.TRIANGLE_STRIP, strip.count, strip.count)
    },
    motes(list: Mote[]) {
      // [x, y, radius, alpha, kind, age, angle]
      if (!list.length) return
      const p = programs.mote as Program,
        data = new Float32Array(list.length * 8)
      list.forEach((m, i) => data.set([m[0], m[1], m[2], m[3], m[4], m[5] ?? 0, m[6] ?? 0], i * 8))
      use(p, {})
      gl.bindBuffer(gl.ARRAY_BUFFER, loose)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
      feed(p, "spot", 4, 32, 0)
      feed(p, "look", 4, 32, 16)
      gl.drawArrays(gl.POINTS, 0, list.length)
    },
    picture: (name: string, x: number, y: number, w: number, h: number, o: PictureOptions = {}) =>
      picture(art[name]!, x, y, w, h, o),
    label: (words: string, x: number, y: number, h: number, o: LabelOptions = {}) => {
      const l = label(words, o.tick ?? false, o.bare)
      picture(l.texture, x, y, h * l.wide * (o.s ?? 1), h * (o.s ?? 1), o)
    },
    labelWidth: (words: string, tick = false) => label(words, tick).wide,
    homeBack: (x: number, y: number, r: number, lit: number, tint: number[], a = 1) =>
      shape(0, [x, y, r, 0], [r * 1.9, r * 1.9], { a0: lit, a1: a, tint }),
    homeFront: (x: number, y: number, r: number, tint: number[], a = 1) =>
      shape(1, [x, y, r, 0], [r * 1.2, r * 1.2], { a1: a, tint }),
    ring: (
      x: number,
      y: number,
      w: number,
      h: number,
      corner: number,
      drawn: number,
      strength: number,
      tint: number[],
    ) =>
      strength > 0.004 &&
      shape(2, [x + w / 2, y + h / 2, w / 2 + 5, h / 2 + 5], [w / 2 + 40, h / 2 + 40], {
        a0: drawn,
        a1: strength,
        a2: corner + 5,
        tint,
      }),
    ripple: (
      x: number,
      y: number,
      r: number,
      strength: number,
      thick: number,
      tint: number[],
      o: ShapeOptions = {},
    ) =>
      strength > 0.004 &&
      shape(3, [x, y, r, 0], [r + thick * 4, r + thick * 4], {
        a0: strength,
        a1: thick,
        tint,
        ...o,
      }),
    pool: (x: number, y: number, w: number, h: number, strength: number, tint: number[]) =>
      strength > 0.004 && shape(4, [x, y, w, h], [w * 1.7, h * 1.7], { a0: strength, tint }),
    orb: (x: number, y: number, r: number, lit: number, tint: number[], a = 1) =>
      a > 0.004 && shape(5, [x, y, r, 0], [r * 2.4, r * 2.4], { a0: lit, a1: a, tint }),
    bubble: (x: number, y: number, r: number, a = 1, o: ShapeOptions = {}) =>
      a > 0.004 && shape(6, [x, y, r, 0], [r * 1.6, r * 1.6], { a1: a, ...o }),
    gate: (
      x: number,
      y: number,
      w: number,
      h: number,
      open: number,
      press: number,
      touch: number[],
      tint: number[],
      a = 1,
    ) =>
      a > 0.004 &&
      shape(7, [x, y, w, h], [w + 80, h + 80], { a0: open, a1: a, a2: press, touch, tint }),
    bead: (x: number, y: number, r: number, tint: number[], a = 1) =>
      a > 0.004 && shape(8, [x, y, r, 0], [r * 3, r * 3], { a1: a, tint }),
  }
}
