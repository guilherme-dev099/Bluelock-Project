/* Blue Lock · o palco. WebGL + GLSL como base da exposição (escrito à mão, sem bibliotecas).
   Uma única tela WebGL fixa, atrás de tudo, é o espaço da galeria. O HTML por cima é só a camada acessível:
   texto real, links e foco. As imagens continuam no DOM (com alt), mas quem as pinta é o palco.
   Passes por quadro:
     1. tinta: simulação de tinta em água em baixa resolução (ping-pong de FBO; advecção por ruído de curl + impulsos do cursor/toque)
     2. fundo: papel quente com a tinta azul; nas salas escuras, névoa e um feixe de luz
     3. planos: cada retrato é um plano GL sincronizado com a sua caixa no DOM (curva com a velocidade da rolagem,
        surge por sangria de tinta, retícula no Mangá ou luz nos Olhares; onda e aberração azul sob o mouse ou o foco)
     3d. esculturas 3D (dez 2026): câmera em perspectiva real (uProj * uView * uModel) com buffer de profundidade; malhas procedurais
        com shader de tinta, aro de Fresnel, arestas e retícula na sombra. Entrada: gaiola de pentágonos + icosaedro + bola facetada em
        órbita; Sala I: peças de quebra-cabeça (ou coroa de estilhaços, fitas, bolas, conforme o atacante) que se juntam no retrato em foco;
        Sala II: túnel de linhas de velocidade, monólitos e quadros; Sala III: anéis orbitais e um prisma de luz. Uma máscara do texto
        (canvas 2D -> textura) apaga as esculturas sob o texto real, para manter o contraste AA.
     3. (planos) os retratos vivem no mesmo espaço 3D: inclinação real no foco, elevação em z, relevo por paralaxe (profundidade estimada
        da luminância + queda radial), brilho na tinta, aro de luz e uma sombra/aura em z atrás de cada um.
     4. pós: grão de filme, vinheta, aberração cromática com a velocidade e a inundação de tinta das transições
     5. corredor: na troca de sala a câmera avança em dolly por molduras em perspectiva (por cima do véu) e chega à sala nova vinda de trás
   Navegação: links internos viram uma transição de tinta (ou retícula, entre páginas do Mangá) sem recarregar o palco:
   busca a página, troca o DOM, atualiza o histórico (pushState/popstate); se algo falhar, navega normalmente.
   Sem JS, sem WebGL, com movimento reduzido ou alto contraste, nada disto roda e o site em HTML/CSS fica como está.
   Em file:// o navegador bloqueia texturas: só o fundo de tinta roda, as imagens ficam em HTML e a navegação é a normal. */
