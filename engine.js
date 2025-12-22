/**
 * @file engine.js
 * @author Padmin D. Curtis (OS3.0)
 * @project FLORENCE EGI HUB
 * @description Core PBR Rendering Engine. Features Volumetric Magma, Glass Refraction, and Hybrid CSS2D HUD.
 * @version 3.1.0 (Implacable)
 * @license PROPRIETARY - ORACODE SYSTEMS
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import TWEEN from '@tweenjs/tween.js';

// --- CONFIGURATION ---
const SYSTEM_CONFIG = {
    camera: { fov: 45, pos: [0, 50, 850] }, // GOD VIEW: See entire system
    bloom: { threshold: 0.85, strength: 0.8, radius: 0.2 },
    physics: { metalness: 0.2, roughness: 0.1, transmission: 1.0, thickness: 1.5 },
    scene: { yOffset: 15 }
};



// --- DATA IMPORT ---
// Assuming ecosystem_data.js loaded before this and exposed via window
const data = window.ecosystemData;
const orbitConfig = window.orbitalConfig;

if (!data || !orbitConfig) {
    console.error("CRITICAL: Ecosystem Data not loaded!");
}

// --- ENGINE CORE ---
const scene = new THREE.Scene();
const isMobile = window.innerWidth < 768;
// FIX: Drastically pull back camera to fit large spheres in portrait
const camZ = isMobile ? 650 : SYSTEM_CONFIG.camera.pos[2]; 

const camera = new THREE.PerspectiveCamera(SYSTEM_CONFIG.camera.fov, window.innerWidth / window.innerHeight, 0.1, 2000);
camera.position.set(SYSTEM_CONFIG.camera.pos[0], SYSTEM_CONFIG.camera.pos[1], camZ);

// WEBGL RENDERER (PBR)
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
document.body.appendChild(renderer.domElement);

// CSS2D RENDERER (HUD)
const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(window.innerWidth, window.innerHeight);
labelRenderer.domElement.style.position = 'absolute';
labelRenderer.domElement.style.top = '0px';
labelRenderer.domElement.style.pointerEvents = 'none'; // Allow clicks to pass to WebGL
document.body.appendChild(labelRenderer.domElement);

// ENVIRONMENT & LIGHTING (PBR)
const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
scene.background = new THREE.Color(0x020202); // Deep Space Black

// POST-PROCESSING
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.5, 0.4, 0.85);
bloomPass.threshold = SYSTEM_CONFIG.bloom.threshold;
bloomPass.strength = SYSTEM_CONFIG.bloom.strength;
bloomPass.radius = SYSTEM_CONFIG.bloom.radius;
composer.addPass(bloomPass);

// CONTROLS
const controls = new OrbitControls(camera, renderer.domElement); // Control via WebGL canvas
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.maxDistance = 600;

// --- VOLUMETRIC SHADERS ---
const magmaVShader = `
  varying vec3 vNormal;
  varying vec3 vPosition;
  varying vec2 vUv;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vPosition = position;
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const magmaFShader = `
  uniform vec3 uColor;
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vPosition;
  
  // Simplex Noise (Optimized)
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x*34.0)+1.0)*x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
  float snoise(vec3 v) { 
    const vec2  C = vec2(1.0/6.0, 1.0/3.0) ;
    const vec4  D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i  = floor(v + dot(v, C.yyy) );
    vec3 x0 = v - i + dot(i, C.xxx) ;
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min( g.xyz, l.zxy );
    vec3 i2 = max( g.xyz, l.zxy );
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i); 
    vec4 p = permute( permute( permute( 
               i.z + vec4(0.0, i1.z, i2.z, 1.0 ))
             + i.y + vec4(0.0, i1.y, i2.y, 1.0 )) 
             + i.x + vec4(0.0, i1.x, i2.x, 1.0 ));
    float n_ = 0.142857142857;
    vec3  ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_ );
    vec4 x = x_ *ns.x + ns.yyyy;
    vec4 y = y_ *ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4( x.xy, y.xy );
    vec4 b1 = vec4( x.zw, y.zw );
    vec4 s0 = floor(b0)*2.0 + 1.0;
    vec4 s1 = floor(b1)*2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy ;
    vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww ;
    vec3 p0 = vec3(a0.xy,h.x);
    vec3 p1 = vec3(a0.zw,h.y);
    vec3 p2 = vec3(a1.xy,h.z);
    vec3 p3 = vec3(a1.zw,h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot( m*m, vec4( dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3) ) );
  }

  void main() {
    float noise = snoise(vPosition * 0.15 + uTime * 0.5);
    float noise2 = snoise(vPosition * 0.5 - uTime * 0.2);
    float intensity = (noise * 0.5 + 0.5) + (noise2 * 0.2);
    
    // Fresnel
    vec3 viewDir = vec3(0.0,0.0,1.0);
    float fresnel = pow(1.0 - dot(normalize(vNormal), viewDir), 2.0);
    
    vec3 coreColor = uColor * (0.8 + intensity * 0.6);
    gl_FragColor = vec4(coreColor + (vec3(1.0)*fresnel), 1.0);
  }
`;

console.log("ENGINE: Shaders compiled. Starting build...");

// --- COMPLEX NODE BUILDER ---
const commonUniforms = { uTime: { value: 0 } };

// HELPER: Create Glass Material
function createGlassMaterial(colorHex) {
    return new THREE.MeshPhysicalMaterial({
        color: colorHex,
        metalness: SYSTEM_CONFIG.physics.metalness,
        roughness: SYSTEM_CONFIG.physics.roughness,
        transmission: SYSTEM_CONFIG.physics.transmission,
        thickness: SYSTEM_CONFIG.physics.thickness,
        envMapIntensity: 1.5,
        clearcoat: 1.0,
        clearcoatRoughness: 0.1,
        transparent: true,
        opacity: 1.0 // Fully physically transparent
    });
}


// HELPER: Create Label (CSS2D)
function createLabel(text, subtext) {
    const div = document.createElement('div');
    div.className = 'hud-label';
    div.innerHTML = `<span class="hud-title">${text}</span><span class="hud-sub">${subtext || ''}</span>`;
    div.style.marginTop = '-2em'; // Offset
    return new CSS2DObject(div);
}

function createComplexNode(id, data, radius) {
    const root = new THREE.Group();
    
    // 1. MAGMA CORE (Volumetric)
    const coreGeo = new THREE.IcosahedronGeometry(radius * 0.6, 5);
    const coreMat = new THREE.ShaderMaterial({
        uniforms: {
            uColor: { value: new THREE.Color(data.color) },
            uTime: commonUniforms.uTime
        },
        vertexShader: magmaVShader,
        fragmentShader: magmaFShader
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    root.add(coreMesh);

    // 2. GLASS SHELL (Physical Transmission)
    const glassGeo = new THREE.IcosahedronGeometry(radius, 4);
    const glassMat = createGlassMaterial(data.color);
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    root.add(glassMesh);

    // 3. GYROSCOPIC RINGS
    const ringMat = new THREE.MeshStandardMaterial({ 
        color: 0xffffff, 
        metalness: 0.8, 
        roughness: 0.2,
        transparent: true,
        opacity: 0.6
    });
    
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.3, 0.1, 16, 100), ringMat);
    r1.rotation.x = Math.PI / 1.7;
    root.add(r1);

    const r2 = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.5, 0.1, 16, 100), ringMat);
    r2.rotation.y = Math.PI / 0.5;
    root.add(r2);

    // 4. HIT SPHERE
    const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 2, 16, 16),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    hitMesh.userData = { id: id };
    root.add(hitMesh);

    // 5. LABEL (CSS2D)
    // POSITIONING: Tighten to sphere surface
    const lbl = createLabel(data.label, data.tagline);
    lbl.position.set(0, radius + 2, 0); // Much closer
    root.add(lbl);

    return { root, coreMesh, r1, r2, hitMesh };
}

// --- SCENE GENERATION ---
const systemGroup = new THREE.Group();
systemGroup.position.y = SYSTEM_CONFIG.scene.yOffset;
scene.add(systemGroup);

const nodes = {};

// 1. CORE SYSTEM
// SCALE UP: 24 -> 50 (Compensate for Camera Z)
const coreNode = createComplexNode('core', data.core, 50);
systemGroup.add(coreNode.root);
nodes['core'] = coreNode;

// 2. SATELLITES & CABLES
const cableMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, wireframe: true });

orbitConfig.forEach((cfg, idx) => {
    const d = data[cfg.id];
    if(!d) return;

    // Distribute planets in 3D
    // DESKTOP SPREAD: 160 multiplier to fill width
    const orbitR = cfg.orbit * 160;
    const angle = (idx / orbitConfig.length) * Math.PI * 2 + (cfg.orbit);
    
    // ECLIPTIC FLATTENING: Remove vertical sine wave
    const yOff = 0; 

    const x = Math.cos(angle) * orbitR;
    const z = Math.sin(angle) * orbitR;

    // SCALE UP SATELLITE: 12 -> 28
    const node = createComplexNode(cfg.id, d, 28);
    node.root.position.set(x, yOff, z);
    node.root.lookAt(0,0,0); // Orient rings to center
    
    systemGroup.add(node.root);
    nodes[cfg.id] = node;

    // FIBER OPTIC CABLE (Tube)
    const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0,0,0),
        new THREE.Vector3(x*0.5, yOff*0.5 + 20, z*0.5), // Small arc
        new THREE.Vector3(x, yOff, z)
    ]);
    const tubeGeo = new THREE.TubeGeometry(curve, 20, 0.3, 8, false); // Thinner
    const tube = new THREE.Mesh(tubeGeo, new THREE.MeshBasicMaterial({ 
        color: d.color, 
        transparent: true, 
        opacity: 0.05, // Dimmer
        blending: THREE.AdditiveBlending 
    }));
    systemGroup.add(tube);
});

// --- ATMOSPHERE (STARS & DUST) ---
const starsGeo = new THREE.BufferGeometry();
const starsCount = 3000; // Reduced from 6000
const starPos = new Float32Array(starsCount*3);
for(let i=0;i<starsCount*3;i++) {
    starPos[i] = (Math.random()-0.5)*1200; // Wider field
}
starsGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
const stars = new THREE.Points(starsGeo, new THREE.PointsMaterial({color: 0x888888, size: 0.7, transparent: true, opacity: 0.8}));
scene.add(stars);

// Floating Dust (Close range)
const dustGeo = new THREE.BufferGeometry();
const dustCount = 2000;
const dustPos = new Float32Array(dustCount*3);
for(let i=0;i<dustCount*3;i++) {
    dustPos[i] = (Math.random()-0.5)*400; // Closer field
}
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dustMat = new THREE.PointsMaterial({
    color: 0x00ffdd, // Cyan tint
    size: 0.5,
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending
});
const dust = new THREE.Points(dustGeo, dustMat);
scene.add(dust);



// --- ANIMATION ---
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);

    const delta = clock.getDelta();
    const time = clock.getElapsedTime();

    controls.update();
    TWEEN.update();

    // UPDATE UNIFORMS
    commonUniforms.uTime.value = time;

    // ROTATE SYSTEM
    systemGroup.rotation.y = time * 0.05;

    // ANIMATE NODES
    Object.values(nodes).forEach(n => {
        // Magma Core Pulse
        if(n.coreMesh) {
            n.coreMesh.rotation.y -= 0.005;
            n.coreMesh.rotation.x += 0.002;
        }

        // Gyro Rings
        if(n.r1) {
            n.r1.rotation.z += 0.01;
            n.r1.rotation.x = Math.sin(time * 0.5) * 0.2;
        }
        if(n.r2) {
            n.r2.rotation.y -= 0.015;
            n.r2.rotation.z = Math.cos(time * 0.3) * 0.2;
        }

        // Look at camera (Label & Rings orientation)
        // n.root.lookAt(camera.position); // Optional: if we want them always facing
    });

    // Render WebGL
    composer.render();
    
    // Render HUD
    labelRenderer.render(scene, camera);
}

// --- INTERACTION ---
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

function onPointerMove(event) {
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
}

function onClick(event) {
    // 1. Update Raycaster
    raycaster.setFromCamera(mouse, camera);

    // 2. Intersect Objects (Hit Meshes)
    const hits = raycaster.intersectObjects(scene.children, true);
    
    // Filter for "hitMesh"
    const validHit = hits.find(h => h.object.userData && h.object.userData.id);

    if (validHit) {
        const id = validHit.object.userData.id;
        console.log("CLICKED:", id);
        
        // Trigger UI (if function exists)
        if(window.openDetailPanel) {
            window.openDetailPanel(id);
        } else {
            console.warn("UI function 'openDetailPanel' not found!");
        }
    }
}

window.addEventListener('pointermove', onPointerMove);
window.addEventListener('click', onClick);

animate();

// --- RESIZE ---
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
});
