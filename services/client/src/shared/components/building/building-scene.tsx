import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { BoxGeometry, Color, EdgesGeometry, SRGBColorSpace } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { FloorListProps } from "@/shared/components/building/floor-list";
import { compareFloors, type FloorLevel } from "@/shared/lib/building";

/*
 * The 3D building (DEC-12): one slab and one glass box per storey, bottom to top. Colours come from the page's own
 * tokens (styles.css), so the model follows light/dark and the colour palette. Lazy chunk: import it only through
 * BuildingView.
 */

const WIDTH = 4;
const DEPTH = 3;
const STOREY = 0.9;
const SLAB = 0.1;

type Tokens = Record<"primary" | "foreground" | "muted" | "border" | "card", Color>;
const TOKEN_NAMES = {
  primary: "--primary",
  foreground: "--foreground",
  muted: "--muted-foreground",
  border: "--border",
  card: "--card",
} as const;

/** CSS colours (oklch) → three.js colours: paint one pixel and read it back, which any CSS colour syntax survives. */
function readTokens(): Tokens {
  const style = getComputedStyle(document.documentElement);
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const toColor = (css: string) => {
    if (!ctx) return new Color(0x888888);
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = css || "#888";
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return new Color().setRGB((r ?? 0) / 255, (g ?? 0) / 255, (b ?? 0) / 255, SRGBColorSpace);
  };
  return Object.fromEntries(
    Object.entries(TOKEN_NAMES).map(([key, name]) => [key, toColor(style.getPropertyValue(name).trim())]),
  ) as Tokens;
}

/** Re-reads the tokens when the theme or the palette changes (class and data-palette on <html>). */
function useTokens(): Tokens {
  const [tokens, setTokens] = useState(readTokens);
  useEffect(() => {
    const observer = new MutationObserver(() => setTokens(readTokens()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-palette"] });
    return () => observer.disconnect();
  }, []);
  return tokens;
}

function Controls({ target, autoRotate }: { target: number; autoRotate: boolean }) {
  const { camera, gl, invalidate } = useThree();
  const controlsRef = useRef<OrbitControls | null>(null);
  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controlsRef.current = controls;
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.minPolarAngle = Math.PI / 5;
    controls.maxPolarAngle = Math.PI / 2.1;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 0.8;
    controls.target.set(0, target, 0);
    controls.update();
    invalidate(); // `demand` loop: draw once with the new target, or the first frame still looks at the origin.
    // `frameloop="demand"`: draw again only while the building moves (a drag, or damping settling).
    const redraw = () => invalidate();
    controls.addEventListener("change", redraw);
    return () => {
      controls.removeEventListener("change", redraw);
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl, target, autoRotate, invalidate]);
  useFrame(() => controlsRef.current?.update());
  return null;
}

function Storey({
  y,
  tokens,
  roof,
  highlighted,
  heat,
  hovered,
  onHover,
  onSelect,
}: {
  y: number;
  tokens: Tokens;
  roof: boolean;
  highlighted: boolean;
  heat: number;
  hovered: boolean;
  onHover: (on: boolean) => void;
  onSelect?: () => void;
}) {
  const height = roof ? 0.25 : STOREY - SLAB;
  const box = useMemo(() => new BoxGeometry(WIDTH, height, DEPTH), [height]);
  const edges = useMemo(() => new EdgesGeometry(box), [box]);
  const accent = highlighted || heat > 0;
  // A slab a step off the card colour: light grey on white, mid grey on the dark card (never a black bar).
  const slab = useMemo(() => tokens.card.clone().lerp(tokens.muted, 0.3), [tokens]);
  const glass = accent ? tokens.primary : tokens.foreground;
  const opacity = highlighted ? 0.55 : heat > 0 ? 0.12 + heat * 0.4 : hovered ? 0.14 : 0.06;
  return (
    <group position={[0, y, 0]}>
      <mesh position={[0, SLAB / 2, 0]}>
        <boxGeometry args={[WIDTH + 0.12, SLAB, DEPTH + 0.12]} />
        <meshStandardMaterial color={highlighted ? tokens.primary : slab} roughness={0.8} />
      </mesh>
      <mesh
        position={[0, SLAB + height / 2, 0]}
        geometry={box}
        onPointerOver={(event) => {
          event.stopPropagation();
          onHover(true);
        }}
        onPointerOut={() => onHover(false)}
        onClick={
          onSelect
            ? (event) => {
                event.stopPropagation();
                onSelect();
              }
            : undefined
        }
      >
        <meshStandardMaterial color={glass} transparent opacity={opacity} roughness={0.3} depthWrite={false} />
      </mesh>
      <lineSegments position={[0, SLAB + height / 2, 0]} geometry={edges}>
        <lineBasicMaterial color={accent ? tokens.primary : tokens.muted} transparent opacity={accent ? 0.9 : 0.45} />
      </lineSegments>
    </group>
  );
}

export interface BuildingSceneProps extends Omit<FloorListProps, "className"> {
  readonly autoRotate?: boolean;
}

export default function BuildingScene({
  floors,
  highlight = null,
  counts,
  onSelectFloor,
  autoRotate = false,
}: BuildingSceneProps) {
  const tokens = useTokens();
  const [hovered, setHovered] = useState<FloorLevel | null>(null);
  const ordered = useMemo(() => [...floors].sort(compareFloors), [floors]);
  const ground = ordered.indexOf(0);
  const max = Math.max(1, ...ordered.map((level) => counts?.get(level) ?? 0));
  // Storey i sits at (i - ground) * STOREY: the ground floor at y = 0, basements below the ground plane.
  const top = (ordered.length - 1 - ground) * STOREY;
  const bottom = -ground * STOREY;
  const centre = (top + bottom) / 2;
  // Far enough for the whole building, roof to deepest basement, with a margin, at this field of view.
  const distance = Math.max(8, (top - bottom + 1) * 1.75);

  useEffect(() => {
    document.body.style.cursor = hovered !== null && onSelectFloor ? "pointer" : "";
    return () => {
      document.body.style.cursor = "";
    };
  }, [hovered, onSelectFloor]);

  return (
    <Canvas
      frameloop={autoRotate ? "always" : "demand"}
      dpr={[1, 2]}
      camera={{ position: [distance * 0.75, centre + distance * 0.42, distance], fov: 32 }}
      gl={{ antialias: true, alpha: true }}
      className="absolute! inset-0"
    >
      <ambientLight intensity={1.4} />
      <directionalLight position={[6, 10, 6]} intensity={1.6} />
      <Controls target={centre} autoRotate={autoRotate} />
      {/* The ground: a thin plate the basements sit under. */}
      <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[WIDTH * 0.95, 64]} />
        <meshStandardMaterial color={tokens.muted} transparent opacity={0.14} depthWrite={false} />
      </mesh>
      {ordered.map((level, index) => (
        <Storey
          key={String(level)}
          y={(index - ground) * STOREY}
          tokens={tokens}
          roof={level === "roof"}
          highlighted={level === highlight}
          heat={counts ? (counts.get(level) ?? 0) / max : 0}
          hovered={hovered === level}
          onHover={(on) => setHovered((current) => (on ? level : current === level ? null : current))}
          {...(onSelectFloor ? { onSelect: () => onSelectFloor(level) } : {})}
        />
      ))}
    </Canvas>
  );
}