(function(){
'use strict';
var H = document.documentElement, W = window, D = document;
if (!W.requestAnimationFrame || !W.matchMedia || !H.classList.contains('js')) return;
function mm(q){ return W.matchMedia(q).matches; }
if (mm('(prefers-reduced-motion: reduce)')) { H.setAttribute('data-gl', 'reduzido'); return; }
if (mm('(forced-colors: active)')) { H.setAttribute('data-gl', 'contraste'); return; }
var TOQUE = mm('(hover: none), (pointer: coarse)');
var ARQUIVO = location.protocol === 'file:';
var SCRIPT = D.currentScript;
var RAIZ = SCRIPT ? new URL('../', SCRIPT.src).href : new URL('./', location.href).href;
var DPRMAX = Math.min(W.devicePixelRatio || 1, 1.5), escala = TOQUE ? Math.min(DPRMAX, 1.25) : DPRMAX;
function agora(){ return performance.now(); }
var st = {modo: '-'};
function relata(m){ st.modo = m; H.setAttribute('data-gl', m); }

/* ---------------- GLSL ---------------- */
var CAB = ['#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif'].join('\n') + '\n';
var COMUM = CAB + [
'varying vec2 v;',
'const vec3 AZUL=vec3(.114,.184,.639);',
'float h1(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}',
'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1.,0.)),f.x),mix(h1(i+vec2(0.,1.)),h1(i+vec2(1.,1.)),f.x),f.y);}',
'float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(17.3,9.1);a*=.5;}return s;}',
'float cinza(vec3 c){return dot(c,vec3(.299,.587,.114));}',
''].join('\n');
var VS_TELA = 'attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}';

/* 1. tinta em água: rg = impulso (codificado em 0..1), b = densidade da tinta */
var FS_SIM = COMUM + [
'uniform sampler2D uPrev;uniform float uT,uDt,uAsp,uSplatR,uSplatTinta;uniform vec4 uSplat;uniform vec3 uF0,uF1,uF2;',
'float pot(vec2 p){return fbm(p);}',
'vec2 curl(vec2 p){float e=.02;return vec2(pot(p+vec2(0.,e))-pot(p-vec2(0.,e)),-(pot(p+vec2(e,0.))-pot(p-vec2(e,0.))))/(2.*e);}',
'float gota(vec2 c,float r){vec2 d=(v-c)*vec2(uAsp,1.);return exp(-dot(d,d)/r);}',
'void main(){',
' vec4 aqui=texture2D(uPrev,v);',
' vec2 imp=aqui.xy*2.-1.;',
' vec2 p=vec2(v.x*uAsp,v.y)*2.;',
' vec2 vel=curl(p+vec2(uT*.02,-uT*.015))*.06+imp*.4;',
' vec4 s=texture2D(uPrev,v-vel*uDt*vec2(1./uAsp,1.));',
' vec2 ni=(s.xy*2.-1.)*.955;',
' float t=s.z*.994-.0035;',
' float g=gota(uSplat.xy,uSplatR);',
' ni+=uSplat.zw*g;t+=uSplatTinta*g;',
' t+=uF0.z*gota(uF0.xy,.006)+uF1.z*gota(uF1.xy,.004)+uF2.z*gota(uF2.xy,.005);',
' gl_FragColor=vec4(clamp(ni*.5+.5,0.,1.),clamp(t,0.,1.),1.);',
'}'].join('\n');

/* 2. fundo: papel e tinta; escuro (tema da página ou faixa escura da Entrada) com névoa e feixe */
var FS_FUNDO = COMUM + [
'uniform sampler2D uSim;uniform vec2 uRes,uLuz;uniform float uT,uTema,uLuzK;uniform vec4 uEsc;',
'void main(){',
' float asp=uRes.x/uRes.y;',
' vec2 px=vec2(v.x,1.-v.y)*uRes;',
' float d=texture2D(uSim,v).z;',
' float det=fbm(vec2(v.x*asp,v.y)*4.+vec2(uT*.012,0.));',
' float tinta=clamp(d*(.55+.9*det),0.,1.);',
' float fio=(1.-smoothstep(0.,.06,abs(d-.42)))*smoothstep(.05,.3,d);',
' float esc=uTema;',
' if(uEsc.w>0.){float onda=(fbm(vec2(px.x*.006,uT*.05))-.5)*uRes.y*.05;',
'  float y=px.y-uEsc.y;esc=max(esc,smoothstep(onda-3.,onda+3.,y)*smoothstep(onda-3.,onda+3.,uEsc.w-y));}',
' vec3 papel=vec3(.949,.933,.902)*(1.-(vn(px*.7)-.5)*.02);',
' vec3 cp=mix(papel,AZUL,min(tinta*.12+fio*.035,.12));',
' float dx=(v.x-uLuz.x)*asp;float w=.12+.3*(1.-v.y);',
' float feixe=exp(-dx*dx/(w*w))*uLuzK;',
' vec3 ce=vec3(.067,.063,.055)+vec3(.05,.06,.14)*tinta*.35+vec3(1.,.96,.88)*feixe*.028*(.6+.8*det);',
' gl_FragColor=vec4(mix(cp,ce,esc),1.);',
'}'].join('\n');

/* 3. planos: retrato, retícula, luz ou passe-partout */
var VS_PLANO = [
'attribute vec2 a;uniform vec4 uRect;uniform vec2 uRes;uniform float uVel,uLift,uZ;uniform mat4 uProj,uView,uRot;varying vec2 v;varying vec2 vT;',
'void main(){',
' vec2 p=uRect.xy+a*uRect.zw;',
' p.y+=sin(a.x*3.14159)*uVel;',
' p.x+=sin(a.y*3.14159)*uVel*.12;',
' vT=p/uRes;v=vec2(a.x,1.-a.y);',
' vec2 c=uRect.xy+uRect.zw*.5;',
' vec3 w=vec3(p.x-c.x,c.y-p.y,0.);',
' float bolha=sin(a.x*3.14159)*sin(a.y*3.14159);',
' w.z+=bolha*(abs(uVel)*1.5+uLift*uRect.w*.035);',
' vec3 q=(uRot*vec4(w,0.)).xyz+vec3(c.x-uRes.x*.5,uRes.y*.5-c.y,uZ);',
' gl_Position=uProj*uView*vec4(q,1.);',
'}'].join('\n');
var FS_PLANO = COMUM + [
'varying vec2 vT;',
'uniform sampler2D uA,uB,uMask;uniform vec2 uRes;uniform vec4 uCA,uCB;uniform float uP,uAOp,uH,uT,uSeed,uModo,uDim,uLuzK,uAspT,uSheen,uExp,uEscuro;uniform vec2 uM,uTam,uLuz,uVista,uLuzD;',
'float tg(sampler2D t,vec4 c,vec2 u){u=clamp(u,0.,1.);return clamp((cinza(texture2D(t,u*c.xy+c.zw).rgb)-.5)*1.05+.5,0.,1.);}',
'float prof(vec2 u,float m,float asp){float l=mix(tg(uA,uCA,u),tg(uB,uCB,u),m);float rad=1.-smoothstep(.12,.8,length((u-vec2(.5,.44))*vec2(asp,1.)));return rad*(.7+.3*(1.-l));}',
'void main(){',
' float asp=uTam.x/uTam.y;',
' if(uModo>3.5){vec2 q=(v-.5)*uTam;vec2 b=uTam*.5-vec2(uExp);float d=length(max(abs(q)-b,0.));',
'  float s=exp(-d*d/(uExp*uExp*.16));vec3 cs=mix(mix(vec3(.05,.05,.09),AZUL,.3+.3*uH),vec3(.16,.22,.7),uEscuro);',
'  s*=1.-texture2D(uMask,gl_FragCoord.xy/uRes).r;gl_FragColor=vec4(cs,s*uP*mix(.1+.1*uH,.3+.2*uH,uEscuro)*(1.-uDim));return;}',
' if(uModo>2.5){gl_FragColor=vec4(vec3(1.-(vn(v*uTam*.5)-.5)*.015),uP*(1.-uDim));return;}',
' if(uModo>1.5){',
'  float g=tg(uB,uCB,v);g=clamp((g-.5)*1.07+.5,0.,1.);',
'  float dx=(vT.x-uLuz.x)*uAspT;float w=.08+.16*vT.y;',
'  float feixe=exp(-dx*dx/(w*w));float halo=exp(-dx*dx/.3)*.28;',
'  float po=fbm(vec2(vT.x*uAspT,vT.y)*4.+vec2(uT*.05,-uT*.08));',
'  float luz=(feixe*(.75+.45*po)+halo)*uLuzK;',
'  vec3 c=vec3(g)*(.10+luz*1.05);',
'  c*=mix(vec3(.6,.66,1.),vec3(1.,.97,.93),clamp(luz,0.,1.));',
'  c+=vec3(.05,.07,.18)*feixe*po*uLuzK*(1.-g)*.5;',
'  gl_FragColor=vec4(clamp(c,0.,1.),uP);return;}',
' if(uModo>.5){',
'  vec2 px=v*uTam;mat2 R=mat2(.7071,.7071,-.7071,.7071);float dot_=6.5*uTam.x/max(uTam.x,1.)*uAspT/uAspT;',
'  float tam=max(5.,uTam.y/90.);',
'  vec2 g=R*px/tam;vec2 id=floor(g);vec2 f=fract(g)-.5;',
'  float esc=1.-tg(uB,uCB,((id+.5)*tam*R)/uTam);',
'  float fr=uP*1.6-(1.-v.y)*.45-h1(id)*.22-fbm(v*3.)*.2;',
'  float k=clamp(fr*2.4,0.,1.);float raio=sqrt(esc)*.74*k;',
'  float ponto=(1.-smoothstep(raio-.07,raio+.07,length(f)))*step(.02,raio);',
'  vec3 tinta=mix(AZUL,vec3(.09,.085,.08),smoothstep(.35,1.,k));',
'  float cheio=smoothstep(.55,1.,uP*1.25-(1.-v.y)*.25);',
'  vec4 c=mix(vec4(tinta,ponto),vec4(vec3(tg(uB,uCB,v)),1.),cheio);',
'  gl_FragColor=vec4(c.rgb,c.a*(1.-uDim));return;}',
' vec2 d=(v-uM)*vec2(asp,1.);float r=length(d)+1e-4;',
' float onda=sin(r*40.-uT*2.4)*exp(-r*4.2)*uH;',
' vec2 u=v+(d/r)*onda*.009/vec2(asp,1.);',
' float n=fbm(v*vec2(asp,1.)*3.2+uSeed);',
' float raio=length((v-vec2(.5,.45))*vec2(asp,1.));',
' float fr=mix(-.12,1.7,uP)-(n*.95+raio*.8);',
' float m=smoothstep(0.,.06,fr);',
' float borda=smoothstep(-.03,.03,fr)*(1.-smoothstep(.03,.26,fr));',
' vec2 w=vec2(fbm(v*7.+uSeed+uT*.15),fbm(v*7.-uSeed))-.5;',
' u+=w*borda*.045;',
' vec2 off=vec2(0.);for(int i=0;i<3;i++){float hh=prof(u+off,m,asp);off=uVista*(hh-.5)*.032;}',
' u+=off;',
' vec2 ab=vec2(1.,.35)*(uH*.0042+borda*.007);',
' float g=mix(tg(uA,uCA,u),tg(uB,uCB,u),m),g2=mix(tg(uA,uCA,u+ab),tg(uB,uCB,u+ab),m);',
' vec3 c=vec3(g);',
' c=mix(c,AZUL,clamp((g-g2)*2.2,0.,1.)*.9);',
' float al=mix(uAOp,1.,m);',
' float gB=tg(uB,uCB,u),ep=1.2/max(uTam.x,1.);',
' vec3 Nn=normalize(vec3(-(tg(uB,uCB,u+vec2(ep,0.))-gB)*3.,-(tg(uB,uCB,u+vec2(0.,ep*asp))-gB)*3.,1.));',
' vec3 Ld=normalize(vec3(uLuzD,.85));float sp=pow(max(dot(reflect(-Ld,Nn),vec3(0.,0.,1.)),0.),18.);',
' float gr=clamp(length(Nn.xy)*2.5,0.,1.);c+=vec3(.5,.58,1.)*sp*uSheen*gr*.35*m;',
' vec2 sd=(v-.5)*vec2(asp,1.);float bd=min(min(v.x,1.-v.x)*asp,min(v.y,1.-v.y));',
' float aro=(1.-smoothstep(0.,.035,bd))*clamp(dot(normalize(sd+1e-4),normalize(uLuzD+1e-4))*.6+.4,0.,1.)*uSheen;',
' c=mix(c,vec3(.6,.68,1.),aro*.4*m);',
' c=mix(c,AZUL*(.55+.6*n),borda*.8);al=max(al,borda*.9);',
' gl_FragColor=vec4(c,al*(1.-uDim));',
'}'].join('\n');

/* 4. pós: aberração com a velocidade, vinheta, grão e a inundação de tinta (ou retícula) das transições */
var FS_POS = COMUM + [
'uniform sampler2D uCena;uniform vec2 uRes,uO;uniform float uT,uVel,uFl,uFlModo,uTema;',
'void main(){',
' float ab=clamp(abs(uVel)*.00005,0.,.005);',
' vec3 c=vec3(texture2D(uCena,v+vec2(0.,ab)).r,texture2D(uCena,v).g,texture2D(uCena,v-vec2(0.,ab)).b);',
' vec2 q=v-.5;c*=1.-dot(q,q)*.04;',
' c+=(h1(v*uRes+fract(uT*.37)*91.)-.5)*.016;',
' if(uFl>0.){',
'  float asp=uRes.x/uRes.y;vec3 tc=vec3(.07,.075,.15);float m,borda;',
'  if(uFlModo>.5){',
'   mat2 R=mat2(.7071,.7071,-.7071,.7071);vec2 g=R*(v*uRes)/max(9.,uRes.y/70.);vec2 id=floor(g);vec2 f=fract(g)-.5;',
'   float r=clamp(uFl*1.9-h1(id)*.45-length((v-uO)*vec2(asp,1.))*.45,0.,1.)*.75;',
'   m=1.-smoothstep(r-.05,r+.05,length(f));if(r>=.74)m=1.;borda=m*(1.-smoothstep(.3,.74,r));',
'  }else{',
'   float n=fbm(v*vec2(asp,1.)*3.+uT*.1);',
'   float fr=uFl*2.3-(length((v-uO)*vec2(asp,1.))+n*.8);',
'   m=smoothstep(0.,.05,fr);borda=smoothstep(-.07,0.,fr)*(1.-m);',
'  }',
'  c=mix(c,tc,m);c=mix(c,AZUL,borda*.8);',
' }',
' gl_FragColor=vec4(c,1.);',
'}'].join('\n');

/* 5. esculturas 3D: malhas procedurais em perspectiva real (uProj * uView * uModel), tinta, aro de Fresnel,
   arestas por coordenada de borda (vE.x = 0 no contorno de cada face), retícula de mangá na sombra e máscara do texto */
var VS_3D = [
'attribute vec3 aP;attribute vec3 aN;attribute vec2 aE;',
'uniform mat4 uProj,uView,uModel;',
'varying vec3 vN,vW;varying vec2 vE;',
'void main(){vec4 w=uModel*vec4(aP,1.);vW=w.xyz;vN=(uModel*vec4(aN,0.)).xyz;vE=aE;gl_Position=uProj*uView*w;}'].join('\n');
var FS_3D = CAB + [
'varying vec3 vN,vW;varying vec2 vE;',
'uniform sampler2D uMask;uniform vec2 uRes;',
'uniform vec3 uCam,uLuzP,uBase,uAcc,uLinhaC,uRim;',
'uniform float uAlpha,uFaceA,uLW,uRet,uEsc,uT,uFog,uIri,uProtege;',
'float h1(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}',
'void main(){',
' vec3 n=normalize(vN);vec3 V=normalize(uCam-vW);',
' float nv=dot(n,V);if(nv<0.){n=-n;nv=-nv;}',
' float fres=pow(1.-nv,2.4);',
' vec3 L=normalize(uLuzP-vW);float dif=max(dot(n,L),0.);',
' vec3 Hh=normalize(L+V);float spec=pow(max(dot(n,Hh),0.),38.);',
' float linha=uLW>0.?1.-smoothstep(uLW,uLW*2.,vE.x):0.;',
' vec3 face=mix(uBase,uAcc,vE.y);',
' mat2 R=mat2(.7071,.7071,-.7071,.7071);vec2 f=fract(R*gl_FragCoord.xy/5.)-.5;',
' float somb=1.-dif;float r=sqrt(somb)*.62;float ponto=(1.-smoothstep(r-.1,r+.1,length(f)))*step(.06,r);',
' vec3 c;',
' if(uEsc<.5){',
'  c=face*(.8+.2*dif);',
'  c=mix(c,uLinhaC,ponto*uRet*somb*.55);',
'  c=mix(c,uRim,fres*.7);',
'  c+=vec3(spec*.2);',
'  c=mix(c,uLinhaC,linha);',
' }else{',
'  c=face*(.3+.6*dif)+uRim*fres*1.25+vec3(.85,.9,1.)*spec*.3;',
'  vec3 iri=.5+.5*cos(6.2832*(fres*1.3+uT*.04+vec3(0.,.33,.67)));',
'  c+=iri*fres*uIri*.45;',
'  c=mix(c,uLinhaC,linha);',
' }',
' c*=.97+.06*h1(floor(gl_FragCoord.xy*.5));',
' float a=uAlpha*max(uFaceA,max(linha,fres*.85));',
' float dist=length(uCam-vW);a*=1.-smoothstep(uFog,uFog*2.2,dist);',
' a*=1.-texture2D(uMask,gl_FragCoord.xy/uRes).r*uProtege;',
' gl_FragColor=vec4(c,clamp(a,0.,1.));',
'}'].join('\n');

/* ---------------- WebGL mínimo ---------------- */
var cv = D.createElement('canvas');
cv.id = 'palco'; cv.setAttribute('aria-hidden', 'true');
var gl = null;
try { gl = cv.getContext('webgl', {alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false}) || cv.getContext('experimental-webgl', {alpha: false, antialias: false, depth: false, stencil: false}); } catch (e) {}
if (!gl) { relata('sem-webgl'); return; }
function programa(vs, fs, nome){
  function sh(t, src){ var s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('GLSL "' + nome + '": ' + gl.getShaderInfoLog(s)); return s; }
  var p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'a'); gl.bindAttribLocation(p, 0, 'aP'); gl.bindAttribLocation(p, 1, 'aN'); gl.bindAttribLocation(p, 2, 'aE'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('GLSL "' + nome + '" (link): ' + gl.getProgramInfoLog(p));
  var c = {};
  return {p: p, u: function(n){ return n in c ? c[n] : (c[n] = gl.getUniformLocation(p, n)); }};
}
var P = {};
try {
  P.sim = programa(VS_TELA, FS_SIM, 'tinta');
  P.fundo = programa(VS_TELA, FS_FUNDO, 'fundo');
  P.plano = programa(VS_PLANO, FS_PLANO, 'planos');
  P.pos = programa(VS_TELA, FS_POS, 'pos');
} catch (e) { console.error(e.message); relata('erro-glsl'); return; }
try { P.p3 = programa(VS_3D, FS_3D, 'esculturas'); } catch (e) { P.p3 = null; console.warn(e.message); }
function unis(pr, o){
  for (var k in o) {
    var x = o[k], l = pr.u(k);
    if (l === null) continue;
    if (typeof x === 'number') gl.uniform1f(l, x);
    else if (x.length === 16) gl.uniformMatrix4fv(l, false, x);
    else if (x.length === 2) gl.uniform2f(l, x[0], x[1]);
    else if (x.length === 3) gl.uniform3f(l, x[0], x[1], x[2]);
    else gl.uniform4f(l, x[0], x[1], x[2], x[3]);
  }
}
function texUnit(pr, nome, t, i){ gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(pr.u(nome), i); }
/* geometria: triângulo de tela cheia e malha 16x16 para os planos (curvam com a rolagem) */
var bTela = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, bTela); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
var N = 16, vs = [], ix = [];
for (var y = 0; y <= N; y++) for (var x = 0; x <= N; x++) vs.push(x / N, y / N);
for (y = 0; y < N; y++) for (x = 0; x < N; x++) { var k0 = y * (N + 1) + x; ix.push(k0, k0 + 1, k0 + N + 1, k0 + 1, k0 + N + 2, k0 + N + 1); }
var bMalha = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bMalha); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vs), gl.STATIC_DRAW);
var bIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
var nIdx = ix.length;
function usaTela(){ gl.bindBuffer(gl.ARRAY_BUFFER, bTela); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); }
function usaMalha(){ gl.bindBuffer(gl.ARRAY_BUFFER, bMalha); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bIdx); }
function novaTex(w, h, dados){
  var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, dados || null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function alvo(w, h, dados){ var t = novaTex(w, h, dados), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return ok ? {t: t, f: f, w: w, h: h} : null; }
function solta(a){ if (a) { gl.deleteTexture(a.t); gl.deleteFramebuffer(a.f); } }
var VAZIO = novaTex(1, 1, new Uint8Array([0, 0, 0, 0]));

/* ---------------- tamanho, simulação e cena ---------------- */
var cw = 0, ch = 0, vw = 0, vh = 0, simA = null, simB = null, cena = null, rbProf = null, temProf = false;
function simDados(w, h){ var d = new Uint8Array(w * h * 4); for (var i = 0; i < d.length; i += 4) { d[i] = 128; d[i + 1] = 128; d[i + 2] = 0; d[i + 3] = 255; } return d; }
function dimensiona(forca){
  var w = W.innerWidth, h = W.innerHeight;
  if (!forca && w === vw && h === vh) return;
  vw = w; vh = h; cw = Math.max(1, Math.round(w * escala)); ch = Math.max(1, Math.round(h * escala));
  cv.width = cw; cv.height = ch;
  solta(cena); cena = alvo(cw, ch);
  if (cena) { /* buffer de profundidade da cena: esculturas, retratos e sombras se ocultam de verdade */
    if (rbProf) gl.deleteRenderbuffer(rbProf);
    rbProf = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rbProf); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, cw, ch);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cena.f); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbProf);
    temProf = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (!temProf) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  var s = (TOQUE ? 150 : 200) / Math.max(w, h), sw = Math.max(16, Math.round(w * s)), sh = Math.max(16, Math.round(h * s));
  if (!simA || simA.w !== sw || simA.h !== sh) { solta(simA); solta(simB); simA = alvo(sw, sh, simDados(sw, sh)); simB = alvo(sw, sh, simDados(sw, sh)); }
  if (!cena || !simA || !simB) desliga('fbo');
}

