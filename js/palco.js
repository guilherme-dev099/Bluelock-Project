/* Blue Lock · o palco. WebGL + GLSL como base da exposição (escrito à mão, sem bibliotecas).
   Uma única tela WebGL fixa, atrás de tudo, é o espaço da galeria. O HTML por cima é só a camada acessível:
   texto real, links e foco. As imagens continuam no DOM (com alt), mas quem as pinta é o palco.
   Passes por quadro:
     1. tinta: simulação de tinta em água em baixa resolução (ping-pong de FBO; advecção por ruído de curl + impulsos do cursor/toque)
     2. fundo: papel quente com a tinta azul; nas salas escuras, névoa e um feixe de luz
     3. planos: cada retrato é um plano GL sincronizado com a sua caixa no DOM (curva com a velocidade da rolagem,
        surge por sangria de tinta, retícula no Mangá ou luz nos Olhares; onda e aberração azul sob o mouse ou o foco)
     4. pós: grão de filme, vinheta, aberração cromática com a velocidade e a inundação de tinta das transições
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
'attribute vec2 a;uniform vec4 uRect;uniform vec2 uRes;uniform float uVel,uLift;varying vec2 v;varying vec2 vT;',
'void main(){',
' vec2 p=uRect.xy+a*uRect.zw;',
' p.y+=sin(a.x*3.14159)*uVel;',
' p.x+=sin(a.y*3.14159)*uVel*.12;',
' vec2 c=uRect.xy+uRect.zw*.5;p=c+(p-c)*(1.+uLift*.03);',
' vT=p/uRes;v=vec2(a.x,1.-a.y);',
' gl_Position=vec4(p.x/uRes.x*2.-1.,1.-p.y/uRes.y*2.,0.,1.);',
'}'].join('\n');
var FS_PLANO = COMUM + [
'varying vec2 vT;',
'uniform sampler2D uA,uB;uniform vec4 uCA,uCB;uniform float uP,uAOp,uH,uT,uSeed,uModo,uDim,uLuzK,uAspT;uniform vec2 uM,uTam,uLuz;',
'float tg(sampler2D t,vec4 c,vec2 u){u=clamp(u,0.,1.);return clamp((cinza(texture2D(t,u*c.xy+c.zw).rgb)-.5)*1.05+.5,0.,1.);}',
'void main(){',
' float asp=uTam.x/uTam.y;',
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
' vec2 ab=vec2(1.,.35)*(uH*.0042+borda*.007);',
' float g=mix(tg(uA,uCA,u),tg(uB,uCB,u),m),g2=mix(tg(uA,uCA,u+ab),tg(uB,uCB,u+ab),m);',
' vec3 c=vec3(g);',
' c=mix(c,AZUL,clamp((g-g2)*2.2,0.,1.)*.9);',
' float al=mix(uAOp,1.,m);',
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
  gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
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
function unis(pr, o){
  for (var k in o) {
    var x = o[k], l = pr.u(k);
    if (l === null) continue;
    if (typeof x === 'number') gl.uniform1f(l, x);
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
var cw = 0, ch = 0, vw = 0, vh = 0, simA = null, simB = null, cena = null;
function simDados(w, h){ var d = new Uint8Array(w * h * 4); for (var i = 0; i < d.length; i += 4) { d[i] = 128; d[i + 1] = 128; d[i + 2] = 0; d[i + 3] = 255; } return d; }
function dimensiona(forca){
  var w = W.innerWidth, h = W.innerHeight;
  if (!forca && w === vw && h === vh) return;
  vw = w; vh = h; cw = Math.max(1, Math.round(w * escala)); ch = Math.max(1, Math.round(h * escala));
  cv.width = cw; cv.height = ch;
  solta(cena); cena = alvo(cw, ch);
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
  if (!main || semTextura) return;
  [].forEach.call(main.querySelectorAll('.ficha .retrato .moldura, .cena .img .moldura'), function(el){
    planos.push({el: el, modo: 3, rev: 0, p: 0, h: 0, dim: 0});
  });
  var pilha = main.querySelector('.quadro[data-seq] .pilha');
  if (pilha) planos.push({el: pilha, pilha: true, img: pilha.querySelector('img.on') || pilha.querySelector('img'), modo: 0, link: pilha, rev: 0, p: 1, h: 0, dim: 0, seed: Math.random() * 40});
  [].forEach.call(main.querySelectorAll('img'), function(img){
    if (pilha && pilha.contains(img)) return;
    var modo = img.closest('.faixa') ? 2 : (img.closest('.cena') ? 1 : 0);
    planos.push({el: img, img: img, modo: modo, link: img.closest('a'), parede: img.closest('.obras'), lift: img.closest('.obra') ? 1 : 0, rev: 0, p: 1, h: 0, dim: 0, seed: Math.random() * 40});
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
W.addEventListener('pointerdown', function(ev){ splat = [ev.clientX / vw, 1 - ev.clientY / vh, 0, 0, .35]; marcaAtivo(); }, {passive: true});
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
  flO = opc.o || [.5, .5]; flAlvo = 1; flVel = 1 / .8; marcaAtivo();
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
    var y = opc.pop && opc.y ? opc.y : 0;
    if (url.hash && !opc.pop) { var alvoH = D.getElementById(decodeURIComponent(url.hash.slice(1))); if (alvoH) y = alvoH.getBoundingClientRect().top + W.scrollY; }
    W.scrollTo({top: y, left: 0, behavior: 'instant'}); rolY = W.scrollY;
    tema = temaAlvo;
    setTimeout(function(){
      if (id !== navId) return;
      flAlvo = 0; flVel = 1 / 1.1; H.classList.remove('gl-saindo'); navegando = false;
    }, 120);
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
  /* 3. planos */
  if (planos.length) desenhaPlanos(t, T, dt);
  /* 4. pós */
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch); usaTela();
  gl.useProgram(P.pos.p); texUnit(P.pos, 'uCena', cena.t, 0);
  unis(P.pos, {uRes: [cw, ch], uT: T, uVel: vel * escala * 30, uFl: fl, uFlModo: flModo, uO: flO, uTema: tema});
  gl.drawArrays(gl.TRIANGLES, 0, 3);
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
  gl.useProgram(P.plano.p);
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
    var e = function(x){ return x * x * (3 - 2 * x); };
    var rev = e(pl.rev), u = {
      uRect: [r.left * escala, r.top * escala, r.width * escala, r.height * escala], uRes: [cw, ch], uVel: curva, uLift: (pl.lift || 0) * e(pl.h),
      uModo: pl.modo, uH: pl.h, uM: [pl.mx || .5, pl.my || .5], uT: T, uSeed: pl.seed || 0, uDim: pl.dim, uTam: [r.width * escala, r.height * escala],
      uLuz: [luzX, 0], uLuzK: luzK, uAspT: vw / vh, uCB: pl.cB || [1, 1, 0, 0], uCA: pl.cA || [1, 1, 0, 0]
    };
    if (pl.modo === 0) {
      if (pl.pilha && pl.p < 1 && pl.A) { u.uP = e(pl.p); u.uAOp = 1; }
      else if (pl.rev < 1) { u.uP = rev; u.uAOp = 0; pl.A = null; }
      else { u.uP = 1; u.uAOp = 1; }
    } else u.uP = rev;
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
dimensiona(true);
if (!ligado) return;
registra();
relata(semTextura ? 'fundo:arquivo' : 'palco');
ligaNavegacao();
raf = requestAnimationFrame(passo);
W.PALCO = {estado: function(){ return {modo: st.modo, escala: escala, planos: planos.length, tema: tema, fl: fl, texturas: nTex}; }};
})();
