export type CameraMode = 'isometric' | 'third_person' | 'first_person';
export type VehicleCameraMode = 'third_person' | 'first_person';

export interface CameraPreferences {
  footMode: CameraMode;
  vehicleMode: VehicleCameraMode;
}

export const DEFAULT_CAMERA_PREFERENCES: CameraPreferences = {
  footMode: 'isometric',
  vehicleMode: 'third_person',
};

export interface ThreeWorldRendererCallbacks {
  onTapTile: (tx: number, ty: number) => void;
  onSteerToTile?: (tx: number, ty: number) => void;
  onTapNpc: (npcId: string) => void;
  onTapCar: () => void;
  onCameraChange?: (yaw: number, pitch: number) => void;
  onCameraModeChange?: (mode: CameraMode, effectiveInCar: boolean) => void;
  onInteractTarget?: () => void;
  onContextRestored?: () => void;
}

export interface CameraTargetHint {
  kind: 'npc' | 'car' | 'door' | 'furniture' | 'prop';
  label: string;
  id?: string;
}

export interface TargetedNpcLabel {
  id: string;
  name: string;
  occupation: string;
  screenX: number;
  screenY: number;
}