/* ---------------- texturas das imagens (cache com limite) ---------------- */
var TEX = {}, nTex = 0, semTextura = ARQUIVO, quadro = 0;
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
function textura(img){
  if (semTextura || !img || !img.complete || !img.naturalWidth) return null;
  var k = img.currentSrc || img.src, e = TEX[k];
  if (e) { e.uso = quadro; return e.t; }
  var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); }
  catch (err) { gl.deleteTexture(t); semTextura = true; soFundo('textura-bloqueada'); return null; }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  TEX[k] = {t: t, uso: quadro}; nTex++;
  if (nTex > 110) { /* solta as menos usadas */
    var ks = Object.keys(TEX).sort(function(a, b){ return TEX[a].uso - TEX[b].uso; });
    for (var i = 0; i < 30; i++) if (TEX[ks[i]].uso < quadro - 2) { gl.deleteTexture(TEX[ks[i]].t); delete TEX[ks[i]]; nTex--; }
  }
  return t;
}
function cobre(img, w, h){
  var iw = img.naturalWidth, ih = img.naturalHeight, cs = getComputedStyle(img);
  if (!iw || !ih || cs.objectFit !== 'cover') return [1, 1, 0, 0];
  var pos = (cs.objectPosition || '50% 50%').split(' '), px = parseFloat(pos[0]) / 100, py = parseFloat(pos[1]) / 100;
  if (isNaN(px)) px = .5; if (isNaN(py)) py = .5;
  var s = Math.max(w / iw, h / ih), a = w / s / iw, b = h / s / ih;
  return [a, b, (1 - a) * px, 1 - (1 - b) * py - b];
}

/* ---------------- planos: o que o palco pinta em cada página ---------------- */
var planos = [], escRect = null, focoEntrada = null, tema = 0, temaAlvo = 0, amb = .02;
function registra(){
  planos = [];
  var main = D.getElementById('conteudo');
  temaAlvo = H.classList.contains('escuro') ? 1 : 0;
  escRect = D.querySelector('.sala-escura');
  focoEntrada = D.querySelector('.quadro[data-seq]');
  amb = focoEntrada ? .05 : (temaAlvo ? .035 : .022);
  planoFicha = null;
  preparaCena();
  if (!main || semTextura) return;
  [].forEach.call(main.querySelectorAll('.ficha .retrato .moldura, .cena .img .moldura'), function(el){
    planos.push({el: el, modo: 3, rev: 0, p: 0, h: 0, dim: 0});
  });
  var pilha = main.querySelector('.quadro[data-seq] .pilha');
  if (pilha) planos.push({el: pilha, pilha: true, img: pilha.querySelector('img.on') || pilha.querySelector('img'), modo: 0, link: pilha, rev: 0, p: 1, h: 0, dim: 0, seed: Math.random() * 40});
  [].forEach.call(main.querySelectorAll('img'), function(img){
    if (pilha && pilha.contains(img)) return;
    var modo = img.closest('.faixa') ? 2 : (img.closest('.cena') ? 1 : 0);
    var pl = {el: img, img: img, modo: modo, link: img.closest('a'), parede: img.closest('.obras'), lift: img.closest('.obra') ? 1 : 0, rev: 0, p: 1, h: 0, dim: 0, seed: Math.random() * 40};
    if (!planoFicha && img.closest('.ficha')) planoFicha = pl;
    planos.push(pl);
  });
}
D.addEventListener('expo:troca', function(ev){
  var para = ev.detail && ev.detail.para;
  planos.forEach(function(pl){
    if (!pl.pilha || !para) return;
    var vai = function(){ var t = textura(para); if (!t) return; pl.A = pl.tB || null; pl.cA = pl.cB; pl.img = para; pl.tB = null; pl.p = 0; pl.seed = Math.random() * 40; ativo = agora(); };
    if (para.complete && para.naturalWidth) vai(); else para.addEventListener('load', vai, {once: true});
  });
});

/* ---------------- entrada do usuário ---------------- */
var px = -1, py = -1, pmov = -1e9, splat = null, ultPx = null, ativo = agora(), rolY = W.scrollY, vel = 0;
function marcaAtivo(){ ativo = agora(); }
W.addEventListener('pointermove', function(ev){
  var t = agora();
  if (ultPx && t - ultPx.t < 120) {
    var dt = Math.max(8, t - ultPx.t) / 1000, dx = (ev.clientX - ultPx.x) / vh / dt, dy = -(ev.clientY - ultPx.y) / vh / dt;
    var f = ev.pointerType === 'touch' ? .35 : .22;
    splat = [ev.clientX / vw, 1 - ev.clientY / vh, Math.max(-1, Math.min(1, dx * f)), Math.max(-1, Math.min(1, dy * f)), Math.min(.22, Math.hypot(dx, dy) * .05)];
  }
  ultPx = {x: ev.clientX, y: ev.clientY, t: t};
  px = ev.clientX; py = ev.clientY; pmov = t; marcaAtivo();
}, {passive: true});
W.addEventListener('pointerdown', function(ev){
  splat = [ev.clientX / vw, 1 - ev.clientY / vh, 0, 0, .35]; marcaAtivo();
  arrasto = ev.target.closest && ev.target.closest('a,button,input,select,textarea,label') ? null : {x: ev.clientX, y: ev.clientY};
}, {passive: true});
W.addEventListener('pointermove', function(ev){
  if (!arrasto || !(ev.buttons & 1 || ev.pointerType === 'touch')) return;
  giroV += (ev.clientX - arrasto.x) * .012; inclV += (ev.clientY - arrasto.y) * .006;
  giroV = Math.max(-6, Math.min(6, giroV)); inclV = Math.max(-3, Math.min(3, inclV));
  arrasto.x = ev.clientX; arrasto.y = ev.clientY;
}, {passive: true});
W.addEventListener('pointerup', function(){ arrasto = null; }, {passive: true});
W.addEventListener('pointercancel', function(){ arrasto = null; }, {passive: true});
W.addEventListener('scroll', marcaAtivo, {passive: true});
D.addEventListener('focusin', marcaAtivo);

