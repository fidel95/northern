// Entry point: wires scene/camera/lighting/environment/house-loading/
// materials/UI/photo-mode together. Nothing else imports this file — it's
// the only module allowed to know about all the others.

import * as THREE from 'three';
import {
  createRenderer, createScene, fitRendererToContainer, createRenderLoop, disposeObject3D, watchContextLoss,
} from './sceneSetup.js';
import { createCameraRig } from './cameraRig.js';
import { createLighting, loadHDRIEnvironment } from './lighting.js';
import { buildEnvironment, setHouseFootprint, setConcrete, hardscapeMeshes } from './environment.js';
import { loadHouse } from './houseLoader.js';
import { HouseMaterialController } from './materials.js';
import { houseConfigurations, optionById, MAT } from './config.js';
import { mergeHouseMeshes } from './houseLoader.js';
import { buildBeforeHouse, disposeBeforeHouse, renderCompareSplit } from './compareMode.js';
import { VisualizerState } from './state.js';
import { createUI } from './ui.js';
import { selectionsFromSearch, presentFromSearch, syncUrl } from './urlState.js';
import { categoryForMaterialName } from './categories.js';
import { captureSnapshot, downloadCanvas } from './screenshot.js';
import { PhotoMode } from './photoMode.js';
import { createDiagnosticsPanel, collectRendererInfo } from './diagnostics.js';
import { detectPerformanceTier } from './performance.js';
import { setTextureQuality } from './textures.js';

function supportsWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) {
    return false;
  }
}

