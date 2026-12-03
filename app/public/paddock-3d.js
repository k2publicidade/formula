import * as THREE from '/three.module.js';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const slots = new Map();
const stage = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(37, 1, 0.1, 100);
const group = new THREE.Group();
const rig = new THREE.Group();
stage.add(group, rig);

const paint = new THREE.MeshPhysicalMaterial({
  color: 0xd92b36, metalness: 0.24, roughness: 0.25, clearcoat: 0.85, clearcoatRoughness: 0.18
});
const carbon = new THREE.MeshStandardMaterial({ color: 0x24262c, metalness: 0.35, roughness: 0.44 });
const rubber = new THREE.MeshStandardMaterial({ color: 0x16171c, roughness: 0.77 });
const rim = new THREE.MeshStandardMaterial({ color: 0x8b91a0, metalness: 0.76, roughness: 0.32 });
const highlight = new THREE.MeshStandardMaterial({ color: 0xf4efda, metalness: 0.26, roughness: 0.35 });
const brake = new THREE.MeshStandardMaterial({ color: 0xd30d22, emissive: 0xf21823, emissiveIntensity: 1.6 });
const boxGeometry = new THREE.BoxGeometry();

function mesh(geometry, material, parent, x = 0, y = 0, z = 0) {
  const part = new THREE.Mesh(geometry, material);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

function box(parent, material, width, height, length, x, y, z) {
  const part = mesh(boxGeometry, material, parent, x, y, z);
  part.scale.set(width, height, length);
  return part;
}

function strut(parent, material, a, b, thickness = 0.045) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const direction = end.clone().sub(start);
  const rod = mesh(new THREE.CylinderGeometry(thickness, thickness, direction.length(), 8), material, parent);
  rod.position.copy(start).addScaledVector(direction, 0.5);
  rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  return rod;
}

