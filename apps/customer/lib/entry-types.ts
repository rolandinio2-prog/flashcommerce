interface Product {
  hasGarnishes?: boolean;
  garnishParentId?: string | null;
  garnishLabel?: string | null;
  garnishImageUrl?: string | null;
  garnishSortOrder?: number;

  hasPresentations?: boolean;
  presentationParentId?: string | null;
  presentationLabel?: string | null;
  presentationSortOrder?: number;
  /** V1 clothing: colour and size of a garment variant (a presentation child). */
  variantColor?: string | null;
  variantColorHex?: string | null;
  variantSize?: string | null;
  photos?: { url: string; color: string | null }[];

  id: string;
  sku: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  /** R5c: first published product video. */
  video?: { id: string; kind: "file" | "iframe"; src: string; posterUrl: string | null; durationSeconds: number | null } | null;
  price: number;
  currency: string;
  available: boolean;
  availableQuantity: number | null;
  preparationMinutes: number;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  requiresRice?: boolean;
  saucePromotion?: boolean;
  sizeGuide?: { measures: string[]; rows: { size: string; values: (number | null)[] }[] };
  products: Product[];
}

export interface Catalog {
  tenant: {
    code: string;
    name: string;
  };
  branch: {
    code: string;
    name: string;
    timezone: string;
  };
  categories: Category[];
}

export type EntryQuery = Record<string, string | string[] | undefined>;
export interface BranchDirectory { tenant: { code: string; name: string }; branches: { code: string; name: string }[] }
