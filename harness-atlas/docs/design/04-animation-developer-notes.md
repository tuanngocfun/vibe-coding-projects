# ⚙️ ANIMATION & DEVELOPER NOTES
### Harness Engineering Website | GSAP + Three.js + Next.js

---

## TECH STACK

| Layer | Tool | Version |
|---|---|---|
| Framework | Next.js App Router + TypeScript | 14.2.x |
| 3D Engine | Three.js + @react-three/fiber + drei | r165 |
| Scroll Animation | GSAP + ScrollTrigger | 3.12.x |
| UI Transitions | Framer Motion | 11.x |
| Styling | Tailwind CSS | 3.4.x |
| 3D Authoring | Spline (no-code) or Blender → GLTF | — |
| Smooth Scroll | Lenis | 1.1.x |
| Deploy | Vercel (Edge runtime) | — |

---

## SECTION 01 — HERO: Scroll-driven sleeving wrap

### Approach: Three.js clip plane reveal (left → right)

```tsx
// components/three/HeroScene.tsx
'use client'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
gsap.registerPlugin(ScrollTrigger)

export function HeroScene() {
  const mountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100)
    camera.position.set(0, 0, 5)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.localClippingEnabled = true
    mountRef.current?.appendChild(renderer.domElement)

    // Load harness model (Draco-compressed GLTF)
    // const { scene: model } = useGLTF('/models/harness-bundle.glb')

    // Sleeving clip plane — starts left (-5), reveals right (+5)
    const clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), -5)

    // Animate clip plane on scroll
    gsap.to(clipPlane, {
      constant: 5,
      scrollTrigger: {
        trigger: '#hero-section',
        start: 'top top',
        end: 'bottom top',
        scrub: 1.5,
      }
    })

    // Camera dolly back
    gsap.to(camera.position, {
      z: 8,
      scrollTrigger: {
        trigger: '#hero-section',
        start: 'top top',
        end: '80% top',
        scrub: 2,
      }
    })

    const animate = () => {
      requestAnimationFrame(animate)
      renderer.render(scene, camera)
    }
    animate()

    return () => renderer.dispose()
  }, [])

  return <div ref={mountRef} className="fixed inset-0 -z-10" />
}
```

### Spline alternative (faster for non-engineers):
```
1. Build harness + sleeve in Spline (spline.design)
2. Add Scroll event → animate "Sleeve_Cover" scaleX: 0 → 1
3. npx @splinetool/runtime install
4. <Spline scene="url/harness-hero.splinecode" />
```

---

## SECTION 02 — COUNTER ANIMATION

### StatCounter component (Framer Motion + RAF):

```tsx
// components/ui/StatCounter.tsx
'use client'
import { useEffect, useRef } from 'react'
import { useInView } from 'framer-motion'

interface Props {
  end: number
  suffix?: string
  label: string
  duration?: number  // seconds
}

export function StatCounter({ end, suffix = '', label, duration = 2.5 }: Props) {
  const ref = useRef<HTMLSpanElement>(null)
  const isInView = useInView(ref, { once: true, margin: '-100px' })

  useEffect(() => {
    if (!isInView || !ref.current) return

    const startTime = performance.now()
    const easeOutExpo = (t: number) => t === 1 ? 1 : 1 - Math.pow(2, -10 * t)

    const tick = (now: number) => {
      const progress = Math.min((now - startTime) / (duration * 1000), 1)
      const value = Math.round(end * easeOutExpo(progress))
      if (ref.current) ref.current.textContent = value.toLocaleString()
      if (progress < 1) requestAnimationFrame(tick)
    }

    requestAnimationFrame(tick)
  }, [isInView, end, duration])

  return (
    <div className="text-center">
      <div className="text-[clamp(3rem,8vw,6rem)] font-bold tracking-tighter text-[#E87722] tabular-nums">
        <span ref={ref}>0</span>{suffix}
      </div>
      <p className="text-xs uppercase tracking-[0.2em] text-[#6E6E73] mt-3">{label}</p>
    </div>
  )
}

// Usage in page:
// <StatCounter end={148000000} suffix="m" label="Meters of sleeving per year" duration={3} />
// <StatCounter end={40} suffix="+" label="Countries served" />
// <StatCounter end={60} suffix="+" label="Years of expertise" />
```

---

## SECTION 03 — 6 THREATS: Sequential Pin + Reveal

### GSAP ScrollTrigger pinned section:

