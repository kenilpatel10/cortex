uniform float uMix;       // 0..1 morph progress
uniform float uTime;
uniform float uSize;      // base point size in px at dpr 1
uniform float uPx;        // pixel ratio
uniform float uSwirl; uniform float uStag; uniform float uRaw;     // 0 when animations reduced
uniform float uSpeed;     // global pulse speed (urgency)
uniform vec3  uTeam[5];   // team accent colours
uniform float uHover; uniform float uFocus; uniform float uSpread;     // region index highlighted, -1 none
uniform float uPulse[5];  // per-region pulse energy 0..1 (synapses / merges)
attribute vec3  aA;       // position in the source shape
attribute vec3  aB;       // position in the target shape
attribute float aSeed;    // 0..1 per particle
attribute float aRegionA;
attribute float aRegionB;
attribute float aAct;     // 0..1 activity => brightness
varying vec3  vCol;
varying float vAlpha;
float ease(float t){ return t < .5 ? 4.*t*t*t : 1. - pow(-2.*t + 2., 3.)/2.; }
void main(){
  float d = aSeed * .45 * uStag;               // staggered departure: particles detach one after another (0 = all together, e.g. the lid)
  float x = (uMix - d) / (1. - .45 * uStag);
  float t = uRaw > .5 ? max(x, 0.) : ease(clamp(x, 0., 1.));   // raw: the JS ease drives it, so a hinge can overshoot
  vec3 p = mix(aA, aB, t);
  float arc = sin(clamp(t, 0., 1.) * 3.14159);                // detour mid-flight so they stream, not slide
  vec3 off = vec3(sin(aSeed*40.+uTime), cos(aSeed*31.+uTime*.8), sin(aSeed*57.)) * arc * .35 * uSwirl;
  p += off;
  float breathe = 1. + .018 * sin(uTime * .6 + p.y * 2.);   // calm idle breathing
  p *= breathe;
  p += normalize(p + vec3(1e-4)) * uSpread * .09 * aSeed;   // focused: the dots drift apart
  p += .004 * vec3(sin(uTime*.7 + aSeed*90.), cos(uTime*.6 + aSeed*70.), sin(uTime*.5 + aSeed*50.)); // slow drift
  float reg = t < .5 ? aRegionA : aRegionB;
  int ri = int(reg + .5);
  vec3 team = uTeam[ri];
  float hov = abs(reg - uHover) < .5 ? 1. : 0.;
  float pulse = uPulse[ri];
  float twinkle = .75 + .25 * sin(uTime * (1.2 + uSpeed*2.) + aSeed * 60.);
  float bright = (.6 + .9 * aAct) * twinkle + hov * .5 + pulse * .9;
  vCol = mix(vec3(.82,.88,1.), team, .55) * bright;
  vAlpha = clamp(.4 + .5 * aAct + hov * .3 + pulse * .4, 0., 1.);
  if (uFocus >= 0. && abs(reg - uFocus) > .5) { vAlpha *= .12; vCol *= .5; }
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPx * (1. + hov*.5 + pulse*.8) * (1.6 / -mv.z) / (1. + uSpread * .9);
}
