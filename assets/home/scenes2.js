// Сцены 4–6: океан, капля и радуга, световая волна.
window.SCENES.push((K) => { // ================= 4. Океан =================
  const pr = K.program(`uniform float uA,uTw,uFl;uniform vec4 uSh;uniform vec3 uSp;
float sea(vec2 p,int n){p*=.62;float f=1.,a=1.,s=0.,w=0.,sp=1.15,an=.4;for(int i=0;i<n;i++){vec2 d=vec2(cos(an),sin(an));float x=dot(d,p)*f+uTw*sp;float e=exp(sin(x)-1.);p-=d*e*cos(x)*a*.34;s+=e*a;w+=a;a*=.80;f*=1.21;sp*=1.075;an+=2.399;}return s/w;}
float H(vec2 p,int n){return (sea(p,n)-.46)*uA;}
float bx(vec3 p,vec3 b,float r){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
vec2 ship(vec3 p){ // корпус, рубка, мачта; второе число — материал
  p-=uSp;p.xz=rot(uSh.z)*p.xz;p.xy=rot(uSh.x)*p.xy;p.yz=rot(uSh.y)*p.yz;
  vec3 h=p;float bow=smoothstep(.1,1.05,h.x);float hz=.26*(1.-bow*bow*.96)*(1.+.35*(h.y))+.0;h.y-=.12*bow;float hull=max(max(abs(h.x)-1.05+.18*(.2-h.y),abs(h.z)-hz),max(h.y-.20,-h.y-.30))*.72;
  float cab=bx(p-vec3(-.42,.38,0),vec3(.24,.17,.15),.015),br=bx(p-vec3(-.36,.63,0),vec3(.13,.075,.135),.012);
  float ms=max(length(p.xz-vec2(-.42,0.))-.014,abs(p.y-.98)-.32),ms2=max(length(p.xz-vec2(.45,0.))-.012,abs(p.y-.48)-.34);float cr=bx(p-vec3(.32,.26,0),vec3(.20,.05,.12),.01);
  vec2 r=vec2(hull,1.);if(cab<r.x)r=vec2(cab,2.);if(br<r.x)r=vec2(br,3.);float m=min(ms,ms2);if(m<r.x)r=vec2(m,4.);if(cr<r.x)r=vec2(cr,5.);return r;}
vec3 sky(vec3 d){float y=max(d.y,0.);vec3 c=mix(vec3(.030,.058,.090),vec3(.006,.012,.030),smoothstep(0.,.45,y));vec2 q=d.xz/(y+.16);float cl=fbm(q*.55+vec2(uT*.02,0)+fbm(q*.8)*.8);
  float st=smoothstep(.25,.95,uH);vec3 md=normalize(vec3(-.50,.205,-1.));float m=max(dot(d,md),0.);float cover=smoothstep(mix(.52,.26,st),mix(.74,.60,st),cl);
  vec3 moon=vec3(1.,.96,.86)*(smoothstep(.9990,.9994,m)*5.+pow(m,420.)*.8+pow(m,26.)*.16);c+=stars(d)*(1.-cover)*(1.-st)*.7;c+=moon*(1.-cover*.88);
  c=mix(c,vec3(.050,.066,.090)*(.35+1.1*cl)+moon*.10,cover*.85);c+=vec3(.5,.58,.95)*uFl*(.25+cl);return c;}
void main(){vec2 p=UV();p/=1.+uP*.22;p=rot(uSh.x*.10)*p;vec3 ro=vec3(0.,1.15+uA*.30,4.6);vec3 d=normalize(vec3(p.x,p.y-.10-uSh.w-max(0.,uO.y-.05)*1.25,-1.35));vec3 c;
  float top=uA*.60,t=1e3;bool hit=false;if(d.y<-.001){t=max(0.,(top-ro.y)/d.y);int N=int(mix(26.,60.,uK));for(int i=0;i<N;i++){vec3 q=ro+d*t;float h=q.y-H(q.xz,int(mix(7.,10.,uK)));if(h<.002*t+.001){hit=true;break;}t+=h*.62+.001*t;if(t>90.)break;}}
  float tw=hit?t:90.;
  // корабль
  float ts=1e3;vec2 sm=vec2(0);{vec3 oc=ro-uSp;float b=dot(oc,d),q=b*b-dot(oc,oc)+2.4;if(q>0.){float s=max(0.,-b-sqrt(q));float e=-b+sqrt(q);for(int i=0;i<54;i++){vec2 r=ship(ro+d*s);if(r.x<.0012*s){ts=s;sm=r;break;}s+=r.x*.85;if(s>e)break;}}}
  vec3 lamp=uSp+vec3(-.2,1.25,.1);
  if(ts<tw){vec3 q=ro+d*ts;vec2 e=vec2(.004,0);vec3 n=normalize(vec3(ship(q+e.xyy).x-ship(q-e.xyy).x,ship(q+e.yxy).x-ship(q-e.yxy).x,ship(q+e.yyx).x-ship(q-e.yyx).x));vec3 L=normalize(vec3(-.42,.45,-.55));
    vec3 al=sm.y<1.5?vec3(.085,.016,.012):sm.y<3.5?vec3(.20,.20,.185):vec3(.20,.17,.10);vec3 l=q-uSp;l.xz=rot(uSh.z)*l.xz;l.xy=rot(uSh.x)*l.xy;if(sm.y<1.5&&l.y>.10)al=vec3(.15,.15,.14);
    c=al*(sky(n)*1.6+vec3(.60,.66,.72)*max(dot(n,L),0.)*.40+vec3(1.,.62,.25)*.55/(1.+dot(lamp-q,lamp-q)*5.)*max(0.,dot(n,normalize(lamp-q))+.3)+uFl*.9);
    float w=0.;if(sm.y>1.5&&sm.y<3.5&&abs(l.z)>.12){vec2 g=fract(vec2(l.x*9.,0.)+.2);float yy=sm.y<2.5?abs(l.y-.42):abs(l.y-.645);w=step(yy,.034)*step(.28,g.x);}c+=vec3(1.,.62,.24)*w*3.4;}
  else if(hit){vec3 q=ro+d*t;float ep=max(.012,.0035*t);int n0=int(mix(13.,24.,uK));float h=H(q.xz,n0);vec3 n=normalize(vec3(h-H(q.xz+vec2(ep,0),n0),ep,h-H(q.xz+vec2(0,ep),n0)));n=normalize(mix(n,vec3(0,1,0),smoothstep(8.,80.,t)*.75));
    float fr=.02+.98*pow(1.-max(dot(n,-d),0.),5.);vec3 r=reflect(d,n);r.y=abs(r.y);vec3 rf=sky(r);float cr=clamp((h/uA+.46)*1.25-.18,0.,1.);
    vec3 deep=vec3(.002,.013,.020),tl=vec3(.010,.105,.105);c=deep+tl*pow(cr,2.6)*(.7+.9*max(0.,dot(d,vec3(-.42,.0,-.9))))+rf*fr;
    vec3 md=normalize(vec3(-.50,.205,-1.));c+=vec3(1.,.95,.82)*pow(max(dot(r,md),0.),160.)*1.7*(1.-smoothstep(.3,1.,uH)*.75);
    float fo=smoothstep(.60,.92,cr+.18*fbm(q.xz*5.+uT*.2)-.02)*smoothstep(.10,.8,uH);fo+=smoothstep(.34,.0,abs(length((q.xz-uSp.xz)*vec2(.62,1.25))-.62))*.35*fbm(q.xz*7.-uT*.5);c=mix(c,vec3(.36,.44,.48)*(.55+uFl),clamp(fo*fbm(q.xz*9.+3.)*1.7,0.,.85));
    vec3 dl=lamp-q;c+=vec3(1.,.55,.20)*(.10/(1.+dot(dl.xz,dl.xz)*1.6))*(.4+1.6*pow(max(0.,dot(r,normalize(dl))),10.));c+=vec3(.3,.36,.6)*uFl*(.10+fr);
    c=mix(c,sky(normalize(vec3(d.x,.012,d.z))),1.-exp(-t*t*.00065));}
  else c=sky(vec3(d.x,abs(d.y),d.z));
  vec3 lp=lamp-ro;float al=dot(lp,d);c+=vec3(1.,.66,.30)*.0032/(dot(lp-d*al,lp-d*al)+.0022)*step(al,tw+.5);
  float rn=0.;for(int i=0;i<3;i++){float s=26.+float(i)*20.;vec2 q=vec2(p.x*s*2.+p.y*s*(.3+.7*uH),p.y*s*.13+uT*(3.+float(i)));float hh=h2(floor(q)+float(i)*17.);vec2 f=fract(q);rn+=step(.84,hh)*smoothstep(.5,.3,abs(f.x-.5)*3.)*smoothstep(0.,.3,f.y)*smoothstep(1.,.5,f.y);}
  c+=vec3(.5,.6,.72)*rn*(.03+.10*uFl)*smoothstep(.15,.9,uH);o=vec4(max(c,0.),1.);}`, null, 'океан');
  let tw = 3, fl = 0, nx = 2, A = 1, pitch = 0, roll = 0, sy = 0, cam = 0, maxH = 0;
  function sea(x, z) { let p = [x * .62, z * .62], f = 1, a = 1, s = 0, w = 0, sp = 1.15, an = .4; for (let i = 0; i < 7; i++) { const c = Math.cos(an), q = Math.sin(an), X = (c * p[0] + q * p[1]) * f + tw * sp, e = Math.exp(Math.sin(X) - 1), k = e * Math.cos(X) * a * .34; p[0] -= c * k; p[1] -= q * k; s += e * a; w += a; a *= .8; f *= 1.21; sp *= 1.075; an += 2.399; } return s / w; }
  return { focus: (b) => [b.phone ? 0 : .30, b.phone ? .17 : -.02], ready: () => pr.ready(), draw(b, s) { const H = s.hold; A = .55 + 3.1 * H; tw += s.dt * (.9 + .55 * H); const x = b.phone ? .1 : 1.15, z = b.phone ? -.9 : -.5, h = (u, v) => (sea(u, v) - .46) * A, k = 1 - Math.exp(-s.dt * 4.5), y0 = h(x, z), dx = h(x + .8, z) - h(x - .8, z), dz = h(x, z + .35) - h(x, z - .35); sy += (y0 + .08 - sy) * k; roll += (Math.atan2(dx, 1.6) * .85 - roll) * k; pitch += (Math.atan2(dz, .7) * .5 - pitch) * k;
    nx -= s.dt * (.3 + H * 1.4); fl *= Math.exp(-s.dt * 5); if (nx < 0) { nx = 2.4 + Math.random() * 4; if (H > .35) { fl = .5 + Math.random() * .7; s.sound('thunder', 1.6 + Math.random() * 3); } } if (H > .9 && s.active) s.done(); maxH = 1.2 + 12.5 * H; s.note = `Высота волн ${maxH.toFixed(0)} м${H > .85 ? '. Такие волны топят корабли' : ''}`;
    K.quad(pr, b, { uA: A, uTw: tw, uFl: fl, uSh: [-roll, pitch, .32, cam += (.8 * (-.225 - 1.35 * (sy - 1.15 - A * .3) / (4.6 - z) - .10) - cam) * k * .6], uSp: [x, sy, z] }); } };
});