// Each section stores length, lateral radius, vertical radius and center height.
function shell(parent, material, sections, x = 0) {
  const points = [], indices = [], sides = 20;
  sections.forEach(([length, width, height, center], row) => {
    for (let side = 0; side < sides; side++) {
      const theta = side / sides * 2 * Math.PI;
      points.push(width * Math.cos(theta), center + height * Math.sin(theta), length);
      if (!row) continue;
      const a = (row - 1) * sides + side;
      const b = (row - 1) * sides + (side + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  });
  for (const row of [0, sections.length - 1]) {
    // Duplicate the rim so the flat cap doesn't change the curved side normals.
    const rimStart = points.length / 3;
    points.push(...points.slice(row * sides * 3, (row + 1) * sides * 3));
    const capCenter = points.length / 3;
    points.push(0, sections[row][3], sections[row][0]);
    for (let side = 0; side < sides; side++) {
      const a = rimStart + side;
      const b = rimStart + (side + 1) % sides;
      if (row === 0) indices.push(capCenter, b, a);
      else indices.push(capCenter, a, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return mesh(geometry, material, parent, x);
}

function tube(parent, material, points, radius) {
  const path = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  return mesh(new THREE.TubeGeometry(path, 20, radius, 8, false), material, parent);
}

function slick(radius, width) {
  const half = width / 2;
  const profile = [
    [0,-half], [.86,-half], [.94,-half*.91], [.99,-half*.67],
    [1,-half*.36], [1,half*.36], [.99,half*.67], [.94,half*.91],
    [.86,half], [0,half]
  ];
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r * radius, y)), 28);
}

function createSingleSeater() {
  const car = new THREE.Group();
  shell(car, paint, [
    [-2.6,0.07,0.04,0.39],[-2.35,0.28,0.19,0.46],[-1.6,0.42,0.33,0.57],
    [-0.75,0.50,0.30,0.49],[-0.05,0.51,0.25,0.43],[0.7,0.39,0.25,0.48],
    [1.34,0.25,0.16,0.41],[2.12,0.18,0.08,0.27],[2.67,0.09,0.06,0.23],[2.76,0.01,0.01,0.23]
  ]);
  shell(car, carbon, [[-2.58,.02,.02,.16],[-2.34,.64,.05,.16],[-1.46,1.01,.065,.16],[1.17,.77,.05,.16],[1.66,.27,.04,.16],[1.79,.02,.015,.16]]);
  shell(car, paint, [[-2.46,.03,.018,.49],[-1.7,.11,.14,.60],[-1.02,.18,.30,.86],[-.72,.19,.24,1.00],[-.61,.17,.17,.99],[-.57,.02,.03,.99]]);
  const intake = mesh(new THREE.SphereGeometry(1, 18, 12), carbon, car, 0, 1.03, -0.6);
  intake.scale.set(.16, .12, .055);

  const cockpit = mesh(new THREE.SphereGeometry(1, 24, 14), carbon, car, 0, .645, .03);
  cockpit.scale.set(.34,.095,.48);
  box(car, carbon, .37, .2, .22, 0, .69, -.23).rotation.x = -.22;
  tube(car, carbon, [[-.36,.70,-.43],[-.38,.94,.08],[-.26,.93,.45],[0,.9,.55],[.26,.93,.45],[.38,.94,.08],[.36,.70,-.43]], .052);
  strut(car, carbon, [0,.9,.54], [0,.65,.68], .042);

  for (const sign of [-1, 1]) {
    const side = sign * .61;
    shell(car, paint, [[-1.96,.015,.015,.37],[-1.57,.23,.11,.41],[-.88,.34,.22,.46],[-.1,.35,.2,.43],[.55,.27,.15,.41],[.70,.04,.05,.41]], side);
    shell(car, carbon, [[.51,.03,.02,.45],[.61,.24,.11,.45],[.67,.21,.09,.45],[.69,.02,.02,.45]], side);
    tube(car, highlight, [[sign*.12,.29,2.51],[sign*.19,.43,1.73],[sign*.27,.60,1.05],[sign*.38,.67,.69],[sign*.64,.64,.17],[sign*.78,.56,-1.33]], .014);
    strut(car, carbon, [sign*.32,.68,.33], [sign*.54,.77,.23], .026);
    box(car, paint, .18,.065,.12, sign*.56,.78,.20);
    box(car, paint,.08,.27,.62,sign*1.05,.25,2.38).rotation.x = -.14;
    box(car, paint,.085,.49,.48,sign*.91,.87,-2.31);
    strut(car, carbon, [sign*.24,.48,-2.3], [sign*.37,.89,-2.35]);
  }

  const frontWing = shell(car, carbon, [
    [-1.06,.22,.03,.16],[-.84,.30,.045,.15],[-.31,.29,.032,.12],
    [.31,.29,.032,.12],[.84,.30,.045,.15],[1.06,.22,.03,.16]
  ]);
  frontWing.position.z = 2.51;
  frontWing.rotation.y = Math.PI / 2;
  for (const side of [-1, 1]) {
    box(car, paint, .78,.047,.26,side*.66,.24,2.46).rotation.x = -.21;
    strut(car, carbon, [side*.32,.14,2.44], [side*.32,.235,2.47], .021);
    strut(car, carbon, [side*.065,.24,2.54], [side*.12,.14,2.57], .026);
  }
  tube(car, highlight, [
    [-1.01,.16,2.73],[-.84,.17,2.77],[-.31,.136,2.77],
    [.31,.136,2.77],[.84,.17,2.77],[1.01,.16,2.73]
  ], .009);
  box(car, carbon, 1.78,.085,.40,0,.88,-2.36).rotation.x = .18;
  box(car, paint, 1.8,.064,.21,0,1.00,-2.40).rotation.x = .12;
  box(car, brake,.18,.087,.042,0,.30,-2.62);

  for (const axle of [-1.74, 1.67]) {
    const rear = axle < 0;
    const radius = rear ? .465 : .426;
    const width = rear ? .40 : .31;
    const tireGeometry = slick(radius, width);
    for (const hand of [-1, 1]) {
      const x = hand*1.05;
      const tire = mesh(tireGeometry, rubber,car,x,radius,axle);
      tire.rotation.z = Math.PI/2;
      const outer = x + hand*width/2;
      const center = mesh(new THREE.CylinderGeometry(.235,.235,.027,20), carbon,car,outer,radius,axle);
      center.rotation.z = Math.PI/2;
      const colorRing = mesh(new THREE.TorusGeometry(radius*.84,.016,6,30), paint,car,outer+hand*.01,radius,axle);
      colorRing.rotation.y = Math.PI/2;
      const hub = mesh(new THREE.SphereGeometry(.09,12,8), rim,car,outer+hand*.015,radius,axle);
      hub.scale.x = .55;
      for (let spoke = 0; spoke < 5; spoke++) {
        const angle = spoke * 2*Math.PI/5;
        strut(car, rim, [outer+hand*.014,radius,axle],
          [outer+hand*.015,radius+Math.cos(angle)*.198,axle+Math.sin(angle)*.198], .013);
      }
      for (const y of [.29,.49]) {
        strut(car, carbon, [hand*.31,y,axle+.35], [hand*.88,radius,axle], .032);
        strut(car, carbon, [hand*.32,y,axle-.29], [hand*.88,radius,axle], .032);
      }
    }
  }
  return car;
}

const car = createSingleSeater();
group.add(car);
const bounds = new THREE.Box3().setFromObject(car, true);
const carCorners = [];
for (const x of [bounds.min.x, bounds.max.x]) {
  for (const y of [bounds.min.y, bounds.max.y]) {
    for (const z of [bounds.min.z, bounds.max.z]) carCorners.push(new THREE.Vector3(x, y, z));
  }
}

const viewDirection = new THREE.Vector3();
const viewRight = new THREE.Vector3();
const viewUp = new THREE.Vector3();
const offset = new THREE.Vector3();
const target = new THREE.Vector3();
const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

function frameCar(hero, progress) {
  if (hero) {
    target.set(0, 1.13, .12);
    viewDirection.set(.52 + .13 * progress, .23, 1);
  } else {
    target.set(0, .49, 0);
    viewDirection.set(.57, .42, 1);
  }
  viewDirection.normalize();
  viewRight.crossVectors(camera.up, viewDirection).normalize();
  viewUp.crossVectors(viewDirection, viewRight);
  const horizontalLimit = halfFov * camera.aspect * .86;
  const verticalLimit = halfFov * .83;
  let distance = hero ? 5.9 : 5.6;
  // Fit the rotated car, including the wings, with room around its silhouette.
  for (const corner of carCorners) {
    offset.copy(corner).applyQuaternion(car.quaternion).sub(target);
    const depth = offset.dot(viewDirection);
    distance = Math.max(distance, depth + Math.abs(offset.dot(viewRight)) / horizontalLimit,
      depth + Math.abs(offset.dot(viewUp)) / verticalLimit);
  }
  camera.position.copy(target).addScaledVector(viewDirection, distance);
  camera.lookAt(target);
}

stage.add(new THREE.HemisphereLight(0xe1e6ff, 0x68606c, 2.2));
const key = new THREE.DirectionalLight(0xffeee7, 3.2);
key.position.set(3,7,5);
stage.add(key);
const fill = new THREE.DirectionalLight(0xaec7ff, 1.5);
fill.position.set(-6,3,0);
stage.add(fill);
const rearLight = new THREE.DirectionalLight(0xff3326, 2.4);
rearLight.position.set(-2,4,-6);
stage.add(rearLight);

const asphalt = new THREE.MeshStandardMaterial({ color:0x14131a, roughness:.42, metalness:.23 });
const white = new THREE.MeshStandardMaterial({ color:0xb4aeb8, roughness:.74 });
const lamp = new THREE.MeshBasicMaterial({ color:0xfa253f });
const whiteLamp = new THREE.MeshBasicMaterial({ color:0xffebdc });
box(rig, asphalt, 22,.06,55,0,-.032,-12);
for (const side of [-1,1]) {
  box(rig, white,.065,.009,42,side*3.8,.009,-11);
  box(rig, carbon,.19,.75,41,side*5.3,.38,-12);
  for (let distance = 0; distance < 5; distance++) {
    const z = -3-distance*5;
    box(rig, carbon,.085,3.4,.085,side*5.5,1.7,z);
    box(rig, whiteLamp,.52,.12,.18,side*5.4,3.43,z);
    box(rig, white,.7,.008,.065,side*1.75,.008,z + 3.5);
  }
  box(rig, white,.053,.009,1.7,side*1.4,.01,2.45);
}
box(rig, white,2.85,.009,.055,0,.01,3.25);
box(rig, carbon,6.6,.27,.25,0,3.7,-7.7);
for (let i=0;i<5;i++) box(rig,lamp,.34,.21,.05,(i-2)*.58,3.69,-7.54);

const shadeCanvas = document.createElement('canvas');
shadeCanvas.width = shadeCanvas.height = 64;
const shadeContext = shadeCanvas.getContext('2d');
const ground = new THREE.Group();
group.add(ground);
if (shadeContext) {
  const shade = shadeContext.createRadialGradient(32,32,2,32,32,32);
  shade.addColorStop(0,'rgba(255,255,255,.82)');
  shade.addColorStop(.55,'rgba(255,255,255,.48)');
  shade.addColorStop(1,'rgba(255,255,255,0)');
  shadeContext.fillStyle = shade;
  shadeContext.fillRect(0,0,64,64);
  const gradient = new THREE.CanvasTexture(shadeCanvas);
  const plane = new THREE.PlaneGeometry();
  const shadow = mesh(plane, new THREE.MeshBasicMaterial({
    map:gradient, color:0x000000, transparent:true, depthWrite:false
  }), ground, 0,.018);
  shadow.scale.set(4.2,6.75,1);
  shadow.rotation.x = -Math.PI/2;
  const reflectionMaterial = new THREE.MeshBasicMaterial({
    map:gradient, color:0xff3527, transparent:true, opacity:.32,
    depthWrite:false, blending:THREE.AdditiveBlending
  });
  for (const side of [-1,1]) {
    for (let i = 0; i < 5; i++) {
      const z = -3 - i * 5;
      box(rig, lamp, .27,.09,.12,side*5.18,.52,z);
      const streak = mesh(plane, reflectionMaterial, rig, side*4.75,.004,z + .9);
      streak.scale.set(.58,4.4,1);
      streak.rotation.x = -Math.PI/2;
    }
  }
}

// The fixed track uses one draw for each box material.
const rigBoxes = new Map();
for (const part of rig.children) {
  if (part.geometry !== boxGeometry) continue;
  if (!rigBoxes.has(part.material)) rigBoxes.set(part.material, []);
  rigBoxes.get(part.material).push(part);
}
for (const [material, parts] of rigBoxes) {
  const batch = new THREE.InstancedMesh(boxGeometry, material, parts.length);
  parts.forEach((part, index) => {
    part.updateMatrix();
    batch.setMatrixAt(index, part.matrix);
  });
  rig.remove(...parts);
  rig.add(batch);
}

let renderer;
let unavailable = false;
let frame = 0;
const INTRO_DURATION = 3000;
const SPIN_DURATION = 2400;
const FRAME_INTERVAL = 1000 / 24;
const FULL_TURN = Math.PI * 2;
const atmosphere = new THREE.FogExp2(0x15101a, .070);
const night = new THREE.Color(0x15101a);

function configureRenderer() {
  if (renderer || unavailable) return renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha:true, antialias:true, powerPreference:'low-power' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.domElement.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      unavailable = true;
      stopClock();
      for (const element of slots.keys()) delete element.dataset.rendered;
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      unavailable = false;
      for (const slot of slots.values()) slot.dirty = true;
      schedule();
    });
  } catch {
    unavailable = true;
  }
  return unavailable ? null : renderer;
}

