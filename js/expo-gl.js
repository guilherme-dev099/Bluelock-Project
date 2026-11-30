/* Blue Lock · exposição em WebGL + GLSL (escrito à mão, sem bibliotecas).
   Camada opcional por cima do site em HTML/CSS. Quatro shaders:
   - "tinta"   Entrada: tinta azul que se espalha como em água sobre o papel, atrás do retrato (domain warping de fbm).
   - "retrato" Entrada, Sala I e obras: o retrato que troca por uma sangria de tinta, e uma ondulação com aberração azul sob o mouse.
   - "trama"   Sala II: cada cena surge em retícula de mangá, ponto a ponto, até virar a imagem.
   - "luz"     Sala III: um feixe de luz que revela os olhares no escuro (segue o mouse; no celular, a rolagem).
   Sem WebGL, sem JS, com alto contraste, em file:// (texturas bloqueadas) ou com movimento reduzido, o site continua o mesmo.
   Texto é sempre DOM real; toda tela de WebGL é aria-hidden e pointer-events:none. */
(function(){
'use strict';
var H = document.documentElement, W = window;
if (!W.requestAnimationFrame || !W.matchMedia || !H.classList.contains('js')) return;
var mm = function(q){ return W.matchMedia(q).matches; };
var REDUZ = mm('(prefers-reduced-motion: reduce)');
var TOQUE = mm('(hover: none), (pointer: coarse)');
if (mm('(forced-colors: active)')) { H.setAttribute('data-gl', 'contraste'); return; }
var DPR = Math.min(W.devicePixelRatio || 1, 1.5);
var ARQUIVO = location.protocol === 'file:';
var agora = function(){ return (W.performance && performance.now) ? performance.now() : Date.now(); };
var st = {tinta: '-', img: '-'};
function relata(k, v){ st[k] = v; H.setAttribute('data-gl', 'tinta:' + st.tinta + ' img:' + st.img); }

/* ---------- GLSL ---------- */
var VS = 'attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}';
var COMUM = [
'#ifdef GL_FRAGMENT_PRECISION_HIGH',
'precision highp float;',
'#else',
'precision mediump float;',
'#endif',
'varying vec2 v;',
'const vec3 AZUL=vec3(.114,.184,.639);',
'float h1(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}',
'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1.,0.)),f.x),mix(h1(i+vec2(0.,1.)),h1(i+vec2(1.,1.)),f.x),f.y);}',
'float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(17.3,9.1);a*=.5;}return s;}',
'float cinza(vec3 c){return dot(c,vec3(.299,.587,.114));}',
''].join('\n');

/* tinta: papel quente, nuvens de tinta azul com filamentos, presas perto do retrato; o ponteiro faz um leve redemoinho */
var FS_TINTA = COMUM + [
'uniform vec2 uRes,uM,uFoco;uniform float uT,uForca;',
'void main(){',
' float asp=uRes.x/uRes.y;',
' vec2 p=vec2(v.x*asp,v.y)*1.6, m=vec2(uM.x*asp,uM.y)*1.6;',
' vec2 d=p-m;float r=length(d);float an=.8*exp(-r*r*1.8);',
' p=m+mat2(cos(an),sin(an),-sin(an),cos(an))*d;',
' float t=uT*.045;',
' vec2 q=vec2(fbm(p+vec2(0.,t)),fbm(p+vec2(5.2,1.3)-t*.8));',
' vec2 w=vec2(fbm(p+3.4*q+vec2(1.7,9.2)+t*1.2),fbm(p+3.4*q+vec2(8.3,2.8)-t*.9));',
' float f=fbm(p+3.*w);',
' vec2 dd=(v-uFoco)*vec2(asp,1.);',
' float zona=.18+.82*exp(-dot(dd,dd)*2.4);',
' zona*=smoothstep(0.,.28,v.y)*smoothstep(1.,.86,v.y);',
' float dens=smoothstep(.40,.92,f)*zona;',
' float fio=(1.-smoothstep(0.,.02,abs(f-.6)))*zona*smoothstep(.25,.75,length(w));',
' vec3 papel=vec3(.949,.933,.902);',
' vec3 c=mix(papel,AZUL,(dens*.19+fio*.09)*uForca);',
' c*=1.-(vn(gl_FragCoord.xy*.9)-.5)*.018;',
' gl_FragColor=vec4(c,1.);',
'}'].join('\n');

/* retrato: A -> B por sangria de tinta (borda azul molhada que deforma o traço); onda e aberração azul sob o mouse */
var FS_RETRATO = COMUM + [
'uniform sampler2D uA,uB;uniform vec4 uCA,uCB;uniform float uP,uHover,uT,uSeed;uniform vec2 uM,uRes;',
'float tg(sampler2D t,vec4 c,vec2 u){u=clamp(u,0.,1.);return clamp((cinza(texture2D(t,u*c.xy+c.zw).rgb)-.5)*1.05+.5,0.,1.);}',
'void main(){',
' float asp=uRes.x/uRes.y;',
' vec2 d=(v-uM)*vec2(asp,1.);float r=length(d)+1e-4;',
' float onda=sin(r*40.-uT*2.4)*exp(-r*4.2)*uHover;',
' vec2 u=v+(d/r)*onda*.009/vec2(asp,1.);',
' float n=fbm(v*vec2(asp,1.)*3.2+uSeed);',
' float raio=length((v-vec2(.5,.45))*vec2(asp,1.));',
' float fr=mix(-.12,1.78,uP)-(n*.95+raio*.8);',
' float m=smoothstep(0.,.06,fr);',
' float borda=smoothstep(-.03,.03,fr)*(1.-smoothstep(.03,.26,fr));',
' vec2 w=vec2(fbm(v*7.+uSeed+uT*.15),fbm(v*7.-uSeed))-.5;',
' u+=w*borda*.045;',
' vec2 ab=vec2(1.,.35)*(uHover*.0042+borda*.007);',
' float g=mix(tg(uA,uCA,u),tg(uB,uCB,u),m);',
' float g2=mix(tg(uA,uCA,u+ab),tg(uB,uCB,u+ab),m);',
' vec3 c=vec3(g);',
' c=mix(c,AZUL,clamp((g-g2)*2.2,0.,1.)*.9);',
' c=mix(c,AZUL*(.55+.6*n),borda*.8);',
' gl_FragColor=vec4(c,1.);',
'}'].join('\n');

/* trama: retícula a 45° em tinta azul que cresce com a sombra da imagem, de cima para baixo, e se funde na imagem */
var FS_TRAMA = COMUM + [
'uniform sampler2D uA;uniform vec4 uCA;uniform float uP,uDot;uniform vec2 uRes;',
'float tg(vec2 u){u=clamp(u,0.,1.);return clamp((cinza(texture2D(uA,u*uCA.xy+uCA.zw).rgb)-.5)*1.05+.5,0.,1.);}',
'void main(){',
' vec2 px=v*uRes;',
' mat2 R=mat2(.7071,.7071,-.7071,.7071);',
' vec2 g=R*px/uDot;vec2 id=floor(g);vec2 f=fract(g)-.5;',
' vec2 cuv=((id+.5)*uDot*R)/uRes;',
' float esc=1.-tg(cuv);',
' float fr=uP*1.6-(1.-v.y)*.45-h1(id)*.22-fbm(v*3.)*.2;',
' float k=clamp(fr*2.4,0.,1.);',
' float raio=sqrt(esc)*.74*k;',
' float ponto=(1.-smoothstep(raio-.07,raio+.07,length(f)))*step(.02,raio);',
' vec3 tinta=mix(AZUL,vec3(.09,.085,.08),smoothstep(.35,1.,k));',
' vec3 c=mix(vec3(1.),tinta,ponto);',
' float cheio=smoothstep(.55,1.,uP*1.25-(1.-v.y)*.25);',
' c=mix(c,vec3(tg(v)),cheio);',
' gl_FragColor=vec4(c,1.);',
'}'].join('\n');

/* luz: sala escura, um feixe vertical com poeira; sombra azulada, luz quente, grão de filme */
var FS_LUZ = COMUM + [
'uniform sampler2D uA;uniform vec4 uCA;uniform vec2 uRes;uniform float uT,uL,uK;',
'void main(){',
' float g=cinza(texture2D(uA,v*uCA.xy+uCA.zw).rgb);g=clamp((g-.5)*1.12+.5,0.,1.);',
' float dx=v.x-uL;',
' float w=.12+.09*(1.-v.y);',
' float feixe=exp(-dx*dx/(w*w));',
' float halo=exp(-dx*dx/.18)*.32;',
' float po=fbm(vec2(v.x*uRes.x/uRes.y*2.5,v.y*2.5)+vec2(uT*.05,-uT*.08));',
' float luz=(feixe*(.75+.45*po)+halo)*uK;',
' vec3 c=vec3(g)*(.10+luz*1.05);',
' c*=mix(vec3(.6,.66,1.),vec3(1.,.97,.93),clamp(luz,0.,1.));',
' c+=vec3(.05,.07,.18)*feixe*po*uK*(1.-g)*.5;',
' c+=(h1(v*uRes+fract(uT*.37)*91.)-.5)*.03;',
' gl_FragColor=vec4(clamp(c,0.,1.),1.);',
'}'].join('\n');

/* ---------- ajudante WebGL mínimo ---------- */
function criaGL(cv, extra){
  var o = {alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'low-power'};
  for (var k in extra) o[k] = extra[k];
  var gl = null;
  try { gl = cv.getContext('webgl', o) || cv.getContext('experimental-webgl', o); } catch (e) {}
  if (!gl) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return gl;
}
function programa(gl, fs, nome){
  function sh(tipo, src){
    var s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('GLSL "' + nome + '": ' + gl.getShaderInfoLog(s));
    return s;
  }
  var p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('GLSL "' + nome + '" (link): ' + gl.getProgramInfoLog(p));
  var cache = {};
  return {p: p, u: function(n){ return n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n)); }};
}
function aplica(gl, pr, unis, texs){
  gl.useProgram(pr.p);
  for (var k in unis) {
    var x = unis[k], l = pr.u(k);
    if (l === null) continue;
    if (typeof x === 'number') gl.uniform1f(l, x);
    else if (x.length === 2) gl.uniform2f(l, x[0], x[1]);
    else if (x.length === 3) gl.uniform3f(l, x[0], x[1], x[2]);
    else gl.uniform4f(l, x[0], x[1], x[2], x[3]);
  }
  var i = 0;
  for (var t in texs) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texs[t]); gl.uniform1i(pr.u(t), i); i++; }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/* ---------- Entrada: tinta no papel (contexto próprio) ---------- */