function init() {
  const root = document.querySelector('[data-viz3d]');
  if (!root) return;

  const canvasWrap = root.querySelector('[data-viz3d-canvaswrap]');
  const fallback = root.querySelector('[data-viz3d-fallback]');

  if (!supportsWebGL()) {
    fallback.hidden = false;
    canvasWrap.hidden = true;
    return;
  }

  const canvas = root.querySelector('[data-viz3d-canvas]');
  const photoCanvas = root.querySelector('[data-viz3d-photocanvas]');
  const loadingEl = root.querySelector('[data-viz3d-loading]');
  const loadFill = root.querySelector('[data-viz3d-loadfill]');
  const loadSub = root.querySelector('[data-viz3d-loadsub]');
  const reloadBtn = root.querySelector('[data-viz3d-reload]');
  const hud = root.querySelector('[data-viz3d-hud]');

  function setLoading(pct, text) {
    loadingEl.hidden = false;
    loadingEl.classList.remove('is-error');
    reloadBtn.hidden = true;
    const track = loadFill.parentElement;
    if (track) track.style.display = '';
    if (text) loadSub.textContent = text;
    if (pct != null) loadFill.style.width = `${Math.round(pct * 100)}%`;
  }
  function hideLoading() { loadingEl.hidden = true; }
  function showError(msg) {
    loadingEl.hidden = false;
    loadingEl.classList.add('is-error');
    loadSub.textContent = msg;
    loadFill.parentElement.style.display = 'none';
    reloadBtn.hidden = false;
  }
  reloadBtn.addEventListener('click', () => location.reload());

  // Every step below this point is synchronous WebGL/scene setup work that
  // — despite the earlier context-creation check — can still throw on a
  // genuinely broken or resource-starved GPU (driver quirks, a context that
  // creates fine but fails on first shader compile, etc.). Catching it here
  // means a device we can't actually run on gets the same clear fallback
  // message as one that failed the initial supportsWebGL() check, instead
  // of a half-built page and a console error.
  try {
    const tier = detectPerformanceTier();
    setTextureQuality(tier.textureSize);

    const state = new VisualizerState();
    const diagnostics = createDiagnosticsPanel(root.querySelector('[data-viz3d-canvaswrap]'));
    diagnostics.log(`init start — performance tier: ${tier.tier}`);

    const renderer = createRenderer(canvas, tier);
    // ?debug=1 only: lets a test harness read draw calls and triangles
    // (renderer.info) without a debugger. Never set on a normal visit.
    if (new URLSearchParams(location.search).get('debug') === '1') window.__viz = { renderer, scene: null };
    diagnostics.log(`renderer created\n${collectRendererInfo(renderer)}`);
    const scene = createScene();
    if (window.__viz) window.__viz.scene = scene;
    const rig = createCameraRig(canvas);
    const lighting = createLighting(renderer, scene, tier);

    // Morning / Midday / Evening: re-aims the sun and re-tints the sky.
    const lightButtons = root.querySelectorAll('[data-light]');
    lightButtons.forEach((btn) => btn.addEventListener('click', () => {
      lighting.setPreset(btn.getAttribute('data-light'));
      lightButtons.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
      markActive();
    }));
    diagnostics.log('lighting created');
    scene.add(buildEnvironment());

    // The driveway and walk live in the environment, not the house GLB, so
    // the Concrete choice reaches them here rather than through
    // HouseMaterialController (which handles the stoops on the house).
    function applyConcrete() {
      const finish = optionById('concrete', state.get('concrete'));
      const tint = optionById('concreteColor', state.get('concreteColor'));
      setConcrete(finish.id, tint.color);
    }
    diagnostics.log('environment (ground/driveway) added');

    fitRendererToContainer(renderer, rig.camera, canvasWrap, tier.pixelRatioCap);
    const resizeObserver = new ResizeObserver(() => fitRendererToContainer(renderer, rig.camera, canvasWrap, tier.pixelRatioCap));
    resizeObserver.observe(canvasWrap);

    // Compare (before/after) is transient render state, not a "selection" —
    // it changes every frame while the customer drags the slider, so it lives
    // here as plain vars the render loop reads directly rather than going
    // through VisualizerState's pub/sub + full UI re-render on every tick.
    let compareOn = false;
    let compareFraction = 0.5;

    // Idle throttling: once the customer stops interacting (no drag/zoom,
    // and OrbitControls' damping has settled — both surface as activity via
    // the listeners below), rendering drops from every frame to roughly
    // every 4th (~15fps) instead of a flat 60fps. The scene has nothing that
    // animates on its own, so a fully static frame re-rendered at 60fps is
    // pure wasted GPU/battery — this keeps input feeling instant (still
    // renders promptly on the very next interaction) while idling cheap.
    let lastActivity = performance.now();
    let frameCount = 0;
    const IDLE_MS = 2000;
    const markActive = () => { lastActivity = performance.now(); };
    canvas.addEventListener('pointerdown', markActive);
    canvas.addEventListener('pointermove', markActive);
    canvas.addEventListener('wheel', markActive, { passive: true });
    rig.controls.addEventListener('change', markActive);

    const loop = createRenderLoop(() => {
      frameCount++;
      rig.controls.update();
      const idle = performance.now() - lastActivity > IDLE_MS;
      if (idle && frameCount % 4 !== 0) return;
      try {
        if (compareOn && beforeGroup && houseGroup) {
          renderCompareSplit(renderer, scene, rig.camera, beforeGroup, houseGroup, compareFraction, canvas.width, canvas.height);
        } else {
          if (beforeGroup) beforeGroup.visible = false;
          if (houseGroup) houseGroup.visible = true;
          renderer.render(scene, rig.camera);
        }
      } catch (err) {
        // A synchronous throw from render() (distinct from an async
        // 'webglcontextlost' event, handled below) means the context is in
        // some unrecoverable state — stop trying to draw into it every
        // frame and surface the same reload path rather than spamming the
        // console 60 times a second.
        console.error('[visualizer] render failed:', err);
        loop.stop();
        showError('The 3D preview ran into a problem on this device.');
      }
    });

    watchContextLoss(canvas, () => {
      loop.stop();
      showError('The 3D preview needs to reload on this device.');
    });

    // Pauses the render loop while the canvas is scrolled off-screen (the
    // customer reading the page's copy below/above it), on top of
    // sceneSetup.js's own tab-hidden pause — same GPU/battery motivation,
    // different trigger. Guarded by `state.mode` so it never fights with
    // Photo mode's own stop/start (see onMode below): scrolling back into
    // view shouldn't resume the 3D loop while the customer is in Photo mode.
    let onscreen = true;
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      onscreen = entry.isIntersecting;
      if (onscreen) { if (state.mode === '3d') loop.start(); } else { loop.stop(); }
    }, { threshold: 0.01 });
    visibilityObserver.observe(canvasWrap);

    let houseGroup = null;
    let materialController = null;
    let raycastTargets = [];
    let beforeGroup = null;
    let beforeMaterialController = null;

  async function loadAndApplyHouse(houseId) {
    const cfg = houseConfigurations[houseId] || houseConfigurations[Object.keys(houseConfigurations)[0]];
    hud.hidden = true;
    setLoading(0, 'Preparing your home…');
    try {
      diagnostics.log(`loading house: ${cfg.model}`);
      const gltf = await loadHouse(cfg.model, renderer, (p) => { if (p != null) setLoading(p, 'Preparing your home…'); });
      diagnostics.log('gltf load resolved');

      if (houseGroup) {
        scene.remove(houseGroup);
        if (materialController) materialController.dispose();
        disposeObject3D(houseGroup);
      }
      disposeBeforeHouse(scene, beforeGroup, beforeMaterialController, disposeObject3D);
      beforeGroup = null;
      beforeMaterialController = null;

      houseGroup = gltf.scene;
      scene.add(houseGroup);

      // Safety net from ASSET-SPEC.md §3: re-level the model onto y=0 using
      // Ground_Anchor, in case the source file isn't perfectly grounded.
      const anchor = houseGroup.getObjectByName('Ground_Anchor');
      if (anchor) {
        const world = new THREE.Vector3();
        anchor.getWorldPosition(world);
        houseGroup.position.y -= world.y;
      }

      // Where the walk and driveway should meet the house, read off the
      // model's own Door_Front and Garage_Door nodes BEFORE the merge below
      // folds their meshes away. Measured from each subtree's bounds, not the
      // node's position: ASSET-SPEC.md's door groups are empties whose
      // offset lives on their child meshes.
      const doorNode = houseGroup.getObjectByName('Door_Front');
      const garageNode = houseGroup.getObjectByName('Garage_Door');
      const doorBox = doorNode ? new THREE.Box3().setFromObject(doorNode) : null;
      const garageBox = garageNode ? new THREE.Box3().setFromObject(garageNode) : null;

      // Hundreds of small boxes become one mesh per material: far fewer draw
      // calls, which is most of what orbiting costs on a phone.
      mergeHouseMeshes(houseGroup, [MAT.WINDOW_GLASS, MAT.DOOR_GLASS]);

      materialController = new HouseMaterialController(houseGroup);
      diagnostics.log(`material groups found: ${[...materialController.groups.keys()].join(', ')}`);
      materialController.apply(state.selections);
      applyConcrete();
      // Compile every material's shader now, in the background where the
      // driver supports it, rather than as a stall on the first frame
      // someone drags — the more materials a house has, the bigger that
      // first-touch hitch otherwise is on a phone.
      if (renderer.compileAsync) renderer.compileAsync(scene, rig.camera).catch(() => {});
      diagnostics.log('materials applied');

      // Before/After comparison needs a second copy of the same house on a
      // stock/default configuration. Cloning houseGroup here (after apply()
      // above) is safe: clone() shares material *references*, and each
      // HouseMaterialController only ever reassigns mesh.material on its
      // own group's meshes — it never mutates a shared material's contents
      // — so building the "before" controller off the clone and applying
      // DEFAULT_SELECTIONS to it leaves houseGroup's own materials alone.
      ({ beforeGroup, controller: beforeMaterialController } = buildBeforeHouse(houseGroup, scene));

      raycastTargets = [...hardscapeMeshes()];
      houseGroup.traverse((o) => { if (o.isMesh) raycastTargets.push(o); });

      // Frame the camera and re-lay the yard from the model's ACTUAL
      // world-space bounds rather than from numbers in config.js alone: the
      // three houses differ in width, depth and ridge height, and the
      // craftsman's porch pushes its front face 2.4m further toward the
      // street than its front wall.
      const bounds = new THREE.Box3().setFromObject(houseGroup);
      const span = bounds.getSize(new THREE.Vector3());
      // Where the front walk should meet the house. Read off the model's own
      // Door_Front node rather than duplicated in config.js, so the walkway
      // lands at the door on any GLB that follows ASSET-SPEC.md's node names.
      // Measured from the door subtree's BOUNDS, not the node's own position:
      // ASSET-SPEC.md's Door_Front is a grouping empty, and in these models it
      // sits at the origin with the offset carried on its child meshes — so
      // reading its translation put the front walk at the centre of the house
      // regardless of where the entry actually is.
      const doorX = doorBox
        ? doorBox.getCenter(new THREE.Vector3()).x
        : bounds.min.x + span.x / 2;
      const garage = garageBox ? {
        x: garageBox.getCenter(new THREE.Vector3()).x,
        z: garageBox.max.z,
        width: garageBox.max.x - garageBox.min.x,
      } : null;
      setHouseFootprint({
        width: span.x, depth: span.z, doorX, minX: bounds.min.x, maxX: bounds.max.x, maxZ: bounds.max.z, garage,
      });
      rig.frameHouse(bounds);
      hud.hidden = false;
      hideLoading();
      diagnostics.log(`ready — canvas ${canvas.width}x${canvas.height}, dpr ${window.devicePixelRatio}`);
      ensureEnvironment();
    } catch (err) {
      console.error('[visualizer] house load failed:', err);
      diagnostics.log(`house load failed: ${err && err.message ? err.message : err}`);
      showError("This home couldn't be loaded. Try refreshing, or pick a different demo home.");
    }
  }

  // Reflections in glass and door hardware, from the HDRI in
  // visualizer/environments/. Deliberately kicked off only once a house is on
  // screen, and never awaited: it's a ~1.2MB download whose only job is to
  // make windows read as glass, so it must not delay first paint and it is
  // allowed to quietly not happen. Low-tier devices skip it outright — they
  // are the ones least able to afford the download and the prefilter pass,
  // and the ones the original PMREM failure was found on.
  let environmentRequested = false;
  function ensureEnvironment() {
    if (environmentRequested || tier.tier === 'low') return;
    environmentRequested = true;
    loadHDRIEnvironment(
      renderer,
      'environments/kloofendal-clear-sky-1k.hdr',
      (msg) => diagnostics.log(msg),
    ).then((env) => {
      if (!env) return;
      scene.environment = env.texture;
      scene.environmentIntensity = env.intensity;
    });
  }

  // --- Photo mode -----------------------------------------------------
  const photoMode = new PhotoMode(photoCanvas, {
    getSelections: () => state.selections,
    onStatus: (msg) => ui.setStatus(msg),
  });

  // --- Click-to-select on the 3D model (tap a part of the house) -----
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downAt = null;
  canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    const start = downAt;
    downAt = null;
    if (!start || state.mode !== '3d' || !raycastTargets.length) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return; // was a drag, not a tap

    const rect = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, rig.camera);
    const hit = raycaster.intersectObjects(raycastTargets, false)[0];
    if (!hit) return;
    const mat = hit.object.material;
    const matName = Array.isArray(mat) ? (mat[0] && mat[0].name) : (mat && mat.name);
    const category = categoryForMaterialName(matName);
    if (!category) return;
    state.setPanelSection(category);
    if (window.matchMedia('(max-width: 900px)').matches) {
      root.querySelector('[data-viz3d-sheettrigger]').click();
    }
  });

  // --- UI ---------------------------------------------------------------
  const ui = createUI(root, {
    state,
    onSelect: (key, value) => {
      state.set(key, value);
      if (materialController) materialController.apply(state.selections);
      if (key === 'concrete' || key === 'concreteColor') applyConcrete();
    },
    onHouseChange: (id) => {
      if (id === state.get('house')) return;
      state.set('house', id);
      loadAndApplyHouse(id);
    },
    onMode: (mode) => {
      state.setMode(mode);
      if (mode === 'photo') { loop.stop(); photoMode.draw(); } else if (onscreen) { loop.start(); }
    },
    onSnapshot: () => {
      const source = state.mode === 'photo' ? photoCanvas : canvas;
      downloadCanvas(captureSnapshot(source), 'northern-pines-visualizer.png');
    },
    onResetView: () => rig.resetView(),
    onMove: (move) => rig.nudge(move),
    onResetConfig: () => {
      state.reset();
      if (materialController) materialController.apply(state.selections);
      applyConcrete();
      photoMode.reset();
      ui.resetCompare();
    },
    onPickFile: (file) => photoMode.loadFile(file),
    onUndo: () => photoMode.undoLast(),
    onPhotoZone: (zone) => photoMode.setZone(zone),
    // The compare slider's drag handle lives outside the <canvas> (a DOM
    // overlay), so it never fires the canvas pointer listeners that feed
    // the idle throttle above — without marking activity here too, dragging
    // it after a couple of idle seconds would visibly stutter at the
    // throttled ~15fps instead of tracking the pointer smoothly.
    onCompareToggle: (on) => { compareOn = on; markActive(); },
    onComparePos: (fraction) => { compareFraction = fraction; markActive(); },
  });

  // Read everything out of the incoming URL before anything rewrites it —
  // syncUrl below rebuilds the query string from state, and present is not
  // part of state, so reading it afterwards would find it already gone.
  const incoming = location.search;
  const shared = selectionsFromSearch(incoming);
  const wantsPresentation = presentFromSearch(incoming);

  // A shared link carries the whole configuration, not just the window style
  // it used to. Every value is validated against config.js inside
  // selectionsFromSearch, so anything unrecognised is simply absent here.
  Object.keys(shared).forEach((key) => state.set(key, shared[key]));

  // Open on the panel the link was most obviously about, so someone arriving
  // from a window-style link lands on windows rather than siding.
  const LINK_PANELS = [
    ['doors', ['doorStyle', 'doorColor', 'doorHardware', 'garageDoor']],
    ['windows', ['windowStyle', 'windowFrame', 'windowGlass', 'windowGrille']],
    ['roofing', ['roofType', 'roofing']],
    ['gutters', ['gutter']],
    ['concrete', ['concrete', 'concreteColor']],
    ['siding', ['siding', 'trim']],
  ];
  const linked = LINK_PANELS.find(([, keys]) => keys.some((k) => shared[k]));
  if (linked) state.setPanelSection(linked[0]);

  // present=1 opens straight into presentation mode, which is what makes the
  // link in a Salesforce lead useful on a tablet: the rep taps it and the
  // customer's own house is already fullscreen, with no page chrome to
  // dismiss in front of them. Applied before the first syncUrl so the flag
  // survives into the rewritten address bar.
  if (wantsPresentation) ui.setPresentation(true);

  // From here the address bar tracks the configuration, so it is always
  // ready to copy. state.set() is the single chokepoint every control goes
  // through, which is why one subscription covers all of them.
  syncUrl(state.snapshot());
  state.subscribe((type) => {
    if (type === 'selection' || type === 'reset') syncUrl(state.snapshot());
  });

    loop.start();
    loadAndApplyHouse(state.get('house'));
  } catch (err) {
    // Setup itself threw synchronously (bad driver, context created but
    // unusable, etc.) — same fallback as the initial supportsWebGL() check,
    // rather than leaving whatever partially-built canvas/UI state existed
    // at the point of failure on screen.
    console.error('[visualizer] setup failed:', err);
    fallback.hidden = false;
    canvasWrap.hidden = true;
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
