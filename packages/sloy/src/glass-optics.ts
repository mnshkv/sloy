import { meshField } from './shader-common.js'

// Geometry is in logical pixels. uv runs from the upper left to the lower right,
// the same convention as CSS object-fit and the unflipped image texture.
export const liquidGlass =
  meshField +
  `
uniform vec2 extent;
uniform float radius;
uniform float strength;
uniform float lightIntensity;
// Optical inputs from the iOS 27 Liquid Glass material. This signed
// distance surface is a WebGL implementation, independent of the design tool.
const float depth = 30.0;
const float dispersion = 0.2;
const float splay = 0.2;
const vec2 lightAxis = vec2(0.0, -1.0);
uniform vec4 contact; // local position, proximity, press
uniform int sourceKind; // 0 CSS backdrop, 1 local image, 2 CSS mesh, 3 animated mesh
uniform vec2 meshSize;
uniform vec4 region;
uniform sampler2D picture;
uniform float softness;

// Mirror controls.css's gradient stops and farthest-corner ellipses. A static
// mesh must not jump to the animated palette positions inside the lens.
vec3 staticMesh(vec2 point) {
  const vec2 axis = vec2(0.9063078, 0.4226183);
  float along = dot(point * meshSize, axis) / dot(meshSize, axis);
  vec3 base = mix(colors[2], colors[3], clamp((along - 0.42) / 0.58, 0.0, 1.0));
  float a = length((point - vec2(0.25, 0.0)) / vec2(0.75, 1.0));
  float b = length((point - vec2(0.08, 0.85)) / vec2(0.92, 0.85));
  vec3 wash = mix(colors[1], base, min(1.0, a / (1.414214 * 0.7)));
  return mix(colors[0], wash, min(1.0, b / (1.414214 * 0.72)));
}

vec4 backdrop(vec2 point, float level) {
  vec2 coord = clamp(region.xy + point * region.zw, 0.0, 1.0);
  if (sourceKind == 1) return textureLod(picture, coord, level);
  return vec4(sourceKind == 2 ? staticMesh(coord) : meshColor(coord), 1.0);
}

void main() {
  vec2 p = (uv - 0.5) * extent;
  vec2 q = abs(p) - 0.5 * extent + radius;
  vec2 corner = max(q, 0.0);
  float arc = length(corner);
  float distanceIn = max(0.0, radius - arc - min(max(q.x, q.y), 0.0));
  vec2 edge = sign(p) * (arc > 0.0001 ? corner / arc :
    (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0)));

  // Round the perimeter in depth, then trace a ray from air into glass.
  float thickness = min(depth, min(extent.x, extent.y));
  float bevel = min(min(extent.x, extent.y) * 0.5 / (1.0 + splay),
    clamp(radius * (1.0 - splay), 6.0, depth * (1.0 - splay)));
  vec2 finger = (contact.xy - uv) * extent;
  float nearLight = contact.z * (1.0 - smoothstep(0.0, 90.0, length(finger)));
  float press = contact.w * nearLight;
  float t = clamp(1.0 - distanceIn / (bevel * (1.0 + 0.28 * press)), 0.0, 1.0);
  float slope = t * t;
  vec3 normal = vec3(edge * slope, sqrt(max(0.0, 1.0 - slope * slope)));
  vec3 ray = refract(vec3(0.0, 0.0, -1.0), normal, 1.0 / 1.48);
  vec2 bend = ray.xy / max(0.1, -ray.z) * thickness * (1.0 + splay * press);
  vec2 delta = (bend * (1.0 + splay * (1.0 - t)) + finger * press * 0.07) * strength / extent;

  vec4 base = vec4(0.0);
  if (sourceKind != 0) {
    float level = max(0.0, softness - 2.6 * t);
    base = backdrop(uv + delta, level);
    // Chromatic dispersion only on the curved edge.
    if (slope * strength > 0.04) {
      vec2 split = delta * (dispersion * 0.2) * t;
      base.r = min(base.a, backdrop(uv + delta + split, level).r);
      base.b = min(base.a, backdrop(uv + delta - split, level).b);
    }
  }

  // Premultiplied specular coat. With a DOM backdrop only this transparent
  // coat is drawn; the browser composites and filters the real elements.
  vec2 light = normalize(mix(lightAxis, finger / max(1.0, length(finger)), nearLight * 0.48));
  float alignment = dot(light, edge);
  float fresnel = pow(1.0 - normal.z, 2.0);
  float streak = pow(max(0.0, alignment), 4.0) + 0.72 * pow(max(0.0, -alignment), 6.0);
  float rim = 1.0 - smoothstep(0.1, 1.8, distanceIn);
  float glint = clamp(lightIntensity * (0.6 * slope + 2.0 * rim + fresnel) * (0.35 + streak)
    + (0.10 + 0.10 * contact.w + 0.24 * slope) * nearLight, 0.0, 0.94);
  float shade = 0.52 * slope * (1.0 - t) * (1.0 - 0.5 * alignment);
  vec4 shaded = mix(base, vec4(0.0, 0.0, 0.0, 1.0), shade);
  result = mix(shaded, vec4(1.0), glint);
}`