function draw(element, slot, time) {
  const canvas = slot.canvas;
  const rect = element.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;
  const engine = configureRenderer();
  if (!engine || engine.getContext().isContextLost()) return;
  const scale = Math.min(window.devicePixelRatio || 1, 1.45, 880 / Math.max(rect.width, rect.height));
  const width = Math.max(1, Math.round(rect.width * scale));
  const height = Math.max(1, Math.round(rect.height * scale));
  if (engine.domElement.width !== width || engine.domElement.height !== height) {
    engine.setSize(width,height,false);
  }
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  rig.visible = slot.hero;
  stage.fog = slot.hero ? atmosphere : null;
  stage.background = slot.hero ? night : null;
  car.rotation.y = slot.angle;
  ground.rotation.y = slot.angle;
  paint.color.setHex(/^[\da-f]{6}$/i.test(element.dataset.paint) ?
    Number.parseInt(element.dataset.paint, 16) : 0xd92b36);
  frameCar(slot.hero, ease(slot.introTime / INTRO_DURATION));
  engine.render(stage,camera);
  if (engine.getContext().isContextLost()) return;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  } else slot.context.clearRect(0,0,width,height);
  slot.context.drawImage(engine.domElement,0,0);
  element.dataset.rendered = 'true';
  slot.dirty = false;
  slot.time = time;
}

