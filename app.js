import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

/* ======================================================================
   This viewer has NO hardcoded landmark set. Everything — region names and
   colours, landmark names/abbreviations/descriptions, and their placed
   positions — is read from ./landmarks.json at load time, which the
   instructor's editor tool exports. Change the landmark set in the editor,
   re-export, replace landmarks.json here, done — no code edits needed.
====================================================================== */

const MARKER_RADIUS_CM = 0.7; // ~14mm diameter, matching a real retro-reflective mocap marker

let REGIONS = {};
let LANDMARKS = [];
const state = { labelsOn: true, regionOn: {} };
const markerObjects = {};

/* ======================================================================
   THREE SETUP
====================================================================== */
const canvasHost = document.getElementById('canvas-host');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x12161d);
scene.fog = new THREE.Fog(0x12161d, 260, 620);

const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 3000);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
canvasHost.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.style.position = 'absolute';
labelRenderer.domElement.style.top = '0';
labelRenderer.domElement.style.left = '0';
labelRenderer.domElement.style.touchAction = 'none';
labelRenderer.domElement.tabIndex = 0;
labelRenderer.domElement.style.outline = 'none';
['pointerdown', 'wheel', 'mouseenter'].forEach((evt) => {
  labelRenderer.domElement.addEventListener(evt, () => {
    labelRenderer.domElement.focus({ preventScroll: true });
  }, { passive: true });
});
canvasHost.appendChild(labelRenderer.domElement);

const controls = new OrbitControls(camera, labelRenderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
// Note: zoomSpeed left at the Three.js default (1) — see matching comment
// in the editor's app.js. A lower value made zoom feel very slow on Mac
// trackpads in Safari specifically.
controls.target.set(0, 95, 0);
camera.position.set(60, 120, 230);
// Note: deliberately no forced render-on-wheel here — see matching comment
// in the editor's app.js for why (it doubles render workload during active
// scrolling, which stutters on Safari).
controls.update();

scene.add(new THREE.HemisphereLight(0xf5f2ea, 0x1a1d24, 0.9));
const key = new THREE.DirectionalLight(0xfff6e8, 1.4);
key.position.set(120, 220, 150);
scene.add(key);
const fill = new THREE.DirectionalLight(0x9db4ff, 0.5);
fill.position.set(-150, 60, -100);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xffffff, 0.35);
rim.position.set(0, 80, -220);
scene.add(rim);

const skeletonRoot = new THREE.Group();
scene.add(skeletonRoot);
const markersGroup = new THREE.Group();
scene.add(markersGroup);

function resize() {
  const w = canvasHost.clientWidth;
  const h = canvasHost.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  labelRenderer.setSize(w, h);
}
window.addEventListener('resize', resize);
resize();

let flyTarget = null;
let flyPos = null;
function tickCameraFly() {
  if (flyTarget) {
    controls.target.lerp(flyTarget, 0.12);
    camera.position.lerp(flyPos, 0.12);
    if (controls.target.distanceTo(flyTarget) < 0.05) { flyTarget = null; flyPos = null; }
  }
}

function animate() {
  requestAnimationFrame(animate);
  tickCameraFly();
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}
animate();

/* ======================================================================
   MODEL LOADING
====================================================================== */
const BONE_TINT = 0xe4dcc8;

const loadingOverlay = document.getElementById('loading-overlay');
const loadingStatus = document.getElementById('loading-status');
const loadErrorEl = document.getElementById('load-error');

let loadWatchdogA = null;
let loadWatchdogB = null;
function armWatchdogs() {
  loadWatchdogA = setTimeout(() => {
    loadingStatus.textContent = 'Still downloading\u2026 this can take a while on a slower connection (~50MB total).';
  }, 7000);
  loadWatchdogB = setTimeout(() => {
    loadingStatus.innerHTML = `Taking longer than expected. Open your browser's dev tools
      (F12) &rarr; Network tab and reload &mdash; look for any request to
      <code>complete_human_skeleton.obj</code> or the texture files showing 404 or a stalled
      transfer.`;
  }, 25000);
}
function clearWatchdogs() { clearTimeout(loadWatchdogA); clearTimeout(loadWatchdogB); }

function updateLoadingProgress(xhr, stage) {
  if (xhr && xhr.total) {
    const pct = Math.round((xhr.loaded / xhr.total) * 100);
    loadingStatus.textContent = `Loading ${stage}\u2026 ${pct}%`;
  } else {
    loadingStatus.textContent = `Loading ${stage}\u2026`;
  }
}

function hideLoading() { loadingOverlay.classList.add('hidden'); }

