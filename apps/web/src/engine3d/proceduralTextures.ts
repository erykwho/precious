import type * as THREE from 'three';

export interface MaterialLibrary3D {
  // Ground materials
  grass: THREE.MeshStandardMaterial;
  park: THREE.MeshStandardMaterial;
  forest: THREE.MeshStandardMaterial;
  road: THREE.MeshStandardMaterial;
  bridge: THREE.MeshStandardMaterial;
  sidewalk: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  // Interior floor materials
  floorWood: THREE.MeshStandardMaterial;
  floorParquet: THREE.MeshStandardMaterial;
  floorTile: THREE.MeshStandardMaterial;
  floorCheckered: THREE.MeshStandardMaterial;
  floorCarpet: THREE.MeshStandardMaterial;
  floorConcrete: THREE.MeshStandardMaterial;
  // Exterior materials (textures for tinting per building)
  stuccoMap: THREE.CanvasTexture;
  brickMap: THREE.CanvasTexture;
  roofTileMap: THREE.CanvasTexture;
  shingleMap: THREE.CanvasTexture;
  asphaltMap: THREE.CanvasTexture;
  // Overlays for windshield
  windshieldCrackTex: THREE.CanvasTexture;
  windshieldRainTex: THREE.CanvasTexture;
  // Disposable tracking
  textures: THREE.Texture[];
  materials: THREE.Material[];
  dispose: () => void;
}
