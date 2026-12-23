precision mediump float;
varying vec3 vTeam; varying vec3 vStat; varying float vAct; varying float vDim;
void main(){
  float r = length(gl_PointCoord - .5) * 2.;
  if (r > 1.) discard;
  float core = smoothstep(.34, .26, r);
  float ring = smoothstep(.1, 0., abs(r - .5)) ;
  float glow = exp(-r * 3.2) * (.35 + .65 * vAct);
  vec3 c = vTeam * (core * 1.6 + glow) + vStat * ring * 1.2;
  float a = clamp(core + ring + glow * .7, 0., 1.) * vDim;
  gl_FragColor = vec4(c, a);
}
