export const dividerStyles = {
  Root: 'pointer-events-none block flex-none',
  orientations: {
    horizontal: 'h-(--hub-hairline) w-full',
    vertical: 'w-(--hub-hairline) self-stretch',
  },
  tones: {
    default: 'bg-hub-border',
    subtle: 'bg-hub-border-subtle',
  },
} as const;