/* ---------------- transições entre salas ---------------- */
var fl = 0, flAlvo = 0, flVel = 1, flModo = 0, flO = [.5, .5], navegando = false, navId = 0;
var caminho = location.pathname;
var manga = /(?:^|\/)(?:ler|cap-\d+)\.html$/;
function interno(a){
  if (!a || a.target && a.target !== '_self' || a.hasAttribute('download')) return null;
  var u; try { u = new URL(a.href, location.href); } catch (e) { return null; }
  if (u.origin !== location.origin || u.href.indexOf(RAIZ) !== 0) return null;
  if (!/\.html$|\/$/.test(u.pathname)) return null;
  if (u.pathname === location.pathname && u.hash) return null;
  return u;
}
function espera(cond){ return new Promise(function(ok){ (function t(){ if (cond()) ok(); else setTimeout(t, 30); })(); }); }
function vai(url, opc){
  opc = opc || {};
  var id = ++navId;
  navegando = true;
  if (!opc.pop) { try { history.replaceState({palco: 1, y: W.scrollY}, '', location.href); } catch (e) {} }
  flModo = (manga.test(location.pathname) && manga.test(url.pathname)) ? 1 : 0;
  flO = opc.o || [.5, .5]; flAlvo = 1; flVel = 1 / .38; fase = 1; dirV = flO[0] < .5 ? -1 : 1; marcaAtivo();
  H.classList.add('gl-saindo');
  var doc = null, falhou = false;
  fetch(url.href, {credentials: 'same-origin'}).then(function(r){
    if (!r.ok) throw new Error(r.status);
    return r.text();
  }).then(function(txt){
    doc = new DOMParser().parseFromString(txt, 'text/html');
    if (!doc.getElementById('conteudo') || doc.querySelector('meta[http-equiv="refresh"]')) throw new Error('sem conteúdo');
  }).catch(function(){ falhou = true; });
  espera(function(){ return (doc || falhou) && fl >= .999; }).then(function(){
    if (id !== navId) return;
    if (falhou) { location.href = url.href; return; }
    if (!opc.pop) history.pushState({palco: 1, y: 0}, '', url.href);
    troca(doc);
    fase = 2;
    var y = opc.pop && opc.y ? opc.y : 0;
    if (url.hash && !opc.pop) { var alvoH = D.getElementById(decodeURIComponent(url.hash.slice(1))); if (alvoH) y = alvoH.getBoundingClientRect().top + W.scrollY; }
    W.scrollTo({top: y, left: 0, behavior: 'instant'}); rolY = W.scrollY;
    tema = temaAlvo;
    setTimeout(function(){
      if (id !== navId) return;
      flAlvo = 0; flVel = 1 / .45; navegando = false;
    }, 50);
  });
}
function troca(doc){
  if (W.EXPO) W.EXPO.encerra();
  var manter = function(el){ return el === cv || el.id === 'palco-aviso' || el.tagName === 'SCRIPT'; };
  [].slice.call(D.body.children).forEach(function(el){ if (!manter(el)) el.remove(); });
  var ref = D.body.querySelector('script');
  [].slice.call(doc.body.children).forEach(function(el){ if (el.tagName !== 'SCRIPT') D.body.insertBefore(D.adoptNode(el), ref); });
  D.title = doc.title;
  var manterCls = ['js', 'gl-base', 'gl-planos', 'gl-saindo'].filter(function(c){ return H.classList.contains(c); });
  H.className = (doc.documentElement.className + ' ' + manterCls.join(' ')).trim();
  ['meta[name="description"]', 'meta[name="theme-color"]', 'meta[name="robots"]', 'link[rel="canonical"]', 'meta[property="og:title"]', 'meta[property="og:description"]', 'meta[property="og:image"]'].forEach(function(s){
    var a = D.head.querySelector(s), b = doc.head.querySelector(s);
    if (a && b) a.outerHTML = b.outerHTML; else if (a && !b) a.remove(); else if (!a && b) D.head.appendChild(D.importNode(b, true));
  });
  if (W.EXPO) W.EXPO.inicia();
  registra();
  var main = D.getElementById('conteudo');
  if (main) { main.setAttribute('tabindex', '-1'); main.focus({preventScroll: true}); }
  aviso.textContent = 'Página: ' + doc.title;
  caminho = location.pathname;
}
var aviso = D.createElement('p');
aviso.id = 'palco-aviso'; aviso.className = 'sr'; aviso.setAttribute('aria-live', 'polite');
function ligaNavegacao(){
  if (ARQUIVO || !W.fetch || !W.DOMParser || !history.pushState) return;
  try { history.scrollRestoration = 'manual'; history.replaceState({palco: 1, y: W.scrollY}, '', location.href); } catch (e) { return; }
  D.addEventListener('click', function(ev){
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || !ligado) return;
    var a = ev.target.closest && ev.target.closest('a[href]'), u = interno(a);
    if (!u) return;
    ev.preventDefault();
    if (navegando && u.href === location.href) return;
    vai(u, {o: [ev.clientX ? ev.clientX / vw : .5, ev.clientX ? 1 - ev.clientY / vh : .5]});
  });
  W.addEventListener('popstate', function(ev){
    if (location.pathname === caminho && !navegando) return; /* só mudou o #hash */
    if (!ligado) { location.reload(); return; }
    vai(new URL(location.href), {pop: true, y: ev.state && ev.state.y});
  });
}

/* ---------------- 3D: matemática, malhas procedurais, máscara do texto e as esculturas de cada sala ----------------
   Unidades do mundo = pixels da tela WebGL. Com a câmera em repouso em (0, 0, Dist), o plano z = 0 coincide pixel a pixel
   com o DOM: os retratos ficam nítidos e alinhados às caixas reais; o que está atrás (z < 0) ou à frente (z > 0) ganha perspectiva. */
