// Обёртка над WebGL2: программы, буферы кадра с расширенной яркостью, линии, свечение, переход «сквозь точку».
window.GLKIT = (canvas) => {
  'use strict';
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); if (!gl) return null;
  const half = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('OES_texture_float_linear'); const par = gl.getExtension('KHR_parallel_shader_compile');
  const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
  const LIB = `
uniform vec2 uRes,uM,uO;uniform float uS,uT,uP,uH,uK;
#define PI 3.14159265
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float h1(float n){return fract(sin(n*91.345)*47453.5453);}
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float h3(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+1.),f.x),f.y),f.z);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n2(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
float fb3(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n3(p);p=p*2.03+vec3(1.7,9.2,4.1);a*=.5;}return s;}
vec3 spec(float w){ // видимый цвет по длине волны, нм
  vec3 c=vec3(0);if(w<440.)c=vec3(-(w-440.)/60.,0,1);else if(w<490.)c=vec3(0,(w-440.)/50.,1);else if(w<510.)c=vec3(0,1,-(w-510.)/20.);else if(w<580.)c=vec3((w-510.)/70.,1,0);else if(w<645.)c=vec3(1,-(w-645.)/65.,0);else c=vec3(1,0,0);
  return pow(clamp(c,0.,1.),vec3(.8))*(.35+.65*smoothstep(370.,430.,w)*smoothstep(790.,690.,w));}
vec3 stars(vec3 d){vec3 c=vec3(0);for(int k=0;k<2;k++){float s=k==0?70.:150.;vec3 q=d*s,i=floor(q),f=fract(q)-.5;float r=h3(i);if(r>.985){vec3 o=vec3(h3(i+3.1),h3(i+7.7),h3(i+5.3))-.5;float l=length(f-o*.6);float b=smoothstep(.16,.0,l)*(.4+2.2*pow(h3(i+1.3),6.));c+=b*mix(vec3(1.,.75,.5),vec3(.6,.78,1.),h3(i+9.9));}}return c;}
`;
  const FULL = HEAD + 'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}';
  const vaoEmpty = gl.createVertexArray();
  function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
  function program(frag, vert, name = '') { // компилируется в фоне, готовность проверяет ready()
    const p = gl.createProgram(), v = shader(gl.VERTEX_SHADER, vert ? HEAD + LIB + vert : FULL), f = shader(gl.FRAGMENT_SHADER, HEAD + LIB + 'out vec4 o;\nvec2 UV(){return (gl_FragCoord.xy-.5*uRes)/uS;}\n' + frag); gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
    const self = { p, u: null, bad: false, ready() { if (self.u) return true; if (self.bad) return false; if (par && !gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR)) return false; if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { self.bad = true; console.error(name, gl.getShaderInfoLog(v), gl.getShaderInfoLog(f), gl.getProgramInfoLog(p)); return false; } self.u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); self.u[a.name.replace('[0]', '')] = [gl.getUniformLocation(p, a.name), a.type, a.size]; } return true; } }; return self;
  }
  function set(pr, vals) { for (const k in vals) { const u = pr.u[k]; if (!u) continue; const v = vals[k], [l, t, n] = u; if (t === gl.FLOAT) n > 1 ? gl.uniform1fv(l, v) : gl.uniform1f(l, v); else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, v); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, v); else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, v); else if (t === gl.FLOAT_MAT3) gl.uniformMatrix3fv(l, false, v); else if (t === gl.SAMPLER_2D) { gl.uniform1i(l, v.unit); gl.activeTexture(gl.TEXTURE0 + v.unit); gl.bindTexture(gl.TEXTURE_2D, v.tex); } else gl.uniform1i(l, v); } }
  function quad(pr, ...vals) { if (!pr.ready()) return false; gl.useProgram(pr.p); vals.forEach((v) => set(pr, v)); gl.bindVertexArray(vaoEmpty); gl.drawArrays(gl.TRIANGLES, 0, 3); return true; }
  function instanced(pr, verts, count, ...vals) { if (!pr.ready()) return false; gl.useProgram(pr.p); vals.forEach((v) => set(pr, v)); gl.bindVertexArray(vaoEmpty); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, verts, count); return true; }
  function target(w, h, depth) { const tex = gl.createTexture(), fb = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, tex); if (half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, a, b); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); let rb = null;
    if (depth) { rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
    return { tex, fb, w, h, free() { gl.deleteTexture(tex); gl.deleteFramebuffer(fb); if (rb) gl.deleteRenderbuffer(rb); } }; }
  function bind(t, clear = true) { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height); if (clear) { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); } }
  const blend = (mode) => { if (!mode) return gl.disable(gl.BLEND); gl.enable(gl.BLEND); mode === 'add' ? gl.blendFunc(gl.ONE, gl.ONE) : gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); };
  function cloud(size, data) { const vao = gl.createVertexArray(), bufs = []; let off = 0; const total = size.reduce((a, b) => a + b, 0); gl.bindVertexArray(vao); const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); size.forEach((s, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, total * 4, off * 4); off += s; }); return { vao, buf: b, n: data ? data.length / total : 0, divisor(d) { gl.bindVertexArray(vao); size.forEach((s, i) => gl.vertexAttribDivisor(i, d)); return this; }, fill(d, n) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); this.n = n ?? d.length / total; } }; }

  // светящиеся отрезки: начало, конец, толщина, цвет
  const pLine = program('in vec2 q;in vec4 c;flat in float Ln;void main(){float l=length(vec2(q.x-clamp(q.x,0.,Ln),q.y));float a=exp(-l*l*5.)+.18*exp(-l*1.7);o=vec4(c.rgb*c.a*a,1.);}',
    'layout(location=0) in vec4 a;layout(location=1) in vec2 w;layout(location=2) in vec4 col;out vec2 q;out vec4 c;flat out float Ln;void main(){vec2 d=a.zw-a.xy;float L=max(length(d),1e-5);d/=L;vec2 n=vec2(-d.y,d.x);float e=(gl_VertexID&1)==0?-3.:3.;float s=gl_VertexID<2?0.:1.;float r=w.x;vec2 p=mix(a.xy,a.zw,s)+n*e*r+d*(s*2.-1.)*r*3.;Ln=L/r;q=vec2(s==0.?-3.:Ln+3.,e);c=col;gl_Position=vec4(p*uS/uRes*2.,0,1);}', 'линии');
  const segs = cloud([4, 2, 4]).divisor(1);
  function lines(arr, n, base) { if (!n || !pLine.ready()) return; segs.fill(arr.subarray(0, n * 10), n); gl.useProgram(pLine.p); set(pLine, base); gl.bindVertexArray(segs.vao); blend('add'); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); blend(); }

  /* ---------- сборка кадра ---------- */
  const pMix = program(`uniform sampler2D uA,uB;uniform float uZ;uniform vec2 uF;uniform vec3 uTint;
void main(){vec2 p=UV(),d=p-uF;float l=length(d),k=uZ;float far=length(uRes/uS)*.5+length(uF);float R=pow(k,1.7)*(far+.25);
  float rim=(l-R)/(.05+.16*k);vec2 dir=d/max(l,1e-4);
  float za=1.+k*k*3.2;vec2 pa=uF+d/za+dir*.10*exp(-abs(rim)*1.1)*(1.-k);
  vec3 a=vec3(0);for(int i=0;i<6;i++){float s=1.-float(i)*.018*k;a+=texture(uA,(uF+(pa-uF)*s)*uS/uRes+.5).rgb;}a/=6.;
  float sb=mix(2.6,1.,smoothstep(0.,1.,k));vec2 pb=uF+d*sb-dir*.13*exp(-abs(rim)*1.3)*(1.-k*.8);
  vec3 b=texture(uB,pb*uS/uRes+.5).rgb;
  float m=smoothstep(.0,-.35,rim);vec3 c=mix(a*(1.-k*.55),b,m);c+=uTint*(exp(-abs(rim)*3.4)*1.5+exp(-abs(rim)*.8)*.10)*smoothstep(0.,.12,k)*(1.-smoothstep(.8,1.,k));o=vec4(c,1.);}`, null, 'переход');
  const pDown = program(`uniform sampler2D uA;uniform vec2 uPx;uniform float uFirst;vec3 g(vec2 v){vec3 c=min(texture(uA,v).rgb,vec3(60.));if(uFirst>.5){float l=max(c.r,max(c.g,c.b));c*=smoothstep(.55,1.5,l);c/=1.+dot(c,vec3(.3))*.12;}return c;}
void main(){vec2 v=gl_FragCoord.xy/uRes;vec3 c=g(v)*4.;c+=g(v+uPx*vec2(1.2,1.2))+g(v+uPx*vec2(-1.2,1.2))+g(v+uPx*vec2(1.2,-1.2))+g(v-uPx*1.2);c+=(g(v+uPx*vec2(2.2,0))+g(v-uPx*vec2(2.2,0))+g(v+uPx*vec2(0,2.2))+g(v-uPx*vec2(0,2.2)))*.5;o=vec4(c/10.,1.);}`, null, 'свечение вниз');
  const pUp = program(`uniform sampler2D uA;uniform vec2 uPx;uniform float uG;void main(){vec2 v=gl_FragCoord.xy/uRes;vec3 c=texture(uA,v).rgb*4.;for(int i=0;i<4;i++){vec2 e=vec2(i<2?1.:-1.,(i&1)==0?1.:-1.);c+=texture(uA,v+uPx*e).rgb*2.;c+=texture(uA,v+uPx*(i<2?vec2(e.y*1.7,0):vec2(0,e.y*1.7))).rgb;}o=vec4(c/16.*uG,1.);}`, null, 'свечение вверх');
  const pOut = program(`uniform sampler2D uA,uB;uniform float uFlash,uAb,uDim;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec2 v=gl_FragCoord.xy/uRes,d=v-.5;float r2=dot(d,d);vec2 e=d*r2*(.010+.05*uAb);
  vec3 c=vec3(texture(uA,v-e).r,texture(uA,v).g,texture(uA,v+e).b);c+=texture(uB,v).rgb*.95;
  c*=1.-.85*r2;c=mix(c,vec3(9.),uFlash);c=aces(c*.92);c=pow(c,vec3(1./2.2));c*=uDim;
  c+=(h2(gl_FragCoord.xy+fract(uT)*311.)-.5)*.028;o=vec4(c,1.);}`, null, 'вывод');
  let A, B, M, chain = [];
  function resize(w, h, scale) { [A, B, M, ...chain].forEach((t) => t && t.free()); const sw = Math.max(2, Math.round(w * scale)), sh = Math.max(2, Math.round(h * scale)); A = target(sw, sh, true); B = target(sw, sh, true); M = target(sw, sh); chain = []; let bw = sw, bh = sh; for (let i = 0; i < 6 && Math.min(bw, bh) > 12; i++) { bw = Math.max(4, bw >> 1); bh = Math.max(4, bh >> 1); chain.push(target(bw, bh)); } }
  const T = (t, unit) => ({ tex: t.tex, unit });
  function finish(src, t, vals) { blend(); gl.disable(gl.DEPTH_TEST); let prev = src; chain.forEach((c, i) => { bind(c, false); quad(pDown, { uRes: [c.w, c.h], uS: 1, uA: T(prev, 0), uPx: [1 / prev.w, 1 / prev.h], uFirst: i ? 0 : 1 }); prev = c; }); blend('add'); for (let i = chain.length - 1; i > 0; i--) { const s = chain[i], d = chain[i - 1]; bind(d, false); quad(pUp, { uRes: [d.w, d.h], uA: T(s, 0), uPx: [1 / s.w, 1 / s.h], uG: .62 }); } blend(); bind(null, false); quad(pOut, { uRes: [canvas.width, canvas.height], uS: 1, uT: t, uA: T(src, 0), uB: T(chain[0], 1), ...vals }); }
  return { gl, program, quad, instanced, cloud, set, lines, bind, blend, resize, finish, T, target, mix(base, k, f, tint) { bind(M, false); quad(pMix, base, { uA: T(A, 0), uB: T(B, 1), uZ: k, uF: f, uTint: tint }); return M; }, get A() { return A; }, get B() { return B; }, half: !!half };
};
