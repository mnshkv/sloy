/** A theme supplies defaults. Applications can override just the colors
 * they own with pairs of 24-bit RGB values for the two color schemes. */
export const colorVariables = {
  accent: '--sl-accent',
  onAccent: '--sl-on-accent',
  background: '--sl-soft',
  panel: '--sl-panel',
  text: '--sl-text',
  muted: '--sl-muted',
  divider: '--sl-line',
  danger: '--sl-danger',
  onDanger: '--sl-on-danger',
  outline: '--sl-outline',
  secondaryContainer: '--sl-secondary',
  onSecondaryContainer: '--sl-on-secondary',
} as const
export type ColorRole = keyof typeof colorVariables
