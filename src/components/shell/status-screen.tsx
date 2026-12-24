import type { ReactNode } from "react";

/**
 * Full-page message for 401/403/404/500. Also shown outside the staff
 * shell, so it carries the BICII mark itself.
 *
 * Every page of the app loads the scripts of these screens, shown or not.
 * So they use a plain <img> and plain <a> links, never next/image or
 * next/link, which would arrive again beside the page's own copy.
 */
export function StatusScreen({
  code,
  title,
  children,
  actions,
}: {
  code: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    // A div, not <main>: inside the staff shell (403 from a staff page) this
    // already sits in the shell's <main>.
    <div className="gutter flex flex-1 flex-col justify-center gap-8 py-[max(3rem,env(safe-area-inset-top))]">
      {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
      <img
        src="/logo.svg"
        alt="BICII"
        width={2016}
        height={952}
        className="h-8 w-auto self-start"
      />
      <div className="flex flex-col gap-3">
        <p className="eyebrow text-dust-500">{code}</p>
        <h1 className="text-5xl sm:text-6xl">{title}</h1>
        {children ? <div className="measure text-dust-700">{children}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
    </div>
  );
}
