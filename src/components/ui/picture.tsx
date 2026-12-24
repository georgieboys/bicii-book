"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";

/**
 * A photo or the BICII mark, served as it is: a plain <img> that knows its
 * size, so the page does not move when it arrives. Not next/image, which
 * would resize nothing here (images.unoptimized in next.config.ts) and only
 * add its script to every page. Two things it did are kept:
 *
 * - The alt text shows only once the picture failed. While it loads a
 *   caption would flash in every thumbnail; it is read out either way.
 * - `onError` also hears a picture that failed before the page became
 *   interactive: PhotoGrid renews expired links with it.
 */
export function Picture({
  src,
  alt,
  width,
  height,
  loading = "lazy",
  onError,
  className,
}: {
  src: string;
  /** "" when it adds nothing to the words around it. */
  alt: string;
  width: number;
  height: number;
  /** "eager" for the mark, which is on screen from the start. */
  loading?: "lazy" | "eager";
  onError?: () => void;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- see above
    <img
      ref={hearEarlyError}
      // Before src: in the other order Safari fetches a lazy picture at once.
      loading={loading}
      decoding="async"
      src={src}
      alt={alt}
      width={width}
      height={height}
      className={cn(failed !== src && "text-transparent", className)}
      onError={() => {
        setFailed(src);
        onError?.();
      }}
    />
  );
}

/**
 * React does not repeat an error from before it took over the page. Asking
 * for the picture again does. Outside the component, so it runs once.
 */
function hearEarlyError(img: HTMLImageElement | null) {
  if (img?.complete && img.naturalWidth === 0) img.src = img.src;
}
