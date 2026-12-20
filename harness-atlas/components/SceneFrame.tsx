"use client";

import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from "react";

class SceneErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn("Procedural scene unavailable:", error.message, info.componentStack);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function supportsWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGL2RenderingContext && canvas.getContext("webgl2"),
    );
  } catch {
    return false;
  }
}

export function SceneFrame({
  children,
  label,
  className = "",
}: {
  children: ReactNode;
  label: string;
  className?: string;
}) {
  const [ready, setReady] = useState(false);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const small = window.matchMedia("(max-width: 680px)").matches;
      setEnabled(!reduced && !small && supportsWebGL());
      setReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const fallback = (
    <div className="scene-fallback" role="img" aria-label={`${label} static fallback`}>
      <div className="fallback-harness" aria-hidden="true" />
    </div>
  );

  return (
    <div className={`scene-card ${className}`.trim()}>
      {!ready || !enabled ? (
        fallback
      ) : (
        <SceneErrorBoundary fallback={fallback}>{children}</SceneErrorBoundary>
      )}
      <span className="scene-label">{label}</span>
    </div>
  );
}