function tinta(){
  var hero = document.querySelector('.hero');
  if (!hero) return;
  var cv = document.createElement('canvas');
  cv.className = 'gl-fundo'; cv.setAttribute('aria-hidden', 'true');
  var gl = criaGL(cv, {});
  if (!gl) { relata('tinta', 'sem-webgl'); return; }
  var pr;
  try { pr = programa(gl, FS_TINTA, 'tinta'); } catch (e) { console.error(e.message); relata('tinta', 'erro'); return; }
  hero.insertBefore(cv, hero.firstChild);
  var escala = (TOQUE ? .5 : .62) * Math.min(DPR, 1.25), Lw = 1, Lh = 1, mx = .72, my = .5, ax = .72, ay = .5, foco = [.7, .5];
  var visivel = true, raf = 0, ult = 0, t0 = agora(), passoMs = TOQUE ? 1000 / 24 : 1000 / 30, morto = false;
  function ajusta(){
    var r = hero.getBoundingClientRect();
    Lw = Math.max(1, Math.round(r.width * escala)); Lh = Math.max(1, Math.round(r.height * escala));
    if (cv.width !== Lw || cv.height !== Lh) { cv.width = Lw; cv.height = Lh; }
    var q = hero.querySelector('.quadro');
    if (q && r.width) { var b = q.getBoundingClientRect(); foco = [(b.left + b.width / 2 - r.left) / r.width, 1 - (b.top + b.height * .45 - r.top) / r.height]; }
    if (REDUZ) { mx = ax = foco[0]; my = ay = foco[1]; }
  }
  function desenha(t){
    if (morto) return;
    gl.viewport(0, 0, Lw, Lh);
    aplica(gl, pr, {uRes: [Lw, Lh], uM: [ax, ay], uFoco: foco, uT: t, uForca: 1}, {});
  }
  function passo(ts){
    raf = 0;
    if (!visivel || document.hidden || morto) return;
    raf = requestAnimationFrame(passo);
    if (ts - ult < passoMs) return;
    ult = ts;
    ax += (mx - ax) * .05; ay += (my - ay) * .05;
    desenha((agora() - t0) / 1000 + 20);
  }
  function liga(){ if (!REDUZ && !raf && visivel && !document.hidden) raf = requestAnimationFrame(passo); }
  ajusta();
  desenha(20 + (REDUZ ? 7 : 0));
  cv.addEventListener('webglcontextlost', function(ev){ ev.preventDefault(); morto = true; cv.remove(); relata('tinta', 'perdido'); });
  W.addEventListener('resize', function(){ ajusta(); desenha((agora() - t0) / 1000 + 20); });
  if (W.ResizeObserver) new ResizeObserver(function(){ ajusta(); desenha((agora() - t0) / 1000 + 20); }).observe(hero);
  relata('tinta', REDUZ ? 'parado' : 'ok');
  if (REDUZ) return;
  if (!TOQUE) hero.addEventListener('pointermove', function(ev){
    var r = hero.getBoundingClientRect(); mx = (ev.clientX - r.left) / r.width; my = 1 - (ev.clientY - r.top) / r.height;
  });
  if (W.IntersectionObserver) new IntersectionObserver(function(es){ visivel = es[0].isIntersecting; liga(); }).observe(hero);
  document.addEventListener('visibilitychange', liga);
  liga();
}

