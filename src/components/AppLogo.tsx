interface AppLogoProps {
  className?: string;
}

/**
 * Theme-adaptive JN brand mark rendered via CSS mask-image so it inherits
 * currentColor (e.g. --app-accent-fg inside .app-accent-btn) across all themes.
 */
export function AppLogo({ className = 'w-5 h-5' }: AppLogoProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 bg-current ${className}`}
      style={{
        maskImage: 'url(/logo-mark.png)',
        WebkitMaskImage: 'url(/logo-mark.png)',
        maskSize: 'contain',
        WebkitMaskSize: 'contain',
        maskRepeat: 'no-repeat',
        WebkitMaskRepeat: 'no-repeat',
        maskPosition: 'center',
        WebkitMaskPosition: 'center',
      }}
    />
  );
}