function m4mul(a, b){ var r = new Float32Array(16); for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) r[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3]; return r; }
function m4t(x, y, z){ return [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1]; }
function m4s(x, y, z){ if (y === undefined) { y = x; z = x; } return [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1]; }
function m4x(a){ var c = Math.cos(a), s = Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; }
function m4y(a){ var c = Math.cos(a), s = Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; }
function m4z(a){ var c = Math.cos(a), s = Math.sin(a); return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; }
function m4p(fy, asp, n, f){ var t = 1 / Math.tan(fy / 2), nf = 1 / (n - f); return [t / asp,0,0,0, 0,t,0,0, 0,0,(f + n) * nf,-1, 0,0,2 * f * n * nf,0]; }
function modelo(p, rx, ry, rz, s){
  var M = m4mul(m4t(p[0], p[1], p[2]), m4mul(m4y(ry), m4mul(m4x(rx), m4z(rz))));
  return m4mul(M, typeof s === 'number' ? m4s(s) : m4s(s[0], s[1], s[2]));
}
var ID4 = m4s(1);
function vsub(a, b){ return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vadd(a, b){ return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vmul(a, s){ return [a[0] * s, a[1] * s, a[2] * s]; }
function vdot(a, b){ return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vcross(a, b){ return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function vlen(a){ return Math.hypot(a[0], a[1], a[2]); }
function vnrm(a){ var l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function suave(x){ x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
function fr(x){ return x - Math.floor(x); }

/* construtor de malha: posição (3), normal (3), borda e (0 no contorno da face, 1 no centro) e tipo k (0 face, 1 acento) */
function Malha(){
  var d = [];
  function v(p, n, e, k){ d.push(p[0], p[1], p[2], n[0], n[1], n[2], e, k); }
  return {d: d, v: v, poli: function(pts, k, n){
    var c = [0, 0, 0], L = pts.length, i;
    for (i = 0; i < L; i++) c = vadd(c, pts[i]); c = vmul(c, 1 / L);
    if (!n) { n = vnrm(vcross(vsub(pts[1], pts[0]), vsub(pts[2], pts[0]))); if (vdot(n, c) < 0) n = vmul(n, -1); }
    for (i = 0; i < L; i++) { v(pts[i], n, 0, k); v(pts[(i + 1) % L], n, 0, k); v(c, n, 1, k); }
  }};
}
function emVolta(eixo, pts){
  var u = vnrm(vcross(eixo, Math.abs(eixo[0]) < .9 ? [1, 0, 0] : [0, 1, 0])), w = vcross(eixo, u);
  return pts.slice().sort(function(a, b){ return Math.atan2(vdot(a, w), vdot(a, u)) - Math.atan2(vdot(b, w), vdot(b, u)); });
}
var PHI = (1 + Math.sqrt(5)) / 2;
var IV = [[-1,PHI,0],[1,PHI,0],[-1,-PHI,0],[1,-PHI,0],[0,-1,PHI],[0,1,PHI],[0,-1,-PHI],[0,1,-PHI],[PHI,0,-1],[PHI,0,1],[-PHI,0,-1],[-PHI,0,1]].map(vnrm);
var ARESTA = vlen(vsub(IV[0], IV[1])), VIZ = IV.map(function(){ return []; }), IF = [];
(function(){
  var i, j, k, viz = function(a, b){ return Math.abs(vlen(vsub(IV[a], IV[b])) - ARESTA) < 1e-4; };
  for (i = 0; i < 12; i++) for (j = i + 1; j < 12; j++) if (viz(i, j)) { VIZ[i].push(j); VIZ[j].push(i); }
  for (i = 0; i < 12; i++) for (j = i + 1; j < 12; j++) for (k = j + 1; k < 12; k++) if (viz(i, j) && viz(j, k) && viz(i, k)) IF.push([i, j, k]);
})();
function icosaedro(){ var m = Malha(); IF.forEach(function(f){ m.poli([IV[f[0]], IV[f[1]], IV[f[2]]], 0); }); return m; }
function dodecaedro(){ /* a gaiola de pentágonos (dual do icosaedro) */
  var m = Malha(), cen = IF.map(function(f){ return vnrm(vadd(vadd(IV[f[0]], IV[f[1]]), IV[f[2]])); });
  IV.forEach(function(p, i){ var pts = []; IF.forEach(function(f, j){ if (f.indexOf(i) >= 0) pts.push(cen[j]); }); m.poli(emVolta(p, pts), 0); });
  return m;
}
function bolaMalha(){ /* icosaedro truncado: 12 pentágonos de tinta (k = 1) e 20 hexágonos de papel (k = 0) */
  var m = Malha(), t = function(a, b, s){ return vadd(a, vmul(vsub(b, a), s)); }, R = vlen(t(IV[0], IV[1], 1 / 3)), es = function(p){ return vmul(p, 1 / R); };
  IF.forEach(function(f){ var a = IV[f[0]], b = IV[f[1]], c = IV[f[2]];
    m.poli([t(a, b, 1 / 3), t(a, b, 2 / 3), t(b, c, 1 / 3), t(b, c, 2 / 3), t(c, a, 1 / 3), t(c, a, 2 / 3)].map(es), 0); });
  IV.forEach(function(p, i){ m.poli(emVolta(p, VIZ[i].map(function(j){ return es(t(p, IV[j], 1 / 3)); })), 1); });
  return m;
}
function bipiramide(n, h, r, jit){ /* estilhaço (Rin) ou prisma de luz (Olhares) */
  var m = Malha(), anel = [], i;
  for (i = 0; i < n; i++) { var a = i / n * Math.PI * 2, rr = r * (1 + Math.sin(i * 12.9898) * .5 * jit); anel.push([Math.cos(a) * rr, Math.cos(i * 7.1) * jit * h * .15, Math.sin(a) * rr]); }
  for (i = 0; i < n; i++) { var p = anel[i], q = anel[(i + 1) % n]; m.poli([[0, h, 0], q, p], 0); m.poli([[0, -h * .55, 0], p, q], 1); }
  return m;
}
function placa(n, e){ /* placa poligonal extrudada (pentágono) */
  var m = Malha(), cima = [], baixo = [], i;
  for (i = 0; i < n; i++) { var a = i / n * Math.PI * 2 + Math.PI / 2; cima.push([Math.cos(a), Math.sin(a), e]); baixo.push([Math.cos(a), Math.sin(a), -e]); }
  m.poli(cima, 1, [0, 0, 1]); m.poli(baixo.slice().reverse(), 1, [0, 0, -1]);
  for (i = 0; i < n; i++) m.poli([baixo[i], baixo[(i + 1) % n], cima[(i + 1) % n], cima[i]], 0);
  return m;
}
function caixa(){
  var m = Malha();
  [[[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]], [[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,-1,-1]], [[-1,1,-1],[-1,1,1],[1,1,1],[1,1,-1]],
   [[-1,-1,1],[-1,-1,-1],[1,-1,-1],[1,-1,1]], [[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]], [[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1]]].forEach(function(q){ m.poli(q, 0); });
  return m;
}
function pecaQC(){ /* peça de quebra-cabeça de verdade (Isagi): quadrado com encaixes (círculo + pescoço) para fora e para dentro, extrudada; laterais azuis */
  var m = Malha(), t = .12, h = .5, cont = [], i, j, A = TOQUE ? 12 : 18;
  var lados = [[[-h, -h], [1, 0], [0, -1], 1], [[h, -h], [0, 1], [1, 0], -1], [[h, h], [-1, 0], [0, 1], 1], [[-h, h], [0, -1], [-1, 0], -1]];
  lados.forEach(function(L){
    var o = L[0], T = L[1], N = L[2], s = L[3], pt = function(x, y){ return [o[0] + (x + h) * T[0] + y * s * N[0], o[1] + (x + h) * T[1] + y * s * N[1]]; };
    cont.push(pt(-h, 0)); cont.push(pt(-.09, 0));
    for (j = 0; j <= A; j++) { var th = (220 - 260 * j / A) * Math.PI / 180; cont.push(pt(.135 * Math.cos(th), .17 + .135 * Math.sin(th))); }
    cont.push(pt(.09, 0));
  });
  var S = cont.length;
  for (i = 0; i < S; i++) {
    var p = cont[i], q = cont[(i + 1) % S], dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (dl < 1e-6) continue;
    var nn = [(q[1] - p[1]) / dl, -(q[0] - p[0]) / dl, 0];
    m.v([p[0], p[1], t], [0, 0, 1], 0, 0); m.v([q[0], q[1], t], [0, 0, 1], 0, 0); m.v([0, 0, t], [0, 0, 1], 1, 0);
    m.v([q[0], q[1], -t], [0, 0, -1], 0, 0); m.v([p[0], p[1], -t], [0, 0, -1], 0, 0); m.v([0, 0, -t], [0, 0, -1], 1, 0);
    m.v([p[0], p[1], t], nn, 1, 1); m.v([p[0], p[1], -t], nn, 1, 1); m.v([q[0], q[1], t], nn, 1, 1);
    m.v([q[0], q[1], t], nn, 1, 1); m.v([p[0], p[1], -t], nn, 1, 1); m.v([q[0], q[1], -t], nn, 1, 1);
  }
  return m;
}
function fitaMalha(){ /* fita torcida num nó tórico (2,3): o drible orgânico do Bachira */
  var m = Malha(), S = TOQUE ? 140 : 220, w = .13, anel = [], i;
  var P_ = function(t){ var r = .62 + .26 * Math.cos(3 * t); return [r * Math.cos(2 * t), r * Math.sin(2 * t), .3 * Math.sin(3 * t)]; };
  for (i = 0; i <= S; i++) {
    var t = i / S * Math.PI * 2, C = P_(t), T = vnrm(vsub(P_(t + .001), P_(t - .001))), B = vnrm(vcross(T, vnrm(C))), Nn = vcross(B, T), tw = t * 1.5;
    var Wd = vadd(vmul(B, Math.cos(tw)), vmul(Nn, Math.sin(tw)));
    anel.push({c: C, w: Wd, n: vnrm(vcross(T, Wd))});
  }
  for (i = 0; i < S; i++) {
    var a = anel[i], b = anel[i + 1], aL = vsub(a.c, vmul(a.w, w)), aR = vadd(a.c, vmul(a.w, w)), bL = vsub(b.c, vmul(b.w, w)), bR = vadd(b.c, vmul(b.w, w));
    m.v(aL, a.n, 0, 0); m.v(a.c, a.n, 1, 0); m.v(bL, b.n, 0, 0); m.v(bL, b.n, 0, 0); m.v(a.c, a.n, 1, 0); m.v(b.c, b.n, 1, 0);
    m.v(a.c, a.n, 1, 1); m.v(aR, a.n, 0, 1); m.v(b.c, b.n, 1, 1); m.v(b.c, b.n, 1, 1); m.v(aR, a.n, 0, 1); m.v(bR, b.n, 0, 1);
  }
  return m;
}
function toro(rm){ /* anel orbital (Olhares) */
  var m = Malha(), U = TOQUE ? 72 : 120, V = 8, i, j;
  var P_ = function(u, v){ var cu = Math.cos(u), su = Math.sin(u), cv = Math.cos(v), sv = Math.sin(v); return {p: [(1 + rm * cv) * cu, (1 + rm * cv) * su, rm * sv], n: [cv * cu, cv * su, sv]}; };
  for (i = 0; i < U; i++) for (j = 0; j < V; j++) {
    var a = P_(i / U * Math.PI * 2, j / V * Math.PI * 2), b = P_((i + 1) / U * Math.PI * 2, j / V * Math.PI * 2),
        c = P_((i + 1) / U * Math.PI * 2, (j + 1) / V * Math.PI * 2), d = P_(i / U * Math.PI * 2, (j + 1) / V * Math.PI * 2);
    [a, b, c, a, c, d].forEach(function(q){ m.v(q.p, q.n, 1, 0); });
  }
  return m;
}
var MAL = null;
function sobe(m){ var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.d), gl.STATIC_DRAW); return {b: b, n: m.d.length / 8}; }
function malhas(){
  MAL = {gaiola: sobe(dodecaedro()), icosa: sobe(icosaedro()), bola: sobe(bolaMalha()), peca: sobe(pecaQC()), cristal: sobe(bipiramide(6, 1.6, .36, .25)),
         prisma: sobe(bipiramide(3, 1.3, .72, 0)), fita: sobe(fitaMalha()), toro: sobe(toro(.012)), toroG: sobe(toro(.03)), caixa: sobe(caixa()), pent: sobe(placa(5, .16))};
}

/* desenho de um objeto 3D */
var malhaAtual = null, nObj = 0;
function usa3D(m){
  if (malhaAtual === m) return; malhaAtual = m; gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
}
function fim3D(){ malhaAtual = null; gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2); }
var PAPEL = [.95, .935, .905], TINTA = [.09, .085, .08], AZ = [.114, .184, .639], ARO = [.3, .4, .92], AROE = [.16, .24, .8];
function obj(m, M, s){
  usa3D(m);
  if (s.add) gl.blendFunc(gl.SRC_ALPHA, gl.ONE); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(!!s.op);
  unis(P.p3, {uModel: M, uBase: s.base || PAPEL, uAcc: s.acc || s.base || PAPEL, uLinhaC: s.linha || TINTA, uRim: s.rim || ARO, uAlpha: s.a === undefined ? 1 : s.a,
    uFaceA: s.fa === undefined ? 1 : s.fa, uLW: s.lw || 0, uRet: s.ret || 0, uIri: s.iri || 0, uEsc: s.esc || 0, uFog: s.fog || Dist * 3});
  gl.drawArrays(gl.TRIANGLES, 0, m.n); nObj++;
}
function moldura(C, w, h, bt, rz, ry, est){ /* quadro retangular de quatro barras (corredor e quadros do Mangá) */
  var base = m4mul(m4t(C[0], C[1], C[2]), m4mul(m4y(ry), m4z(rz)));
  obj(MAL.caixa, m4mul(base, m4mul(m4t(0, h, 0), m4s(w + bt, bt, bt * 1.6))), est);
  obj(MAL.caixa, m4mul(base, m4mul(m4t(0, -h, 0), m4s(w + bt, bt, bt * 1.6))), est);
  obj(MAL.caixa, m4mul(base, m4mul(m4t(-w, 0, 0), m4s(bt, h - bt, bt * 1.6))), est);
  obj(MAL.caixa, m4mul(base, m4mul(m4t(w, 0, 0), m4s(bt, h - bt, bt * 1.6))), est);
}

/* câmera: repouso em (0, 0, Dist); nas transições, avança pelo corredor (ida) e chega à sala nova vindo de trás (volta) */
var Dist = 1000, PROJ = ID4, VIEW = ID4, CAM = [0, 0, 1000], fase = 0, dirV = 1;
function camera(){
  Dist = ch * 1.1;
  PROJ = m4p(2 * Math.atan(ch * .5 / Dist), cw / ch, Dist * .03, Dist * 8);
  var e = fase ? suave(fl) : 0, cz = fase === 2 ? e * .9 * Dist : -e * .7 * Dist;
  var cx = (flO[0] - .5) * cw * .16 * e, cy = (flO[1] - .5) * ch * .16 * e, roll = .05 * e * dirV;
  CAM = [cx, cy, Dist + cz];
  VIEW = m4mul(m4z(-roll), m4t(-CAM[0], -CAM[1], -CAM[2]));
}

/* máscara do texto: nenhuma escultura escurece ou clareia o fundo sob o texto real (contraste AA garantido) */
var mc = D.createElement('canvas'), mctx = null, MASC = novaTex(1, 1, new Uint8Array([0, 0, 0, 255])), mascT = -1e9, mascY = -1, textos = [];
try { mctx = mc.getContext('2d'); } catch (e) {}
var SEL_TXT = 'main h1,main h2,main h3,main p,main dt,main dd,main figcaption,main blockquote,main cite,main .rotulo,main .leg,main .entrar,main .pausa,main .num,main .n,main .vizinhos,.topo .marca,.topo .salas-nav a,.rodape';
function mascara(t){
  if (!mctx) return;
  var y = W.scrollY;
  if (t - mascT < 250 && y === mascY) return;
  mascT = t; mascY = y;
  var k = 6, w = Math.max(1, Math.ceil(vw / k)), h = Math.max(1, Math.ceil(vh / k));
  if (mc.width !== w || mc.height !== h) { mc.width = w; mc.height = h; }
  mctx.filter = 'none'; mctx.fillStyle = '#000'; mctx.fillRect(0, 0, w, h);
  mctx.fillStyle = '#fff';
  var rs = [];
  for (var i = 0; i < textos.length; i++) {
    var r = textos[i].getBoundingClientRect();
    if (!r.width || r.bottom < -20 || r.top > vh + 20) continue;
    rs.push([(r.left - 10) / k, (r.top - 8) / k, (r.width + 20) / k, (r.height + 16) / k]);
  }
  /* halo borrado por fora e o retângulo cheio por dentro: sob o texto a escultura some por inteiro */
  mctx.filter = 'blur(2px)'; rs.forEach(function(q){ mctx.fillRect(q[0] - 1, q[1] - 1, q[2] + 2, q[3] + 2); });
  mctx.filter = 'none'; rs.forEach(function(q){ mctx.fillRect(q[0], q[1], q[2], q[3]); });
  gl.bindTexture(gl.TEXTURE_2D, MASC);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mc); } catch (e) { mctx = null; }
}

/* cada sala tem a sua escultura */
var sem3d = false, cena3d = 'nada', pecas = [], foco3d = null, planoFicha = null, conv3d = 0, giro = 0, giroV = 0, incl = 0, inclV = 0, parS = [0, 0], arrasto = null;
var motivo = 'peca', tunelGiro = 0, tunelAlvo = 0;
var MOT = {rin: 'cristal', sae: 'cristal', kaiser: 'cristal', barou: 'cristal', shidou: 'cristal', karasu: 'cristal', bachira: 'fita', chigiri: 'fita', 'alexis-ness': 'fita', nagi: 'bola', reo: 'bola', kunigami: 'bola'};
var MALHA_DE = {peca: 'peca', cristal: 'cristal', fita: 'fita', bola: 'bola'};
var EST = {
  peca: {op: 1, base: [.87, .89, .97], acc: AZ, linha: [.07, .08, .2], lw: .035, ret: .75},
  cristal: {op: 1, base: [.8, .84, .99], acc: [.62, .7, .98], linha: [.06, .08, .3], lw: .04, ret: .35},
  fita: {op: 1, base: PAPEL, acc: AZ, linha: TINTA, lw: .12, ret: .5},
  bola: {op: 1, base: PAPEL, acc: [.07, .09, .28], linha: TINTA, lw: .05, ret: .9}
};
function slug(h){ var m = /([^\/]+)\.html/.exec(h || ''); return m ? m[1] : ''; }
function preparaCena(){
  var pag = slug(location.pathname) || 'index', main = D.getElementById('conteudo');
  cena3d = focoEntrada ? 'entrada' : /^(ler|cap-\d+)$/.test(pag) ? 'manga' : pag === 'olhares' ? 'olhares' :
    (main && (main.querySelector('.obras') || main.querySelector('.ficha'))) ? 'retratos' : 'colofao';
  motivo = MOT[pag] || 'peca';
  var n = cena3d === 'retratos' ? (TOQUE ? 6 : (main.querySelector('.ficha') ? 8 : 11)) : 0;
  pecas = []; conv3d = 0; foco3d = null;
  for (var i = 0; i < n; i++) pecas.push({h: [Math.random() * 2 - 1, Math.random() * 2 - 1, -.55 + Math.random() * .6], sd: Math.random() * 100, sp: .4 + Math.random() * .8,
    p: null, v: [0, 0, 0], tipo: motivo, sc: 0, tam: 0, r: [Math.random() * 6, Math.random() * 6, Math.random() * 6], ri: [Math.random() - .5, Math.random() - .5, Math.random() - .5]});
  textos = [].slice.call(D.querySelectorAll(SEL_TXT)); mascT = -1e9;
  if (cena3d === 'manga') tunelAlvo += .55;
}
function mundo(r){ return {x: (r.left + r.width / 2) * escala - cw / 2, y: ch / 2 - (r.top + r.height / 2) * escala, s: Math.max(r.width, r.height) * escala, w: r.width * escala, h: r.height * escala}; }
function desenha3D(t, T, dt){
  nObj = 0;
  if (!P.p3 || !MAL || sem3d) { if (temProf) { gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); } return; }
  var voo = suave(fl / .35);
  gl.useProgram(P.p3.p);
  unis(P.p3, {uProj: PROJ, uView: VIEW, uCam: CAM, uRes: [cw, ch], uT: T, uProtege: 1 - voo, uLuzP: [-cw * .6, ch * .9, Dist * 1.3]});
  texUnit(P.p3, 'uMask', MASC, 0);
  gl.enable(gl.BLEND);
  if (temProf) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); }
  if (cena3d === 'entrada') cenaEntrada(T, dt);
  else if (cena3d === 'retratos') cenaRetratos(t, T, dt);
  else if (cena3d === 'manga') cenaManga(T, dt);
  else if (cena3d === 'olhares') cenaOlhares(T, dt);
  else if (cena3d === 'colofao') cenaColofao(T);
  fim3D();
  gl.depthMask(true); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}