window.SCENES.push((K) => { // ================= 5. Капля =================
  const pr = K.program(`uniform vec2 uC;uniform float uR,uBow;uniform vec2 uDir;
vec3 bgr(vec2 p){vec3 c=mix(vec3(.012,.020,.036),vec3(.030,.052,.080),smoothstep(-.6,.6,p.y));for(int k=0;k<3;k++){float s=2.4+float(k)*2.3;vec2 q=p*s+vec2(float(k)*3.7,uT*(.10+.05*float(k)));vec2 i=floor(q),f=fract(q)-.5;float r=h2(i+float(k)*9.);if(r>.62){vec2 of=(vec2(h2(i+1.7),h2(i+4.4))-.5)*.5;float l=length((f-of)*vec2(1.,.82));float R=.10+.14*h2(i+8.);c+=vec3(.20,.34,.42)*smoothstep(R,R*.86,l)*(.05+.12*smoothstep(R*.55,R,l))*(.6+.4*float(k));}}
  // радуга: 42° от точки против солнца
  vec2 a=p-vec2(uRes.x/uS*.30,-.78);float l=length(a);float x=(l-.98)/.105;if(x>-.6&&x<4.){float b=smoothstep(0.,.1,x)*smoothstep(1.,.9,x);c+=spec(mix(405.,690.,clamp(x,0.,1.)))*b*uBow*.55*(.7+.3*fbm(p*5.));c+=vec3(.05,.07,.08)*uBow*smoothstep(.3,-.6,x);float y=(l-1.30)/.15;c+=spec(mix(690.,405.,clamp(y,0.,1.)))*smoothstep(0.,.15,y)*smoothstep(1.,.85,y)*uBow*.13;}
  float rn=0.;for(int i=0;i<3;i++){float s=11.+float(i)*9.;vec2 q=vec2(p.x*s*2.,p.y*s*.22+uT*(2.2+float(i)));float h=h2(floor(q)+float(i)*21.);vec2 f=fract(q);rn+=step(.80,h)*smoothstep(.5,.3,abs(f.x-.5)*3.)*smoothstep(0.,.3,f.y)*smoothstep(1.,.5,f.y);}return c+vec3(.5,.62,.75)*rn*.05*uBow;}
void main(){vec2 p=UV(),d=(p-uC)/uR;float w=.012*sin(uT*2.1),an=atan(d.y,d.x);float l=length(d)*(1.+w*cos(2.*an)+.006*cos(3.*an+uT*3.));vec3 c;
  if(l<1.){vec3 n=vec3(d/max(length(d),1e-4)*l,sqrt(max(0.,1.-l*l)));float fr=.03+.97*pow(1.-n.z,4.);vec2 rf=-d*uR*mix(1.7,3.6,l*l*l)+uC*.2;vec3 ca=vec3(bgr(rf*.98).r,bgr(rf).g,bgr(rf*1.02).b);c=ca*1.2*(1.-l*l*l*.55);
    vec3 r=reflect(vec3(0,0,-1),n);float wd=smoothstep(.12,.0,abs(r.x+.46)-.14)*smoothstep(.12,0.,abs(r.y-.60)-.12);c+=vec3(.7,.86,1.)*wd*1.0;c+=vec3(.42,.62,.75)*fr*.55;c+=vec3(.5,.7,.8)*pow(l,18.)*.4*(.5+.5*d.y);c+=vec3(1.,.97,.9)*pow(max(0.,dot(r,normalize(vec3(-uDir,.35)))),50.)*1.4;}
  else{c=bgr(p);c+=vec3(.18,.30,.38)*exp(-(l-1.)*9.)*.25;}
  o=vec4(c,1.);}`, null, 'капля');
  const NL = 26, NB = 34, buf = new Float32Array(10 * NL * NB * 5); let ang = -.42, wide = 0, hop = 0;
  function spec(w) { let r = 0, g = 0, b = 0; if (w < 440) { r = -(w - 440) / 60; b = 1; } else if (w < 490) { g = (w - 440) / 50; b = 1; } else if (w < 510) { g = 1; b = -(w - 510) / 20; } else if (w < 580) { r = (w - 510) / 70; g = 1; } else if (w < 645) { r = 1; g = -(w - 645) / 65; } else r = 1; return [Math.max(0, r) ** .8, Math.max(0, g) ** .8, Math.max(0, b) ** .8]; }
  const refr = (dx, dy, nx, ny, e) => { const c = -(dx * nx + dy * ny), k = 1 - e * e * (1 - c * c); if (k < 0) return null; const q = e * c - Math.sqrt(k); return [e * dx + q * nx, e * dy + q * ny]; };
  return { focus: (b) => b.phone ? [0, .24] : [.36, .04], ready: () => pr.ready(), draw(b, s) { const C = this.focus(b), R = (b.phone ? .25 : .27) * (1 + b.uP * .3), k = 1 - Math.exp(-s.dt * 4), want = s.seen ? Math.max(-1.15, Math.min(.55, Math.atan2(C[1] - b.uM[1], Math.max(.12, C[0] - b.uM[0])))) : -.42 + Math.sin(s.t * .35) * .16; ang += (want - ang) * k; wide += (s.hold - wide) * k; if (s.hold > .9 && s.active) s.done(); const ux = Math.cos(ang), uy = Math.sin(ang), px = -uy, py = ux; let n = 0, best = 0; const far = 3;
    const seg = (x0, y0, x1, y1, w, c, e) => { buf[n * 10] = x0; buf[n * 10 + 1] = y0; buf[n * 10 + 2] = x1; buf[n * 10 + 3] = y1; buf[n * 10 + 4] = w; buf[n * 10 + 6] = c[0]; buf[n * 10 + 7] = c[1]; buf[n * 10 + 8] = c[2]; buf[n * 10 + 9] = e; n++; };
    const lo = mix(.80, .03, wide), hi = mix(.90, .985, wide); function mix(a, z, t) { return a + (z - a) * t; }
    for (let j = 0; j < NB; j++) { const q = (lo + (hi - lo) * j / (NB - 1)) * R, x = C[0] + px * q, y = C[1] + py * q, t = Math.sqrt(R * R - q * q), ax = x - ux * t, ay = y - uy * t; seg(ax - ux * far, ay - uy * far, ax, ay, .0016, [1, .97, .88], .20 * (1 - wide * .35));
      for (let i = 0; i < NL; i++) { const wl = 400 + 300 * i / (NL - 1), c = spec(wl), nn = 1.333 + 4 * (.5 - i / (NL - 1)) * .0125, e = .034 * (1 - wide * .30); let nx = (ax - C[0]) / R, ny = (ay - C[1]) / R; const d = refr(ux, uy, nx, ny, 1 / nn); if (!d) continue; let T = -2 * (d[0] * nx + d[1] * ny) * R, bx = ax + d[0] * T, by = ay + d[1] * T; seg(ax, ay, bx, by, .0013, c, e); nx = (bx - C[0]) / R; ny = (by - C[1]) / R; const g = d[0] * nx + d[1] * ny, r = [d[0] - 2 * g * nx, d[1] - 2 * g * ny]; T = -2 * (r[0] * nx + r[1] * ny) * R; const ex = bx + r[0] * T, ey = by + r[1] * T; seg(bx, by, ex, ey, .0013, c, e * .8); nx = (ex - C[0]) / R; ny = (ey - C[1]) / R; const u = refr(r[0], r[1], -nx, -ny, nn); if (u) { seg(ex, ey, ex + u[0] * far, ey + u[1] * far, .0015, c, e * 1.25); if (i === NL - 1) { const a = Math.acos(Math.max(-1, Math.min(1, -(u[0] * ux + u[1] * uy)))) * 180 / Math.PI; best = Math.max(best, a); } } } }
    K.quad(pr, b, { uC: C, uR: R, uBow: wide, uDir: [ux, uy] }); K.lines(buf, n, b); s.note = 'Красный выходит под углом 42° к лучу, фиолетовый 40°. Для наглядности разброс увеличен в 4 раза'; void hop; } };
});