/* ---------- oficina: um único contexto WebGL compartilhado para todas as imagens ---------- */
/* Desenha fora da tela e copia para pequenas telas 2D por cima de cada imagem (drawImage). */
var OF = null;
function oficina(){
  if (OF !== null) return OF;
  OF = false;
  if (REDUZ) { relata('img', 'parado'); return false; }
  if (ARQUIVO) { relata('img', 'arquivo'); return false; }
  var cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  var gl = criaGL(cv, {preserveDrawingBuffer: true});
  if (!gl) { relata('img', 'sem-webgl'); return false; }
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  var branco = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, branco);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  OF = {gl: gl, cv: cv, prog: {}, tex: {}, branco: branco, morto: false};
  cv.addEventListener('webglcontextlost', function(ev){ ev.preventDefault(); desmonta('perdido'); });
  H.classList.add('gl-img');
  relata('img', 'ok');
  return OF;
}
var FONTES = {retrato: FS_RETRATO, trama: FS_TRAMA, luz: FS_LUZ};
function prog(nome){
  if (!OF.prog[nome]) OF.prog[nome] = programa(OF.gl, FONTES[nome], nome);
  return OF.prog[nome];
}
function desmonta(motivo){
  if (!OF) return;
  OF.morto = true;
  [].forEach.call(document.querySelectorAll('.gl-tela'), function(c){ c.remove(); });
  H.classList.remove('gl-img');
  relata('img', motivo);
}
function textura(img){
  var k = img.currentSrc || img.src;
  if (OF.tex[k]) return OF.tex[k];
  var gl = OF.gl, t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); }
  catch (e) { gl.deleteTexture(t); desmonta('textura-bloqueada'); throw e; }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return (OF.tex[k] = t);
}
function pinta(nome, o, unis, texs){
  if (!OF || OF.morto) return false;
  var gl = OF.gl, c = OF.cv;
  if (c.width < o.w || c.height < o.h) { c.width = Math.max(c.width, o.w); c.height = Math.max(c.height, o.h); }
  gl.viewport(0, 0, o.w, o.h);
  try { aplica(gl, prog(nome), unis, texs); } catch (e) { console.error(e.message); desmonta('erro'); return false; }
  o.ctx.drawImage(c, 0, c.height - o.h, o.w, o.h, 0, 0, o.w, o.h);
  return true;
}
/* object-fit:cover + object-position -> recorte da textura (escala.xy, deslocamento.xy; v para cima) */
function cobre(img, w, h){
  var iw = img.naturalWidth, ih = img.naturalHeight, cs = getComputedStyle(img);
  if (!iw || !ih || cs.objectFit !== 'cover') return [1, 1, 0, 0];
  var pos = (cs.objectPosition || '50% 50%').split(' '), px = parseFloat(pos[0]) / 100, py = parseFloat(pos[1]) / 100;
  if (isNaN(px)) px = .5; if (isNaN(py)) py = .5;
  var s = Math.max(w / iw, h / ih), vw = w / s / iw, vh = h / s / ih;
  return [vw, vh, (1 - vw) * px, 1 - (1 - vh) * py - vh];
}
/* tela 2D exatamente sobre a imagem (mesmo tamanho; nunca maior que a imagem na página) */
function sobre(img){
  var pai = img.parentNode;
  if (getComputedStyle(pai).position === 'static') pai.style.position = 'relative';
  var cv = document.createElement('canvas');
  cv.className = 'gl-tela'; cv.setAttribute('aria-hidden', 'true');
  var o = {cv: cv, img: img, w: 1, h: 1};
  o.ajusta = function(){
    var w = img.offsetWidth, h = img.offsetHeight;
    cv.style.left = img.offsetLeft + 'px'; cv.style.top = img.offsetTop + 'px';
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    var bw = Math.max(1, Math.round(w * DPR)), bh = Math.max(1, Math.round(h * DPR));
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    o.w = bw; o.h = bh; o.cw = w; o.ch = h; o.c = cobre(img, w, h);
  };
  o.ajusta();
  pai.appendChild(cv);
  o.ctx = cv.getContext('2d', {alpha: false});
  return o;
}
function pronta(img){
  if (img.complete && img.naturalWidth) return Promise.resolve(img);
  if (img.loading === 'lazy') img.loading = 'eager';
  return img.decode ? img.decode().then(function(){ return img; }) :
    new Promise(function(ok, nao){ img.addEventListener('load', function(){ ok(img); }); img.addEventListener('error', nao); });
}