/* Entrada: gaiola de pentágonos (dodecaedro) com um icosaedro por dentro, atrás do retrato; a bola facetada orbita
   passando à frente e atrás do retrato (profundidade real); placas pentagonais soltas. Responde a mouse, arrasto e rolagem. */
function cenaEntrada(T, dt){
  var pil = focoEntrada.querySelector('.pilha') || focoEntrada, r = pil.getBoundingClientRect();
  if (r.bottom < -r.height * .9) return;
  var o = mundo(r), s = o.s;
  giroV *= Math.exp(-dt * 1.6); giro += dt * .1 + giroV * dt; incl += inclV * dt; inclV *= Math.exp(-dt * 1.6); incl *= Math.exp(-dt * .6);
  var rolar = W.scrollY * .0012, resp = 1 + .035 * Math.sin(T * .7);
  var cx = o.x - parS[0] * s * .05, cy = o.y + parS[1] * s * .04, R = s * .98 * resp, C = [cx, cy, -R * .5];
  var rx = .42 + parS[1] * .3 + rolar + incl, ry = giro + parS[0] * .45;
  var ang = T * .3 + giro * .5, ca = Math.cos(ang), sa = Math.sin(ang), B = [cx + ca * s * .8 + sa * s * .42, cy - ca * s * .1 + sa * s * .3, sa * s * .55]; /* à frente só pelo canto superior direito */
  obj(MAL.bola, modelo(B, T * .5 + rolar * 2, T * .7 + giro, .3, s * .15), {op: 1, base: PAPEL, acc: [.07, .09, .28], linha: TINTA, lw: .05, ret: .9});
  for (var i = 0; i < 5; i++) {
    var a = T * (.12 + i * .02) + i * 1.2566 + giro * .3, rr = s * (.8 + .1 * Math.sin(T * .3 + i));
    obj(MAL.pent, modelo([cx + Math.cos(a) * rr, cy + Math.sin(a * 1.3 + i) * s * .45, -s * .2 - Math.abs(Math.sin(a)) * rr * .5], T * .4 + i, T * .3 + i * 2, i, s * .045),
      {op: 1, base: PAPEL, acc: AZ, linha: TINTA, lw: .06, ret: .6});
  }
  obj(MAL.icosa, modelo(C, -rx * .7, -ry * 1.3 + 1, .2, R * .62), {base: [.88, .9, .98], linha: [.18, .26, .7], a: .5, fa: .03, lw: .03});
  obj(MAL.gaiola, modelo(C, rx, ry, 0, R), {base: [.9, .91, .97], linha: [.1, .15, .5], a: .66, fa: .04, lw: .028});
}
/* Sala I: peças que vagam devagar, convergem em formação em volta do retrato em foco (ou do cursor) e se espalham com a rolagem.
   Cada atacante tem um motivo: quebra-cabeça (Isagi e padrão), coroa de estilhaços (Rin, Sae, Kaiser...), fitas (Bachira...), bolas (Nagi, Reo...). */
function formacao(tipo, i, N, o, T){
  var a = i / N * Math.PI * 2, s = o.s * .5, b;
  if (tipo === 'cristal') { b = a + T * .35; return [o.x + Math.cos(b) * s * .95, o.y + o.h * .5 - s * .06 + Math.sin(T * 1.3 + i) * s * .03, Math.sin(b) * s * .6]; }
  if (tipo === 'fita') { b = a * 1.5 + T * .7; return [o.x + Math.cos(b) * s * 1.2, o.y + ((i + .5) / N - .5) * o.h * 1.05, Math.sin(b) * s * .6]; }
  if (tipo === 'bola') { b = a + T * .45; var x = Math.cos(b) * s * 1.3, z = Math.sin(b) * s * 1.3, k = i % 3 - 1; return [o.x + x, o.y + k * s * .45 + z * k * .15, z * .5]; }
  b = a + T * .1; var cb = Math.cos(b), sb = Math.sin(b), q = Math.max(Math.abs(cb) / (o.w * .5), Math.abs(sb) / (o.h * .5)) || 1; /* contorno do quadro, peças meio atrás dele */
  return [o.x + cb / q + cb * s * .07, o.y + sb / q + sb * s * .07, -s * .12 + Math.sin(b * 3 + T * .5) * s * .1];
}
function cenaRetratos(t, T, dt){
  var f = foco3d || planoFicha, o = null, mot = motivo;
  if (f && f.r && f.el.isConnected && f.r.bottom > -60 && f.r.top < vh + 60) { o = mundo(f.r); if (f !== planoFicha && f.link) mot = MOT[slug(f.link.getAttribute('href'))] || 'peca'; }
  conv3d += ((o ? 1 : 0) - conv3d) * Math.min(1, dt * 2.5);
  var rato = !TOQUE && t - pmov < 3000 && px >= 0, cur = rato ? [px * escala - cw / 2, ch / 2 - py * escala, 0] : null;
  var N = pecas.length, imp = Math.min(Math.abs(vel) * escala * 18, 2400), sBase = Math.min(cw, ch) * .034, k = 1 - Math.exp(-dt * (o ? 2.6 : 1.1));
  for (var i = 0; i < N; i++) {
    var q = pecas[i];
    if (q.tipo !== mot && q.sc < .03) q.tipo = mot;
    q.sc += ((q.tipo === mot ? 1 : 0) - q.sc) * Math.min(1, dt * 3.5);
    var casa = [q.h[0] * cw * .5 + Math.sin(T * .07 * q.sp + q.sd) * cw * .05, q.h[1] * ch * .5 + Math.cos(T * .06 * q.sp + q.sd * 1.3) * ch * .06, q.h[2] * Dist];
    var alvoP = casa, tam = sBase;
    if (o) { alvoP = formacao(q.tipo, i, N, o, T); tam = o.s * (q.tipo === 'cristal' ? .085 : q.tipo === 'peca' ? .14 : .08); }
    else if (cur) alvoP = [casa[0] + (cur[0] - casa[0]) * .22, casa[1] + (cur[1] - casa[1]) * .22, casa[2]];
    if (!q.p) { q.p = casa.slice(); q.tam = tam; }
    q.p = [q.p[0] + (alvoP[0] - q.p[0]) * k, q.p[1] + (alvoP[1] - q.p[1]) * k, q.p[2] + (alvoP[2] - q.p[2]) * k];
    q.tam += (tam - q.tam) * k;
    if (imp > 30) q.v = vadd(q.v, vmul(vnrm([q.p[0] - (o ? o.x : 0) + (q.h[0] || .1) * 50, q.p[1] - (o ? o.y : 0), q.h[2] * 300]), imp * dt * 3));
    q.v = vmul(q.v, Math.exp(-dt * 3)); q.p = vadd(q.p, vmul(q.v, dt));
    var lento = 1.2 - conv3d * .8;
    q.r = [q.r[0] + q.ri[0] * dt * lento, q.r[1] + q.ri[1] * dt * lento + (q.tipo === 'bola' ? dt * .8 : 0), q.r[2] + q.ri[2] * dt * lento];
    var ang = Math.atan2(q.p[1] - (o ? o.y : 0), q.p[0] - (o ? o.x : 0)), rot = q.r;
    if (o && q.tipo === 'cristal') rot = [q.r[0] * (1 - conv3d) + Math.sin(T + i) * .12 * conv3d, q.r[1] * (1 - conv3d) + (T * .8 + i) * conv3d, q.r[2] * (1 - conv3d)];
    else if (o && q.tipo === 'peca') rot = [q.r[0] * (1 - conv3d) + Math.sin(T * .5 + i) * .3 * conv3d, q.r[1] * (1 - conv3d) + Math.sin(T * .4 + i) * .4 * conv3d, q.r[2] * (1 - conv3d) + (ang + Math.PI / 2) * conv3d];
    var es = q.tam * suave(q.sc) * (q.tipo === 'fita' ? 1.15 : 1);
    if (es < .5) continue;
    obj(MAL[MALHA_DE[q.tipo]], modelo(q.p, rot[0], rot[1], rot[2], es), EST[q.tipo]);
  }
}
/* Sala II: linhas de velocidade em profundidade (um túnel de mangá que gira a cada virada de página), monólitos de tinta e papel
   e quadros de mangá soltos no espaço, com paralaxe de rolagem */
