# 🎨 VISUAL BRIEF — 3D Render & Animation Guide
### Harness Engineering Website | Scrollytelling Style (Relats-inspired)

---

## SECTION 01 — HERO

**Scene:** Macro close-up của một bó wire harness trần đang được bọc dần bởi sleeving Periflex PS màu đen. Camera bắt đầu từ điểm cuối bó dây, kéo chậm ra (dolly back) để lộ toàn bộ harness đã hoàn thiện.

**Camera:** Dolly back + slight tilt up. Depth of field nông — background blur.

**Lighting:** Studio light trắng lạnh từ trên xuống, rim light bên phải để tôn kết cấu braid.

**Color palette:**
- `#F5F5F0` — background (off-white)
- `#1A1A1A` — harness (near-black)
- `#E87722` — accent (Relats orange)

**3D Assets needed:**
- Wire bundle: 8–12 wires, visible ends, cross-section visible
- Periflex PS braid mesh (braided polyester pattern, expandable)
- Animation: braid "grows" left→right scroll-driven via clip plane
- Tool: Spline (export .splinecode) OR Blender GLTF → Three.js

---

## SECTION 02 — SCALE / IMPACT

**Scene:** Aerial top-down view of a winding asphalt road curving through autumn forest (matching reference screenshots). Small red car moving along road. Large number "148,000,000" fades in as text overlay at center.

**Camera:** Fixed top-down drone. Parallax between road (foreground) and forest (background) on scroll.

**Lighting:** Golden hour — warm from right, subtle tree shadows.

**Color palette:**
- `#2D4A1E` — forest green
- `#8B6914` — autumn gold
- `#F5F5F0` — text overlay
- `#E87722` — number callout

**Assets:**
- Stock footage: "aerial winding road autumn forest" (Getty/Shutterstock)
- CSS parallax: road layer at 0.8× scroll speed, forest at 1.0×
- countUp.js: 0 → 148,000,000, easeOutExpo, triggered at 20% viewport entry

---

## SECTION 03 — 6 THREATS (X-Ray Engine Bay)

**Scene:** 3D X-ray/wireframe cutaway of vehicle engine bay. Background transparent. 6 risk zones sequentially highlight in different colors as user scrolls — each zone pulses/glows on activation.

**Camera:** 3/4 isometric view. Gentle left-right rotation (±5°) tied to scroll.

**Zone Color Coding:**

| # | Threat | Color | Zone |
|---|---|---|---|
| 1 | Thermal | `#FF3B30` | Exhaust manifold proximity |
| 2 | EMI | `#5856D6` | Inverter/motor wiring area |
| 3 | Abrasion | `#FF9500` | Chassis metal contact points |
| 4 | Chemical | `#007AFF` | Fuel/coolant/oil fluid zones |
| 5 | Impact | `#8E8E93` | Underbody stone chip routing |
| 6 | Fire | `#FFCC00` | Battery pack zone |

**Assets:**
- 3D model: Simplified vehicle powertrain wireframe (Sketchfab: "car engine xray low poly")
- GSAP ScrollTrigger: each zone `opacity: 0→1` with 0.3s stagger per scroll step
- Three.js PointsMaterial: heat shimmer particles on thermal zone

---

## SECTION 04 — PRODUCT FAMILIES (Sticky Sidebar)

**Layout:** Left column STICKY (product list navigation). Right column SCROLLS with 3D product visuals.

---

### 4A — Periflex PS

**Scene:** Expandable braided sleeving (black/grey) animating from compressed state → expanded diameter. Cross-section slice reveals monofilament polyester weave pattern inside.

**Camera:** Macro close-up 45° angle. Subtle idle rotation on hover.

**Colors:** `#2C2C2C` sleeve, `#F5F5F0` background, `#E87722` expansion highlight ring

**Animation:** SVG/CSS braid pattern — ends spread laterally showing expansion ratio 1:2. GSAP tweening sleeve diameter value.

---

### 4B — Revitex VSC25

**Scene:** Orange silicone-coated fiberglass sleeve wrapping a golden copper busbar. Thermal gradient heat map: blue (cool, ambient) → orange → red (300°C hot side).

**Camera:** Overhead, 20° tilt. Slow 360° rotation on idle.

**Colors:** `#E87722` sleeve, `#F5C518` copper busbar, gradient `#4ECDC4 → #FF6B35 → #FF0000` heat map.

**Animation:** Three.js ShaderMaterial with custom GLSL heat gradient uniform, animated from `u_heat: 0.0 → 1.0` on scroll entry.

---

### 4C — PLAS8 NA (Self-Closing)

**Scene:** Self-closing sleeve wrapping automatically around a cable bundle — like watching it "zip" closed in slow motion. Demonstrates ease of post-assembly install.

**Camera:** Side profile, tracking along sleeve length.

**Colors:** `#1A1A1A` sleeve, `#E87722` closure strip accent

**Animation:** GSAP MotionPath — sleeve "closes" along a curved SVG path. drawSVG-like reveal effect.

---

### 4D — Revitex VHG10 (Impact/Extreme Temp)

**Scene:** Slow-motion impact simulation: object drops toward harness. Split screen 50/50 — LEFT: with VHG10 (protected, survives), RIGHT: without sleeving (crushed/damaged).

**Camera:** Front-facing split screen.

**Colors:** Left protected: `#4ECDC4` highlight. Right damaged: `#FF3B30` crack/damage highlight.

