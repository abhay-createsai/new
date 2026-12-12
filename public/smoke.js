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
      "radial-gradient(65% 50% at 18% 20%, rgba(124,58,237,.22), transparent 65%)," +
      "radial-gradient(60% 55% at 82% 75%, rgba(56,189,248,.22), transparent 65%)";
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
    "  float v=0.,a=.52;",
    "  mat2 m=mat2(.80,.60,-.60,.80);",
    "  for(int i=0;i<4;i++){v+=a*snoise(p);p=m*p*1.95;a*=.48;}",
    "  return v;",
    "}",
    "float ridgeWisp(vec2 p){",
    "  float v=0.,a=.55;",
    "  mat2 m=mat2(.82,.57,-.57,.82);",
    "  for(int i=0;i<4;i++){",
    "    float r=1.-abs(snoise(p));",
    "    v+=a*r*r;",
    "    p=m*p*2.02;",
    "    a*=.46;",
    "  }",
    "  return v;",
    "}",
    "float dither(vec2 co){return fract(sin(dot(co,vec2(12.9898,78.233)))*43758.5453)-.5;}",
    "void main(){",
    "  vec2 uv=gl_FragCoord.xy/uR;",
    "  float asp=uR.x/uR.y;",
    "  vec2 p=vec2((uv.x-.5)*asp,uv.y-.5)*1.85;",
    "  float t=uT*.085;",
    "  vec2 mPos=vec2((uM.x-.5)*asp,uM.y-.5)*1.85;",
    "  float mDist=length(p-mPos);",
    "  vec2 swirl=vec2(-(p.y-mPos.y),(p.x-mPos.x))*exp(-mDist*1.4)*uM.z*.55;",
    "  p+=swirl;",
    "  vec2 q=vec2(fbm(p+vec2(0.,-t*.75)),fbm(p+vec2(4.1,2.3)+vec2(t*.35,-t*.6)));",
    "  vec2 r=vec2(fbm(p+1.85*q+vec2(1.7,9.2)-vec2(t*.25,t*.9)),fbm(p+1.85*q+vec2(8.3,2.8)+vec2(t*.3,-t*.8)));",
    "  float body=smoothstep(-.2,.95,fbm(p+2.1*r+vec2(0.,-t*1.1)));",
    "  float tendrils=smoothstep(.48,1.24,ridgeWisp(p*1.15+2.2*r+vec2(t*.12,-t*1.25)));",
    "  float fine=smoothstep(.60,1.32,ridgeWisp(p*2.1-1.6*q+vec2(-t*.2,-t*1.6)));",
    "  float puffDist=distance(uv,uP.xy);",
    "  float puff=uP.z*exp(-puffDist*puffDist*14.);",
    "  float cursorHalo=uM.z*exp(-mDist*mDist*1.8);",
    "  vec3 base=vec3(.014,.016,.025);",
    "  vec3 deepIndigo=vec3(.14,.11,.30);",
    "  vec3 smokeBody=vec3(.20,.23,.30);",
    "  vec3 smokeWisp=vec3(.82,.88,.95);",
    "  vec3 cyanTint=vec3(.22,.74,.97);",
    "  vec3 col=base;",
    "  col+=deepIndigo*body*.28;",
    "  col+=smokeBody*body*.52;",
    "  col+=smokeWisp*pow(max(tendrils,.0001),1.35)*.50;",
    "  col+=mix(smokeWisp,cyanTint,.38)*pow(max(fine,.0001),1.45)*.28;",
    "  col+=cyanTint*body*tendrils*(.18+cursorHalo*.36);",
    "  col+=mix(smokeWisp,cyanTint,.5)*puff*(.45+.55*tendrils);",
    "  col*=1.-.26*length(uv-.5);",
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
    var dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    canvas.width = Math.max(400, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(300, Math.floor(window.innerHeight * dpr));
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
    mouse.e = Math.min(1, mouse.e + 0.18);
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