```tsx
// components/sections/ThreatsSection.tsx
'use client'
import { useEffect, useRef } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

const THREATS = [
  { id: 'thermal',  color: '#FF3B30', icon: '🔥', label: 'Thermal Stress' },
  { id: 'emi',      color: '#5856D6', icon: '⚡', label: 'Electromagnetic Interference' },
  { id: 'abrasion', color: '#FF9500', icon: '🔩', label: 'Mechanical Abrasion' },
  { id: 'chemical', color: '#007AFF', icon: '💧', label: 'Chemical Exposure' },
  { id: 'impact',   color: '#8E8E93', icon: '🧱', label: 'Impact & Crush' },
  { id: 'fire',     color: '#FFCC00', icon: '🔥', label: 'Fire Propagation' },
]

export function ThreatsSection() {
  const sectionRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<HTMLDivElement[]>([])

  useEffect(() => {
    if (!sectionRef.current) return

    // Pin section for 6 × 200px of scroll = 1200px total
    ScrollTrigger.create({
      trigger: sectionRef.current,
      start: 'top top',
      end: '+=1200',
      pin: true,
      pinSpacing: true,
    })

    // Reveal each threat at its scroll position
    itemRefs.current.forEach((item, i) => {
      gsap.fromTo(item,
        { opacity: 0, x: -40 },
        {
          opacity: 1,
          x: 0,
          duration: 0.5,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: `top+=${i * 200} top`,
            end: `top+=${i * 200 + 200} top`,
            toggleActions: 'play none none reverse',
            scrub: false,
          }
        }
      )
    })

    return () => ScrollTrigger.getAll().forEach(t => t.kill())
  }, [])

  return (
    <section ref={sectionRef} className="min-h-screen bg-[#1A1A1A] flex items-center px-8 py-24">
      <div className="max-w-4xl mx-auto w-full">
        <h2 className="text-5xl font-bold text-white mb-16">
          Your harness faces six threats<br/>every day.
        </h2>
        <div className="space-y-4">
          {THREATS.map((threat, i) => (
            <div
              key={threat.id}
              ref={el => { if (el) itemRefs.current[i] = el }}
              className="flex items-center gap-6 p-5 rounded-2xl border border-white/10"
              style={{ borderLeftColor: threat.color, borderLeftWidth: '3px' }}
            >
              <span className="text-3xl">{threat.icon}</span>
              <span className="text-lg font-medium text-white">{threat.label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
```

---

## SECTION 04 — PRODUCT STICKY SIDEBAR

### Layout pattern (Tailwind):

```tsx
// app/products/page.tsx

// KEY: left sticky, right scrolls
<div className="flex min-h-screen">
  {/* LEFT — sticky nav */}
  <aside className="sticky top-0 h-screen w-72 flex flex-col justify-center
                    gap-3 px-8 shrink-0 border-r border-gray-100">
    {PRODUCTS.map((p, i) => (
      <button
        key={p.id}
        onClick={() => scrollToProduct(p.id)}
        className={[
          'text-left text-sm border-l-2 pl-4 py-2 transition-all duration-300',
          activeIndex === i
            ? 'text-[#E87722] font-bold border-[#E87722] text-base'
            : 'text-gray-400 border-transparent hover:text-gray-700 hover:border-gray-300',
        ].join(' ')}
      >
        {p.name}
      </button>
    ))}
  </aside>

  {/* RIGHT — scrollable product sections */}
  <main className="flex-1">
    {PRODUCTS.map((product) => (
      <section
        key={product.id}
        id={`product-${product.id}`}
        className="min-h-screen flex items-center px-16 py-24"
      >
        <ProductCard product={product} />
      </section>
    ))}
  </main>
</div>
```

### Active index tracking:
```tsx
PRODUCTS.forEach((product, i) => {
  ScrollTrigger.create({
    trigger: `#product-${product.id}`,
    start: 'top center',
    end: 'bottom center',
    onEnter: () => setActiveIndex(i),
    onEnterBack: () => setActiveIndex(i),
  })
})
```

---

## SECTION 05 — 3D PRODUCT VIEWER

### @react-three/fiber interactive viewer:

```tsx
// components/three/ProductViewer3D.tsx
'use client'
import { Canvas, useFrame } from '@react-three/fiber'
import { useGLTF, Environment, OrbitControls } from '@react-three/drei'
import { Suspense, useRef } from 'react'
import type { Group } from 'three'

function SleeveModel({ path }: { path: string }) {
  const { scene } = useGLTF(path)
  const ref = useRef<Group>(null)
  useFrame((_, delta) => {
    if (ref.current) ref.current.rotation.y += delta * 0.25
  })
  return <group ref={ref}><primitive object={scene} /></group>
}

