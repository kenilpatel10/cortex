uniform float uTime; uniform float uPx; uniform float uFocus; uniform float uReveal;
attribute vec3 aTeam; attribute vec3 aStat; attribute float aSize; attribute float aAct; attribute float aRegion; attribute float aSeed;
varying vec3 vTeam; varying vec3 vStat; varying float vAct; varying float vDim;
void main(){
  vTeam = aTeam; vStat = aStat; vAct = aAct;
  vDim = (uFocus >= 0. && abs(aRegion - uFocus) > .5) ? .25 : 1.;
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * mv;
  float beat = 1. + .12 * sin(uTime * (1.5 + aAct * 2.) + aSeed * 30.);
  float k = clamp((uReveal - aSeed * .7) / .3, 0., 1.);
  float pop = sin(3.14159 * k) * 1.2; // each neuron flares as it wakes up
  gl_PointSize = aSize * uPx * beat * (1.6 / -mv.z) * k * (1. + pop);
}
