/* 三维风场场景：基于 Three.js，供风场实验室页面使用 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SIZE = 260;

export function createWindScene({ canvas, wrap, getParams, getLayers, getSceneName, isPaused, onSample }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05101a);
  scene.fog = new THREE.Fog(0x061522, 120, 400);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1400);
  camera.position.set(70, 54, 98);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 48;
  controls.maxDistance = 250;
  controls.minPolarAngle = 0.28;
  controls.maxPolarAngle = Math.PI / 2.08;
  controls.target.set(0, 8, 0);

  // ---------- 灯光 ----------
  scene.add(new THREE.HemisphereLight(0x8fd0ff, 0x08161f, 0.85));
  const sun = new THREE.DirectionalLight(0xa8dcff, 1.5);
  sun.position.set(95, 150, 80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -170;
  sun.shadow.camera.right = sun.shadow.camera.top = 170;
  sun.shadow.camera.far = 520;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x2f7f9f, 0.45);
  fill.position.set(-90, 60, -80);
  scene.add(fill);

  // ---------- 天空穹顶 + 星点 ----------
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x0a2a46) },
        bottom: { value: new THREE.Color(0x03080f) }
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'varying vec3 vP; uniform vec3 top; uniform vec3 bottom;' +
        'void main(){ float h = clamp(normalize(vP).y * 0.5 + 0.5, 0.0, 1.0);' +
        'gl_FragColor = vec4(mix(bottom, top, pow(h, 0.7)), 1.0); }'
    })
  );
  scene.add(sky);

  const starPos = new Float32Array(520 * 3);
  for (let i = 0; i < 520; i++) {
    const r = 430, theta = Math.random() * Math.PI * 2, phi = Math.acos(Math.random() * 0.85);
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) + 30;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0x9fd8ff, size: 1.1, transparent: true, opacity: 0.55, depthWrite: false
  })));

  // ---------- 地形 ----------
  const heightAt = (x, z) => {
    const flat = Math.abs(x) < 16 && Math.abs(z) < 74;
    if (flat) return 0;
    return 3.4 * Math.sin(x * 0.045) * Math.cos(z * 0.04)
      + 1.5 * Math.sin(x * 0.11 + z * 0.07)
      + 1.1 * Math.cos(z * 0.09) + 0.6;
  };

  const terrainGeo = new THREE.PlaneGeometry(SIZE, SIZE, 90, 90);
  const tp = terrainGeo.attributes.position;
  const tColors = [];
  const lowColor = new THREE.Color(0x10333a);
  const highColor = new THREE.Color(0x2a6270);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getY(i);
    const h = heightAt(x, y);
    tp.setZ(i, h);
    const t = THREE.MathUtils.clamp((h + 1) / 7, 0, 1);
    const c = lowColor.clone().lerp(highColor, t);
    tColors.push(c.r, c.g, c.b);
  }
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(tColors, 3));
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0.05
  }));
  terrain.rotation.x = -Math.PI / 2;
  terrain.receiveShadow = true;
  scene.add(terrain);

  const grid = new THREE.Mesh(terrainGeo, new THREE.MeshBasicMaterial({
    color: 0x3fb0c4, wireframe: true, transparent: true, opacity: 0.09, depthWrite: false
  }));
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = 0.06;
  scene.add(grid);

  // ---------- 跑道 / 飞机 / 风向袋 ----------
  const airportGroup = new THREE.Group();
  scene.add(airportGroup);

  const runwayFallback = new THREE.Group();
  const runwayBase = new THREE.Mesh(
    new THREE.BoxGeometry(11, 0.4, 120),
    new THREE.MeshStandardMaterial({ color: 0x2b323a, roughness: 0.9 })
  );
  runwayBase.position.y = 0.2;
  runwayBase.receiveShadow = true;
  runwayFallback.add(runwayBase);
  for (let z = -54; z <= 54; z += 8) {
    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 3.4),
      new THREE.MeshBasicMaterial({ color: 0x8fa6b8 })
    );
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, 0.44, z);
    runwayFallback.add(stripe);
  }
  airportGroup.add(runwayFallback);

  new GLTFLoader().load('models/runway.glb', (gltf) => {
    airportGroup.remove(runwayFallback);
    gltf.scene.position.y = 0.08;
    gltf.scene.traverse((m) => {
      if (m.isMesh) {
        m.receiveShadow = true;
        m.castShadow = true;
        if (m.material && m.material.color) m.material.color.multiplyScalar(0.85);
      }
    });
    airportGroup.add(gltf.scene);
  }, undefined, () => {
    console.warn('未找到 runway.glb，使用程序化跑道');
  });

  const planeHolder = new THREE.Group();
  planeHolder.position.set(0, 18, 170);
  scene.add(planeHolder);
  new GLTFLoader().load('models/aircraft.glb', (gltf) => {
    gltf.scene.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    planeHolder.add(gltf.scene);
  }, undefined, () => {
    const mat = new THREE.MeshStandardMaterial({ color: 0xd5e4ef, roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 14), mat);
    body.position.y = 1.3;
    const wing = new THREE.Mesh(new THREE.BoxGeometry(16, 0.25, 2.5), mat);
    wing.position.y = 1.1;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2.8, 2),
      new THREE.MeshStandardMaterial({ color: 0xc0392b }));
    fin.position.set(0, 3, 6.5);
    body.castShadow = wing.castShadow = true;
    planeHolder.add(body, wing, fin);
  });

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 9),
    new THREE.MeshStandardMaterial({ color: 0x7d8f9f })
  );
  pole.position.set(16, 4.5, -34);
  airportGroup.add(pole);
  const sock = new THREE.Mesh(
    new THREE.ConeGeometry(0.9, 3.8, 12),
    new THREE.MeshStandardMaterial({ color: 0xff7a45, roughness: 0.7 })
  );
  sock.geometry.translate(0, 1.9, 0);
  sock.position.set(16, 8.4, -34);
  airportGroup.add(sock);

  // ---------- 海岸 / 城市 变体 ----------
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE + 60, SIZE / 2 + 30),
    new THREE.MeshStandardMaterial({
      color: 0x0a3350, roughness: 0.25, metalness: 0.35,
      transparent: true, opacity: 0.88
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.12, SIZE / 4 + 15);
  water.visible = false;
  scene.add(water);

  const shorelineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-SIZE / 2, 0.2, 8), new THREE.Vector3(SIZE / 2, 0.2, 8)
  ]);
  const shoreline = new THREE.Line(shorelineGeo, new THREE.LineBasicMaterial({
    color: 0x5fe6d8, transparent: true, opacity: 0.55
  }));
  shoreline.visible = false;
  scene.add(shoreline);

  const cityGroup = new THREE.Group();
  for (let i = 0; i < 54; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = side * (24 + Math.random() * 78);
    const z = (Math.random() - 0.5) * 150;
    const h = 4 + Math.random() * 20;
    const w = 5 + Math.random() * 7;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, w),
      new THREE.MeshStandardMaterial({
        color: 0x14293a, emissive: 0x0d2c44, emissiveIntensity: 0.65,
        roughness: 0.8, metalness: 0.2
      })
    );
    box.position.set(x, h / 2, z);
    box.castShadow = true;
    box.receiveShadow = true;
    cityGroup.add(box);
  }
  cityGroup.visible = false;
  scene.add(cityGroup);

  // ---------- 风场流线 ----------
  const N = 900;
  const bounds = { x: 110, y: 46, z: 110 };
  const windPos = new Float32Array(N * 3);
  const segPos = new Float32Array(N * 6);
  const segCol = new Float32Array(N * 6);
  for (let i = 0; i < N; i++) {
    windPos[i * 3] = (Math.random() - 0.5) * 2 * bounds.x;
    windPos[i * 3 + 1] = Math.random() * bounds.y + 1;
    windPos[i * 3 + 2] = (Math.random() - 0.5) * 2 * bounds.z;
  }
  const windGeo = new THREE.BufferGeometry();
  windGeo.setAttribute('position', new THREE.BufferAttribute(segPos, 3));
  windGeo.setAttribute('color', new THREE.BufferAttribute(segCol, 3));
  const windStreaks = new THREE.LineSegments(windGeo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.62,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  scene.add(windStreaks);

  const ramp = [new THREE.Color(0x35d2ff), new THREE.Color(0x3df0c8),
    new THREE.Color(0xffd166), new THREE.Color(0xff5b47)];
  const speedColor = (s) => {
    const t = THREE.MathUtils.clamp(s / 30, 0, 1) * 3;
    const i = Math.min(2, Math.floor(t));
    return ramp[i].clone().lerp(ramp[i + 1], t - i);
  };

  // ---------- 云层 ----------
  const cloudTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    for (const [x, y, r] of [[45, 70, 38], [70, 60, 42], [95, 72, 34], [60, 82, 30], [85, 85, 26]]) {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.85)');
      grad.addColorStop(0.6, 'rgba(255,255,255,0.35)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    }
    return new THREE.CanvasTexture(cv);
  })();
  const cloudGroup = new THREE.Group();
  const cloudSprites = [];
  for (let i = 0; i < 22; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: cloudTex, color: 0xcfe6f5, transparent: true,
      opacity: 0.3, depthWrite: false
    }));
    sprite.position.set((Math.random() - 0.5) * 230, 46 + Math.random() * 16, (Math.random() - 0.5) * 230);
    sprite.scale.set(34 + Math.random() * 28, 15 + Math.random() * 9, 1);
    cloudGroup.add(sprite);
    cloudSprites.push(sprite);
  }
  scene.add(cloudGroup);

  // ---------- 降水 ----------
  const RN = 1400;
  const rainPos = new Float32Array(RN * 3);
  for (let i = 0; i < RN; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 190;
    rainPos[i * 3 + 1] = Math.random() * 55 + 0.5;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 190;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.PointsMaterial({
    color: 0x6fc8ff, size: 0.5, transparent: true, opacity: 0.75, depthWrite: false
  });
  const rain = new THREE.Points(rainGeo, rainMat);
  rain.visible = false;
  scene.add(rain);

  // ---------- 选点标记 ----------
  const marker = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.4, 3.2, 40),
    new THREE.MeshBasicMaterial({ color: 0x74f7e0, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  marker.add(ring);
  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 16, 8),
    new THREE.MeshBasicMaterial({ color: 0x74f7e0, transparent: true, opacity: 0.45 })
  );
  beacon.position.y = 8;
  marker.add(beacon);
  marker.visible = false;
  scene.add(marker);

  // ---------- 采样 ----------
  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();
  function sample(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return null;
    const nx = THREE.MathUtils.clamp((hitPoint.x + SIZE / 2) / SIZE, 0, 1);
    const ny = THREE.MathUtils.clamp((hitPoint.z + SIZE / 2) / SIZE, 0, 1);
    marker.position.set(hitPoint.x, 0.35, hitPoint.z);
    marker.visible = true;
    return { nx, ny };
  }

  // ---------- 尺寸 ----------
  function resize() {
    const rect = wrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    renderer.setSize(rect.width, rect.height, false);
    camera.aspect = rect.width / rect.height;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(wrap);

  // ---------- 动画 ----------
  const flight = { z: 170, y: 18, phase: '进近' };
  const clock = new THREE.Clock();
  let elapsed = 0;

  function updateFlight(dt, speed, direction) {
    const rad = THREE.MathUtils.degToRad(direction);
    const crosswind = speed * Math.sin(rad);
    const headwind = -speed * Math.cos(rad);
    const ground = Math.max(12, 26 - headwind * 0.8);
    const turb = speed >= 10 ? Math.sin(performance.now() * 0.012) * 0.12 * (speed / 10) : 0;
    if (flight.phase === '进近') {
      flight.z -= ground * dt;
      flight.y = Math.max(0.9, 18 * (flight.z - 25) / 145) + turb;
      planeHolder.position.x = crosswind * 0.35 * (flight.z / 170);
      planeHolder.rotation.y = crosswind * 0.02;
      planeHolder.rotation.x = -0.04;
      if (flight.z <= 25) flight.phase = '接地滑跑';
    } else if (flight.phase === '接地滑跑') {
      flight.z -= Math.max(8, ground - (25 - flight.z) * 0.25) * dt;
      flight.y = 0.9;
      planeHolder.position.x *= 0.9;
      planeHolder.rotation.y *= 0.9;
      planeHolder.rotation.x = 0;
      if (flight.z <= -25) flight.phase = '起飞';
    } else {
      flight.z -= (ground + 6) * dt;
      flight.y += (22 - flight.y) * dt * 0.8;
      planeHolder.rotation.x = 0.12;
      if (flight.z <= -170) {
        flight.z = 170;
        flight.y = 18;
        flight.phase = '进近';
        planeHolder.position.x = 0;
      }
    }
    planeHolder.position.y = flight.y;
    planeHolder.position.z = flight.z;
  }

  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    const paused = isPaused();
    if (!paused) elapsed += dt;

    const p = getParams();
    const layers = getLayers();
    const sceneName = getSceneName();
    const rad = THREE.MathUtils.degToRad(p.direction);
    const vx = p.speed * Math.sin(rad);
    const vz = -p.speed * Math.cos(rad);

    // 场景变体
    const isAirport = sceneName !== 'coast' && sceneName !== 'city';
    airportGroup.visible = isAirport;
    planeHolder.visible = isAirport;
    water.visible = sceneName === 'coast';
    shoreline.visible = sceneName === 'coast';
    cityGroup.visible = sceneName === 'city';

    grid.visible = layers.terrain;
    terrain.visible = layers.terrain;

    // 风场流线
    windStreaks.visible = layers.flow;
    const c = speedColor(p.speed);
    const streakLen = 0.5;
    for (let i = 0; i < N; i++) {
      if (!paused) {
        let nx = windPos[i * 3] + vx * dt;
        let nz = windPos[i * 3 + 2] + vz * dt;
        if (nx > bounds.x) nx = -bounds.x; else if (nx < -bounds.x) nx = bounds.x;
        if (nz > bounds.z) nz = -bounds.z; else if (nz < -bounds.z) nz = bounds.z;
        windPos[i * 3] = nx;
        windPos[i * 3 + 2] = nz;
      }
      const px = windPos[i * 3], py = windPos[i * 3 + 1], pz = windPos[i * 3 + 2];
      segPos[i * 6] = px; segPos[i * 6 + 1] = py; segPos[i * 6 + 2] = pz;
      segPos[i * 6 + 3] = px - vx * streakLen;
      segPos[i * 6 + 4] = py;
      segPos[i * 6 + 5] = pz - vz * streakLen;
      segCol[i * 6] = c.r; segCol[i * 6 + 1] = c.g; segCol[i * 6 + 2] = c.b;
      segCol[i * 6 + 3] = c.r * 0.18;
      segCol[i * 6 + 4] = c.g * 0.18;
      segCol[i * 6 + 5] = c.b * 0.18;
    }
    windGeo.attributes.position.needsUpdate = true;
    windGeo.attributes.color.needsUpdate = true;

    // 云层
    const cloudOpacity = (p.humidity / 100) * 0.55;
    const cloudsOn = layers.clouds && p.humidity > 10;
    cloudGroup.visible = cloudsOn;
    cloudSprites.forEach((sprite, i) => {
      sprite.material.opacity = cloudOpacity * (0.7 + (i % 5) * 0.08);
      if (!paused && cloudsOn) {
        sprite.position.x += vx * dt * 0.25;
        sprite.position.z += vz * dt * 0.25;
        if (sprite.position.x > 120) sprite.position.x = -120;
        if (sprite.position.x < -120) sprite.position.x = 120;
        if (sprite.position.z > 120) sprite.position.z = -120;
        if (sprite.position.z < -120) sprite.position.z = 120;
      }
    });

    // 降水：湿度 ≥ 80 才降水，气温 ≤ 0 为雪
    const snow = p.temperature <= 0;
    rain.visible = layers.precip && p.humidity >= 80;
    rainMat.color.set(snow ? 0xdff6ff : 0x6fc8ff);
    rainMat.size = snow ? 1.15 : 0.5;
    if (rain.visible && !paused) {
      const arr = rainGeo.attributes.position.array;
      const fall = snow ? 3.5 : 16;
      for (let i = 0; i < RN; i++) {
        arr[i * 3] += vx * dt * 0.45;
        arr[i * 3 + 1] -= fall * dt;
        arr[i * 3 + 2] += vz * dt * 0.45;
        if (arr[i * 3 + 1] < 0.3) {
          arr[i * 3 + 1] = 55;
          arr[i * 3] = (Math.random() - 0.5) * 190;
          arr[i * 3 + 2] = (Math.random() - 0.5) * 190;
        }
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    // 风向袋与飞机
    sock.rotation.z = Math.PI / 2;
    sock.rotation.y = -rad + Math.PI;
    if (isAirport && !paused) updateFlight(dt, p.speed, p.direction);

    marker.children[0].material.opacity = 0.6 + Math.sin(elapsed * 3) * 0.25;

    controls.update();
    renderer.render(scene, camera);
  }

  resize();
  frame();

  return {
    resize,
    sample,
    clearSelection() { marker.visible = false; },
    resetView() {
      camera.position.set(70, 54, 98);
      controls.target.set(0, 8, 0);
      controls.update();
    }
  };
}
