import React from 'react';

export function Card({
  children,
  className = '',
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={`astryx-card p-5 transition-colors ${className}`}
      style={style}
    >
      {children}
    </div>
  );
}
