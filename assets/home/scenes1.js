// Сцены 1–3: чёрная дыра, Солнце, гроза.
window.SCENES = [];
window.SCENES.push((K) => { // ================= 1. Чёрная дыра =================
  const pr = K.program(`uniform sampler2D uText;uniform vec4 uTR;uniform vec2 uC;uniform float uD,uEat;
float dens(vec3 x,float r,float t){float a=0.;for(int k=0;k<2;k++){float ph=fract(t*.05+float(k)*.5);float w=ph*20.*1.9/pow(r,1.5);vec2 q=rot(w+float(k)*2.)*x.xy;float f=fb3(vec3(q*1.15,r*2.6+float(k)*7.))*.6+.55*n3(vec3(normalize(q)*3.4,r*7.5));a+=f*(1.-abs(ph*2.-1.));}return a;}
void main(){
  vec2 uv=UV();float f=1.5;vec3 ro=vec3(-uC*uD/f,uD),v=normalize(vec3(uv,-f)),p=ro;
  // ближе к дыре уходим сразу, дальний путь прямой
  float hh=dot(cross(p,v),cross(p,v));vec3 n=normalize(vec3(.20+uM.x*.10,1.,.17+uM.y*.16)),e1=normalize(cross(n,vec3(0,0,1))),e2=cross(n,e1);
  vec3 col=vec3(0);float tr=1.;bool eaten=false;int N=int(mix(46.,110.,uK));float glow=0.;
  p+=v*max(0.,dot(-p,v)-13.);
  for(int i=0;i<N;i++){float r2=dot(p,p),r=sqrt(r2);if(r<1.02){eaten=true;break;}if(r>14.&&dot(p,v)>0.)break;
    float dt=clamp((r-.75)*mix(.26,.15,uK),.035,1.6);vec3 a=-1.5*hh*p/(r2*r2*r);vec3 q=p+v*dt+.5*a*dt*dt;v+=a*dt;
    glow+=dt*.012/(1.+pow(abs(r-1.5)*2.4,3.));
    float d0=dot(p,n),d1=dot(q,n);if(d0*d1<0.){vec3 x=mix(p,q,d0/(d0-d1));float R=length(x);if(R>2.1&&R<7.4){vec3 y=vec3(dot(x,e1),dot(x,e2),0.);
        float g=dens(y,R,uT*(1.+uEat*2.5));float ed=smoothstep(2.1,2.7,R)*smoothstep(7.4,4.2,R);g=pow(max(g*1.55-.42,0.),1.6)*ed;
        vec3 vel=normalize(cross(n,x));float be=.62/sqrt(R-.7);float D=1./(1.+be*dot(vel,normalize(v)));D=pow(D,3.2);
        float te=smoothstep(7.,2.1,R);vec3 c=mix(vec3(1.,.17,.02),vec3(1.,.46,.12),te);c=mix(c,vec3(1.,.84,.62),pow(te,3.)*.8);
        col+=tr*c*g*D*(.8+2.5*te*te)*(1.+uEat*.8);tr*=exp(-g*1.7);}}
    p=q;}
  if(!eaten){v=normalize(v);vec3 bg=stars(v)*1.15;float mw=fbm(v.xy*2.6+4.);bg+=vec3(.05,.045,.085)*pow(mw,2.4)*smoothstep(.8,.0,abs(v.y+v.x*.35-.1));
    if(v.z<-.02){float s=(p.z+11.)/-v.z;vec3 h=p+v*s;vec2 t=(h.xy-ro.xy)/(uD+11.)*f; // куда луч попал бы без дыры
      vec2 d=t-uC;float l=length(d);float k=uEat*uEat;d=rot(k*1.3/(l+.16))*d*(1.+k*2.2/(l*l*2.2+.10));t=uC+d;
      vec2 tx=(t-uTR.xy)/uTR.zw;if(tx.x>0.&&tx.x<1.&&tx.y>0.&&tx.y<1.){float m=texture(uText,vec2(tx.x,1.-tx.y)).a;bg=mix(bg,vec3(.80,.86,.74)*(1.+k*1.8),m*(1.-uP*.0));}}
    col+=tr*bg;}
  col+=vec3(1.,.55,.22)*glow*(1.+uEat*2.);
  o=vec4(col,1.);}`, null, 'чёрная дыра');
  const cv = document.createElement('canvas'), tex = K.gl.createTexture(); let rect = [0, 0, 1, 1], key = '';
  function text(b) { const kx = `${b.uRes}|${b.phone}`; if (kx === key) return; key = kx; const gl = K.gl, hw = b.uRes[0] / b.uS / 2, hh = b.uRes[1] / b.uS / 2, pad = b.pad, w = b.phone ? hw * 2 - pad * 2 : Math.min(hw * 1.06, hh * 1.95), x = cv.getContext('2d'); cv.width = 2048; const F = '700 400px Oswald, "Arial Narrow", sans-serif'; x.font = F; const m = x.measureText('НАСКВОЗЬ').width, fs = 400 * 2020 / m; cv.height = Math.ceil(fs * 1.98); x.font = F.replace('400px', `${fs}px`); x.fillStyle = '#fff'; x.textBaseline = 'alphabetic'; x.fillText('ФИЗИКА', 8, fs * .93); x.fillText('НАСКВОЗЬ', 8, fs * 1.87); const h = w * cv.height / cv.width; rect = b.phone ? [-hw + pad + w * .10, -hh + b.floor, w * .86, h * .86] : [-hw + pad + .13, -hh + b.floor + .075, w, h];
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
  const c = [.5, .12]; let init = false;
  return { focus: () => c, refont() { key = ''; }, ready: () => pr.ready(), draw(b, s) { text(b); if (s.hold > .9 && s.active) s.done(); s.note = s.hold > .6 ? 'Из‑за этой границы свет уже не вернётся' : ''; const home = b.phone ? [.02, .15] : [b.uRes[0] / b.uS * .20, .10], idle = [Math.sin(s.t * .31) * .03, Math.cos(s.t * .23) * .02], k = 1 - Math.exp(-s.dt * 2.2), g = s.seen ? (b.phone ? .8 : .62) : 0; if (!init) { c[0] = home[0]; c[1] = home[1]; init = true; } const tx = home[0] + idle[0] + (b.uM[0] - home[0]) * g, ty = home[1] + idle[1] + (b.uM[1] - home[1]) * g; c[0] += (tx - c[0]) * k; c[1] += (ty - c[1]) * k;
    K.quad(pr, b, { uText: { tex, unit: 0 }, uTR: rect, uC: c, uD: (b.phone ? 27 : 19.5) / (1 + Math.max(0, b.uP) * .55), uEat: s.hold }); } };
});

window.SCENES.push((K) => { // ================= 2. Солнце =================
  const pr = K.program(`uniform float uR,uFl,uSpin;
void main(){vec2 p=UV()-uO;float l=length(p),R=uR;vec3 c=stars(normalize(vec3(p,-1.6)))*.5;float an=atan(p.y,p.x);
  if(l<R){vec3 n=vec3(p,sqrt(R*R-l*l))/R;vec3 q=n;q.xz=rot(uSpin)*q.xz;float t=uT*.06;
    vec3 w=q*3.+vec3(0,t*.6,0);float a=fb3(w+fb3(w*1.3+t)*1.3);float g=fb3(q*17.+vec3(t*3.));float gr=fb3(q*46.-vec3(0,t*7.,0));
    float h=.5*a+.36*g+.30*gr;float sp=smoothstep(.62,.72,fb3(q*2.1+11.));
    c=mix(vec3(.34,.018,.0),vec3(.95,.20,.012),smoothstep(.34,.58,h));c=mix(c,vec3(1.,.60,.16),smoothstep(.55,.82,h));c*=.55+1.5*pow(h,2.);
    c*=mix(1.,.16,sp);float mu=n.z;c*=.40+.70*pow(mu,.55);c+=vec3(1.,.22,.02)*pow(1.-mu,3.)*1.1;}
  else{float h=(l-R)/R;float st=.55+.9*n3(vec3(cos(an)*3.,sin(an)*3.,uT*.05))+.5*n3(vec3(cos(an)*11.,sin(an)*11.,uT*.09-h*2.));
    c+=vec3(1.,.42,.10)*(exp(-h*26.)*.9+exp(-h*5.5)*.17*st+exp(-h*1.8)*.03*st);
    float fl=fb3(vec3(cos(an)*9.,sin(an)*9.,h*9.-uT*.35));c+=vec3(1.,.30,.05)*smoothstep(.40,.8,fl-h*5.5)*1.7;}
  // выброс: расширяющийся фронт
  if(uFl>0.){float k=1.-uFl;vec2 d=p-normalize(uM-uO+1e-4)*R*.96;float r=length(d),F=k*1.25;vec2 dn=d/max(r,1e-4);float nz=fb3(vec3(dn*1.9,r*5.-k*4.))*1.1;c+=vec3(1.,.62,.30)*exp(-pow((r-F*(.75+.5*nz))/(.02+.09*k),2.))*uFl*uFl*1.9;c+=vec3(1.,.38,.10)*exp(-pow((r-F*(.55+.5*nz))/(.05+.12*k),2.))*uFl*uFl*.9;c+=vec3(1.,.72,.42)*exp(-r*r*(90.+160.*k))*uFl*uFl*uFl*5.;}
  o=vec4(c,1.);}`, null, 'Солнце');
  const arc = K.program(`in float g,s;in vec3 P;in float hot,al;uniform float uR,uFl;void main(){float l=length(P.xy);if(length(P)<uR*.995||(P.z<0.&&l<uR))discard;float a=exp(-g*g*3.2);float pu=.35+.65*pow(.5+.5*sin(s*13.-uT*(2.2+hot*3.)+al*40.),3.);vec3 c=mix(vec3(1.,.30,.05),vec3(1.,.72,.36),hot*.75+.2*pu);o=vec4(c*a*pu*(.30+hot*1.5+uFl*2.),1.);}`,
    `uniform float uR,uSpin,uFl;out float g,s;out vec3 P;out float hot,al;
vec3 pt(float th,float L,float ph,vec3 cr,vec3 w,vec3 b,float tw){float r=L*sin(th)*sin(th);ph+=tw*cos(th);return cr*uR*.985+w*r*cos(th)+cr*r*sin(th)*cos(ph)+b*r*sin(th)*sin(ph);}
void main(){int i=gl_InstanceID;float id=float(i),rg=floor(id/54.);float a=h1(id+.5),b0=h1(id+77.7);
  float lat=(h1(rg*3.1+1.)-.5)*1.7,lon=rg*1.047+h1(rg+9.)*.5-uSpin;vec3 cr=vec3(cos(lat)*sin(lon),sin(lat),cos(lat)*cos(lon));vec3 w=normalize(cross(cr,vec3(.3,1.,.1)));w=normalize(w+cross(cr,w)*(h1(rg+4.)-.5)*1.5);vec3 b=cross(cr,w);
  vec2 mm=(uM-uO)/uR;float near=exp(-dot(mm-cr.xy,mm-cr.xy)*2.6)*step(-.25,cr.z);hot=near*(.35+uH);
  float L=uR*mix(.10,.62,a*a*.8+.2*a)*(1.+hot*.75),ph=(b0-.5)*1.5;float v=float(gl_VertexID>>1)/40.;float th=v*PI,tw=hot*2.2;
  vec3 A=pt(th,L,ph,cr,w,b,tw),C=pt(th+.02,L,ph,cr,w,b,tw);vec2 d=normalize(C.xy-A.xy+1e-6);float e=(gl_VertexID&1)==0?-1.:1.;g=e*1.4;s=v;al=a;P=A;
  vec2 q=A.xy+uO+vec2(-d.y,d.x)*e*(.0022+.0022*hot)*(uR/.36);gl_Position=vec4(q*uS/uRes*2.,0,1);}`, 'петли');
  let fl = 0, held = 0;
  return { focus: (b) => [b.uO[0], b.uO[1]], ready: () => pr.ready() && arc.ready(), draw(b, s) { const R = (b.phone ? .31 : .36) * (1 + b.uP * .55), spin = s.t * .035; if (s.hold > .92 && !held && s.active) { held = 1; fl = 1; s.shake(.9); s.sound('flare'); s.done(); } if (s.hold < .3) held = 0; fl = Math.max(0, fl - s.dt * .42); const u = { uR: R, uFl: fl, uSpin: spin }; K.quad(pr, b, u); K.blend('add'); K.instanced(arc, 82, 324, b, u); K.blend(); s.note = fl > .02 ? 'Выброс летит до Земли от 15 часов до нескольких суток' : ''; } };
});

window.SCENES.push((K) => { // ================= 3. Гроза =================
  const pr = K.program(`uniform vec3 uF1,uF2;uniform float uHz;
float cl(vec2 q){vec2 w=vec2(fbm(q*.8+uT*.012),fbm(q*.8+7.3-uT*.009));float b=1.-abs(2.*fbm(q*1.15+w*1.5+vec2(uT*.018,0))-1.);return .55*b+.45*fbm(q*3.1+w*2.2);}
vec3 sky(vec2 p){float y=p.y-uHz;vec2 q=vec2(p.x/(y*.9+.34),1.2/(y*.9+.34))*1.25;float d=cl(q);float up=cl(q+vec2(.05,-.12));float e=clamp((d-up)*3.4+.32,0.,1.);
  float th=smoothstep(.38,.80,d);vec3 c=mix(vec3(.010,.017,.032),vec3(.055,.072,.108)*pow(e,1.4)*2.1+vec3(.003,.005,.009),th);
  c+=vec3(.20,.15,.10)*exp(-abs(y)*15.)*.34;
  for(int i=0;i<2;i++){vec3 F=i==0?uF1:uF2;float r=length((p-vec2(F.x,F.y))*vec2(1.,1.35));float k=F.z;c+=vec3(.55,.62,1.)*k*exp(-r*4.2)*(.25+2.4*pow(d,1.6))*(.5+1.1*e);c+=vec3(.42,.36,.85)*k*exp(-r*1.5)*.30*d;}
  return c;}
void main(){vec2 p=UV();p/=1.+uP*.18;vec3 c;if(p.y>uHz)c=sky(p);else{float dp=uHz-p.y;float z=.05/(dp+.012);vec2 w=vec2(p.x*z*6.,z*9.);float n=n2(w*vec2(1.,3.)+uT*vec2(.3,1.4))+.5*n2(w*vec2(2.3,7.)-uT*vec2(.4,2.2));vec2 r=vec2(p.x+(n-.75)*.05*(1.+dp*2.),uHz+dp*(.8+.9*n)+.004);c=sky(r)*(.52-.45*dp)+vec3(.004,.009,.014);}
  // дождь
  float rn=0.;for(int i=0;i<3;i++){float s=18.+float(i)*17.;vec2 q=vec2(p.x*s*2.2+p.y*s*.32,p.y*s*.16+uT*(3.2+float(i)));float h=h2(floor(q)+float(i)*13.);vec2 f=fract(q);rn+=step(.86,h)*smoothstep(.5,.35,abs(f.x-.5)*3.2)*smoothstep(0.,.25,f.y)*smoothstep(1.,.5,f.y);}
  c+=vec3(.55,.66,.85)*rn*(.018+.16*(uF1.z*exp(-length(p-uF1.xy)*1.6)+uF2.z*.4));
  o=vec4(c,1.);}`, null, 'гроза');
  const HZ = -.17, buf = new Float32Array(10 * 1600); let bolts = [], next = 1.2, thunder = [], last = '';
  const J = (r) => (Math.random() - .5) * r;
  function path(x0, y0, x1, y1, w, pow, out, depth) { let pts = [[x0, y0], [x1, y1]], amp = Math.hypot(x1 - x0, y1 - y0) * .22; for (let k = 0; k < 6 - depth; k++) { const n = [pts[0]]; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, o = J(amp); n.push([(a[0] + b[0]) / 2 - dy / L * o, (a[1] + b[1]) / 2 + dx / L * o], b); } pts = n; amp *= .54; }
    pts.forEach((p, i) => { if (!i) return; const a = pts[i - 1], u = i / pts.length; out.push([a[0], a[1], p[0], p[1], w * (1 - u * .35), pow, u]); if (depth < 2 && Math.random() < (depth ? .07 : .13) && i < pts.length * .9) { const an = Math.atan2(p[1] - a[1], p[0] - a[0]) + J(1.7), len = (.07 + Math.random() * .17) * (1 - u * .4) / (depth + 1); path(p[0], p[1], p[0] + Math.cos(an) * len, p[1] + Math.sin(an) * len, w * .5, pow * .42, out, depth + 1.0); } }); }
  function strike(x, y, mine, s, b) { const top = .5 * b.uRes[1] / b.uS, far = Math.min(1, Math.max(0, (y - HZ) / .3)), end = mine && y < HZ + .02 ? Math.max(y, HZ - .12) : HZ, km = mine ? .35 + 2.6 * (end < HZ - .01 ? (end - HZ + .12) / .12 * .5 : .55 + far * .45) : 2 + Math.random() * 3, segs = []; path(x + J(.35), Math.min(top, HZ + .56), x, end, mine ? .0036 : .0022, mine ? 1 : .55, segs, 0); bolts.push({ segs, t: 0, x, y: HZ + .33, mine, km, end }); if (bolts.length > 6) bolts.shift(); thunder.push({ at: s.t + km / .34, km, mine }); if (mine) { s.shake(.5); s.sound('zap'); last = `Молния в ${km.toFixed(1).replace('.', ',')} км. Жди гром ${(km / .34).toFixed(1).replace('.', ',')} с`; } }
  return { focus: () => [0, HZ + .02], ready: () => pr.ready(), tap(s, b) { strike(b.uM[0], b.uM[1], true, s, b); s.done(); }, draw(b, s) { const hw = b.uRes[0] / b.uS / 2; next -= s.dt; if (next < 0) { next = 1.4 + Math.random() * 2.6; strike(J(hw * 1.8), 0, false, s, b); }
    const lum = (B) => { const t = B.t; return (Math.exp(-t * 7) + .75 * Math.exp(-Math.abs(t - .16) * 26)) * (B.mine ? 1.5 : .8); }; bolts.forEach((B) => { B.t += s.dt; }); bolts = bolts.filter((B) => B.t < 1.4); const top = bolts.map((B) => [B.x, B.y, lum(B)]).sort((a, z) => z[2] - a[2]), z = [0, 0, 0];
    thunder = thunder.filter((T) => { if (T.at > s.t) return true; s.sound('thunder', T.km); if (T.mine) { last = `Гром дошёл: звук идёт 1 км почти 3 секунды`; s.shake(.25); } return false; });
    K.quad(pr, b, { uF1: top[0] || z, uF2: top[1] || z, uHz: HZ }); let n = 0; const zo = 1 + b.uP * .18; for (const B of bolts) { const L = Math.exp(-B.t * 5.5) + .8 * Math.exp(-Math.abs(B.t - .16) * 26), grow = Math.min(1, B.t / .045 + .15); if (L < .01) continue; for (const q of B.segs) { if (q[6] > grow || n >= 1500) continue; const e = q[5] * L * 9; buf.set([q[0] * zo, q[1] * zo, q[2] * zo, q[3] * zo, q[4], 0, .62, .70, 1.05, e], n++ * 10); if (q[3] > HZ) { const ry = (y) => 2 * HZ - y * .62 - HZ * .38; buf.set([q[0] * zo + J(.012), ry(q[1]) * zo, q[2] * zo + J(.012), ry(q[3]) * zo, q[4] * 2.2, 0, .4, .5, 1, e * .06], n++ * 10); } } } K.lines(buf, n, b); s.note = last; } };
});