export function ProductViewer3D({ modelPath }: { modelPath: string }) {
  return (
    <Canvas
      camera={{ position: [0, 0, 4], fov: 45 }}
      gl={{ antialias: true, alpha: true }}
      className="w-full aspect-square max-h-[500px]"
    >
      <Suspense fallback={null}>
        <ambientLight intensity={0.4} />
        <directionalLight position={[5, 5, 5]} intensity={1.2} castShadow />
        <pointLight position={[-3, 2, 0]} color="#E87722" intensity={0.6} />
        <Environment preset="studio" />
        <SleeveModel path={modelPath} />
        <OrbitControls
          enablePan={false}
          enableZoom={false}
          autoRotate={false}
          enableDamping
          dampingFactor={0.05}
        />
      </Suspense>
    </Canvas>
  )
}

// Lazy load to avoid SSR issues:
// const ProductViewer3D = dynamic(
//   () => import('./ProductViewer3D').then(m => m.ProductViewer3D),
//   { ssr: false }
// )
```

---

## SECTION 05 — INDUSTRY PARALLAX

### GSAP parallax layers:

```tsx
// components/sections/IndustrySection.tsx
useEffect(() => {
  // bg layer moves 20% slower than scroll
  gsap.to(bgRef.current, {
    yPercent: -20,
    ease: 'none',
    scrollTrigger: {
      trigger: containerRef.current,
      start: 'top bottom',
      end: 'bottom top',
      scrub: true,
    }
  })

  // overlay layer: fade in text on scroll entry
  gsap.fromTo(contentRef.current,
    { opacity: 0, y: 40 },
    {
      opacity: 1,
      y: 0,
      duration: 0.8,
      ease: 'power2.out',
      scrollTrigger: {
        trigger: containerRef.current,
        start: 'top 60%',
        toggleActions: 'play none none reverse',
      }
    }
  )
}, [])

// HTML:
// <div ref={containerRef} className="relative h-[80vh] overflow-hidden">
//   <div ref={bgRef} className="absolute inset-0 scale-110">
//     <Image src={bgImage} fill className="object-cover" alt="" />
//   </div>
//   <div ref={contentRef} className="relative z-10 flex items-center justify-center h-full">
//     <div className="text-center text-white">...</div>
//   </div>
// </div>
```

---

## SECTION 06 — SPECS TABLE ROW REVEAL

```tsx
// components/ui/SpecsTable.tsx
useEffect(() => {
  const rows = tableRef.current?.querySelectorAll('tbody tr')
  if (!rows) return

  gsap.fromTo(rows,
    { opacity: 0, y: 20 },
    {
      opacity: 1,
      y: 0,
      stagger: 0.04,
      ease: 'power2.out',
      scrollTrigger: {
        trigger: tableRef.current,
        start: 'top 80%',
        toggleActions: 'play none none reset',
      }
    }
  )
}, [])

// Row Tailwind classes:
// className="border-b border-gray-100 hover:bg-orange-50/50 transition-colors duration-200 cursor-default"
// Active/highlight: "bg-[#FFF3E0]"
```

---

## GLOBAL SETUP FILES

### providers/GSAPProvider.tsx
```tsx
'use client'
import { useEffect } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { usePathname } from 'next/navigation'

export function GSAPProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)
    ScrollTrigger.config({ ignoreMobileResize: true })

    // Lenis smooth scroll setup (recommended)
    // import Lenis from 'lenis'
    // const lenis = new Lenis({ duration: 1.2, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)) })
    // lenis.on('scroll', ScrollTrigger.update)
    // gsap.ticker.add((time) => lenis.raf(time * 1000))
    // gsap.ticker.lagSmoothing(0)
  }, [])

  useEffect(() => {
    // Cleanup on route change
    return () => ScrollTrigger.killAll()
  }, [pathname])

  return <>{children}</>
}
```

### tailwind.config.ts additions
```ts
theme: {
  extend: {
    colors: {
      orange: { DEFAULT: '#E87722', light: '#FFF3E0', dark: '#B85C12' },
      dark:   { DEFAULT: '#1A1A1A', muted: '#6E6E73' },
      light:  { DEFAULT: '#F5F5F0' },
    },
    fontFamily: {
      sans: ['var(--font-geist-sans)', 'Inter', 'system-ui'],
      mono: ['var(--font-geist-mono)', 'JetBrains Mono', 'monospace'],
    },
    animation: {
      'fade-up': 'fadeUp 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards',
    },
    keyframes: {
      fadeUp: {
        '0%': { opacity: '0', transform: 'translateY(24px)' },
        '100%': { opacity: '1', transform: 'translateY(0)' },
      }
    }
  }
}
```

---

## PROJECT DIRECTORY STRUCTURE

```
/app
  layout.tsx                       Root layout + providers
  page.tsx                         Homepage (Hero, Scale, Threats)
  /products/page.tsx               Products (sticky sidebar)
  /applications/[industry]/page.tsx Industry detail pages
  /engineering/page.tsx            Technical specs + selection guide
  /contact/page.tsx                CTA + form

