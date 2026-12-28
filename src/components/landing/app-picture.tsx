import { cn } from "@/lib/utils";

/** A part of a picture, in its own pixels. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DESKTOP = { width: 1440, height: 900 };

type Props = {
  src: string;
  alt: string;
  crop: Crop;
  /** A tighter one for a phone, where the first would be too small to read. */
  phoneCrop?: Crop;
  size?: { width: number; height: number };
  className?: string;
};

/**
 * A close-up of one of the help page's pictures: whole, the words in them would
 * be too small to read here.
 */
export function AppPicture({ phoneCrop, className, ...picture }: Props) {
  if (!phoneCrop) return <Close {...picture} className={className} />;
  // The one that is hidden is not loaded, nor read out.
  return (
    <>
      <Close {...picture} crop={phoneCrop} className={cn(className, "sm:hidden")} />
      <Close {...picture} className={cn(className, "hidden sm:block")} />
    </>
  );
}

function Close({ src, alt, crop, size = DESKTOP, className }: Omit<Props, "phoneCrop">) {
  return (
    <div
      className={cn("relative overflow-hidden bg-[#f7f7fc]", className)}
      style={{ aspectRatio: `${crop.width} / ${crop.height}` }}
    >
      <img
        src={src}
        alt={alt}
        width={size.width}
        height={size.height}
        loading="lazy"
        className="absolute h-auto max-w-none"
        style={{
          width: `${(size.width / crop.width) * 100}%`,
          left: `${(-crop.x / crop.width) * 100}%`,
          top: `${(-crop.y / crop.height) * 100}%`,
        }}
      />
    </div>
  );
}