function showLoadError(file, err) {
  loadingOverlay.classList.add('hidden');
  loadErrorEl.classList.add('visible');
  const detail = document.getElementById('load-error-detail');
  if (detail) {
    const status = err && err.target && err.target.status;
    detail.textContent = status
      ? `Failed to load ${file} (HTTP ${status}). Check that this file exists in the repo, in the right folder.`
      : `Failed to load ${file}. Check the browser console (F12) for the exact error.`;
  }
}

function loadModel() {
  armWatchdogs();
  const mtlLoader = new MTLLoader();
  mtlLoader.setPath('./');
  mtlLoader.load(
    'complete_human_skeleton.mtl',
    (materials) => {
      materials.preload();
      Object.keys(materials.materials).forEach((k) => {
        const mat = materials.materials[k];
        if (!mat.map) mat.color = new THREE.Color(BONE_TINT);
        mat.emissive = new THREE.Color(0x000000);
        mat.shininess = 18;
      });

      const objLoader = new OBJLoader();
      objLoader.setMaterials(materials);
      objLoader.setPath('./');
      objLoader.load(
        'complete_human_skeleton.obj',
        (obj) => {
          clearWatchdogs();
          skeletonRoot.add(obj);
          frameModel(obj);
          hideLoading();
          loadLandmarks();
        },
        (xhr) => updateLoadingProgress(xhr, 'model'),
        (err) => { clearWatchdogs(); showLoadError('complete_human_skeleton.obj', err); }
      );
    },
    (xhr) => updateLoadingProgress(xhr, 'materials'),
    (err) => { clearWatchdogs(); showLoadError('complete_human_skeleton.mtl', err); }
  );
}

function frameModel(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const fitDist = (maxDim / 2) / Math.tan((camera.fov * Math.PI) / 360) * 1.35;

  controls.target.copy(center);
  camera.position.set(center.x + fitDist * 0.55, center.y + size.y * 0.15, center.z + fitDist * 0.85);
  controls.minDistance = maxDim * 0.15;
  controls.maxDistance = maxDim * 3.2;
  controls.update();
}

/* ======================================================================
   LANDMARKS.JSON — the single source of truth for this viewer
====================================================================== */
const noLandmarksNotice = document.getElementById('no-landmarks-notice');

async function loadLandmarks() {
  try {
    const res = await fetch('./landmarks.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`landmarks.json returned HTTP ${res.status}`);
    const data = await res.json();

    REGIONS = data.regions && Object.keys(data.regions).length ? data.regions : { default: { label: 'Landmarks', color: '#7c9dfa' } };
    LANDMARKS = Array.isArray(data.landmarks) ? data.landmarks : [];
    Object.keys(REGIONS).forEach((k) => { state.regionOn[k] = true; });

    buildSheet();
    buildRegionFilters();

    let placedCount = 0;
    LANDMARKS.forEach((entry) => {
      if (entry.position) {
        placeMarker(entry.id, new THREE.Vector3(entry.position.x, entry.position.y, entry.position.z));
        placedCount += 1;
      }
    });

    if (!placedCount && noLandmarksNotice) noLandmarksNotice.classList.add('visible');
  } catch (err) {
    console.warn('Could not load landmarks.json — showing the bare skeleton.', err);
    if (noLandmarksNotice) noLandmarksNotice.classList.add('visible');
  }
}

/* ======================================================================
   SIDEBAR — read-only marker sheet
====================================================================== */
const sheetEl = document.getElementById('marker-sheet');

function buildSheet() {
  sheetEl.innerHTML = '';
  Object.keys(REGIONS).forEach((groupKey) => {
    const region = REGIONS[groupKey];
    const items = LANDMARKS.filter((l) => l.group === groupKey);
    if (!items.length) return;

    const header = document.createElement('div');
    header.className = 'region-header';
    header.innerHTML = `
      <span class="region-swatch" style="background:${region.color}"></span>
      <span>${region.label}</span>
    `;
    sheetEl.appendChild(header);

    items.forEach((lm) => {
      const row = document.createElement('div');
      row.className = 'marker-row';
      row.tabIndex = 0;
      row.dataset.id = lm.id;
      row.innerHTML = `
        <span class="marker-dot" data-dot="${lm.id}" style="background:${region.color}"></span>
        <span class="marker-text">
          <div class="marker-name">${lm.name}</div>
          <div class="marker-abbr">${lm.abbr}</div>
        </span>
      `;
      row.addEventListener('click', () => onRowClick(lm.id));
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(lm.id); }
      });
      sheetEl.appendChild(row);
    });
  });
}

