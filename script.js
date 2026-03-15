import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SUBTRACTION, Brush, Evaluator } from 'three-bvh-csg';

// --- CONFIGURATION ---
const SHAPE_CONFIG = {
    cube: new THREE.BoxGeometry(1.2, 1.2, 1.2),
    sphere: new THREE.SphereGeometry(0.8, 48, 48),
    pyramid: new THREE.ConeGeometry(0.8, 1.2, 4),
    cone: new THREE.ConeGeometry(0.8, 1.2, 48),
    cylinder: new THREE.CylinderGeometry(0.7, 0.7, 1.2, 48),
    hexPrism: new THREE.CylinderGeometry(0.7, 0.7, 1.2, 6),
    tetrahedron: new THREE.TetrahedronGeometry(1.0),
    triPrism: new THREE.CylinderGeometry(0.7, 0.7, 1.2, 3)
};

// Colors
const COLORS = {
    shape: 0x6366f1,
    cut_face: 0x10b981,
    plane: 0xffffff,
    accent: 0x10b981
};

// --- STATE ---
let state = {
    currentShape: 'cube',
    rotX: 0,
    rotY: 0,
    pos: 0,
    showPlane: true,
    isGenerated: false,
    needsUpdate: true
};

// --- SCENE SETUP ---
const canvas = document.querySelector('#canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0a1a);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(3, 3, 5);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;

// Lights
const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
dirLight.position.set(5, 5, 5);
scene.add(dirLight);

const pointLight = new THREE.PointLight(0x6366f1, 1);
pointLight.position.set(-5, -2, -5);
scene.add(pointLight);

// --- CSG COMPONENTS ---
const evaluator = new Evaluator();
evaluator.useGroups = true;

// Materials
const baseMaterial = new THREE.MeshStandardMaterial({ 
    color: COLORS.shape, 
    metalness: 0.2, 
    roughness: 0.4,
    flatShading: false
});

const previewMaterial = new THREE.MeshStandardMaterial({
    color: COLORS.shape,
    metalness: 0.2,
    roughness: 0.4,
    transparent: true,
    opacity: 0.4,
    wireframe: false
});

const cutMaterial = new THREE.MeshStandardMaterial({ 
    color: COLORS.cut_face, 
    metalness: 0.5, 
    roughness: 0.1,
    emissive: COLORS.cut_face,
    emissiveIntensity: 0.2,
    side: THREE.DoubleSide
});

// Scene Helpers
const grid = new THREE.GridHelper(10, 20, 0x1e293b, 0x1e293b);
grid.position.y = -2;
scene.add(grid);

// Stars/Particles background
const starsGeometry = new THREE.BufferGeometry();
const starsCount = 2000;
const posArray = new Float32Array(starsCount * 3);
for(let i=0; i < starsCount * 3; i++) {
    posArray[i] = (Math.random() - 0.5) * 20;
}
starsGeometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
const starsMaterial = new THREE.PointsMaterial({ size: 0.02, color: 0x94a3b8 });
const starsMesh = new THREE.Points(starsGeometry, starsMaterial);
scene.add(starsMesh);

// Cutter Brush (A large box to subtract)
const cutterGeometry = new THREE.BoxGeometry(4, 4, 4);
const cutterBrush = new Brush(cutterGeometry, cutMaterial); 
cutterBrush.geometry.translate(0, 0, 2); 

// Visual Plane helper
const planeGeometry = new THREE.PlaneGeometry(3, 3);
const planeMaterial = new THREE.MeshBasicMaterial({ 
    color: 0xffffff, 
    transparent: true, 
    opacity: 0.1, 
    side: THREE.DoubleSide 
});
const planeHelper = new THREE.Mesh(planeGeometry, planeMaterial);
const planeOutline = new THREE.LineSegments(
    new THREE.EdgesGeometry(planeGeometry),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2 })
);
const planeGroup = new THREE.Group();
planeGroup.add(planeHelper);
planeGroup.add(planeOutline);
scene.add(planeGroup);

// Meshes
let resultMesh = null;
let previewMesh = null;

// --- FUNCTIONS ---