function ease(progress) {
  return progress * progress * (3 - 2 * progress);
}

function advance(slot, time) {
  if (reducedMotion.matches || (!slot.spin && slot.introTime >= INTRO_DURATION)) return false;
  const delta = slot.tick === null ? 0 : Math.min(100, time - slot.tick);
  slot.tick = time;
  if (slot.spin) {
    const spin = slot.spin;
    spin.elapsed = Math.min(SPIN_DURATION, spin.elapsed + delta);
    slot.angle = spin.start + FULL_TURN * ease(spin.elapsed / SPIN_DURATION);
    if (spin.elapsed < SPIN_DURATION) return true;
    slot.angle = THREE.MathUtils.euclideanModulo(slot.angle, FULL_TURN);
    slot.spin = null;
  } else {
    slot.introTime = Math.min(INTRO_DURATION, slot.introTime + delta);
    if (!slot.hero) slot.angle = -.54 + 1.7 * ease(slot.introTime / INTRO_DURATION);
    if (slot.introTime < INTRO_DURATION) return true;
  }
  slot.tick = null;
  slot.dirty = true;
  return false;
}

function loop(time) {
  frame = 0;
  let active = false;
  for (const [element, slot] of slots) {
    if (!slot.visible || !element.isConnected || unavailable) continue;
    const animated = advance(slot, time);
    if (slot.dirty || (animated && time - slot.time >= FRAME_INTERVAL)) draw(element,slot,time);
    active ||= animated;
  }
  if (active) schedule();
}

