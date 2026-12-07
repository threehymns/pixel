import React from 'react';

interface AlphaLockIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
}

/**
 * Classic raster-editor "Lock Transparent Pixels" (Alpha Lock) icon:
 * 2x2 checkerboard grid representing alpha transparency inside a crisp frame.
 */
export const AlphaLockIcon: React.FC<AlphaLockIconProps> = ({
  size = 13,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
    {...props}
  >
    <rect
      x="1.5"
      y="1.5"
      width="13"
      height="13"
      rx="2"
      stroke="currentColor"
      strokeWidth="1.4"
    />
    <rect x="2.5" y="2.5" width="3.5" height="3.5" fill="currentColor" opacity="0.85" />
    <rect x="9.5" y="2.5" width="3.5" height="3.5" fill="currentColor" opacity="0.85" />
    <rect x="6" y="6" width="3.5" height="3.5" fill="currentColor" opacity="0.85" />
    <rect x="2.5" y="9.5" width="3.5" height="3.5" fill="currentColor" opacity="0.85" />
    <rect x="9.5" y="9.5" width="3.5" height="3.5" fill="currentColor" opacity="0.85" />
  </svg>
);