/components
  /three
    HeroScene.tsx                  Clip-plane reveal animation
    ProductViewer3D.tsx            Interactive R3F product viewer
    EVPowertrainScene.tsx          Exploded EV powertrain
    ExcavatorScene.tsx             Construction machine scene
  /ui
    StatCounter.tsx                Animated number counter
    SpecsTable.tsx                 Staggered table reveal
    ProductNav.tsx                 Sticky left sidebar nav
    CTAButton.tsx                  Primary/secondary buttons
  /sections
    HeroSection.tsx                Full-page hero
    ScaleSection.tsx               148M counter + aerial visual
    ThreatsSection.tsx             6 threats staggered
    ProductFamilies.tsx            Sticky sidebar product explorer
    IndustrySection.tsx            Parallax application showcase
    EngineeringSection.tsx         Capabilities list
    CTASection.tsx                 Final contact/download

/public
  /models
    periflex-ps.glb               Draco compressed (target: <2MB)
    revitex-vsc25.glb             Draco compressed (target: <1.5MB)
    plas8-na.glb                  Draco compressed (target: <1MB)
    excavator.glb                 Draco compressed (target: <8MB)
    ev-powertrain.glb             Draco compressed (target: <12MB)
  /videos
    aerial-road-loop.mp4          Section 02 bg video (looping, muted)
    aerial-road-loop.webm         WebM fallback
  /textures
    periflex-normal.webp          Braid normal map 1024×1024
    silicone-roughness.webp       Silicone surface texture 512×512

/lib
  gsap.ts                         GSAP instance + plugin registration
  three-helpers.ts                Draco loader, model cache utilities
```

---

## package.json DEPENDENCIES

```json
{
  "dependencies": {
    "next": "14.2.x",
    "react": "18.3.x",
    "react-dom": "18.3.x",
    "three": "^0.165.0",
    "@react-three/fiber": "^8.16.x",
    "@react-three/drei": "^9.105.x",
    "gsap": "^3.12.x",
    "framer-motion": "^11.x",
    "lenis": "^1.1.x",
    "tailwindcss": "^3.4.x",
    "clsx": "^2.x",
    "sharp": "^0.33.x"
  },
  "devDependencies": {
    "@types/three": "^0.165.0",
    "typescript": "5.x"
  }
}
```

---

## PERFORMANCE RULES

```
✅ ALWAYS lazy-load Three.js: dynamic(() => import('./HeroScene'), { ssr: false })
✅ Draco-compress ALL .glb models before deploying (-70% file size typical)
✅ next/image for ALL product photos: automatic WebP conversion + lazy load
✅ ScrollTrigger.config({ ignoreMobileResize: true }) — prevents iOS bounce jank
✅ CSS contain: layout paint — on all pinned section wrappers
✅ Kill ScrollTriggers on route change via useEffect cleanup
✅ useGLTF.preload('/models/hero.glb') in _app to preload critical models
✅ Serve MP4 + WebM video alternatives for <video> backgrounds
✅ font-display: swap on all custom fonts (next/font handles this automatically)

❌ Don't run Three.js canvas on mobile < 768px — render static JPG or video instead
❌ Don't pin more than 2 ScrollTrigger sections simultaneously (scroll jank)
❌ Don't use window.addEventListener('scroll') directly — always ScrollTrigger
❌ Don't forget ScrollTrigger.refresh() after images/fonts fully load
❌ Don't use useEffect without cleanup for ScrollTrigger instances (memory leak)
```

---

## MOBILE STRATEGY

```tsx
// Detect mobile and disable 3D
const isMobile = typeof window !== 'undefined' && window.innerWidth < 768

// Hero section:
// Mobile: <video autoPlay loop muted playsInline src="/videos/hero-loop.mp4" />
// Desktop: <HeroScene />   (Three.js)

// Product viewer:
// Mobile: Static product photography (next/image)
// Desktop: <ProductViewer3D modelPath={...} />
```

---
*Developer Notes v1.0 | June 2026 | Stack: Next.js 14 + Three.js r165 + GSAP 3.12*
