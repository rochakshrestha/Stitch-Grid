import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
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
  shape?: 'beanie' | 'garment';
  crownRows?: number;
  brimRows?: number;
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
      // Fine vertical rib grooves so the surface reads as knitted fabric up close.
      ctx.fillStyle = 'rgba(0,0,0,0.055)';
      ctx.fillRect(c * px + px * 0.42, r * px, Math.max(1, px * 0.16), px);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(c * px + px * 0.16, r * px + px * 0.1, Math.max(1, px * 0.12), px * 0.8);
      const [rr, gg, bb] = parseHex(color);
      bctx.fillStyle = `rgb(${clampByte(rr * 0.45 + 118)},${clampByte(gg * 0.45 + 118)},${clampByte(bb * 0.45 + 118)})`;
      bctx.fillRect(c * px, r * px, px, px);
      bctx.fillStyle = 'rgba(0,0,0,0.4)';
      bctx.fillRect(c * px + Math.floor(px * 0.4), r * px, Math.max(1, Math.floor(px * 0.2)), px);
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
  map.anisotropy = 4;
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
  rows,
  crownRows,
  brimRows,
}: {
  texture: THREE.Texture;
  bumpTexture: THREE.Texture;
  baseColorHex: string;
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
      {/* Close the crown opening and finish the bottom cuff edge in base yarn. */}
      <mesh position={[0, BEANIE_HEIGHT / 2 - 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[topRadius, 96]} />
        <meshStandardMaterial color={baseColorHex} roughness={0.95} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -BEANIE_HEIGHT / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[bottomRadius, 0.035, 10, 96]} />
        <meshStandardMaterial color={baseColorHex} roughness={0.95} />
      </mesh>
    </group>
  );
}

function GarmentMesh({
  texture,
  bumpTexture,
  baseColorHex,
}: {
  texture: THREE.Texture;
  bumpTexture: THREE.Texture;
  baseColorHex: string;
}) {
  return (
    <group>
      {/* Torso */}
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[0.94, 1.04, 2.15, 96, 32, true]} />
        <meshStandardMaterial
          map={texture}
          bumpMap={bumpTexture}
          bumpScale={0.03}
          roughness={0.92}
          metalness={0}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Shoulder yoke + collar */}
      <mesh position={[0, 1.04, 0]} scale={[1, 0.42, 0.62]} castShadow>
        <sphereGeometry args={[0.98, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={baseColorHex} roughness={0.95} />
      </mesh>
      <mesh position={[0, 1.31, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.34, 0.075, 12, 48]} />
        <meshStandardMaterial color={baseColorHex} roughness={0.95} />
      </mesh>
      {/* Sleeves */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[side * 1.26, 0.58, 0]}
          rotation={[0, 0, side * -0.92]}
          castShadow
          receiveShadow
        >
          <cylinderGeometry args={[0.36, 0.31, 1.85, 32, 12, true]} />
          <meshStandardMaterial color={baseColorHex} roughness={0.95} side={THREE.DoubleSide} />
        </mesh>
      ))}
      {/* Ribbed hem */}
      <mesh position={[0, -1.08, 0]} castShadow>
        <cylinderGeometry args={[1.045, 1.045, 0.2, 96, 2, true]} />
        <meshStandardMaterial color={baseColorHex} bumpMap={bumpTexture} bumpScale={0.04} roughness={0.95} side={THREE.DoubleSide} />
      </mesh>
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
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 0.25, 6.1], fov: 34 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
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
                rows={Math.max(1, displayCells.length)}
                crownRows={crownRows ?? Math.round(Math.max(1, displayCells.length) * 0.16)}
                brimRows={brimRows ?? Math.round(Math.max(1, displayCells.length) * 0.12)}
              />
            ) : (
              <GarmentMesh texture={textures.map} bumpTexture={textures.bump} baseColorHex={baseColorHex} />
            )}
          </group>
        </AutoRotator>
      </Canvas>
    </div>
  );
}

export default Knit3DPreview;