/* ---------- retrato vivo (Entrada, obra, Sala I ao passar o mouse) ---------- */
function Vivo(img, fim){
  var o = sobre(img), s = {A: OF.branco, cA: [1, 1, 0, 0], B: textura(img), cB: o.c, p: 1, q: 1, dur: 2.4, hv: 0, hvA: 0, mx: .5, my: .5, seed: Math.random() * 40}, raf = 0, ult = agora(), t0 = ult;
  function desenha(){
    pinta('retrato', o, {uP: s.p, uHover: s.hv, uM: [s.mx, s.my], uT: (agora() - t0) / 1000, uSeed: s.seed, uRes: [o.w, o.h], uCA: s.cA, uCB: s.cB}, {uA: s.A, uB: s.B});
  }
  function passo(){
    raf = 0;
    if (!OF || OF.morto) return;
    var t = agora(), dt = Math.min(.05, (t - ult) / 1000); ult = t;
    if (s.q < 1) { s.q = Math.min(1, s.q + dt / s.dur); s.p = s.q * s.q * (3 - 2 * s.q); }
    s.hv += (s.hvA - s.hv) * Math.min(1, dt * (s.hvA ? 3 : 4.5));
    if (!s.hvA && s.hv < .004) s.hv = 0;
    desenha();
    if (s.q < 1 || s.hv > 0 || s.hvA) raf = requestAnimationFrame(passo);
    else if (fim) fim(api);
  }
  function acorda(){ ult = agora(); if (!raf) raf = requestAnimationFrame(passo); }
  var api = {
    o: o,
    revela: function(){ s.A = OF.branco; s.cA = [1, 1, 0, 0]; s.p = s.q = 0; s.dur = 2.6; desenha(); acorda(); },
    troca: function(para){
      var t = textura(para);
      s.A = s.B; s.cA = s.cB; s.B = t; s.cB = cobre(para, o.cw, o.ch); s.p = s.q = 0; s.dur = 3.2; s.seed = Math.random() * 40; acorda();
    },
    paira: function(ev, dentro){
      var r = o.cv.getBoundingClientRect();
      if (ev && r.width) { s.mx = (ev.clientX - r.left) / r.width; s.my = 1 - (ev.clientY - r.top) / r.height; }
      s.hvA = dentro ? 1 : 0; acorda();
    },
    redesenha: function(){ o.ajusta(); s.cB = cobre(o.img, o.cw, o.ch); desenha(); },
    remove: function(){ if (raf) cancelAnimationFrame(raf); raf = 0; o.cv.remove(); }
  };
  if (W.ResizeObserver) new ResizeObserver(function(){ if (o.cv.isConnected) api.redesenha(); }).observe(img);
  desenha();
  return api;
}
function ligaPairar(alvo, vivo){
  if (TOQUE) return;
  alvo.addEventListener('pointerenter', function(ev){ vivo.paira(ev, true); });
  alvo.addEventListener('pointermove', function(ev){ vivo.paira(ev, true); });
  alvo.addEventListener('pointerleave', function(ev){ vivo.paira(ev, false); });
}
function entrada(){
  var q = document.querySelector('.quadro[data-seq]');
  if (!q) return;
  var pilha = q.querySelector('.pilha'), atual = pilha.querySelector('img.on') || pilha.querySelector('img');
  pronta(atual).then(function(){
    if (!OF || OF.morto) return;
    var vivo = Vivo(atual);
    vivo.revela();
    ligaPairar(pilha, vivo);
    document.addEventListener('expo:troca', function(ev){
      var para = ev.detail && ev.detail.para;
      if (!para || !OF || OF.morto) return;
      pronta(para).then(function(){ if (OF && !OF.morto) vivo.troca(para); }, function(){});
    });
  }).catch(function(e){ if (e && e.name === 'SecurityError') return; });
}
function obra(){
  var img = document.querySelector('.ficha .retrato img');
  if (!img) return;
  pronta(img).then(function(){
    if (!OF || OF.morto) return;
    var vivo = Vivo(img);
    vivo.revela();
    ligaPairar(img.parentNode, vivo);
  }).catch(function(){});
}
function retratos(){
  if (TOQUE || !document.querySelector('.obra a')) return;
  var atual = null, alvo = null;
  document.addEventListener('pointerover', function(ev){
    var a = ev.target.closest && ev.target.closest('.obra a');
    if (!a || a === alvo || !OF || OF.morto) return;
    var img = a.querySelector('img');
    if (!img || !img.complete || !img.naturalWidth) return;
    if (atual) atual.remove();
    alvo = a;
    try {
      atual = Vivo(img, function(v){ v.remove(); if (atual === v) { atual = null; alvo = null; } });
    } catch (e) { atual = null; return; }
    atual.paira(ev, true);
    var v = atual;
    a.addEventListener('pointermove', function mv(e){ if (atual !== v) return a.removeEventListener('pointermove', mv); v.paira(e, true); });
    a.addEventListener('pointerleave', function sai(e){ a.removeEventListener('pointerleave', sai); if (alvo === a) alvo = null; v.paira(e, false); });
  });
}