function onRowClick(id) {
  if (!markerObjects[id]) return;
  focusOnMarker(id);
  showInfoCard(id);
}

/* ======================================================================
   MARKERS
====================================================================== */
function placeMarker(id, point) {
  const lm = LANDMARKS.find((l) => l.id === id);
  if (!lm) return;
  const color = REGIONS[lm.group] ? REGIONS[lm.group].color : '#ffffff';

  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(MARKER_RADIUS_CM, 20, 16),
    new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color), roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.25, metalness: 0.05 })
  );
  sphere.position.copy(point);
  sphere.userData.landmarkId = id;
  markersGroup.add(sphere);

  const labelDiv = document.createElement('div');
  labelDiv.className = 'marker-label';
  labelDiv.textContent = lm.abbr;
  const labelObj = new CSS2DObject(labelDiv);
  labelObj.position.set(0, MARKER_RADIUS_CM * 2.4, 0);
  sphere.add(labelObj);
  labelObj.visible = state.labelsOn;

  markerObjects[id] = { sphere, labelObj };
  applyRegionVisibility();
}

/* ======================================================================
   RAYCAST — click a marker on the model to focus + show info
====================================================================== */
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
let downPos = null;
let downTime = 0;

labelRenderer.domElement.addEventListener('pointerdown', (e) => {
  downPos = { x: e.clientX, y: e.clientY };
  downTime = performance.now();
});

labelRenderer.domElement.addEventListener('pointerup', (e) => {
  if (!downPos) return;
  const dx = e.clientX - downPos.x;
  const dy = e.clientY - downPos.y;
  const moved = Math.sqrt(dx * dx + dy * dy);
  const elapsed = performance.now() - downTime;
  downPos = null;
  if (moved > 6 || elapsed > 500) return;

  const rect = canvasHost.getBoundingClientRect();
  pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);

  const hits = raycaster.intersectObjects(markersGroup.children, false);
  if (hits.length) {
    const id = hits[0].object.userData.landmarkId;
    focusOnMarker(id);
    showInfoCard(id);
  }
});

/* ======================================================================
   CAMERA FOCUS + INFO CARD
====================================================================== */
function focusOnMarker(id) {
  const obj = markerObjects[id];
  if (!obj) return;
  const worldPos = new THREE.Vector3();
  obj.sphere.getWorldPosition(worldPos);
  flyTarget = worldPos.clone();
  const dir = camera.position.clone().sub(controls.target).normalize();
  flyPos = worldPos.clone().add(dir.multiplyScalar(28));
}

const infoCard = document.getElementById('info-card');
function showInfoCard(id) {
  const lm = LANDMARKS.find((l) => l.id === id);
  if (!lm) return;
  const region = REGIONS[lm.group] || { label: '', color: '#ffffff' };
  document.getElementById('info-region').textContent = region.label;
  document.getElementById('info-region').style.color = region.color;
  document.getElementById('info-name').textContent = `${lm.name} (${lm.abbr})`;
  document.getElementById('info-desc').textContent = lm.desc || '';
  infoCard.classList.add('visible');
}
document.getElementById('info-close').addEventListener('click', () => infoCard.classList.remove('visible'));

/* ======================================================================
   LABELS TOGGLE + REGION FILTERS
====================================================================== */
document.getElementById('labels-toggle').addEventListener('change', (e) => {
  state.labelsOn = e.target.checked;
  Object.values(markerObjects).forEach((m) => { m.labelObj.visible = state.labelsOn; });
});

const regionFiltersEl = document.getElementById('region-filters');
function buildRegionFilters() {
  regionFiltersEl.innerHTML = '';
  Object.keys(REGIONS).forEach((k) => {
    const region = REGIONS[k];
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.innerHTML = `<span class="region-swatch" style="background:${region.color}"></span>${region.label}`;
    chip.addEventListener('click', () => {
      state.regionOn[k] = !state.regionOn[k];
      chip.classList.toggle('off', !state.regionOn[k]);
      applyRegionVisibility();
    });
    regionFiltersEl.appendChild(chip);
  });
}

function applyRegionVisibility() {
  LANDMARKS.forEach((lm) => {
    const obj = markerObjects[lm.id];
    if (obj) obj.sphere.visible = !!state.regionOn[lm.group];
  });
}

/* ======================================================================
   MOBILE SIDEBAR TOGGLE
====================================================================== */
const sidebar = document.getElementById('sidebar');
document.getElementById('sidebar-toggle-mobile').addEventListener('click', () => sidebar.classList.toggle('open'));

/* ======================================================================
   BOOT
====================================================================== */
loadModel();