window.SCENES.push((K) => { // ================= 6. Световая волна =================
  const bg = K.program(`uniform float uL;void main(){vec2 p=UV();float l=length(p-vec2(.0,.02));vec3 c=spec(uL)*(.035*exp(-l*2.6)+.10*exp(-l*l*60.))+vec3(.004,.006,.010);c+=vec3(1.)*uH*.05*exp(-l*3.);o=vec4(c,1.);}`, null, 'фон волны');
  const wv = K.program(`in float g;in vec4 c;void main(){o=vec4(c.rgb*c.a*exp(-g*g*2.6),1.);}`,
    `uniform float uL,uKind;uniform mat3 uV;out float g;out vec4 c;
// одна нить: волна бежит на нас, ось вдоль z
vec3 pr3(vec3 q){q=uV*(q+vec3(0,0,3.1));q.z-=2.35;return vec3(q.xy*1.25/max(.05,-q.z),q.z);}
void main(){float id=float(gl_InstanceID);bool mainW=uKind<.5;bool mg=false;float wl=uL;vec2 ax=vec2(0);float am=.34,ph=0.;float tilt=0.;
  if(mainW){mg=id>.5;am=mg?.30:.40;}else{float a=id*2.39996,r=.62+1.05*sqrt(h1(id+.3))*1.4;ax=vec2(cos(a),sin(a))*r;ph=h1(id+5.)*6.283;am=.07+.10*h1(id+2.);tilt=h1(id+8.)*6.283;wl=mix(uL,mix(400.,690.,h1(id+3.)),smoothstep(.15,.8,uH));}
  float len=wl/520.*1.5;float N=mainW?260.:150.;float v=float(gl_VertexID>>1)/N;float z=mix(2.5,-15.,v*v*.4+.6*v);float k=6.28318/len;float th=k*z-uT*5.2*1.0+ph;float s=sin(th),ds=cos(th)*k*am;
  vec2 dir=mainW?(mg?vec2(1,0):vec2(0,1)):vec2(cos(tilt),sin(tilt));vec3 P=vec3(ax+dir*s*am,z),Q=vec3(ax+dir*(sin(th-k*.02)*am),z-.02);
  vec3 a=pr3(P),b=pr3(Q);vec2 d=normalize(b.xy-a.xy+1e-6);float e=(gl_VertexID&1)==0?-1.:1.;g=e*1.5;float w=(mainW?.016:.008)/max(.4,-a.z)+.0010;
  vec3 col=spec(wl);if(mg)col=mix(col,vec3(.75,.85,1.),.62);float fade=exp(z*.13)*smoothstep(-.2,-.9,a.z);c=vec4(col,fade*(mainW?(mg?.75:2.1):.55)*(.45+.55*s*s));vec2 q=a.xy+vec2(-d.y,d.x)*e*w;gl_Position=vec4(q*uS/uRes*2.,0,a.z>-.12?2.:1.);if(a.z>-.12)gl_Position=vec4(9,9,0,1);}`, 'волна');
  const ar = K.program(`in vec4 c;in float g;void main(){o=vec4(c.rgb*c.a*(1.-g*g*.6),1.);}`, // стрелки поля: столбики от оси до волны
    `uniform float uL;uniform mat3 uV;out vec4 c;out float g;vec3 pr3(vec3 q){q=uV*(q+vec3(0,0,3.1));q.z-=2.35;return vec3(q.xy*1.25/max(.05,-q.z),q.z);}
void main(){int i=gl_InstanceID;bool mg=(i&1)==1;float n=float(i>>1);float len=uL/520.*1.5,k=6.28318/len;float z=2.2-n*.105;float s=sin(k*z-uT*5.2);float am=mg?.30:.40;vec2 dir=mg?vec2(1,0):vec2(0,1);float t=gl_VertexID<2?0.:1.;float e=(gl_VertexID&1)==0?-1.:1.;vec3 a=pr3(vec3(0,0,z)),b=pr3(vec3(dir*s*am,z));vec2 d=normalize(b.xy-a.xy+1e-6);vec2 q=mix(a.xy,b.xy,t)+vec2(-d.y,d.x)*e*(.0042/max(.3,-a.z)+.0004);g=e;vec3 col=spec(uL);if(mg)col=mix(col,vec3(.75,.85,1.),.62);c=vec4(col,(.05+.42*t)*exp(z*.16)*(mg?.45:.9)*smoothstep(-.2,-1.1,a.z));gl_Position=vec4(q*uS/uRes*2.,0,1);if(a.z>-.15)gl_Position=vec4(9,9,0,1);}`, 'стрелки');
  let wl = 532, yaw = .92, pit = .25, seenL = 999, seenH = 0;
  return { focus: (b) => [b.phone ? 0 : .02, .03], ready: () => bg.ready() && wv.ready() && ar.ready(), draw(b, s) { const hw = b.uRes[0] / b.uS / 2, k = 1 - Math.exp(-s.dt * 3.5), want = s.seen ? 400 + 290 * Math.max(0, Math.min(1, b.uM[0] / hw * .62 + .5)) : 532 + 90 * Math.sin(s.t * .3); wl += (want - wl) * k; if (s.seen && s.active) { seenL = Math.min(seenL, wl); seenH = Math.max(seenH, wl); } if ((seenH - seenL > 170 || s.hold > .9) && s.active) s.done();
    const Y = .92 + .10 * Math.sin(s.t * .17) - (s.seen ? b.uM[0] * .14 : 0) - b.uP * .5, X = .24 + .05 * Math.sin(s.t * .23) + (s.seen ? b.uM[1] * .12 : 0); yaw += (Y - yaw) * k; pit += (X - pit) * k; const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pit), sx = Math.sin(pit), V = [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy], u = { uL: wl, uV: V };
    K.quad(bg, b, u); K.blend('add'); K.instanced(wv, 302, b.phone ? 46 : 90, b, u, { uKind: 1 }); K.instanced(ar, 4, 176, b, u); K.instanced(wv, 522, 2, b, u, { uKind: 0 }); K.blend(); const f = 299792 / wl; s.note = s.hold > .5 ? 'Белый свет: все волны сразу' : `λ = ${wl.toFixed(0)} нм, ${f.toFixed(0)} триллионов колебаний в секунду`; s.tone = wl; } };
});