/* ---------- Sala II: retícula ---------- */
function trama(){
  var imgs = document.querySelectorAll('.cena .moldura img');
  if (!imgs.length || !W.IntersectionObserver) return;
  var est = new Map();
  function toca(img){
    var e = est.get(img);
    if (!e || e.tocou || !e.pronta) { if (e) e.quer = true; return; }
    e.tocou = true;
    var t0 = agora(), dur = 1.9;
    (function passo(){
      if (!OF || OF.morto) return;
      var p = Math.min(1, (agora() - t0) / 1000 / dur);
      pinta('trama', e.o, {uP: p, uDot: 6.5 * DPR, uRes: [e.o.w, e.o.h], uCA: e.o.c}, {uA: e.t});
      if (p < 1) requestAnimationFrame(passo); else e.o.cv.remove();
    })();
  }
  var ver = new IntersectionObserver(function(es){
    es.forEach(function(x){ if (x.isIntersecting) { ver.unobserve(x.target); toca(x.target); } });
  }, {threshold: .3});
  var perto = new IntersectionObserver(function(es){
    es.forEach(function(x){
      if (!x.isIntersecting) return;
      var img = x.target; perto.unobserve(img);
      if (!OF || OF.morto) return;
      var o = sobre(img); o.ctx.fillStyle = '#fff'; o.ctx.fillRect(0, 0, o.w, o.h);
      var e = {o: o}; est.set(img, e);
      pronta(img).then(function(){
        if (!OF || OF.morto) return;
        o.ajusta(); e.t = textura(img); e.pronta = true;
        pinta('trama', o, {uP: 0, uDot: 6.5 * DPR, uRes: [o.w, o.h], uCA: o.c}, {uA: e.t});
        if (e.quer) toca(img);
      }).catch(function(){ o.cv.remove(); });
    });
  }, {rootMargin: '0px 0px 30% 0px'});
  [].forEach.call(imgs, function(img){ perto.observe(img); ver.observe(img); });
}

