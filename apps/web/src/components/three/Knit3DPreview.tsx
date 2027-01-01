import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PaletteColor } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

export interface Knit3DHighlight {
  col: number;
  row: number;
  width: number;
  height: number;
}

export interface Knit3DPreviewProps {
  cells: number[][];
  palette: PaletteColor[];
  baseColorHex: string;
  shape?: 'beanie' | 'garment' | 'mittens';
  crownRows?: number;
  brimRows?: number;
  frontStyle?: 'pullover' | 'cardigan';
  neckline?: 'crew' | 'v-neck';
  sleeveStyle?: 'long' | 'sleeveless';
  buttonCount?: number;
  showPom?: boolean;
  brimColorHex?: string | null;
  ribColorHex?: string | null;
  highlight?: Knit3DHighlight | null;
  rotationDeg?: number;
  onRotationChange?: (deg: number) => void;
  className?: string;
  label?: string;
  autoRotate?: boolean;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function parseHex(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [244, 236, 217];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function tileCells(cells: number[][], repeatX = 1): number[][] {
  if (repeatX <= 1 || cells.length === 0) return cells;
  return cells.map((row) => {
    const out: number[] = [];
    for (let i = 0; i < repeatX; i++) out.push(...row);
    return out;
  });
}

/** Paint the stitch chart into an sRGB canvas texture with subtle yarn rib shading. */
function buildKnitTextures(
  cells: number[][],
  palette: PaletteColor[],
  baseColorHex: string,
  highlight?: Knit3DHighlight | null,
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const rows = cells.length;
  const cols = rows > 0 ? Math.max(1, ...cells.map((r) => r.length)) : 1;
  const px = Math.max(4, Math.min(14, Math.floor(1024 / Math.max(rows, cols))));
  const canvas = document.createElement('canvas');
  canvas.width = cols * px;
  canvas.height = Math.max(1, rows) * px;
  const ctx = canvas.getContext('2d')!;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = canvas.width;
  bumpCanvas.height = canvas.height;
  const bctx = bumpCanvas.getContext('2d')!;

  ctx.fillStyle = baseColorHex;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, bumpCanvas.width, bumpCanvas.height);

  for (let r = 0; r < rows; r++) {
    const row = cells[r]!;
    for (let c = 0; c < cols; c++) {
      const v = row[c] ?? -1;
      const color = v >= 0 && v < palette.length ? palette[v]!.hex : baseColorHex;
      ctx.fillStyle = color;
      ctx.fillRect(c * px, r * px, px, px);
      const x0 = c * px;
      const y0 = r * px;
      const [rr, gg, bb] = parseHex(color);
      bctx.fillStyle = `rgb(${clampByte(rr * 0.3 + 96)},${clampByte(gg * 0.3 + 96)},${clampByte(bb * 0.3 + 96)})`;
      bctx.fillRect(x0, y0, px, px);

      if (px >= 6) {
        // Stockinette V-stitch loop shading + bump ridges.
        ctx.strokeStyle = 'rgba(255,255,255,0.11)';
        ctx.lineWidth = Math.max(1, px * 0.14);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0 + px * 0.22, y0 + px * 0.16);
        ctx.lineTo(x0 + px * 0.44, y0 + px * 0.84);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(0,0,0,0.09)';
        ctx.beginPath();
        ctx.moveTo(x0 + px * 0.78, y0 + px * 0.16);
        ctx.lineTo(x0 + px * 0.56, y0 + px * 0.84);
        ctx.stroke();

        // Outer stitch valley.
        ctx.fillStyle = 'rgba(0,0,0,0.06)';
        ctx.fillRect(x0, y0, 1, px);

        bctx.strokeStyle = 'rgba(255,255,255,0.52)';
        bctx.lineWidth = Math.max(1, px * 0.2);
        bctx.lineCap = 'round';
        bctx.beginPath();
        bctx.moveTo(x0 + px * 0.24, y0 + px * 0.15);
        bctx.lineTo(x0 + px * 0.46, y0 + px * 0.84);
        bctx.moveTo(x0 + px * 0.76, y0 + px * 0.15);
        bctx.lineTo(x0 + px * 0.54, y0 + px * 0.84);
        bctx.stroke();

        bctx.fillStyle = 'rgba(0,0,0,0.45)';
        bctx.fillRect(x0 + Math.floor(px * 0.45), y0, Math.max(1, Math.floor(px * 0.12)), px);
      } else {
        // Fine vertical rib grooves when stitches are compact.
        ctx.fillStyle = 'rgba(0,0,0,0.06)';
        ctx.fillRect(x0 + px * 0.42, y0, Math.max(1, px * 0.16), px);
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x0 + px * 0.16, y0 + px * 0.1, Math.max(1, px * 0.12), px * 0.8);
        bctx.fillStyle = 'rgba(0,0,0,0.4)';
        bctx.fillRect(x0 + Math.floor(px * 0.4), y0, Math.max(1, Math.floor(px * 0.2)), px);
      }
    }
  }

  if (highlight) {
    const c0 = ((Math.round(highlight.col) % cols) + cols) % cols;
    const r0 = Math.max(0, Math.round(highlight.row));
    const r1 = Math.min(rows, Math.round(highlight.row + highlight.height));
    const w = Math.max(1, Math.round(highlight.width));
    for (let dr = r0; dr < r1; dr++) {
      for (let dc = 0; dc < w; dc++) {
        const col = (c0 + dc) % cols;
        const edge = dr === r0 || dr === r1 - 1 || dc === 0 || dc === w - 1;
        if (!edge) continue;
        ctx.fillStyle = 'rgba(224, 96, 60, 0.92)';
        ctx.fillRect(col * px, dr * px, px, Math.max(1, Math.round(px * 0.22)));
        ctx.fillRect(col * px, dr * px + px - Math.max(1, Math.round(px * 0.22)), px, Math.max(1, Math.round(px * 0.22)));
        ctx.fillRect(col * px, dr * px, Math.max(1, Math.round(px * 0.22)), px);
        ctx.fillRect(col * px + px - Math.max(1, Math.round(px * 0.22)), dr * px, Math.max(1, Math.round(px * 0.22)), px);
      }
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.magFilter = THREE.NearestFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;
  return { map, bump };
}

const BEANIE_RADIUS = 1.12;
const BEANIE_HEIGHT = 2.5;

function beanieRadiusFactor(rowCoord: number, rows: number, crownRows: number, brimRows: number): number {
  if (crownRows > 0 && rowCoord < crownRows) {
    const u = (rowCoord + 0.75) / crownRows;
    return Math.sqrt(Math.max(0.02, 1 - (1 - Math.min(1, u)) ** 2));
  }
  if (brimRows > 0 && rowCoord >= rows - brimRows) return 1.055;
  return 1;
}

function buildBeanieGeometry(rows: number, crownRows: number, brimRows: number): THREE.BufferGeometry {
  const heightSegments = Math.max(1, Math.min(rows, 128));
  const geometry = new THREE.CylinderGeometry(BEANIE_RADIUS, BEANIE_RADIUS, BEANIE_HEIGHT, 96, heightSegments, true);
  const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uvs = geometry.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < positions.count; i++) {
    // Cylinder UV v is 1 at the top (chart row 0) and 0 at the bottom.
    const rowCoord = (1 - uvs.getY(i)) * rows;
    const factor = beanieRadiusFactor(rowCoord, rows, crownRows, brimRows);
    positions.setX(i, positions.getX(i) * factor);
    positions.setZ(i, positions.getZ(i) * factor);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function BeanieMesh({
  texture,
  bumpTexture,
  baseColorHex,
  brimColorHex,
  showPom = false,
  rows,
  crownRows,
  brimRows,
}: {
  texture: THREE.Texture;
  bumpTexture: THREE.Texture;
  baseColorHex: string;
  brimColorHex?: string | null;
  showPom?: boolean;
  rows: number;
  crownRows: number;
  brimRows: number;
}) {
  const geometry = useMemo(() => buildBeanieGeometry(rows, crownRows, brimRows), [rows, crownRows, brimRows]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const topRowFactor = beanieRadiusFactor(0, rows, crownRows, brimRows);
  const topRadius = BEANIE_RADIUS * topRowFactor;
  const bottomFactor = brimRows > 0 ? 1.055 : 1;
  const bottomRadius = BEANIE_RADIUS * bottomFactor;
  const cuffHex = brimColorHex || baseColorHex;

  return (
    <group>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial
          map={texture}
          bumpMap={bumpTexture}
          bumpScale={0.035}
          roughness={0.92}
          metalness={0}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Close the crown opening and finish the bottom cuff edge in base/brim yarn. */}
      <mesh position={[0, BEANIE_HEIGHT / 2 - 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[topRadius, 96]} />
        <meshStandardMaterial color={baseColorHex} roughness={0.95} side={THREE.DoubleSide} />
      </mesh>
      {brimColorHex && brimRows > 0 && (
        <mesh position={[0, -BEANIE_HEIGHT / 2 + (brimRows / Math.max(1, rows)) * BEANIE_HEIGHT * 0.5, 0]} castShadow>
          <cylinderGeometry
            args={[
              bottomRadius * 1.004,
              bottomRadius * 1.006,
              Math.max(0.08, (brimRows / Math.max(1, rows)) * BEANIE_HEIGHT),
              96,
              2,
              true,
            ]}
          />
          <meshStandardMaterial color={cuffHex} bumpMap={bumpTexture} bumpScale={0.04} roughness={0.95} side={THREE.DoubleSide} />
        </mesh>
      )}
      <mesh position={[0, -BEANIE_HEIGHT / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[bottomRadius, 0.038, 12, 96]} />
        <meshStandardMaterial color={cuffHex} roughness={0.95} />
      </mesh>
      {showPom && (
        <group position={[0, BEANIE_HEIGHT / 2 + 0.14, 0]}>
          <mesh castShadow>
            <icosahedronGeometry args={[0.24, 2]} />
            <meshStandardMaterial color={cuffHex} roughness={0.98} metalness={0} />
          </mesh>
          <mesh position={[0.07, 0.05, 0.06]} castShadow>
            <icosahedronGeometry args={[0.14, 1]} />
            <meshStandardMaterial color={baseColorHex} roughness={0.98} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function GarmentMesh({
  texture,
  bumpTexture,
  baseColorHex,
  ribColorHex,
  frontStyle = 'pullover',
  neckline = 'crew',
  sleeveStyle = 'long',
  buttonCount = 5,
}: {
  texture: THREE.Texture;
  bumpTexture: THREE.Texture;
  baseColorHex: string;
  ribColorHex?: string | null;
  frontStyle?: 'pullover' | 'cardigan';
  neckline?: 'crew' | 'v-neck';
  sleeveStyle?: 'long' | 'sleeveless';
  buttonCount?: number;
}) {
  const trimHex = ribColorHex || baseColorHex;
  const isCardigan = frontStyle === 'cardigan';
  const isVNeck = neckline === 'v-neck' || isCardigan;
  const buttons = Math.max(3, Math.min(7, Math.round(buttonCount || 5)));
  const buttonYPositions = useMemo(() => {
    const out: number[] = [];
    const topY = isVNeck ? 0.56 : 0.88;
    const bottomY = -0.88;
    for (let i = 0; i < buttons; i++) {
      const t = buttons === 1 ? 0.5 : i / (buttons - 1);
      out.push(topY - t * (topY - bottomY));
    }
    return out;
  }, [buttons, isVNeck]);

  return (
    <group>
      {/* Torso */}
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[0.94, 1.04, 2.15, 96, 32, true]} />
        <meshStandardMaterial
          map={texture}
          bumpMap={bumpTexture}
          bumpScale={0.032}
          roughness={0.92}
          metalness={0}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Shoulder yoke */}
      <mesh position={[0, 1.04, 0]} scale={[1, 0.42, 0.62]} castShadow>
        <sphereGeometry args={[0.98, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={baseColorHex} roughness={0.94} />
      </mesh>
      {/* Neckline collar (Crew vs V-neck) */}
      {isVNeck ? (
        <group>
          <mesh position={[-0.17, 1.08, 0.62]} rotation={[0.52, 0, -0.34]} castShadow>
            <boxGeometry args={[0.11, 0.64, 0.08]} />
            <meshStandardMaterial color={trimHex} bumpMap={bumpTexture} bumpScale={0.03} roughness={0.95} />
          </mesh>
          <mesh position={[0.17, 1.08, 0.62]} rotation={[0.52, 0, 0.34]} castShadow>
            <boxGeometry args={[0.11, 0.64, 0.08]} />
            <meshStandardMaterial color={trimHex} bumpMap={bumpTexture} bumpScale={0.03} roughness={0.95} />
          </mesh>
          <mesh position={[0, 1.31, -0.05]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.34, 0.068, 12, 48, Math.PI * 1.15]} />
            <meshStandardMaterial color={trimHex} roughness={0.95} />
          </mesh>
        </group>
      ) : (
        <mesh position={[0, 1.31, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.34, 0.075, 12, 48]} />
          <meshStandardMaterial color={trimHex} roughness={0.95} />
        </mesh>
      )}
      {/* Cardigan center placket + buttons */}
      {isCardigan && (
        <group>
          <mesh position={[0, -0.08, 0.99]} rotation={[-0.045, 0, 0]} castShadow>
            <boxGeometry args={[0.16, 2.02, 0.055]} />
            <meshStandardMaterial color={trimHex} bumpMap={bumpTexture} bumpScale={0.035} roughness={0.95} />
          </mesh>
          <mesh position={[0, -0.08, 1.02]} rotation={[-0.045, 0, 0]}>
            <boxGeometry args={[0.015, 2.02, 0.012]} />
            <meshStandardMaterial color="#1f2933" roughness={0.85} />
          </mesh>
          {buttonYPositions.map((by, idx) => (
            <group key={idx} position={[0, by, 1.025 + ((1 - by) * 0.038)]} rotation={[Math.PI / 2 - 0.045, 0, 0]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.044, 0.044, 0.022, 20]} />
                <meshStandardMaterial color="#3c2a1e" roughness={0.42} metalness={0.06} />
              </mesh>
              <mesh position={[0, 0.012, 0]}>
                <cylinderGeometry args={[0.024, 0.024, 0.008, 16]} />
                <meshStandardMaterial color="#593f2d" roughness={0.35} />
              </mesh>
            </group>
          ))}
        </group>
      )}
      {/* Sleeves vs sleeveless armhole trim */}
      {sleeveStyle === 'sleeveless' ? (
        [-1, 1].map((side) => (
          <mesh
            key={side}
            position={[side * 0.93, 0.68, 0]}
            rotation={[0, Math.PI / 2, side * 0.22]}
            castShadow
          >
            <torusGeometry args={[0.31, 0.055, 10, 36]} />
            <meshStandardMaterial color={trimHex} roughness={0.95} />
          </mesh>
        ))
      ) : (
        [-1, 1].map((side) => (
          <group key={side} position={[side * 1.26, 0.58, 0]} rotation={[0, 0, side * -0.92]}>
            <mesh castShadow receiveShadow>
              <cylinderGeometry args={[0.36, 0.29, 1.72, 32, 12, true]} />
              <meshStandardMaterial color={baseColorHex} roughness={0.93} side={THREE.DoubleSide} />
            </mesh>
            {/* Ribbed wrist cuff */}
            <mesh position={[0, -0.91, 0]} castShadow>
              <cylinderGeometry args={[0.295, 0.285, 0.16, 32, 2, true]} />
              <meshStandardMaterial color={trimHex} bumpMap={bumpTexture} bumpScale={0.04} roughness={0.95} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ))
      )}
      {/* Ribbed hem */}
      <mesh position={[0, -1.08, 0]} castShadow>
        <cylinderGeometry args={[1.045, 1.045, 0.2, 96, 2, true]} />
        <meshStandardMaterial color={trimHex} bumpMap={bumpTexture} bumpScale={0.04} roughness={0.95} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function MittenMesh({
  texture,
  bumpTexture,
  baseColorHex,
  trimColorHex,
}: {
  texture: THREE.Texture;
  bumpTexture: THREE.Texture;
  baseColorHex: string;
  trimColorHex?: string | null;
}) {
  const cuffHex = trimColorHex || baseColorHex;
  return (
    <group>
      {([-1, 1] as const).map((side) => (
        <group
          key={side}
          position={[side * 0.72, -0.04, 0]}
          rotation={[0.04, side * -0.14, side * -0.04]}
        >
          {/* Main knitted hand tube (ovoid front-to-back) */}
          <mesh position={[0, 0.24, 0]} scale={[1, 1, 0.7]} castShadow receiveShadow>
            <cylinderGeometry args={[0.52, 0.56, 1.38, 64, 24, true]} />
            <meshStandardMaterial
              map={texture}
              bumpMap={bumpTexture}
              bumpScale={0.04}
              roughness={0.92}
              metalness={0}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Rounded knit tip dome */}
          <mesh position={[0, 0.93, 0]} scale={[1, 0.78, 0.7]} castShadow>
            <sphereGeometry args={[0.52, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial
              color={baseColorHex}
              bumpMap={bumpTexture}
              bumpScale={0.03}
              roughness={0.94}
            />
          </mesh>
          {/* Angled thumb gusset pointing inward between paired mittens */}
          <group position={[-side * 0.48, 0.08, 0.08]} rotation={[0.08, 0, side * 0.58]}>
            <mesh castShadow receiveShadow>
              <cylinderGeometry args={[0.175, 0.21, 0.62, 32, 8]} />
              <meshStandardMaterial
                color={baseColorHex}
                bumpMap={bumpTexture}
                bumpScale={0.035}
                roughness={0.93}
              />
            </mesh>
            <mesh position={[0, 0.31, 0]} castShadow>
              <sphereGeometry args={[0.175, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color={baseColorHex} roughness={0.94} />
            </mesh>
          </group>
          {/* Ribbed wrist cuff */}
          <mesh position={[0, -0.68, 0]} scale={[1, 1, 0.72]} castShadow>
            <cylinderGeometry args={[0.555, 0.575, 0.48, 64, 4, true]} />
            <meshStandardMaterial
              color={cuffHex}
              bumpMap={bumpTexture}
              bumpScale={0.045}
              roughness={0.95}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Cast-on ribbed cuff bottom rim */}
          <mesh position={[0, -0.92, 0]} scale={[1, 0.72, 1]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.57, 0.036, 12, 64]} />
            <meshStandardMaterial color={cuffHex} roughness={0.95} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function AutoRotator({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (enabled && ref.current) ref.current.rotation.y += Math.min(delta, 0.05) * 0.18;
  });
  return <group ref={ref}>{children}</group>;
}

function Fallback2DWrap({
  cells,
  palette,
  baseColorHex,
  label,
}: {
  cells: number[][];
  palette: PaletteColor[];
  baseColorHex: string;
  label?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rows = Math.max(1, cells.length);
    const cols = Math.max(1, ...cells.map((r) => r.length));
    const px = Math.max(3, Math.min(10, Math.floor(320 / Math.max(rows, cols))));
    canvas.width = cols * px;
    canvas.height = rows * px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = baseColorHex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let r = 0; r < rows; r++) {
      const row = cells[r] ?? [];
      for (let c = 0; c < cols; c++) {
        const v = row[c] ?? -1;
        if (v >= 0 && v < palette.length) {
          ctx.fillStyle = palette[v]!.hex;
          ctx.fillRect(c * px, r * px, px, px);
        }
      }
    }
  }, [cells, palette, baseColorHex]);

  return (
    <div
      role="img"
      aria-label={label ?? '2D knit preview fallback'}
      className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-cream/80 p-4 text-center"
    >
      <canvas ref={canvasRef} className="max-h-[220px] max-w-full rounded-lg border border-line shadow-sm [image-rendering:pixelated]" />
      <span className="text-[11px] font-medium text-ink-soft">3D WebGL unavailable on this device — showing flat stitch wrap</span>
    </div>
  );
}

class WebGLErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode; onError?: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  componentDidCatch(_err: Error, _info: ErrorInfo) {
    this.props.onError?.();
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

function canUseWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/**
 * WebGL knit mockup: wraps the stitch chart as a canvas texture on a rounded beanie
 * or sweater mesh. Drag horizontally (or use ←/→) to orbit at 60 FPS.
 */
export function Knit3DPreview({
  cells,
  palette,
  baseColorHex,
  shape = 'beanie',
  crownRows,
  brimRows,
  frontStyle = 'pullover',
  neckline = 'crew',
  sleeveStyle = 'long',
  buttonCount,
  showPom = false,
  brimColorHex,
  ribColorHex,
  highlight,
  rotationDeg,
  onRotationChange,
  className,
  label,
  autoRotate = false,
}: Knit3DPreviewProps) {
  const [internalDeg, setInternalDeg] = useState(rotationDeg ?? 0);
  const dragRef = useRef<{ pointerId: number; lastX: number } | null>(null);
  const draggingRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [webglReady, setWebglReady] = useState(() => canUseWebGL());

  useEffect(() => {
    if (rotationDeg !== undefined) setInternalDeg(rotationDeg);
  }, [rotationDeg]);

  const controlled = rotationDeg !== undefined && onRotationChange !== undefined;
  const deg = controlled ? rotationDeg : internalDeg;
  const degRef = useRef(deg);
  degRef.current = deg;
  const setDeg = (next: number) => {
    degRef.current = next;
    if (controlled) onRotationChange(next);
    else setInternalDeg(next);
  };

  const displayCells = useMemo(() => tileCells(cells, 1), [cells]);
  const textures = useMemo(
    () => buildKnitTextures(displayCells, palette, baseColorHex, highlight),
    [displayCells, palette, baseColorHex, highlight],
  );
  useEffect(() => {
    return () => {
      textures.map.dispose();
      textures.bump.dispose();
    };
  }, [textures]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { pointerId: e.pointerId, lastX: e.clientX };
    draggingRef.current = true;
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.lastX;
    drag.lastX = e.clientX;
    setDeg(degRef.current + dx * 0.55);
  };
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      draggingRef.current = false;
      setDragging(false);
    }
  };

  const rotationRad = (deg * Math.PI) / 180;

  const fallback = (
    <Fallback2DWrap cells={displayCells} palette={palette} baseColorHex={baseColorHex} label={label} />
  );

  if (!webglReady) {
    return (
      <div className={cn('relative block h-[300px] w-full max-w-[440px]', className)}>
        {fallback}
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={label ?? `Interactive 3D ${shape} preview — drag to rotate`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setDeg(degRef.current - 12);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setDeg(degRef.current + 12);
        } else if (e.key === 'Home') {
          e.preventDefault();
          setDeg(0);
        }
      }}
      className={cn(
        'relative block h-[300px] w-full max-w-[440px] touch-none cursor-grab outline-none select-none focus-visible:ring-2 focus-visible:ring-teal/45',
        dragging && 'cursor-grabbing',
        className,
      )}
    >
      <WebGLErrorBoundary fallback={fallback} onError={() => setWebglReady(false)}>
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: [0, 0.25, 6.1], fov: 34 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener(
              'webglcontextlost',
              (ev) => {
                ev.preventDefault();
                setWebglReady(false);
              },
              { once: true },
            );
          }}
        >
          <ambientLight intensity={1.15} />
          <directionalLight position={[4.5, 6, 5]} intensity={2.1} castShadow />
          <directionalLight position={[-4, 2.5, -4]} intensity={0.75} color="#bfe8e3" />
          <AutoRotator enabled={autoRotate && !dragging}>
            <group rotation={[0.05, rotationRad, 0]}>
              {shape === 'beanie' ? (
                <BeanieMesh
                  texture={textures.map}
                  bumpTexture={textures.bump}
                  baseColorHex={baseColorHex}
                  brimColorHex={brimColorHex}
                  showPom={showPom}
                  rows={Math.max(1, displayCells.length)}
                  crownRows={crownRows ?? Math.round(Math.max(1, displayCells.length) * 0.16)}
                  brimRows={brimRows ?? Math.round(Math.max(1, displayCells.length) * 0.12)}
                />
              ) : shape === 'mittens' ? (
                <MittenMesh
                  texture={textures.map}
                  bumpTexture={textures.bump}
                  baseColorHex={baseColorHex}
                  trimColorHex={ribColorHex ?? brimColorHex}
                />
              ) : (
                <GarmentMesh
                  texture={textures.map}
                  bumpTexture={textures.bump}
                  baseColorHex={baseColorHex}
                  ribColorHex={ribColorHex}
                  frontStyle={frontStyle}
                  neckline={neckline}
                  sleeveStyle={sleeveStyle}
                  buttonCount={buttonCount}
                />
              )}
            </group>
          </AutoRotator>
        </Canvas>
      </WebGLErrorBoundary>
    </div>
  );
}

export default Knit3DPreview;
