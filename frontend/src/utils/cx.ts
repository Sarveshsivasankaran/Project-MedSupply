import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({});

/** BoardUI + Tailwind merge utility */
export function cx(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const cn = cx;
