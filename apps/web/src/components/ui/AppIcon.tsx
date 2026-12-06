import React from 'react';

export type AppIconName =
  | 'home'
  | 'users'
  | 'calendar'
  | 'wallet'
  | 'stats'
  | 'settings'
  | 'bell'
  | 'plus'
  | 'minus'
  | 'transfers'
  | 'qr'
  | 'ticket'
  | 'shield'
  | 'card'
  | 'receipt'
  | 'pie'
  | 'trend'
  | 'coins'
  | 'user-plus'
  | 'handshake'
  | 'trophy'
  | 'pin'
  | 'plane'
  | 'restaurant'
  | 'cart'
  | 'gift'
  | 'heart'
  | 'link'
  | 'pencil'
  | 'trash'
  | 'eye'
  | 'download'
  | 'upload'
  | 'info'
  | 'check';

export function AppIcon({
  name,
  size = 20,
  className = '',
}: {
  name: AppIconName;
  size?: number;
  className?: string;
}) {
  return (
    <img
      src={`/icons/${name}.png`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={`inline-block shrink-0 object-contain select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

export function AppLogo({
  size = 44,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      src="/logo-192.png"
      alt="Logo Descomplica Rolês"
      width={size}
      height={size}
      className={`shrink-0 rounded-2xl object-cover select-none ${className}`}
      style={{ width: size, height: size, boxShadow: 'var(--shadow-sm)' }}
    />
  );
}
