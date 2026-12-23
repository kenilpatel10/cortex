precision mediump float;
varying vec3 vCol;
varying float vAlpha;
void main(){
  vec2 c = gl_PointCoord - .5; float d = dot(c, c);
  if (d > .25) discard;
  float a = smoothstep(.25, .0, d);
  gl_FragColor = vec4(vCol, a * vAlpha);
}