function cenaManga(T, dt){
  tunelGiro += (tunelAlvo - tunelGiro) * Math.min(1, dt * 1.4);
  var Lm = Math.hypot(cw, ch) * .5, n = TOQUE ? 16 : 24, y = W.scrollY * escala, i;
  for (i = 0; i < n; i++) {
    var a = i / n * Math.PI * 2 + tunelGiro + Math.sin(i * 7.3) * .08 + T * .006, rr = Lm * (.8 + .28 * fr(Math.sin(i * 91.7) * 43758.5));
    var comp = Dist * (1 + .8 * fr(Math.sin(i * 13.1) * 9187.3)), zc = -Dist * (.25 + .35 * fr(Math.sin(i * 5.3) * 3712.1)) - comp * .5;
    var esp = escala * (.9 + 1.6 * fr(Math.sin(i * 3.7) * 1735.3));
    obj(MAL.caixa, m4mul(m4z(a), m4mul(m4t(rr, 0, zc), m4s(esp * .6, esp, comp * .5))), {base: TINTA, linha: TINTA, a: .15, fa: 1, fog: Dist * 2.2});
  }
  for (i = 0; i < 6; i++) {
    var lado = i % 2 ? 1 : -1, z = -Dist * (.35 + .22 * i), f = (Dist - z) / Dist, sy = (fr(i * .61 + y * .35 / (ch * 1.9)) - .5) * ch * 1.9;
    var x = lado * cw * (.36 + .08 * fr(i * .53)) * f;
    obj(MAL.caixa, modelo([x, sy * f, z], .1 * Math.sin(T * .2 + i), T * .05 * lado + i, .06 * Math.sin(T * .15 + i), [cw * .022, ch * .2, cw * .006]),
      {op: 1, base: i % 3 ? PAPEL : [.14, .14, .16], acc: AZ, linha: TINTA, lw: .03, ret: .9});
  }
  for (i = 0; i < 3; i++) {
    var zq = -Dist * (.7 + .4 * i), fq = (Dist - zq) / Dist, syq = (fr(i * .37 + .2 + y * .25 / (ch * 2)) - .5) * ch * 2;
    moldura([(i % 2 ? -1 : 1) * cw * .3 * fq, syq * fq, zq], cw * .09 * fq, ch * .13 * fq, escala * 2.2 * fq, .08 * Math.sin(T * .1 + i), .25 * Math.sin(T * .07 + i * 2),
      {op: 1, base: TINTA, linha: TINTA, a: .55});
  }
}
/* Sala III: anéis orbitais lentos em volta de um prisma de luz, no escuro; brilho de aro aditivo e iridescente */
function cenaOlhares(T, dt){
  var y = W.scrollY * .00035, C = [-parS[0] * cw * .03, parS[1] * ch * .03, -Dist * .85], n = TOQUE ? 4 : 6;
  unis(P.p3, {uLuzP: [(luzX - .5) * cw * 1.4, ch * .9, Dist * .1]});
  obj(MAL.prisma, modelo(C, .35 + Math.sin(T * .2) * .2 + y * 2, T * .16, .1, ch * .1), {op: 1, esc: 1, base: [.07, .07, .09], acc: [.03, .03, .05], linha: [.3, .4, 1], rim: AROE, lw: .03, iri: .9, a: .9});
  for (var i = 0; i < n; i++) {
    obj(i % 2 ? MAL.toro : MAL.toroG, modelo(C, 1.1 + .25 * Math.sin(T * .05 + i) + y * (i + 1) * .5, T * (.025 + .012 * i) * (i % 2 ? 1 : -1) + i * .7, i * .6 + y, ch * (.42 + .16 * i)),
      {add: 1, esc: 1, base: [.02, .025, .06], rim: [.12, .18, .62], a: .55 - i * .05, fa: .25, iri: i % 3 ? .15 : .5, fog: Dist * 4});
  }
}
function cenaColofao(T){
  var s = Math.min(cw, ch) * .5, C = [cw * .3, ch * .08 + W.scrollY * escala * .15, -Dist * .6];
  obj(MAL.bola, modelo(C, T * .2, T * .3, .2, s * .22), {op: 1, base: PAPEL, acc: [.07, .09, .28], linha: TINTA, lw: .05, ret: .9, a: .9});
  obj(MAL.gaiola, modelo(C, .4 + T * .03, T * .05, 0, s * .55), {base: [.9, .91, .97], linha: [.1, .15, .5], a: .5, fa: .03, lw: .028});
}
/* corredor da galeria: molduras em perspectiva que a câmera atravessa, desenhadas por cima do véu de tinta */
function desenhaArcos(T){
  var voo = suave(fl / .35);
  if (!P.p3 || !MAL || voo <= .001 || !fase) return;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch);
  gl.useProgram(P.p3.p);
  unis(P.p3, {uProj: PROJ, uView: VIEW, uCam: CAM, uRes: [cw, ch], uT: T, uProtege: 0, uLuzP: [0, ch, CAM[2]]});
  texUnit(P.p3, 'uMask', MASC, 0);
  gl.enable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
  var base = fase === 2 ? 2.55 : .95, aw = cw * .53, ah = ch * .53, bt = Math.min(cw, ch) * .0075;
  for (var k = 9; k >= 0; k--) {
    var z = Dist * (base - .28 * k), dz = CAM[2] - z;
    if (dz < Dist * .03) continue;
    var al = voo * suave((dz - Dist * .03) / (Dist * .22)) * (1 - suave((dz - Dist * 1.4) / (Dist * 1.2)));
    if (al < .01) continue;
    moldura([0, 0, z], aw, ah, bt, (k % 2 ? 1 : -1) * .03, 0, {esc: 1, base: [.22, .3, .85], acc: [.22, .3, .85], linha: [.78, .82, 1], rim: [.6, .7, 1], a: al * .8, fa: 1, lw: .08, fog: Dist * 6});
  }
  fim3D(); gl.disable(gl.BLEND);
}