function updateSlicing() {
    // Cleanup
    if (previewMesh) {
        scene.remove(previewMesh);
        previewMesh.geometry.dispose();
        previewMesh = null;
    }
    if (resultMesh) {
        scene.remove(resultMesh);
        resultMesh.geometry.dispose();
        resultMesh = null;
    }

    const geometry = SHAPE_CONFIG[state.currentShape];
    
    // Update Cutter Position (Even if not generating, we update its transform for the plane helper)
    cutterBrush.rotation.set(
        THREE.MathUtils.degToRad(state.rotX), 
        THREE.MathUtils.degToRad(state.rotY), 
        0
    );
    const normal = new THREE.Vector3(0, 0, 1).applyEuler(cutterBrush.rotation);
    cutterBrush.position.copy(normal.clone().multiplyScalar(state.pos));

    // Update Visual Plane
    planeGroup.rotation.copy(cutterBrush.rotation);
    planeGroup.position.copy(normal.clone().multiplyScalar(state.pos));

    if (state.isGenerated) {
        // Mode: Result
        planeGroup.visible = false;
        
        try {
            const shapeBrush = new Brush(geometry, baseMaterial);
            
            // CRITICAL: Ensure transforms are synchronized before CSG operation
            shapeBrush.updateMatrixWorld();
            cutterBrush.updateMatrixWorld();
            
            resultMesh = evaluator.evaluate(shapeBrush, cutterBrush, SUBTRACTION);
            resultMesh.castShadow = true;
            resultMesh.receiveShadow = true;
            scene.add(resultMesh);
            
            document.getElementById('statusRow').innerHTML = "Slice complete! Click <b>Reset</b> to adjust the plane.";
        } catch (e) {
            console.error("CSG Error:", e);
        }
    } else {
        // Mode: Preview
        planeGroup.visible = state.showPlane;
        
        previewMesh = new THREE.Mesh(geometry, previewMaterial);
        scene.add(previewMesh);
        
        document.getElementById('statusRow').innerHTML = "Adjust the plane and click <b>Generate</b> to see the cut.";
    }

    state.needsUpdate = false;
}

// --- UI EVENT HANDLERS ---

function initUI() {
    // Shape buttons
    document.querySelectorAll('.shape-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.shape-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.currentShape = btn.dataset.shape;
            state.isGenerated = false; // Reset to preview on shape change
            state.needsUpdate = true;
        });
    });

    // Sliders
    const rotXInput = document.getElementById('rotX');
    const rotYInput = document.getElementById('rotY');
    const posXInput = document.getElementById('posX');
    const showPlaneCheck = document.getElementById('showPlane');

    const rotXVal = document.getElementById('rotXVal');
    const rotYVal = document.getElementById('rotYVal');
    const posVal = document.getElementById('posVal');

    rotXInput.addEventListener('input', (e) => {
        state.rotX = parseFloat(e.target.value);
        rotXVal.textContent = state.rotX;
        state.isGenerated = false;
        state.needsUpdate = true;
    });

    rotYInput.addEventListener('input', (e) => {
        state.rotY = parseFloat(e.target.value);
        rotYVal.textContent = state.rotY;
        state.isGenerated = false;
        state.needsUpdate = true;
    });

    posXInput.addEventListener('input', (e) => {
        state.pos = parseFloat(e.target.value);
        posVal.textContent = state.pos.toFixed(1);
        state.isGenerated = false;
        state.needsUpdate = true;
    });

    showPlaneCheck.addEventListener('change', (e) => {
        state.showPlane = e.target.checked;
        state.needsUpdate = true;
    });

    // Action Buttons
    document.getElementById('generateBtn').addEventListener('click', () => {
        state.isGenerated = true;
        state.needsUpdate = true;
    });

    document.getElementById('resetBtn').addEventListener('click', () => {
        state.isGenerated = false;
        state.needsUpdate = true;
    });
}

// --- RENDER LOOP ---

function animate() {
    requestAnimationFrame(animate);
    
    if (state.needsUpdate) {
        updateSlicing();
    }

    controls.update();
    renderer.render(scene, camera);
}

// Handle Resize
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// Init
initUI();
animate();