function schedule() {
  if (!frame && !document.hidden && !unavailable) frame = requestAnimationFrame(loop);
}

function stopClock() {
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  for (const slot of slots.values()) slot.tick = null;
}

const intersection = new IntersectionObserver(changes => {
  for (const change of changes) {
    const slot = slots.get(change.target);
    if (slot) {
      slot.visible = change.isIntersecting;
      slot.tick = null;
    }
  }
  schedule();
});
const resize = new ResizeObserver(changes => {
  for (const change of changes) {
    const slot = slots.get(change.target);
    if (slot) slot.dirty = true;
  }
  schedule();
});
function addSlots() {
  for (const [element, slot] of slots) {
    if (element.isConnected && element.contains(slot.canvas)) continue;
    intersection.unobserve(element);
    resize.unobserve(element);
    slots.delete(element);
    delete element.dataset.rendered;
  }
  for (const element of document.querySelectorAll('[data-scene]')) {
    if (slots.has(element)) continue;
    const canvas = element.querySelector('canvas');
    const context = canvas?.getContext('2d');
    if (!context) continue;
    const hero = element.dataset.scene === 'grid';
    slots.set(element, {
      canvas, context, hero, visible:false, dirty:true, time:0, tick:null,
      introTime:0, angle:hero ? -.15 : -.54, spin:null
    });
    intersection.observe(element);
    resize.observe(element);
  }
}

function spinGarage(event) {
  const button = event.target.closest('[data-paddock-spin]');
  const element = button?.previousElementSibling;
  const slot = slots.get(element);
  if (!slot || slot.hero || element.dataset.rendered !== 'true') return;
  slot.introTime = INTRO_DURATION;
  slot.tick = null;
  if (reducedMotion.matches) {
    slot.angle = THREE.MathUtils.euclideanModulo(slot.angle + FULL_TURN / 8, FULL_TURN);
    slot.dirty = true;
  } else {
    slot.spin = { start:slot.angle, elapsed:0 };
  }
  schedule();
}

const root = document.querySelector('#app');
if (root) {
  new MutationObserver(addSlots).observe(root, { childList:true, subtree:true });
  root.addEventListener('click', spinGarage);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopClock();
  else schedule();
});
reducedMotion.addEventListener('change', () => {
  stopClock();
  if (reducedMotion.matches) {
    for (const slot of slots.values()) slot.spin = null;
  } else schedule();
});
addSlots();
