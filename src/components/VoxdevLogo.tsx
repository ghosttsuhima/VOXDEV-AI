import React from "react";
import "./VoxdevLogo.css";

interface VoxdevLogoProps {
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
  className?: string;
}

export const VoxdevLogo: React.FC<VoxdevLogoProps> = ({
  size = "md",
  showWordmark = true,
  className = "",
}) => {
  return (
    <div className={`voxdev-logo voxdev-logo--${size} ${className}`}>
      <div className="voxdev-logo__mark">
        <svg
          viewBox="0 0 220 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="VOXDEV AI Logo"
          role="img"
        >
          <defs>
            <linearGradient
              id="vox-metal"
              x1="18"
              y1="16"
              x2="178"
              y2="104"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="45%" stopColor="#D4DBE6" />
              <stop offset="100%" stopColor="#7A8599" />
            </linearGradient>

            <linearGradient id="vox-pulse" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
              <stop offset="50%" stopColor="#FFFFFF" stopOpacity="1" />
              <stop offset="100%" stopColor="#818CF8" stopOpacity="0" />
            </linearGradient>

            <filter id="vox-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Base 3D Infinity Ribbon */}
          <path
            className="voxdev-logo__ribbon"
            d="M 42 36 C 20 36, 20 84, 48 92 C 74 100, 96 60, 114 38 C 132 16, 162 24, 158 58 C 154 90, 126 96, 108 74 C 92 54, 68 36, 42 36 Z"
            stroke="url(#vox-metal)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Continuous Energy Pulse */}
          <path
            className="voxdev-logo__pulse"
            d="M 42 36 C 20 36, 20 84, 48 92 C 74 100, 96 60, 114 38 C 132 16, 162 24, 158 58 C 154 90, 126 96, 108 74 C 92 54, 68 36, 42 36 Z"
            stroke="url(#vox-pulse)"
            strokeWidth="5"
            strokeLinecap="round"
            filter="url(#vox-glow)"
          />

          {/* Terminal Chevron (>) */}
          <path
            className="voxdev-logo__chevron"
            d="M 176 46 L 194 62 L 176 78"
            stroke="url(#vox-metal)"
            strokeWidth="10"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {showWordmark && <span className="voxdev-logo__text">VOXDEV AI</span>}
    </div>
  );
};

export default VoxdevLogo;
