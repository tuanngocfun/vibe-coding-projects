<img src="https://r2cdn.perplexity.ai/pplx-full-logo-primary-dark%402x.png" style="height:64px;margin-right:32px"/>

# ⚙️ ANIMATION \& DEVELOPER NOTES

### Harness Engineering Website | GSAP + Three.js + Next.js


***

## TECH STACK

| Layer | Tool | Version |
| :-- | :-- | :-- |
| Framework | Next.js App Router + TypeScript | 14.2.x |
| 3D Engine | Three.js + @react-three/fiber + drei | r165 |
| Scroll Animation | GSAP + ScrollTrigger | 3.12.x |
| UI Transitions | Framer Motion | 11.x |
| Styling | Tailwind CSS | 3.4.x |
| 3D Authoring | Spline (no-code) or Blender → GLTF | — |
| Smooth Scroll | Lenis | 1.1.x |
| Deploy | Vercel (Edge runtime) | — |


***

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


***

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


***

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


***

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


***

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
        <directionalLight position={[5, 5, 5]
<span style="display:none">[^1][^10][^11][^12][^13][^14][^15][^2][^3][^4][^5][^6][^7][^8][^9]</span>

<div align="center">⁂</div>

[^1]: https://www.sui-on.com/en/chanpinzhanshi/420.html
[^2]: https://toptier.relats.com/overview/
[^3]: https://pr.mono.ipros.com/en/relats/product/detail/2001617922/
[^4]: https://pr.mono.ipros.com/en/relats/product/detail/2001617294/
[^5]: https://wireharnessproduction.com/resources
[^6]: https://www.detakta.de/fileadmin/datenblaetter/gewebeschlauch/DE_B_PLAS8.pdf
[^7]: https://relats.com/product/periflex-nmg6/
[^8]: https://www.pzk.cz/media/upload/Shared/braided-sleevings-tubes-industrial/periflex-nsg.pdf
[^9]: https://relats.com/products/e-mobility-automotive/
[^10]: https://www.pzk.cz/media/upload/Shared/braided-sleevings-tubes-industrial/periflex-po.pdf
[^11]: https://relats.com
[^12]: https://mechatronika.tech/wp-content/uploads/2020/11/Karta-katalogowa-sprz%C4%99g%C5%82a-wysokoelastycznego-Periflex-serii-VN-Stromag.pdf
[^13]: https://wiresolutions.pl/wp-content/uploads/2020/10/Relats_products_for_sectors.pdf
[^14]: https://pmp-germany.de/wp-content/uploads/2025/04/Produktkatalog_PERIFLEX-NA_EN.pdf
[^15]: https://logistichk.com/home/all-products/relats/```

