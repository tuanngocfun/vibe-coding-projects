"use client";

import { useState } from "react";
import { SceneFrame } from "@/components/SceneFrame";
import { ThreatScene } from "@/components/three/ThreatScene";

interface Threat {
  id: string;
  number: string;
  title: string;
  short: string;
  color: string;
  shaderType?: "thermal" | "emi" | "none";
}

interface InteractiveThreatProps {
  threat: Threat;
}

export function InteractiveThreat({ threat }: InteractiveThreatProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [showVisual, setShowVisual] = useState(false);

  const handleClick = () => {
    setShowVisual(!showVisual);
  };

  return (
    <article
      className="threat interactive-threat"
      style={{ "--threat-color": threat.color } as React.CSSProperties}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <span className="threat-number">{threat.number}</span>
      <div>
        <h3>
          {threat.title}
          {threat.shaderType && threat.shaderType !== "none" && (
            <button
              className="threat-visualize-btn"
              onClick={handleClick}
              aria-label={`Visualize ${threat.title}`}
              aria-pressed={showVisual}
            >
              {showVisual ? "Hide" : "Visualize"}
            </button>
          )}
        </h3>
        <p>{threat.short}</p>

        {showVisual && threat.shaderType && threat.shaderType !== "none" && (
          <div className="threat-visual-panel">
            <SceneFrame
              label={`${threat.title} visualization`}
              className="threat-scene-card"
            >
              <ThreatScene
                type={threat.shaderType}
                intensity={isHovered ? 0.9 : 0.7}
              />
            </SceneFrame>
          </div>
        )}
      </div>
    </article>
  );
}