/* ---------------- quadro a quadro ---------------- */
var ligado = true, raf = 0, ult = agora(), t0 = ult, tempos = [], acc = 0, simPasso = 1 / 30;
var luzX = .5, luzK = 0;
function desliga(motivo){
  if (!ligado) return;
  ligado = false; cancelAnimationFrame(raf);
  cv.remove(); H.classList.remove('gl-base', 'gl-planos', 'gl-saindo'); relata(motivo);
}
function soFundo(motivo){ semTextura = true; planos = []; H.classList.remove('gl-planos'); relata('fundo:' + motivo); }
function rectDe(el){ var r = el.getBoundingClientRect(); return r; }
function passo(){
  raf = requestAnimationFrame(passo);
  if (!ligado || D.hidden) return;
  var t = agora(), dt = Math.min(.1, (t - ult) / 1000); ult = t; quadro++;
  var ocioso = t - ativo > 3500 && fl === 0 && !planos.some(function(p){ return p.rev > 0 && p.rev < 1 || p.p < 1; });
  if (ocioso && quadro % 2) return; /* parado: 30 fps */
  /* qualidade adaptável */
  tempos.push(dt); if (tempos.length > 45) tempos.shift();
  if (tempos.length === 45 && quadro % 45 === 0) {
    var med = tempos.reduce(function(a, b){ return a + b; }, 0) / 45;
    if (med > (ocioso ? .045 : .024) && escala > .75) { escala = Math.max(.75, escala - .25); dimensiona(true); tempos = []; }
    else if (med < .0125 && escala < DPRMAX) { escala = Math.min(DPRMAX, escala + .25); dimensiona(true); tempos = []; }
  }
  dimensiona();
  if (!ligado) return;
  var T = (t - t0) / 1000;
  /* rolagem e transição */
  var y = W.scrollY, dy = y - rolY; rolY = y;
  vel += (dy / Math.max(dt, .008) * .016 - vel) * .2;
  if (Math.abs(vel) < .05) vel = 0;
  if (fl < flAlvo) fl = Math.min(flAlvo, fl + dt * flVel); else if (fl > flAlvo) fl = Math.max(flAlvo, fl - dt * flVel);
  tema += (temaAlvo - tema) * Math.min(1, dt * 3);
  /* luz das salas escuras */
  var rato = !TOQUE && t - pmov < 3000 && px >= 0;
  var lx = rato ? px / vw : .5 + .33 * Math.sin(T * .17 + y * .0022);
  luzX += (lx - luzX) * Math.min(1, dt * 2.2);
  var temEscuro = temaAlvo > .5 || !!escRect || planos.some(function(p){ return p.modo === 2; });
  luzK += ((temEscuro ? 1 : 0) - luzK) * Math.min(1, dt * 1.5);
  var pa = rato ? [(px / vw - .5) * 2, (py / vh - .5) * 2] : [Math.sin(T * .13) * .2, Math.cos(T * .11) * .15];
  parS[0] += (pa[0] - parS[0]) * Math.min(1, dt * 2); parS[1] += (pa[1] - parS[1]) * Math.min(1, dt * 2);
  if (fl === 0 && flAlvo === 0) fase = 0;
  if (flAlvo === 0 && fl < .45 && H.classList.contains('gl-saindo')) H.classList.remove('gl-saindo'); /* o texto volta quando a câmera já chegou */
  camera();
  /* 1. tinta */
  var sw = simA.w, sh = simA.h, asp = vw / vh;
  acc = Math.min(acc + dt, simPasso * 3);
  var F = fontes(T);
  usaTela();
  while (acc >= simPasso) {
    acc -= simPasso;
    gl.bindFramebuffer(gl.FRAMEBUFFER, simB.f); gl.viewport(0, 0, sw, sh);
    gl.useProgram(P.sim.p); texUnit(P.sim, 'uPrev', simA.t, 0);
    var s = splat || [0, 0, 0, 0, 0]; splat = null;
    unis(P.sim, {uT: T, uDt: simPasso, uAsp: asp, uSplat: [s[0], s[1], s[2], s[3]], uSplatR: TOQUE ? .004 : .0022, uSplatTinta: s[4], uF0: F[0], uF1: F[1], uF2: F[2]});
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    var tmp = simA; simA = simB; simB = tmp;
  }
  /* 2. fundo */
  gl.bindFramebuffer(gl.FRAMEBUFFER, cena.f); gl.viewport(0, 0, cw, ch);
  gl.useProgram(P.fundo.p); texUnit(P.fundo, 'uSim', simA.t, 0);
  var er = [0, 0, 0, 0];
  if (escRect) { var r0 = escRect.getBoundingClientRect(); if (r0.bottom > 0 && r0.top < vh) er = [r0.left * escala, r0.top * escala, r0.width * escala, r0.height * escala]; }
  unis(P.fundo, {uRes: [cw, ch], uT: T, uTema: tema, uEsc: er, uLuz: [luzX, 0], uLuzK: luzK});
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  /* 3. esculturas 3D (malhas em perspectiva, com profundidade) */
  mascara(t); desenha3D(t, T, dt); usaTela();
  /* 4. planos: retratos em perspectiva real, com sombra, relevo e inclinação */
  if (planos.length) desenhaPlanos(t, T, dt);
  if (temProf) { gl.disable(gl.DEPTH_TEST); gl.depthMask(true); }
  /* 4. pós */
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch); usaTela();
  gl.useProgram(P.pos.p); texUnit(P.pos, 'uCena', cena.t, 0);
  unis(P.pos, {uRes: [cw, ch], uT: T, uVel: vel * escala * 30, uFl: fl, uFlModo: flModo, uO: flO, uTema: tema});
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  /* 6. corredor da galeria por cima do véu, só durante a travessia */
  if (fl > .001) desenhaArcos(T);
}
function fontes(T){
  var c = [.5, .5];
  if (focoEntrada) { var r = focoEntrada.getBoundingClientRect(); if (r.bottom > 0) c = [(r.left + r.width / 2) / vw, 1 - (r.top + r.height * .5) / vh]; else c = [.7, .6]; }
  else c = [.72, .62];
  return [
    [c[0] + .18 * Math.sin(T * .21), c[1] + .2 * Math.sin(T * .17 + 1), amb],
    [c[0] - .1 + .16 * Math.cos(T * .13 + 2), c[1] - .15 + .14 * Math.sin(T * .23), amb * .8],
    [.2 + .1 * Math.sin(T * .11), .25 + .12 * Math.cos(T * .19), amb * .55]
  ];
}
function desenhaPlanos(t, T, dt){
  var foco = D.activeElement, sobre = null, curva = Math.max(-16, Math.min(16, -vel * .9)) * escala;
  usaMalha();
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  if (temProf) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); }
  gl.useProgram(P.plano.p);
  unis(P.plano, {uProj: PROJ, uView: VIEW}); texUnit(P.plano, 'uMask', MASC, 2);
  var vis = [];
  for (var i = 0; i < planos.length; i++) {
    var pl = planos[i];
    if (!pl.el.isConnected) continue;
    var r = pl.el.getBoundingClientRect();
    pl.r = r;
    if (r.width < 2 || r.bottom < -40 || r.top > vh + 40) continue;
    if (pl.img) {
      var tex = textura(pl.img);
      if (semTextura) { gl.disable(gl.BLEND); return; }
      if (!tex) continue;
      if (!pl.tB) { pl.tB = tex; pl.cB = cobre(pl.img, pl.pilha ? r.width : pl.img.offsetWidth, pl.pilha ? r.height : pl.img.offsetHeight); }
      else pl.tB = tex;
      if (pl.rev === 0) pl.rev = .0001;
    } else if (pl.rev === 0) pl.rev = .0001;
    if (pl.link && !TOQUE && px >= 0 && px >= r.left && px <= r.right && py >= r.top && py <= r.bottom && t - pmov < 4000) sobre = pl;
    if (pl.link && foco && foco !== D.body && (foco === pl.link || foco.contains && foco.contains(pl.el))) sobre = sobre || pl;
    vis.push(pl);
  }
  foco3d = sobre;
  var e = function(x){ return x * x * (3 - 2 * x); };
  var rato = !TOQUE && t - pmov < 3000 && px >= 0, saida = fase === 1 ? 1 - suave((fl - .5) / .45) : 1;
  for (i = 0; i < vis.length; i++) {
    pl = vis[i];
    var durRev = pl.modo === 1 ? 1.9 : (pl.modo === 3 ? .9 : 1.7);
    if (pl.rev < 1) pl.rev = Math.min(1, pl.rev + dt / durRev);
    if (pl.p < 1) pl.p = Math.min(1, pl.p + dt / 3.2);
    var hA = pl === sobre ? 1 : 0;
    pl.h += (hA - pl.h) * Math.min(1, dt * (hA ? 3 : 4.5));
    var dA = sobre && sobre.parede && pl.parede === sobre.parede && pl !== sobre ? .35 : 0;
    pl.dim += (dA - pl.dim) * Math.min(1, dt * 3);
    if (sobre === pl) { pl.mx = (px - pl.r.left) / pl.r.width; pl.my = 1 - (py - pl.r.top) / pl.r.height; }
    r = pl.r;
    /* inclinação 3D real (guinada e arfagem) e elevação em z na direção do visitante */
    var inc = pl.modo === 0 || pl.modo === 2, yA = 0, pA = 0, eh = e(pl.h);
    if (inc) {
      if (sobre === pl && px >= 0) { yA = ((pl.mx || .5) - .5) * .42; pA = -((pl.my || .5) - .5) * .34; }
      else if (rato) { yA = parS[0] * .025; pA = -parS[1] * .02; }
      pA += Math.max(-.05, Math.min(.05, vel * .0025));
    }
    pl.yaw = (pl.yaw || 0) + (yA - (pl.yaw || 0)) * Math.min(1, dt * 5);
    pl.pit = (pl.pit || 0) + (pA - (pl.pit || 0)) * Math.min(1, dt * 5);
    var rot = Math.abs(pl.yaw) + Math.abs(pl.pit) < 2e-4 ? ID4 : m4mul(m4y(pl.yaw), m4x(pl.pit));
    var hz = eh * (pl.link ? Dist * .03 : 0), dimF = 1 - (1 - pl.dim) * saida;
    var sobreEste = sobre === pl && px >= 0;
    var rev = e(pl.rev), u = {
      uRect: [r.left * escala, r.top * escala, r.width * escala, r.height * escala], uRes: [cw, ch], uVel: curva, uLift: eh * (pl.lift ? 1 : .6), uZ: hz, uRot: rot,
      uModo: pl.modo, uH: pl.h, uM: [pl.mx || .5, pl.my || .5], uT: T, uSeed: pl.seed || 0, uDim: dimF, uTam: [r.width * escala, r.height * escala],
      uLuz: [luzX, 0], uLuzK: luzK, uAspT: vw / vh, uCB: pl.cB || [1, 1, 0, 0], uCA: pl.cA || [1, 1, 0, 0],
      uVista: sobreEste ? [((pl.mx || .5) - .5) * 2 * eh, ((pl.my || .5) - .5) * 2 * eh] : [parS[0] * .3, -parS[1] * .3],
      uLuzD: sobreEste ? [((pl.mx || .5) - .5) * 2, ((pl.my || .5) - .5) * 2] : [-.55, .65], uSheen: .22 + .78 * eh
    };
    if (pl.modo === 0) {
      if (pl.pilha && pl.p < 1 && pl.A) { u.uP = e(pl.p); u.uAOp = 1; }
      else if (pl.rev < 1) { u.uP = rev; u.uAOp = 0; pl.A = null; }
      else { u.uP = 1; u.uAOp = 1; }
    } else u.uP = rev;
    /* sombra projetada / aura de tinta: um plano atrás do retrato, no espaço 3D */
    if (inc) {
      var esc = tema > .5 || pl.modo === 2 ? 1 : 0, mg = (24 + 18 * eh) * escala, ox = (8 + 14 * eh) * escala * (1 - esc), oy = (12 + 20 * eh) * escala * (1 - esc);
      unis(P.plano, {uRect: [r.left * escala - mg + ox, r.top * escala - mg + oy, r.width * escala + 2 * mg, r.height * escala + 2 * mg], uTam: [r.width * escala + 2 * mg, r.height * escala + 2 * mg],
        uRes: [cw, ch], uVel: curva, uLift: 0, uZ: hz - 30 * escala, uRot: rot, uModo: 4, uExp: mg, uP: rev, uH: pl.h, uDim: dimF, uEscuro: esc});
      gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0);
    }
    unis(P.plano, u);
    texUnit(P.plano, 'uA', (pl.modo === 0 && pl.A) ? pl.A : VAZIO, 0);
    texUnit(P.plano, 'uB', pl.tB || VAZIO, 1);
    gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0);
    if (pl.pilha && pl.p >= 1 && pl.A) pl.A = null;
  }
  gl.disable(gl.BLEND);
}

/* ---------------- partida ---------------- */
cv.addEventListener('webglcontextlost', function(ev){ ev.preventDefault(); desliga('contexto-perdido'); });
D.body.insertBefore(cv, D.body.firstChild);
D.body.appendChild(aviso);
H.classList.add('gl-base');
if (!semTextura) H.classList.add('gl-planos');
try { if (P.p3) malhas(); } catch (e) { P.p3 = null; console.warn(e.message); }
dimensiona(true);
if (!ligado) return;
registra();
relata(semTextura ? 'fundo:arquivo' : 'palco');
ligaNavegacao();
raf = requestAnimationFrame(passo);
W.PALCO = {estado: function(){ return {modo: st.modo, escala: escala, planos: planos.length, tema: tema, fl: fl, texturas: nTex, cena3d: cena3d, objetos3d: nObj, profundidade: temProf, fase: fase, camZ: Math.round(CAM[2] - Dist), pecas: pecas.length}; }, esculturas: function(on){ sem3d = !on; }};
})();
