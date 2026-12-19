import { initials, memberTone } from '../lib/format.js';

export function Avatar({ name, memberId, size = 'md', tone, className = '' }) {
  const resolved = tone || (memberId !== undefined ? memberTone(memberId) : 'indigo');
  return (
    <span className={`avatar avatar-${size} tone-${resolved} ${className}`.trim()} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
