import React from "react";

export interface PictureSource {
  avif: string;
  webp: string;
  width: number;
  height: number;
}

interface PictureProps {
  source: PictureSource;
  /** A different crop for phones */
  phone?: PictureSource;
  alt: string;
  className?: string;
  /** Load straight away, for pictures on screen when the page opens */
  eager?: boolean;
}

const PHONE = "(max-width: 767px)";

/** A still picture: AVIF, with WebP for browsers that cannot read it. */
export const Picture: React.FC<PictureProps> = ({
  source,
  phone,
  alt,
  className,
  eager = false,
}) => (
  <picture className={className}>
    {phone && (
      <>
        <source
          media={PHONE}
          type="image/avif"
          srcSet={phone.avif}
          width={phone.width}
          height={phone.height}
        />
        <source
          media={PHONE}
          srcSet={phone.webp}
          width={phone.width}
          height={phone.height}
        />
      </>
    )}
    <source type="image/avif" srcSet={source.avif} />
    <img
      src={source.webp}
      width={source.width}
      height={source.height}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      draggable={false}
    />
  </picture>
);
