import React from 'react';

interface MkBrandMarkProps {
  size?: number;
  className?: string;
}

export const MkBrandMark: React.FC<MkBrandMarkProps> = ({ size = 32, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="1.5" y="1.5" width="37" height="37" rx="8" fill="#0F172A" stroke="#D97706" strokeWidth="2" />
      <path
        d="M8.5 28V12H12L16.5 20.5L21 12H24.5V28H21.4V17.4L17.8 24.1H15.2L11.6 17.4V28H8.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M26.5 12H29.6V18.8L34.4 12H38L32.4 19.6L38.3 28H34.5L29.6 20.9V28H26.5V12Z"
        fill="#F59E0B"
      />
    </svg>
  );
};
