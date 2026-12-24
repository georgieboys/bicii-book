import type { ComponentPropsWithoutRef } from "react";

import { buttonClasses, type ButtonCommonProps } from "./button";
import { TapLink } from "./tap-link";

export type ButtonLinkProps = ButtonCommonProps &
  Omit<ComponentPropsWithoutRef<typeof TapLink>, keyof ButtonCommonProps>;

/**
 * Navigation that looks like a button. External URLs render a plain <a>.
 * In a file of its own so that button.tsx stays free of next/link.
 */
export function ButtonLink({
  variant,
  size,
  fullWidth,
  wrap,
  icon,
  children,
  className,
  href,
  ...props
}: ButtonLinkProps) {
  const classes = buttonClasses({ variant, size, fullWidth, wrap, className });
  const external = typeof href === "string" && /^(https?:|mailto:|tel:)/.test(href);
  if (external) {
    return (
      <a href={href} className={classes} {...props}>
        {icon}
        {children}
      </a>
    );
  }
  return (
    <TapLink href={href} className={classes} {...props}>
      {icon}
      {children}
    </TapLink>
  );
}