/* ---------- Sala III: feixe de luz ---------- */
function luz(){
  var imgs = document.querySelectorAll('.escuro .faixa img, .sala-escura .faixa img');
  if (!imgs.length || !W.IntersectionObserver) return;
  var vivos = [], vis = new Set(), raf = 0, px = -1, py = -1, mov = -1e9, t0 = agora(), ult = 0;
  if (!TOQUE) W.addEventListener('pointermove', function(ev){ px = ev.clientX; py = ev.clientY; mov = agora(); acorda(); }, {passive: true});
  W.addEventListener('scroll', acorda, {passive: true});
  function acorda(){ if (!raf && vis.size && !document.hidden) raf = requestAnimationFrame(passo); }
  function passo(ts){
    raf = 0;
    if (!OF || OF.morto || !vis.size || document.hidden) return;
    raf = requestAnimationFrame(passo);
    if (ts - ult < (TOQUE ? 40 : 33)) return;
    ult = ts;
    var t = (agora() - t0) / 1000, ih = W.innerHeight, rato = !TOQUE && (agora() - mov < 2600) && px >= 0;
    vis.forEach(function(e){
      var r = e.o.cv.getBoundingClientRect();
      if (!r.width) return;
      var cy = (r.top + r.height / 2) / ih, L, K;
      if (rato) {
        L = (px - r.left) / r.width;
        var dy = (py - (r.top + r.height / 2)) / Math.max(260, ih * .4);
        K = .45 + .7 * Math.exp(-dy * dy);
      } else {
        L = 1.1 - cy * 1.2 + Math.sin(t * .22 + e.i * 1.7) * .1;
        K = 1;
      }
      e.L += (L - e.L) * .08; e.K += (K - e.K) * .06;
      pinta('luz', e.o, {uRes: [e.o.w, e.o.h], uT: t, uL: e.L, uK: e.K, uCA: e.o.c}, {uA: e.t});
    });
  }
  var io = new IntersectionObserver(function(es){
    es.forEach(function(x){
      var e = x.target.__gl;
      if (x.isIntersecting) {
        if (!e) {
          var img = x.target; img.__gl = e = {i: vivos.length, L: .5, K: 1, carregando: true};
          vivos.push(e);
          pronta(img).then(function(){
            if (!OF || OF.morto) return;
            e.t = textura(img); e.o = sobre(img); e.carregando = false;
            var r = e.o.cv.getBoundingClientRect(); e.L = 1.1 - (r.top + r.height / 2) / W.innerHeight * 1.2;
            if (W.ResizeObserver) new ResizeObserver(function(){ e.o.ajusta(); }).observe(img);
            if (e.vis) { vis.add(e); acorda(); }
          }).catch(function(){});
        }
        e.vis = true; if (!e.carregando) { vis.add(e); acorda(); }
      } else if (e) { e.vis = false; vis.delete(e); }
    });
  }, {rootMargin: '10% 0px'});
  [].forEach.call(imgs, function(img){ io.observe(img); });
  document.addEventListener('visibilitychange', acorda);
}

/* ---------- partida ---------- */
function seguro(f){ try { f(); } catch (e) { if (e && e.name !== 'SecurityError') console.error('expo-gl:', e.message || e); } }
seguro(tinta);
var precisa = document.querySelector('.quadro[data-seq], .ficha .retrato img, .obra a, .cena .moldura img, .faixa img');
if (!precisa) { if (st.img === '-') relata('img', 'nada'); return; }
if (!oficina()) return;
seguro(entrada); seguro(obra); seguro(retratos); seguro(trama); seguro(luz);
})();
