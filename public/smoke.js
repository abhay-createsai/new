(function () {
  "use strict";

  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var canvas = document.getElementById("smoke");
  if (!canvas) return;

  var gl = null;
  try {
    gl = canvas.getContext("webgl", {
      antialias: true,
      alpha: false,
      powerPreference: "low-power"
    });
  } catch (e) {}

  if (!gl) {
    document.body.style.backgroundImage =
      "radial-gradient(65% 50% at 18% 20%, rgba(99,102,241,.22), transparent 65%)," +
      "radial-gradient(60% 55% at 82% 78%, rgba(56,189,248,.22), transparent 65%)";
    return;
  }

  var vs = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  var fs = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    "uniform vec2 uR;uniform float uT;uniform vec3 uP;uniform vec3 uM;",
    "vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;}",
    "vec2 mod289(vec2 x){return x-floor(x*(1./289.))*289.;}",
    "vec3 permute(vec3 x){return mod289(((x*34.)+1.)*x);}",
    "float snoise(vec2 v){",
    "  const vec4 C=vec4(.211324865405187,.366025403784439,-.577350269189626,.024390243902439);",
    "  vec2 i=floor(v+dot(v,C.yy));",
    "  vec2 x0=v-i+dot(i,C.xx);",
    "  vec2 i1=(x0.x>x0.y)?vec2(1.,0.):vec2(0.,1.);",
    "  vec4 x12=x0.xyxy+C.xxzz;x12.xy-=i1;",
    "  i=mod289(i);",
    "  vec3 p=permute(permute(i.y+vec3(0.,i1.y,1.))+i.x+vec3(0.,i1.x,1.));",
    "  vec3 m=max(.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.);",
    "  m=m*m;m=m*m;",
    "  vec3 x=2.*fract(p*C.www)-1.;",
    "  vec3 h=abs(x)-.5;vec3 ox=floor(x+.5);vec3 a0=x-ox;",
    "  m*=1.79284291400159-.85373472095314*(a0*a0+h*h);",
    "  vec3 g;g.x=a0.x*x0.x+h.x*x0.y;g.yz=a0.yz*x12.xz+h.yz*x12.yw;",
    "  return 130.*dot(m,g);",
    "}",
    "float fbm(vec2 p){",
    "  float v=0.,a=.54;",
    "  mat2 m=mat2(.82,.57,-.57,.82);",
    "  for(int i=0;i<4;i++){v+=a*snoise(p);p=m*p*1.78;a*=.48;}",
    "  return v;",
    "}",
    "float dither(vec2 co){return fract(sin(dot(co,vec2(12.9898,78.233)))*43758.5453)-.5;}",
    "void main(){",
    "  vec2 uv=gl_FragCoord.xy/uR;",
    "  float asp=uR.x/uR.y;",
    "  vec2 p=vec2((uv.x-.5)*asp,uv.y-.5)*1.28;",
    "  float t=uT*.07;",
    "  vec2 mPos=vec2((uM.x-.5)*asp,uM.y-.5)*1.28;",
    "  float mDist=length(p-mPos);",
    "  vec2 mSwirl=vec2(-(p.y-mPos.y),(p.x-mPos.x))*exp(-mDist*1.9)*uM.z*.28;",
    "  p+=mSwirl;",
    "  vec2 q=vec2(fbm(p+vec2(t*.18,-t*.38)),fbm(p+vec2(3.7,1.9)+vec2(-t*.15,-t*.32)));",
    "  vec2 r=vec2(fbm(p+1.55*q+vec2(1.4,6.8)+vec2(t*.12,-t*.45)),fbm(p+1.55*q+vec2(5.2,2.1)+vec2(-t*.14,-t*.40)));",
    "  float smoke=smoothstep(-.18,.98,fbm(p*.92+1.65*r+vec2(0.,-t*.55)));",
    "  float veilA=exp(-pow((p.y+.24+q.x*.34+sin(p.x*1.1+t*.9)*.08)*2.0,2.));",
    "  float veilB=exp(-pow((p.y-.18+r.y*.36-cos(p.x*0.9-t*.7)*.10)*1.8,2.));",
    "  float wisps=smoothstep(.28,.95,smoke*.65+(veilA+veilB)*.35);",
    "  float puffDist=distance(uv,uP.xy);",
    "  float puff=uP.z*exp(-puffDist*puffDist*12.);",
    "  float cursorHalo=uM.z*exp(-mDist*mDist*2.2);",
    "  vec3 base=vec3(.016,.019,.030);",
    "  vec3 deepIndigo=vec3(.13,.15,.34);",
    "  vec3 mistSlate=vec3(.34,.42,.56);",
    "  vec3 silverPlume=vec3(.72,.80,.90);",
    "  vec3 arcticGlow=vec3(.16,.68,.92);",
    "  vec3 col=base;",
    "  col+=deepIndigo*smoke*.48;",
    "  col+=mistSlate*wisps*.42;",
    "  col+=silverPlume*pow(max(veilA*smoke,.0001),1.25)*.34;",
    "  col+=arcticGlow*veilB*(.20+.18*smoothstep(.75,0.,uv.y)+cursorHalo*.26);",
    "  col+=mix(silverPlume,arcticGlow,.45)*puff*.42;",
    "  col*=1.-.32*length(uv-.5);",
    "  col+=dither(gl_FragCoord.xy)/255.;",
    "  gl_FragColor=vec4(clamp(col,0.,1.),1.);",
    "}"
  ].join("\n");

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }
  var vsObj = compile(gl.VERTEX_SHADER, vs);
  var fsObj = compile(gl.FRAGMENT_SHADER, fs);
  var prog = vsObj && fsObj ? gl.createProgram() : null;
  if (prog) {
    gl.attachShader(prog, vsObj);
    gl.attachShader(prog, fsObj);
    gl.linkProgram(prog);
  }
  if (!prog || !gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

  gl.useProgram(prog);
  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  var uR = gl.getUniformLocation(prog, "uR");
  var uT = gl.getUniformLocation(prog, "uT");
  var uP = gl.getUniformLocation(prog, "uP");
  var uM = gl.getUniformLocation(prog, "uM");
  var puff = { x: 0.5, y: 0.5, s: 0 };
  var mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, e: 0 };

  function resize() {
    var isMobile = window.innerWidth < 768;
    var dpr = isMobile ? 0.85 : Math.min(window.devicePixelRatio || 1, 1.25);
    canvas.width = Math.max(320, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(240, Math.floor(window.innerHeight * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function draw(ms) {
    gl.uniform2f(uR, canvas.width, canvas.height);
    gl.uniform1f(uT, ms / 1000);
    gl.uniform3f(uP, puff.x, puff.y, puff.s);
    gl.uniform3f(uM, mouse.x, mouse.y, mouse.e);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  window.__puff = function (x, y) {
    puff.x = x / window.innerWidth;
    puff.y = 1 - y / window.innerHeight;
    puff.s = 1;
    if (reduce) draw(24000);
  };

  window.addEventListener("pointermove", function (ev) {
    if (reduce) return;
    mouse.tx = ev.clientX / window.innerWidth;
    mouse.ty = 1 - ev.clientY / window.innerHeight;
    mouse.e = Math.min(1, mouse.e + 0.16);
  }, { passive: true });

  resize();
  window.addEventListener("resize", function () {
    resize();
    if (reduce) draw(24000);
  });

  var t0 = performance.now() - 24000;
  var raf = 0;
  function loop() {
    puff.s *= 0.945;
    if (puff.s < 0.005) puff.s = 0;
    mouse.x += (mouse.tx - mouse.x) * 0.08;
    mouse.y += (mouse.ty - mouse.y) * 0.08;
    mouse.e *= 0.97;
    if (mouse.e < 0.004) mouse.e = 0;
    draw(performance.now() - t0);
    raf = requestAnimationFrame(loop);
  }

  if (reduce) {
    draw(24000);
  } else {
    loop();
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
      else if (!raf) { loop(); }
    });
  }
})();
