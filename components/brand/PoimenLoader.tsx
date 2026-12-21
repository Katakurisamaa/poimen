import { POIMEN_P_MARK } from "@/lib/brand";
import styles from "./PoimenLoader.module.css";

export type PoimenLoaderSize = "sm" | "md" | "lg";
export type PoimenLoaderVariant = "inline" | "section" | "page";

type Props = {
  size?: PoimenLoaderSize;
  variant?: PoimenLoaderVariant;
  label?: string;
  className?: string;
  /** Accessible fallback text when no visible label is provided */
  ariaLabel?: string;
};

/**
 * Signature Poimén loading emblem:
 * combines the calligraphic shepherd's crook "P" with concentric constellation
 * orbits echoing CommunityGlobe — replacing generic half-circle spinners.
 */
export default function PoimenLoader({
  size,
  variant = "inline",
  label,
  className = "",
  ariaLabel = "Chargement…",
}: Props) {
  const resolvedSize: PoimenLoaderSize =
    size ?? (variant === "page" ? "lg" : variant === "section" ? "md" : "sm");
  const isCompact = resolvedSize === "sm";

  const emblem = (
    <span
      className={`${styles.emblem} ${styles[resolvedSize]}`}
      aria-hidden="true"
    >
      <svg
        className={styles.svg}
        viewBox="0 0 64 64"
        fill="none"
        focusable="false"
      >
        {/* Outer hairline orbital track */}
        <circle
          className={isCompact ? styles.orbitTrackCompact : styles.orbitTrack}
          cx="32"
          cy="32"
          r="27.5"
        />

        {/* Inner dotted constellation ring echoing the Fibonacci sphere */}
        {!isCompact && (
          <circle
            className={styles.constellationRing}
            cx="32"
            cy="32"
            r="22.5"
          />
        )}

        {/* Primary & opposite luminous beacons riding exactly on the r=27.5 orbit */}
        <g className={styles.orbitPrimary}>
          <circle
            className={styles.beaconHalo}
            cx="59.5"
            cy="32"
            r={isCompact ? 5.6 : 4.6}
          />
          <circle
            className={styles.beaconCore}
            cx="59.5"
            cy="32"
            r={isCompact ? 2.8 : 2.2}
          />
          {!isCompact && (
            <circle
              className={styles.beaconSecondary}
              cx="4.5"
              cy="32"
              r="1.45"
            />
          )}
        </g>

        {/* Centered Poimén shepherd's crook "P" (bounding box x:5..24.5, y:1.5..34 -> center 14.75, 17.75) */}
        <g transform={isCompact ? "translate(17.5 14.5) scale(0.98)" : "translate(19.6 17.1) scale(0.84)"}>
          {/* Soft ghost guide so the P silhouette stays anchored at every moment */}
          <path
            className={styles.markGhost}
            d={POIMEN_P_MARK}
            strokeWidth={isCompact ? 4.4 : 3.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Calligraphic active draw-on trace */}
          <path
            className={styles.markTrace}
            d={POIMEN_P_MARK}
            pathLength={100}
            strokeWidth={isCompact ? 4.4 : 3.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </span>
  );

  if (variant === "inline" && !label) {
    return (
      <span
        className={`${styles.inlineOnly} ${className}`}
        role="status"
        aria-label={ariaLabel}
      >
        {emblem}
      </span>
    );
  }

  return (
    <div
      className={`${styles.wrapper} ${styles[variant]} ${className}`}
      role="status"
      aria-live="polite"
    >
      {emblem}
      {label ? (
        <span className={styles.label}>{label}</span>
      ) : (
        <span className={styles.srOnly}>{ariaLabel}</span>
      )}
    </div>
  );
}