**Animation:** CSS clip-path splits screen 50/50. Each side plays different outcome animation. Triggered on scroll entry.

---

### 4E — Periflex EMI

**Scene:** Orange braided sleeve with copper wire woven through the braid (visible as gold threads). Electromagnetic wave visualization: sine waves approaching → absorbed/blocked by sleeve material.

**Camera:** 45° above, slight rotation.

**Colors:** `#E87722` sleeve, `#FFD60A` copper threads, `#5856D6` EMI wave visualization.

**Animation:** Three.js custom wave shader — EM waves animate toward sleeve, fade out at surface (shielding effect). On scroll entry.

---

## SECTION 05 — APPLICATIONS (Parallax Gallery)

### Construction Machines

**Scene:** Orange excavator (matching reference screenshots) with harness routes glowing along boom, cab, undercarriage as scroll progresses.

**Camera:** 3/4 elevation view. Slow orbit on idle.

**Colors:** `#E87722` machine orange, `#FFD60A` harness route glow, `#F5F5F0` background

**Assets:**
- 3D model: Excavator (Sketchfab: "excavator low poly" CC license), or purchase from CGTrader
- THREE.TubeGeometry following pre-defined harness path coordinates
- THREE.UnrealBloomPass post-processing for glow effect

---

### EV / e-Powertrain

**Scene:** Exploded EV powertrain diagram: battery pack, inverter, motor, wheels — all floating apart. Harness routes color-coded: orange (HV 800V), blue (LV 12V), yellow (signal).

**Camera:** Perspective exploded view. Components drift apart as user scrolls.

**Colors:** `#E87722` HV harness, `#007AFF` LV harness, `#FFD60A` signal wiring, `#1D1D1F` components

**Animation:** GSAP — each component translates along pre-defined vector on scroll. Distance: 1.5× bounding box dimension in that axis direction.

---

### Railway

**Scene:** Aerial photography of railway track stretching to horizon. Overlay: EN 45545-2 certification badge with animated hazard level indicators (HL1 → HL2 → HL3).

**Camera:** Low drone angle, looking down track toward vanishing point. Parallax horizon.

**Colors:** `#1D3557` deep railway blue, `#E63946` hazard red indicators, `#F1FAEE` text

---

## SECTION 06 — TECHNICAL SPECS TABLE

**Scene:** Clean white/light grey background. Specs table rows reveal with stagger animation as user scrolls into view.

**Animation details:**
- Rows: GSAP `fromTo({ opacity: 0, y: 20 } → { opacity: 1, y: 0 })`, stagger 0.04s per row
- Hover: row background `transition: background-color 200ms`, hover state `#FFF3E0` (orange tint) + `scale(1.01)`
- Click: row expands accordion to show extended technical notes

---

## SECTION 07 — CTA / FOOTER HERO

**Scene:** Extreme macro texture of Periflex PS braid at fiber level — individual 0.22mm monofilament strands visible. Almost abstract textile. "We make mobility safe." overlay in large white type.

**Camera:** Ultra-slow pull back: individual fiber → full braid pattern → sleeve → silhouette of moving vehicle. Controlled by scroll position.

**Colors:** `#1A1A1A` dominant, `#E87722` headline accent, `#F5F5F0` body text

**Animation:** Three.js OrthographicCamera zoom-out mapped to scroll progress: `camera.zoom: 20 → 1` over full section height.

---

## GLOBAL DESIGN TOKENS

```css
:root {
  /* Brand Colors */
  --color-primary:      #E87722;  /* Relats orange */
  --color-dark:         #1A1A1A;  /* Background dark */
  --color-light:        #F5F5F0;  /* Background light */
  --color-muted:        #6E6E73;  /* Secondary text */
  --color-accent-blue:  #007AFF;
  --color-accent-red:   #FF3B30;
  --color-accent-purple:#5856D6;
  --color-accent-yellow:#FFD60A;

  /* Typography */
  --font-display: 'Geist', 'Inter', sans-serif;
  --font-mono:    'Geist Mono', 'JetBrains Mono', monospace;
  --font-size-display: clamp(3rem, 8vw, 8rem);
  --font-size-h2:      clamp(2rem, 4vw, 4rem);
  --font-size-body:    clamp(1rem, 1.5vw, 1.125rem);

  /* Spacing */
  --section-height:   100vh;
  --section-padding:  clamp(4rem, 8vw, 10rem);
  --sticky-offset:    10vh;

  /* Animation */
  --ease-out-expo:    cubic-bezier(0.16, 1, 0.3, 1);
  --ease-in-out:      cubic-bezier(0.4, 0, 0.2, 1);
  --duration-fast:    200ms;
  --duration-base:    400ms;
  --duration-slow:    800ms;
}
```

---

## 3D MODEL SPECIFICATIONS (for 3D artist)

| Model | Format | Max file size | Texture size | Notes |
|---|---|---|---|---|
| Periflex PS braid | GLTF + Draco | 2MB | 1024×1024 | Show expansion animation |
| Revitex VSC25 | GLTF + Draco | 1.5MB | 1024×1024 | Orange silicone texture |
| PLAS8 NA | GLTF + Draco | 1MB | 512×512 | Self-closing motion rig |
| Excavator | GLTF + Draco | 8MB | 2048×2048 | Harness path bones |
| EV Powertrain | GLTF + Draco | 12MB | 2048×2048 | Explode morph targets |

*Note: All models must be optimized with Draco compression. Load via useGLTF from @react-three/drei.*
